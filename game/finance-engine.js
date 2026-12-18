import { SPONSORS, addNews } from "./club-hub.js";

export function ledger(db, clubId, ref, label, amount) {
  if (!Number.isSafeInteger(amount)) throw Error("Valor inválido.");
  const updated = db
    .prepare("UPDATE clubs SET balance=balance+? WHERE id=? AND balance+?>=0")
    .run(amount, clubId, amount);
  if (!updated.changes) throw Object.assign(Error("Saldo insuficiente."), { status: 409 });
  db.prepare(
    "INSERT INTO finances(club_id,ref,label,amount,balance) SELECT id,?,?,?,balance FROM clubs WHERE id=?",
  ).run(ref, label, amount, clubId);
}

export function settle(db, game, personal = false) {
  game.ids.forEach((id, i) => {
    if (!id) return;
    const team = game.teams[i],
      opponent = game.teams[1 - i];
    const win = team.score > opponent.score,
      draw = team.score === opponent.score;
    const key = game.key;
    const prize = win ? 500000 : draw ? 250000 : 100000;
    const clubRow = db.prepare("SELECT balance, career_id, sponsor_id, training_focus FROM clubs WHERE id=?").get(id);
    const sponsor = SPONSORS.find((s) => s.id === (clubRow?.sponsor_id || "local")) || SPONSORS[0];
    const sponsorPay = sponsor.perMatch + (win ? sponsor.winBonus : 0);
    ledger(db, id, key + ":prize", "Premiação · " + opponent.name, personal ? prize / 2 : prize);
    ledger(db, id, key + ":sponsor", "Patrocínio · " + sponsor.name, sponsorPay);
    if (!i)
      ledger(
        db,
        id,
        key + ":tickets",
        "Bilheteria",
        80000 + db.prepare("SELECT facilities FROM clubs WHERE id=?").get(id).facilities * 10000,
      );
    const renewals = db
      .prepare("SELECT count(*) n,coalesce(sum(wage),0) cost FROM players WHERE contract<=1 AND club_id=?")
      .get(id);
    const payroll = db.prepare("SELECT sum(wage) total FROM players WHERE club_id=?").get(id).total;
    const club = db.prepare("SELECT balance,career_id FROM clubs WHERE id=?").get(id);
    const due =
      payroll + 3 * renewals.cost + db.prepare("SELECT arrears FROM clubs WHERE id=?").get(id).arrears;
    const paid = Math.min(club.balance, due);
    ledger(db, id, key + ":pay", renewals.n ? "Folha e prorrogações automáticas" : "Folha salarial", -paid);
    db.prepare("UPDATE clubs SET arrears=? WHERE id=?").run(due - paid, id);
    db.prepare("UPDATE careers SET xp=xp+?,reputation=reputation+?,coins=coins+100 WHERE id=?").run(
      win ? 100 : draw ? 60 : 30,
      win ? 10 : draw ? 5 : 1,
      club.career_id,
    );
    const focus = clubRow?.training_focus || "balanced";
    const extraFit = focus === "recovery" ? 10 : focus === "fitness" ? 6 : focus === "balanced" ? 3 : 0;
    const extraHeal = focus === "recovery" ? 2 : 1;
    const extraMorale = focus === "tactical" ? 3 : focus === "balanced" ? 2 : 0;
    db.prepare(
      "UPDATE players SET injury=max(0,injury-?),fitness=min(100,fitness+10+?), morale=min(100,morale+?), contract=CASE WHEN contract<=1 THEN 18 ELSE contract-1 END WHERE club_id=?",
    ).run(extraHeal, extraFit, extraMorale, id);
    const update = db.prepare(
      "UPDATE players SET fitness=max(45,fitness-?), morale=max(25,min(100,morale+?)), appearances=appearances+1, goals=goals+?, assists=assists+?,overall=min(potential,overall+?) WHERE id=? AND club_id=?",
    );
    const tally = db.prepare(`INSERT INTO player_stats(competition,season,club,player,games,goals,assists)
      VALUES (?,?,?,?,1,?,?) ON CONFLICT(competition,season,club,player)
      DO UPDATE SET games=games+1,goals=goals+excluded.goals,assists=assists+excluded.assists`);
    const goals = game.events.filter((e) => e.team === team.side && e.type === "goal");
    const growStep = focus === "technical" ? 5 : 8;
    for (const p of [...team.players, ...(team.removed || [])]) {
      if (p.injury && !p.previousInjury) db.prepare("UPDATE players SET injury=2 WHERE id=?").run(p.id);
      const ageStep = (p.age ?? 24) <= 21 ? Math.max(3, growStep - 2) : (p.age ?? 24) >= 31 ? growStep + 4 : growStep;
      tally.run(
        personal ? "personal" : "online",
        game.seasonId,
        id,
        p.id,
        goals.filter((e) => e.scorer === p.id).length,
        goals.filter((e) => e.assist === p.id).length,
      );
      update.run(
        Math.ceil(((p.left ?? 90) - (p.entered ?? 0)) * 0.14),
        win ? 4 : draw ? 0 : -3,
        goals.filter((e) => e.scorer === p.id).length,
        goals.filter((e) => e.assist === p.id).length,
        (p.appearances + 1) % ageStep === 0 ? 1 : 0,
        p.id,
        id,
      );
    }
    const outcomeWord = win ? "Vitória" : draw ? "Empate" : "Derrota";
    addNews(
      db,
      id,
      "match",
      `${outcomeWord} contra ${opponent.name}`,
      `Placar final: ${team.name} ${team.score} × ${opponent.score} ${opponent.name}.`,
    );
    db.prepare("UPDATE players SET loan_games=loan_games-1 WHERE club_id=? AND loan_owner IS NOT NULL").run(
      id,
    );
    for (const p of db
      .prepare("SELECT * FROM players WHERE club_id=? AND loan_games<=0 AND loan_owner IS NOT NULL")
      .all(id)) {
      const slot = db.prepare("SELECT slot FROM lineups WHERE player_id=?").get(p.id);
      if (slot) {
        const backup = db
          .prepare(
            "SELECT id FROM players WHERE club_id=? AND loan_owner IS NULL AND id NOT IN (SELECT player_id FROM lineups) AND (position='GK')=(?='GK') ORDER BY position=? DESC, overall DESC LIMIT 1",
          )
          .get(id, p.position, p.position);
        if (!backup) continue;
        db.prepare("UPDATE lineups SET player_id=? WHERE player_id=?").run(backup.id, p.id);
      }
      db.prepare("UPDATE players SET club_id=loan_owner,loan_owner=NULL,loan_games=0 WHERE id=?").run(p.id);
      db.prepare(
        "INSERT INTO transfers(player,origin,destination,amount,kind) VALUES(?,?,?,0,'Retorno')",
      ).run(p.id, id, p.loan_owner);
    }
  });
}
