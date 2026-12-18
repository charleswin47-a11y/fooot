import { manage } from "./ai-manager.js";
import { createMatch } from "./match-engine.js";
const games = new Map();
const SPEED_MS = { complete: 1450, normal: 700, fast: 250, instant: 0 };
const interval = (speed = "complete") => {
  const ms = process.env.FMO_INTERVAL_MS !== undefined ? Number(process.env.FMO_INTERVAL_MS) : (SPEED_MS[speed] ?? 1450);
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
};

export function start(db, fixture, personal, options) {
  const ids = ["home", "away"].map((side) => fixture[side + (personal ? "_global_club_id" : "_club_id")]);
  const key = (personal ? "personal:" : "general:") + fixture.id;
  for (const [i, side] of ["home", "away"].entries()) {
    const squad = ids[i]
      ? db.prepare("SELECT * FROM players WHERE club_id=?").all(ids[i])
      : db.prepare("SELECT * FROM personal_players WHERE personal_club_id=?").all(fixture[side + "_id"]);
    options[side + "Bench"] = squad.filter((p) => !options[side + "Players"].some((x) => x.id === p.id));
  }
  const game = createMatch(options);
  games.set(key, { ids, game });
  for (const t of game.teams) for (const p of [...t.players, ...t.bench]) p.previousInjury = p.injury;
  game.seasonId = fixture.season_id;
  game.key = key;
  game.ids = ids;
  const speedRow = ids.filter(Boolean).map((id) => db.prepare("SELECT match_speed FROM clubs WHERE id=?").get(id)?.match_speed).find(Boolean);
  game.speed = speedRow || "complete";
  game.db = db;
  const manager = db.prepare(
    "SELECT user_id FROM careers JOIN clubs ON clubs.career_id=careers.id WHERE clubs.id=?",
  );
  const users = ids.map((id) => (id ? manager.get(id)?.user_id : null));
  game.autonomous = (i) => !ids[i] || game.teams[i].delegated || !options.connected?.(users[i]);
  game.cursor = 0;
  return game;
}
export function close(key) {
  games.delete(key);
}
function computeRatings(game) {
  const goals = game.events.filter((e) => e.type === "goal");
  const cards = game.events.filter((e) => e.type === "card" || e.type === "red");
  const saves = game.events.filter((e) => e.type === "save");
  let mvp = null;
  const ratings = {};
  game.teams.forEach((t, idx) => {
    const opp = game.teams[1 - idx];
    const win = t.score > opp.score;
    const draw = t.score === opp.score;
    for (const p of [...t.players, ...(t.removed || [])]) {
      let r = 6.2 + (win ? 0.5 : draw ? 0.1 : -0.3) + ((p.overall - 70) * 0.02);
      const g = goals.filter((e) => e.scorer === p.id).length;
      const a = goals.filter((e) => e.assist === p.id).length;
      const s = saves.filter((e) => e.keeper === p.id).length;
      const c = cards.filter((e) => e.playerId === p.id).length;
      r += g * 1.1 + a * 0.65 + s * 0.35 - c * 0.45;
      if (p.position === "GK" && opp.score === 0) r += 0.6;
      const score = Number(Math.min(10, Math.max(4.5, r)).toFixed(1));
      ratings[p.id] = score;
      if (!mvp || score > mvp.rating) {
        mvp = { id: p.id, name: p.name, team: t.name, position: p.role || p.position, rating: score };
      }
    }
  });
  return { ratings, mvp };
}

export function snapshot(game) {
  const data = {};
  const { ratings, mvp } = computeRatings(game);
  data.mvp = mvp;
  for (const t of game.teams) {
    const info = (p) => ({
      id: p.id,
      name: p.name,
      position: p.role || p.position,
      overall: p.overall,
      captain: !!p.captain,
      rating: ratings[p.id],
    });
    data[t.side + "Bot"] = !!game.autonomous(game.teams.indexOf(t));
    data[t.side + "Rating"] = Math.round(t.players.reduce((sum, p) => sum + p.overall, 0) / t.players.length);
    data[t.side] = t.players.map(info);
    data[t.side + "Formation"] = t.formation;
    data[t.side + "Bench"] = t.bench.map(info);
  }
  return data;
}
export function decorate(match, clubId) {
  const entry = games.get(match.competition + ":" + match.id);
  if (!entry) return;
  const { game, ids } = entry;
  match.events = game.events;
  match.homeScore = game.homeScore;
  match.awayScore = game.awayScore;
  match.stats = game.stats;
  match.minute = game.minute;
  match.lineups = snapshot(game);
  const i = ids.indexOf(clubId);
  if (clubId && i >= 0) {
    const t = game.teams[i];
    match.control = {
      side: t.side,
      delegated: !!t.delegated,
      subs: t.subs,
      pressure: t.pressure,
      tactic: t.tactic,
      bench: t.bench.map(({ id, position, name }) => ({ id, position, name })),
    };
  }
}
export function control(key, clubId, body) {
  const entry = games.get(key);
  if (!entry || !clubId || !entry.ids.includes(clubId)) throw Error("Você não controla esta equipe.");
  entry.game.command(entry.ids.indexOf(clubId), body || {});
}
export async function* ticks(states) {
  for (let minute = 0; minute <= 90; minute++) {
    for (const state of states) {
      const game = state.result;
      game.step();
      if ([30, 55, 70, 80].includes(minute)) for (const i of [0, 1]) if (game.autonomous(i)) manage(game, i);
      while (game.cursor < game.events.length) yield { state, event: game.events[game.cursor++] };
    }
    let liveSpeed = states[0]?.result?.speed || "complete";
    if (process.env.FMO_INTERVAL_MS === undefined && minute % 10 === 0) {
      const firstGame = states[0]?.result;
      if (firstGame?.db && firstGame?.ids?.some(Boolean)) {
        const cid = firstGame.ids.find(Boolean);
        liveSpeed = firstGame.db.prepare("SELECT match_speed FROM clubs WHERE id=?").get(cid)?.match_speed || liveSpeed;
        firstGame.speed = liveSpeed;
      }
    }
    if (minute < 90 && (liveSpeed === "instant" && process.env.FMO_INTERVAL_MS === undefined ? false : minute % 2 === 0)) await interval(liveSpeed);
  }
}

export function busy(id) {
  return !!id && [...games.values()].some((g) => g.ids.includes(id));
}

export function current(fixture, competition) {
  const game = games.get(competition + ":" + fixture.id)?.game;
  if (game) {
    fixture.home_score = game.homeScore;
    fixture.away_score = game.awayScore;
    fixture.live_minute = game.minute;
  }
  return fixture;
}
export function persist(db, id, game, personal) {
  const table = personal ? "personal_match_events" : "match_events";
  const insert = db.prepare(
    "INSERT INTO " + table + " (fixture_id,minute,event_type,payload_json) VALUES(?,?,?,?)",
  );
  for (const e of game.events) insert.run(id, e.minute, e.type, JSON.stringify(e));
  const lineup = JSON.stringify(snapshot(game));
  if (personal)
    db.prepare("UPDATE personal_fixtures SET lineups_json=?, events_json=? WHERE id=?").run(
      lineup,
      JSON.stringify(game.events),
      id,
    );
  else db.prepare("UPDATE fixtures SET lineups_json=? WHERE id=?").run(lineup, id);
}
