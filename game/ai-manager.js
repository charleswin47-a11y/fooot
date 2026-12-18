import { effective } from "./duels.js";
import { formations } from "./player-engine.js";

export function bestXI(db, id) {
  const squad = db
    .prepare("SELECT * FROM personal_players WHERE personal_club_id=? ORDER BY overall DESC,id")
    .all(id);
  const preference = db.prepare("SELECT tactic FROM ai_managers WHERE personal_club_id=?").get(id).tactic;
  const preferred = {
    attacking: "3-4-3",
    possession: "3-5-2",
    balanced: "4-4-2",
    defensive: "5-3-2",
    counter: "4-3-3",
  }[preference];
  const choices = Object.entries(formations)
    .map(([formation, slots]) => {
      const remaining = [...squad];
      const players = [];
      for (const position of slots) {
        const i = remaining.findIndex((p) => p.position === position);
        if (i < 0) return null;
        const [p] = remaining.splice(i, 1);
        players.push({ ...p, formation, role: position });
      }
      const rating = players.reduce((sum, p) => sum + p.overall, 0) + (formation === preferred ? 5 : 0);
      return { players, rating };
    })
    .filter(Boolean);
  if (!choices.length) throw Error("Elenco da IA incompleto.");
  return choices.sort((a, b) => b.rating - a.rating)[0].players;
}

export function offseason(db, leagueId) {
  const clubs = db
    .prepare("SELECT id,name FROM personal_clubs WHERE league_id=? AND is_user=0 ORDER BY overall")
    .all(leagueId);
  const grow = db.prepare(`UPDATE personal_players SET age=age+1,
    overall=CASE WHEN age>=33 THEN max(45,overall-1) WHEN age<26 THEN min(potential,overall+2) ELSE min(potential,overall+1) END
    WHERE personal_club_id=?`);
  const squad = db.prepare(
    "SELECT * FROM personal_players WHERE personal_club_id=? ORDER BY overall DESC,id",
  );
  const move = db.prepare("UPDATE personal_players SET personal_club_id=? WHERE id=?");
  const deals = [];
  for (const c of clubs) grow.run(c.id);
  // The senior side seeks potential. The smaller side seeks an immediate improvement.
  for (let i = 0; i < Math.floor(clubs.length / 2); i++) {
    const a = clubs[i],
      b = clubs[clubs.length - 1 - i];
    const youth = squad
      .all(a.id)
      .filter((p) => p.age < 26)
      .sort((x, y) => y.potential - x.potential);
    const seniors = squad.all(b.id).reverse();
    for (const prospect of youth) {
      const veteran = seniors.find(
        (p) =>
          p.position === prospect.position &&
          p.age > prospect.age &&
          p.overall > prospect.overall &&
          p.potential < prospect.potential,
      );
      if (!veteran) continue;
      move.run(a.id, veteran.id);
      move.run(b.id, prospect.id);
      deals.push({ from: a.name, to: b.name, prospect: prospect.name, veteran: veteran.name });
      break;
    }
  }
  for (const club of clubs) {
    const xi = bestXI(db, club.id);
    const rating = Math.round(xi.reduce((n, p) => n + p.overall, 0) / 11);
    const back = xi.filter((p) => p.position === "DEF");
    const attack = xi.filter((p) => p.position === "FWD");
    const mean = (players, attribute) => players.reduce((n, p) => n + p[attribute], 0) / players.length;
    const gap = mean(attack, "fin") - mean(back, "def");
    const tactic =
      gap > 4 ? "attacking" : gap < -4 ? "counter" : mean(xi, "pas") > rating + 8 ? "possession" : "balanced";
    db.prepare("UPDATE personal_clubs SET overall=? WHERE id=?").run(rating, club.id);
    db.prepare("UPDATE ai_managers SET tactic=? WHERE personal_club_id=?").run(tactic, club.id);
  }
  return deals;
}

export function manage(game, i) {
  const t = game.teams[i],
    rival = game.teams[1 - i],
    minute = game.minute;
  const rating = (team) =>
    team.players.reduce((n, p) => n + effective(p, minute, team.pressure), 0) / team.players.length;
  const gap = rating(t) - rating(rival),
    score = t.score - rival.score;
  const plan =
    score < 0
      ? "attacking"
      : score > 0
        ? "defensive"
        : gap < -4
          ? "counter"
          : gap > 4
            ? "possession"
            : t.tactic;
  const pressure = score < 0 ? 2 : score > 0 ? 0 : 1;
  const body = {};
  if (plan !== t.tactic) body.tactic = plan;
  if (pressure !== t.pressure) body.pressure = pressure;
  if (minute >= 55 && t.subs < 5) {
    const swaps = t.players
      .filter((p) => !p.entered || p.injury)
      .flatMap((p) =>
        t.bench
          .filter((b) => p.position === b.position && !b.injury && (p.position !== "GK" || p.injury))
          .map((b) => ({
            out: p.id,
            incoming: b.id,
            gain:
              effective({ ...b, entered: minute }, minute) -
              effective(p, minute, t.pressure) +
              (score < 0 && p.position === "FWD" ? 3 : score > 0 && p.position === "DEF" ? 3 : 0),
          })),
      );
    const best = swaps.sort((a, b) => b.gain - a.gain)[0];
    if (best?.gain > 0) {
      body.out = best.out;
      body.incoming = best.incoming;
    }
  }
  if (Object.keys(body).length) game.command(i, body);
}
