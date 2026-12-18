import { catalog } from "./catalog.js";
import { ledger } from "./finance-engine.js";
import { profile } from "./player-engine.js";

export const SPONSORS = [
  { id: "local", name: "Comércio Local", perMatch: 60000, winBonus: 0, minRep: 0, desc: "Contrato inicial sem exigência de reputação." },
  { id: "regional", name: "Rede Regional", perMatch: 95000, winBonus: 40000, minRep: 15, desc: "Bônus por vitória em casa ou fora." },
  { id: "nacional", name: "Banco Nacional", perMatch: 150000, winBonus: 80000, minRep: 35, desc: "Patrocínio máster para clubes consolidados." },
  { id: "global", name: "Global Sports", perMatch: 240000, winBonus: 150000, minRep: 65, desc: "Cota de elite para clubes de alta reputação." },
];

export const TRAINING_FOCUSES = [
  { id: "balanced", name: "Equilibrado", desc: "Mantém condição (+3%) e moral (+2%) estáveis entre partidas." },
  { id: "fitness", name: "Preparação Física", desc: "Recupera +6% de condição física após cada jogo." },
  { id: "technical", name: "Fundamentos Técnicos", desc: "Acelera a evolução de OVR dos atletas em campo." },
  { id: "tactical", name: "Treino Tático", desc: "Eleva a moral (+3%) e o entrosamento coletivo." },
  { id: "recovery", name: "Departamento Médico", desc: "Recupera +10% de condição e acelera a volta de lesionados." },
];

const FIRST_NAMES = ["Lucas", "Gabriel", "Matheus", "Rafael", "Pedro", "Bruno", "Caio", "Enzo", "Arthur", "Thiago", "Vitor", "Nicolas", "João", "Felipe", "Murilo", "Gustavo"];
const LAST_NAMES = ["Silva", "Santos", "Oliveira", "Souza", "Pereira", "Costa", "Rodrigues", "Almeida", "Nascimento", "Lima", "Araújo", "Fernandes", "Carvalho", "Gomes", "Ribeiro", "Martins"];
const NATIONALITIES = ["Brasil", "Brasil", "Brasil", "Argentina", "Uruguai", "Colômbia"];

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function generateProspect(position = null, minOvr = 54, maxOvr = 67, minPot = 74, maxPot = 90, ageMin = 16, ageMax = 19) {
  const pos = position || ["GK", "DEF", "MID", "FWD"][randInt(0, 3)];
  const overall = randInt(minOvr, maxOvr);
  const potential = Math.max(overall + 4, randInt(minPot, maxPot));
  const age = randInt(ageMin, ageMax);
  const name = `${FIRST_NAMES[randInt(0, FIRST_NAMES.length - 1)]} ${LAST_NAMES[randInt(0, LAST_NAMES.length - 1)]}`;
  const nationality = NATIONALITIES[randInt(0, NATIONALITIES.length - 1)];
  const stat = (bias = 0) => Math.min(95, Math.max(40, overall + bias + randInt(-6, 6)));
  const fin = pos === "FWD" ? stat(6) : pos === "MID" ? stat(0) : stat(-10);
  const def = pos === "DEF" || pos === "GK" ? stat(6) : pos === "MID" ? stat(0) : stat(-12);
  const pas = pos === "MID" ? stat(5) : stat(0);
  const dri = pos === "FWD" || pos === "MID" ? stat(4) : stat(-4);
  const pac = stat(3);
  const phy = stat(-2);
  const value = Math.round((overall / 65) ** 4.2 * (1 + (potential - overall) / 35) * 420000);
  const wage = Math.max(1200, Math.round(overall * 35));
  return { name, position: pos, age, overall, potential, pac, pas, dri, def, phy, fin, nationality, value, wage };
}

export function addNews(db, clubId, kind, title, body) {
  if (!clubId) return;
  db.prepare("INSERT INTO club_news (club_id, kind, title, body) VALUES (?, ?, ?, ?)").run(clubId, kind, title, body);
}

export function setupClubHub(db, ensureColumns) {
  ensureColumns("clubs", {
    training_focus: "TEXT NOT NULL DEFAULT 'balanced'",
    sponsor_id: "TEXT NOT NULL DEFAULT 'local'",
    match_speed: "TEXT NOT NULL DEFAULT 'complete'",
  });
  db.exec(`
    CREATE TABLE IF NOT EXISTS academy_players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      position TEXT NOT NULL,
      age INTEGER NOT NULL,
      overall INTEGER NOT NULL,
      potential INTEGER NOT NULL,
      pac INTEGER NOT NULL,
      pas INTEGER NOT NULL,
      dri INTEGER NOT NULL,
      def INTEGER NOT NULL,
      phy INTEGER NOT NULL,
      fin INTEGER NOT NULL,
      nationality TEXT NOT NULL DEFAULT 'Brasil',
      value INTEGER NOT NULL,
      wage INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS scout_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      position TEXT NOT NULL,
      min_overall INTEGER NOT NULL,
      cost INTEGER NOT NULL,
      results_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS club_news (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'info',
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

function ensureInitialAcademy(db, clubId) {
  const count = db.prepare("SELECT COUNT(*) AS total FROM academy_players WHERE club_id = ?").get(clubId).total;
  if (count > 0) return;
  const insert = db.prepare(`
    INSERT INTO academy_players (club_id, name, position, age, overall, potential, pac, pas, dri, def, phy, fin, nationality, value, wage)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const pos of ["DEF", "MID", "FWD"]) {
    const p = generateProspect(pos);
    insert.run(clubId, p.name, p.position, p.age, p.overall, p.potential, p.pac, p.pas, p.dri, p.def, p.phy, p.fin, p.nationality, p.value, p.wage);
  }
}

export function registerClubHubRoutes({ app, db, requestUser, getManagerClub, transaction }) {
  app.get("/api/club-hub", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Crie ou assuma um clube antes de acessar a gestão." });
    ensureInitialAcademy(db, club.id);
    const academy = db.prepare("SELECT * FROM academy_players WHERE club_id = ? ORDER BY potential DESC, overall DESC").all(club.id);
    const scoutReports = db
      .prepare("SELECT * FROM scout_reports WHERE club_id = ? ORDER BY id DESC LIMIT 8")
      .all(club.id)
      .map((r) => ({ ...r, results: JSON.parse(r.results_json || "[]") }));
    const news = db.prepare("SELECT * FROM club_news WHERE club_id = ? ORDER BY id DESC LIMIT 20").all(club.id);
    const injured = db.prepare("SELECT id, name, position, injury FROM players WHERE club_id = ? AND injury > 0").all(club.id);
    res.json({
      club,
      trainingFocus: club.training_focus || "balanced",
      trainingOptions: TRAINING_FOCUSES,
      sponsorId: club.sponsor_id || "local",
      sponsors: SPONSORS,
      matchSpeed: club.match_speed || "complete",
      academy,
      scoutReports,
      news,
      injured,
    });
  });

  app.post("/api/club-hub/training", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Clube não encontrado." });
    const { focus, intensive } = req.body || {};
    if (focus && !TRAINING_FOCUSES.some((t) => t.id === focus)) {
      return res.status(400).json({ error: "Foco de treino inválido." });
    }
    transaction(() => {
      if (focus) {
        db.prepare("UPDATE clubs SET training_focus = ? WHERE id = ?").run(focus, club.id);
        addNews(db, club.id, "training", "Plano de treino atualizado", `Novo foco semanal: ${TRAINING_FOCUSES.find((t) => t.id === focus).name}.`);
      }
      if (intensive) {
        const cost = 50000;
        ledger(db, club.id, "training:intensive:" + Date.now(), "Sessão intensiva de treino", -cost);
        const activeFocus = focus || club.training_focus || "balanced";
        if (activeFocus === "recovery") {
          db.prepare("UPDATE players SET fitness = min(100, fitness + 15), injury = max(0, injury - 1) WHERE club_id = ?").run(club.id);
        } else if (activeFocus === "fitness") {
          db.prepare("UPDATE players SET fitness = min(100, fitness + 12), morale = min(100, morale + 3) WHERE club_id = ?").run(club.id);
        } else if (activeFocus === "tactical") {
          db.prepare("UPDATE players SET morale = min(100, morale + 8) WHERE club_id = ?").run(club.id);
        } else {
          db.prepare("UPDATE players SET fitness = max(55, fitness - 4), morale = min(100, morale + 5), overall = CASE WHEN overall < potential AND (id + appearances) % 3 = 0 THEN overall + 1 ELSE overall END WHERE club_id = ?").run(club.id);
        }
        addNews(db, club.id, "training", "Sessão intensiva concluída", "O elenco completou um treino especial de preparação.");
      }
    });
    res.json({ ok: true });
  });

  app.post("/api/club-hub/sponsor", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Clube não encontrado." });
    const sponsor = SPONSORS.find((s) => s.id === req.body?.sponsorId);
    if (!sponsor) return res.status(400).json({ error: "Patrocinador inválido." });
    if (club.reputation < sponsor.minRep) {
      return res.status(409).json({ error: `Reputação mínima de ${sponsor.minRep} necessária para ${sponsor.name}.` });
    }
    db.prepare("UPDATE clubs SET sponsor_id = ? WHERE id = ?").run(sponsor.id, club.id);
    addNews(db, club.id, "finance", "Novo patrocínio assinado", `${sponsor.name} agora paga ₡${sponsor.perMatch.toLocaleString("pt-BR")} por partida.`);
    res.json({ ok: true, sponsor });
  });

  app.post("/api/club-hub/speed", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Clube não encontrado." });
    const speed = req.body?.speed;
    if (!["complete", "normal", "fast", "instant"].includes(speed)) {
      return res.status(400).json({ error: "Velocidade inválida." });
    }
    db.prepare("UPDATE clubs SET match_speed = ? WHERE id = ?").run(speed, club.id);
    res.json({ ok: true, speed });
  });

  app.post("/api/club-hub/academy/scout", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Clube não encontrado." });
    const current = db.prepare("SELECT COUNT(*) AS total FROM academy_players WHERE club_id = ?").get(club.id).total;
    if (current >= 10) return res.status(409).json({ error: "A base já está com 10 jovens. Promova ou venda alguém antes." });
    const cost = 150000;
    transaction(() => {
      ledger(db, club.id, "academy:scout:" + Date.now(), "Captação nas categorias de base", -cost);
      const insert = db.prepare(`
        INSERT INTO academy_players (club_id, name, position, age, overall, potential, pac, pas, dri, def, phy, fin, nationality, value, wage)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (let i = 0; i < 2; i++) {
        const p = generateProspect(null, 56, 69, 76, 92, 16, 18);
        insert.run(club.id, p.name, p.position, p.age, p.overall, p.potential, p.pac, p.pas, p.dri, p.def, p.phy, p.fin, p.nationality, p.value, p.wage);
      }
      addNews(db, club.id, "academy", "Novos talentos na base", "A captação revelou 2 novos jovens para a equipe Sub-20.");
    });
    res.json({ ok: true });
  });

  app.post("/api/club-hub/academy/:id/promote", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Clube não encontrado." });
    const prospect = db.prepare("SELECT * FROM academy_players WHERE id = ? AND club_id = ?").get(Number(req.params.id), club.id);
    if (!prospect) return res.status(404).json({ error: "Jovem não encontrado na base." });
    transaction(() => {
      db.prepare(`
        INSERT INTO players (club_id, name, position, age, overall, potential, pac, pas, dri, def, phy, fin, wage, contract, fitness, morale)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 36, 100, 82)
      `).run(club.id, prospect.name, prospect.position, prospect.age, prospect.overall, prospect.potential, prospect.pac, prospect.pas, prospect.dri, prospect.def, prospect.phy, prospect.fin, prospect.wage);
      db.prepare("DELETE FROM academy_players WHERE id = ?").run(prospect.id);
      addNews(db, club.id, "academy", "Promovido ao elenco principal", `${prospect.name} (${prospect.position}, OVR ${prospect.overall}) subiu da base para o time principal.`);
    });
    res.json({ ok: true });
  });

  app.post("/api/club-hub/academy/:id/sell", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Clube não encontrado." });
    const prospect = db.prepare("SELECT * FROM academy_players WHERE id = ? AND club_id = ?").get(Number(req.params.id), club.id);
    if (!prospect) return res.status(404).json({ error: "Jovem não encontrado na base." });
    transaction(() => {
      ledger(db, club.id, "academy:sell:" + prospect.id, "Venda da base · " + prospect.name, prospect.value);
      db.prepare("DELETE FROM academy_players WHERE id = ?").run(prospect.id);
      addNews(db, club.id, "transfer", "Joia da base negociada", `${prospect.name} foi vendido por ₡${prospect.value.toLocaleString("pt-BR")}.`);
    });
    res.json({ ok: true });
  });

  app.post("/api/club-hub/scout", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Clube não encontrado." });
    const position = ["GK", "DEF", "MID", "FWD"].includes(req.body?.position) ? req.body.position : "MID";
    const minOverall = Math.min(88, Math.max(55, Number(req.body?.minOverall) || 68));
    const maxAge = Math.min(36, Math.max(17, Number(req.body?.maxAge) || 28));
    const cost = minOverall >= 78 ? 250000 : minOverall >= 72 ? 160000 : 90000;

    let reportId;
    let results = [];
    transaction(() => {
      ledger(db, club.id, "scout:" + Date.now(), `Olheiro Geral (${position} · OVR ${minOverall}+)`, -cost);
      const fromCatalog = catalog
        .map((p, idx) => ({ ...p, catalogId: idx + 1 }))
        .filter((p) => p.position === position && p.overall >= minOverall && p.age <= maxAge)
        .sort(() => Math.random() - 0.5)
        .slice(0, 3)
        .map((p) => ({
          source: "catalog",
          catalogId: p.catalogId,
          name: p.name,
          position: p.position,
          specialty: p.specialty || p.position,
          age: p.age,
          overall: p.overall,
          potential: p.potential,
          nationality: p.nationality || "Brasil",
          sourceClub: p.sourceClub,
          price: p.price || p.value,
          wage: p.wage,
          pac: p.pac, pas: p.pas, dri: p.dri, def: p.def, phy: p.phy, fin: p.fin,
        }));
      results = [...fromCatalog];
      while (results.length < 3) {
        const g = generateProspect(position, minOverall, Math.min(90, minOverall + 7), minOverall + 4, 92, 18, maxAge);
        results.push({
          source: "scouted",
          ...g,
          price: g.value,
          sourceClub: "Observação Externa",
        });
      }
      const info = db
        .prepare("INSERT INTO scout_reports (club_id, position, min_overall, cost, results_json) VALUES (?, ?, ?, ?, ?)")
        .run(club.id, position, minOverall, cost, JSON.stringify(results));
      reportId = info.lastInsertRowid;
      addNews(db, club.id, "scout", `Relatório do Olheiro (${position})`, `Foram encontrados ${results.length} atletas com OVR ${minOverall}+ para a posição ${position}.`);
    });
    res.json({ ok: true, reportId, results, cost });
  });

  app.post("/api/club-hub/scout/:reportId/sign", requestUser, (req, res) => {
    const club = getManagerClub(req.user.id);
    if (!club) return res.status(409).json({ error: "Clube não encontrado." });
    const report = db.prepare("SELECT * FROM scout_reports WHERE id = ? AND club_id = ?").get(Number(req.params.reportId), club.id);
    if (!report) return res.status(404).json({ error: "Relatório do olheiro não encontrado." });
    const results = JSON.parse(report.results_json || "[]");
    const index = Number(req.body?.index);
    const target = results[index];
    if (!target || target.signed) return res.status(409).json({ error: "Atleta indisponível neste relatório." });

    transaction(() => {
      ledger(db, club.id, `scout:sign:${report.id}:${index}`, `Contratação via Olheiro · ${target.name}`, -target.price);
      const base = profile(target);
      db.prepare(`
        INSERT INTO players (club_id, catalog_id, name, position, age, overall, potential, pac, pas, dri, def, phy, fin, wage, contract, fitness, morale)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 36, 100, 80)
      `).run(
        club.id,
        target.catalogId || null,
        target.name,
        target.position,
        target.age,
        target.overall,
        target.potential,
        target.pac ?? base.overall,
        target.pas ?? base.overall,
        target.dri ?? base.overall,
        target.def ?? base.overall,
        target.phy ?? base.overall,
        target.fin ?? base.overall,
        target.wage,
      );
      target.signed = true;
      db.prepare("UPDATE scout_reports SET results_json = ? WHERE id = ?").run(JSON.stringify(results), report.id);
      addNews(db, club.id, "transfer", "Reforço indicado pelo Olheiro", `${target.name} (${target.position}, OVR ${target.overall}) assinou com o clube.`);
    });
    res.json({ ok: true });
  });
}
