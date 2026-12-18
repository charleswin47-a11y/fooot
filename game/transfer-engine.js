import {evaluateOffer,spending,fillVacancy} from "./negotiation.js";
import { catalog, available } from "./catalog.js";
import { createRoster } from "./match-engine.js";
import { profile } from "./player-engine.js";
import { ledger } from "./finance-engine.js";

export function market({ app, db, requestUser, getManagerClub, transaction, io, ensureColumns }) {
  ensureColumns("players", { catalog_id: "INTEGER" });
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS one_catalog_player ON players(catalog_id) WHERE catalog_id IS NOT NULL",
  );
  ensureColumns("clubs", { arrears: "INTEGER NOT NULL DEFAULT 0" });
  ensureColumns(
    "players",
    Object.fromEntries(
      Object.entries({
        wage: 4200,
        contract: 54,
        fitness: 100,
        morale: 75,
        appearances: 0,
        goals: 0,
        assists: 0,
        listed: 0,
        loan_games: 0,
      }).map(([key, value]) => [key, "INTEGER NOT NULL DEFAULT " + value]),
    ),
  );
  ensureColumns("players", { loan_owner: "INTEGER REFERENCES clubs(id)" });
  db.exec(`
    CREATE TABLE IF NOT EXISTS player_stats(
      competition TEXT NOT NULL,season INTEGER NOT NULL,club INTEGER REFERENCES clubs(id),player INTEGER REFERENCES players(id),
      games INTEGER DEFAULT 0,goals INTEGER DEFAULT 0,assists INTEGER DEFAULT 0,
      PRIMARY KEY(competition,season,club,player));
    CREATE INDEX IF NOT EXISTS player_stats_lookup ON player_stats(player,club);
    CREATE TABLE IF NOT EXISTS scouting_bids(
      buyer INTEGER REFERENCES clubs(id), pool TEXT, target INTEGER, name TEXT, seller TEXT,
      price INTEGER,ask INTEGER,status TEXT,wage INTEGER,duration INTEGER, PRIMARY KEY(buyer,pool,target));
    CREATE TABLE IF NOT EXISTS finances(id INTEGER PRIMARY KEY,club_id INTEGER NOT NULL REFERENCES clubs(id),
      ref TEXT NOT NULL,label TEXT NOT NULL,amount INTEGER NOT NULL,balance INTEGER NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(club_id,ref));
    CREATE TABLE IF NOT EXISTS free_agents(id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS offers(id INTEGER PRIMARY KEY, player INTEGER REFERENCES players(id),
      buyer INTEGER REFERENCES clubs(id),seller INTEGER REFERENCES clubs(id),price INTEGER CHECK(price>0),
      wage INTEGER, duration INTEGER,loan INTEGER DEFAULT 0,turn INTEGER REFERENCES clubs(id),
      status TEXT DEFAULT 'pending', CHECK(seller<>buyer));
    CREATE UNIQUE INDEX IF NOT EXISTS pending_offer ON offers(player,buyer) WHERE status='pending';
    CREATE TABLE IF NOT EXISTS transfers(id INTEGER PRIMARY KEY,player INTEGER REFERENCES players(id),
      origin INTEGER REFERENCES clubs(id),destination INTEGER REFERENCES clubs(id), amount INTEGER,kind TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  `);
  function replenish() {
    if (db.prepare("SELECT count(*) n FROM free_agents").get().n >= 8) return;
    const save = db.prepare("INSERT INTO free_agents(data) VALUES(?)");
    const surnames = [
      "Duarte",
      "Valente",
      "Ramos",
      "Viana",
      "Rangel",
      "Oliveira",
      "Queiroz",
      "Farias",
      "Cruz",
      "Lima",
      "Barreto",
      "Morais",
    ];
    for (const p of createRoster(null, 66)) {
      p.name = p.name.split(" ")[0] + " " + surnames[Math.floor(Math.random() * surnames.length)];
      save.run(JSON.stringify(p));
    }
  }
  transaction(replenish);
  function reject(message) {
    throw Object.assign(Error(message), { status: 409 });
  }
  // Negative club IDs belong to market-only managers, outside league membership.
  function scout(p){
    const buyer=-(1+p.id%3);
    if(!db.prepare("SELECT 1 FROM clubs WHERE id=?").get(buyer)){
      const name=["Aurora do Vale","Estrela Serrana","União do Porto"][p.id%3];
      const key=crypto.randomUUID();
      db.prepare("INSERT INTO users(id,username,email,password_hash) VALUES(?,?,?,'disabled')").run(buyer,key,key+"@invalid");
      db.prepare("INSERT INTO careers(id,user_id,type,character_name,nationality) VALUES(?,?,'trainer',?,'Brasil')").run(buyer,buyer,name);
      db.prepare("INSERT INTO clubs(id,career_id,name,balance) VALUES(?,?,?,80000000)").run(buyer,buyer,name);
    }
    const depth=db.prepare("SELECT count(*) n FROM players WHERE club_id=? AND position=?").get(buyer,p.position).n;
    const rate=Math.max(.55,.78+Math.min(.1,(p.potential-p.overall)*.006)-depth*.035);
    const price=Math.round(profile(p).value*rate);
    if(price>spending(db,buyer,p.wage).budget)return;
    db.prepare("INSERT OR IGNORE INTO offers(player,buyer,seller,price,wage,duration,loan,turn) VALUES(?,?,?,?,?,54,0,?)")
      .run(p.id,buyer,p.club_id,price,p.wage,p.club_id);
  }
  function resale(p){
    const cost=db.prepare("SELECT amount FROM transfers WHERE player=? ORDER BY id DESC LIMIT 1").get(p.id)?.amount||0;
    return Math.ceil(Math.max(cost*1.1,profile(p).value));
  }
  function free() {
    return db
      .prepare("SELECT * FROM free_agents")
      .all()
      .map((row) => {
        const p = profile({ ...JSON.parse(row.data), id: row.id });
        return { ...p, generated:true,sourceClub:["EC das Dunas","União Serrana","Ferroviário do Sul","Atlético do Litoral"][row.id%4], wage:p.overall*60,price:p.value };
      });
  }
  const busy = (id) =>
    db
      .prepare(
        `SELECT 1 FROM fixtures WHERE status='live' AND ? IN(home_club_id,away_club_id)
    UNION ALL SELECT 1 FROM personal_fixtures f JOIN personal_clubs c ON c.id IN(f.home_club_id,f.away_club_id)
    WHERE f.status='live' AND c.global_club_id=?`,
      )
      .get(id, id);
  const starter = (id) => db.prepare("SELECT 1 FROM lineups WHERE player_id=?").get(id);
  app.get("/api/market", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Crie seu clube." });
    const id = club.id;
    const players = db
      .prepare(
        `SELECT p.*, c.name club, l.slot FROM players p JOIN clubs c ON c.id=p.club_id
      LEFT JOIN lineups l ON l.player_id=p.id WHERE p.club_id=?`,
      )
      .all(id)
      .map(profile);
    const offers = db
      .prepare(
        `SELECT o.*,p.name,b.name buyerName,s.name sellerName FROM offers o JOIN players p ON p.id=o.player
      JOIN clubs b ON b.id=o.buyer JOIN clubs s ON s.id=o.seller WHERE ? IN(o.buyer,o.seller) AND o.status='pending' ORDER BY o.id DESC`,
      )
      .all(id);
    const finances = db.prepare("SELECT * FROM finances WHERE club_id=? ORDER BY id DESC LIMIT 150").all(id);
    const history = db
      .prepare(
        `SELECT t.*,p.name,a.name previous,b.name current FROM transfers t JOIN players p ON t.player=p.id
      LEFT JOIN clubs a ON a.id=t.origin JOIN clubs b ON b.id=t.destination WHERE ? IN(t.origin,t.destination) ORDER BY t.id DESC`,
      )
      .all(id);
    const rivals=db.prepare(`SELECT p.id,p.name,p.club_id,p.catalog_id,p.position,p.age,p.overall,p.potential,p.pac,p.def,p.listed,p.wage,c.name club,l.slot
      FROM players p JOIN clubs c ON c.id=p.club_id LEFT JOIN lineups l ON l.player_id=p.id
      WHERE p.club_id<>? AND p.loan_owner IS NULL`).all(id).map(profile);
    const bids=db.prepare("SELECT * FROM scouting_bids WHERE buyer=? AND status IN ('counter','rejected')").all(id);
    res.json({club,players,rivals,offers,bids,finances,history,agents:free(),catalog:available(db),...spending(db,id)});
  });
  app.post("/api/market", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Crie seu clube." });
    const { action, id, price, wage, duration, loan } = req.body || {};
    const me = club.id;
    let recipient,result={};
    const afford=(buyer,cost,extraWage=0)=>{
      if(cost>spending(db,buyer,extraWage).budget)reject("Orçamento insuficiente após reservar três folhas, prorrogações e atrasos.");
    };
    const valid = (n) => Number.isSafeInteger(n) && n > 0 && n <= 100000000;
    const terms = (min) => {
      if (!valid(wage) || wage < min || wage > 30000 || ![18, 36, 54, 72].includes(duration))
        reject("Revise salário e duração do contrato.");
    };
    try {
      transaction(() => {
        if (!valid(id)) reject("Identificador inválido.");
        if (busy(me)) reject("Aguarde o encerramento da partida.");
        const record = db.prepare(
          "INSERT INTO transfers(player,origin,destination,amount,kind) VALUES(?,?,?,?,?)",
        );
        if (action === "upgrade") {
          if (club.facilities !== id || id >= 5) reject("Nível indisponível.");
          afford(me,500000*id);
          ledger(db, me, "upgrade:" + id, "Estrutura · nível " + (id + 1), -500000 * id);
          db.prepare("UPDATE clubs SET facilities=facilities+1 WHERE id=?").run(me);
          return;
        }
        if(action==="dismissBid"){
          db.prepare("DELETE FROM scouting_bids WHERE buyer=? AND pool=? AND target=?").run(me,String(req.body.pool),id);
          return;
        }
        if (action==="bidCatalog" || action==="bidGenerated") {
          const imported = action==="bidCatalog";
          const p = imported ? catalog[id - 1] : free().find((p) => p.id === id);
          if (imported && db.prepare("SELECT 1 FROM players WHERE catalog_id=?").get(id))
            reject("Este jogador já foi contratado.");
          if (!p) reject("Atleta indisponível.");
          terms(p.wage);
          if(!valid(price))reject("Valor da proposta inválido.");
          afford(me,price,wage);
          result=evaluateOffer(p,price);
          db.prepare("INSERT OR REPLACE INTO scouting_bids(buyer,pool,target,name,seller,price,ask,status,wage,duration) VALUES(?,?,?,?,?,?,?,?,?,?)").run(me,action,id,p.name,p.sourceClub,price,result.ask,result.status,wage,duration);
          if(result.status!=="accepted")return;
          db.prepare("DELETE FROM scouting_bids WHERE pool=? AND target=? AND buyer<>?").run(action,id,me);
          ledger(
            db,
            me,
            (imported ? "catalog:" : "free:") + id,
            "Compra · "+p.name+" · "+p.sourceClub,
            -price,
          );
          const row = db
            .prepare(
              `INSERT INTO players(club_id,name,position,age,overall,potential,pac,fin,pas,dri,def,phy,wage,contract)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            )
            .run(
              me,
              p.name,
              p.position,
              p.age,
              p.overall,
              p.potential,
              p.pac,
              p.fin,
              p.pas,
              p.dri,
              p.def,
              p.phy,
              wage,
              duration,
            );
          if (imported) {
            db.prepare("UPDATE players SET catalog_id=? WHERE id=?").run(id, row.lastInsertRowid);
            record.run(row.lastInsertRowid, null, me, price, "Compra · " + p.sourceClub);

            return;
          }
          record.run(row.lastInsertRowid, null, me, price,"Compra · "+p.sourceClub);
          db.prepare("DELETE FROM free_agents WHERE id=?").run(id);
          replenish();
          return;
        }
        if (["list", "withdraw", "renew", "offer"].includes(action)) {
          const p = db.prepare("SELECT * FROM players WHERE id=?").get(id);
          if (!p || p.loan_owner) reject("Jogador indisponível.");
          if (action === "offer") {
            recipient = p.club_id;
            if(me===p.club_id || !valid(price) || req.body.seller!==p.club_id)
              reject("Proposta inválida.");
            if(p.club_id<0 && loan)reject("Este clube só aceita compra definitiva.");
            terms(p.wage);
            afford(me,price,loan===true?p.wage:wage);
            if (
              db.prepare("SELECT 1 FROM offers WHERE buyer=? AND player=? AND status='pending'").get(me, id)
            )
              reject("Proposta já enviada.");
            db.prepare(
              "INSERT INTO offers(player,buyer,seller,price,wage,duration,loan,turn) VALUES(?,?,?,?,?,?,?,?)",
            ).run(id, me, p.club_id, p.club_id<0?resale(p):price, wage, duration, loan === true ? 1 : 0, p.club_id<0?me:p.club_id);
            if(p.club_id<0)result={status:"counter",ask:resale(p)};
            return;
          }
          if (me !== p.club_id) reject("O jogador não pertence ao seu clube.");
          if (action === "renew") {
            terms(p.wage);
            if (duration <= p.contract) reject("Selecione uma duração maior que a restante.");
            afford(me,2*wage,wage-p.wage);
            ledger(db, me, "renew:" + id + ":" + crypto.randomUUID(), "Renovação · " + p.name, -2 * wage);
            db.prepare("UPDATE players SET wage=?,contract=? WHERE id=?").run(wage, duration, id);
            return;
          }
          if (action === "list" && starter(id)) reject("Coloque o jogador na reserva antes de anunciar.");
          db.prepare("UPDATE players SET listed=? WHERE id=?").run(action === "list" ? 1 : 0, id);
          if(action==="list")scout(p);
          if (action === "withdraw")
            db.prepare("UPDATE offers SET status='closed' WHERE player=? AND status='pending'").run(id);
          return;
        }
        const o = db.prepare("SELECT * FROM offers WHERE id=? AND status='pending'").get(id);
        if (!o || ![o.buyer, o.seller].includes(me)) reject("Proposta indisponível.");
        recipient = me === o.buyer ? o.seller : o.buyer;
        if (action === "reject") {
          db.prepare("UPDATE offers SET status='closed' WHERE id=?").run(id);
          return;
        }
        if (me !== o.turn) reject("Aguarde resposta.");
        if (action === "counter" && valid(price)) {
          if(o.buyer<0||o.seller<0){
            const player=db.prepare("SELECT * FROM players WHERE id=? AND club_id=?").get(o.player,o.seller);
            if(!player)reject("Atleta indisponível.");
            const quote=o.buyer<0?Math.min(price,Math.round(profile(player).value*.91)):resale(player);
            db.prepare("UPDATE offers SET price=? WHERE id=?").run(quote,id);
            result={status:"counter",ask:quote};
            return;
          }
          db.prepare("UPDATE offers SET price=?,turn=? WHERE id=?").run(
            price,
            me === o.buyer ? o.seller : o.buyer,
            id,
          );
          return;
        }
        const p = db
          .prepare("SELECT * FROM players WHERE id=? AND club_id=?")
          .get(o.player, o.seller);
        if (
          action !== "accept" ||
          !p ||
          p.loan_owner ||

          busy(o.seller) ||
          busy(o.buyer) ||
          p.wage > o.wage
        )
          reject("Transferência indisponível.");
        const available = db
          .prepare(
            "SELECT count(*) n FROM players WHERE club_id=? AND loan_owner IS NULL AND (position='GK')=(?='GK')",
          )
          .get(o.seller, p.position).n;
        if (o.seller>0 && available <= (p.position === "GK" ? 1 : 10))
          reject("A saída deixaria o clube sem titulares suficientes.");
        afford(o.buyer,o.price,o.loan?p.wage:o.wage);
        if(o.seller>0)fillVacancy(db,p,reject);
        ledger(db, o.buyer, "deal:" + id, "Entrada · " + p.name, -o.price);
        ledger(db, o.seller, "deal:" + id, "Saída · " + p.name, o.price);
        db.prepare(
          "UPDATE players SET club_id=?,listed=0,wage=?,contract=?,loan_owner=?,loan_games=? WHERE id=?",
        ).run(
          o.buyer,
          o.loan ? p.wage : o.wage,
          o.loan ? p.contract : o.duration,
          o.loan ? o.seller : null,
          o.loan ? 6 : 0,
          p.id,
        );
        if(o.buyer<0)db.prepare("UPDATE players SET listed=1 WHERE id=?").run(p.id);
        record.run(p.id, o.seller, o.buyer, o.price, o.loan ? "Empréstimo" : "Compra");
        db.prepare(
          "UPDATE offers SET status=CASE WHEN id=? THEN 'accepted' ELSE 'closed' END WHERE player=? AND status='pending'",
        ).run(id, p.id);
      });
      if(result.status==="accepted"||["list","withdraw","accept"].includes(action))io.emit("market:changed");
      io.to("user:"+req.user.id).emit("market:updated");
      if (recipient) {
        const manager = db
          .prepare("SELECT user_id FROM careers JOIN clubs ON clubs.career_id=careers.id WHERE clubs.id=?")
          .get(recipient);
        if (manager) io.to("user:" + manager.user_id).emit("market:updated");
      }
      res.json({ ok: true,...result });
    } catch (error) {
      if (!error.status) console.error(error);
      res
        .status(error.status || 500)
        .json({ error: error.status ? error.message : "Não foi possível concluir a operação." });
    }
  });
}
