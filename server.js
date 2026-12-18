import { bestXI, offseason } from "./game/ai-manager.js";
import { finishOnline, statsRoutes, scorers } from "./game/season-engine.js";
import { schedule, deny, startRoute } from "./game/fixture-engine.js";
import { market } from "./game/transfer-engine.js";
import { settle } from "./game/finance-engine.js";
import { setupClubHub, registerClubHubRoutes } from "./game/club-hub.js";
import * as live from "./game/live.js";
import { formations as formationSlots, profile } from "./game/player-engine.js";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import express from "express";
import { createServer } from "node:http";
import { Server as SocketServer } from "socket.io";
import { createRoster, availableTactics } from "./game/match-engine.js";

// Reserve the port before any SQLite migration or recovery of live matches.
const app = express();
const httpServer = createServer(app);
const PORT = Number(process.env.PORT || 3000);
await new Promise((resolve, reject) => {
  const failed = (error) => {
    if (error.code !== "EADDRINUSE") return reject(error);
    console.error(`Porta ${PORT} ocupada. Encerre o servidor anterior com Ctrl+C antes de iniciar o FMO. Banco preservado.`);
    process.exit(1);
  };
  httpServer.once("error", failed);
  httpServer.listen(PORT, process.env.FMO_BIND, () => {
    httpServer.off("error", failed);
    resolve();
  });
});
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = path.join(__dirname, "data");
mkdirSync(dataDirectory, { recursive: true });
const databasePath = process.env.FMO_DB_PATH || path.join(dataDirectory, "game.sqlite");
mkdirSync(path.dirname(databasePath), { recursive: true });
const database = new DatabaseSync(databasePath);
database.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys = ON");
const activeMatches = new Set();

database.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS careers (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK(type = 'trainer'),
    character_name TEXT NOT NULL,
    nationality TEXT NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0,
    reputation INTEGER NOT NULL DEFAULT 0,
    coins INTEGER NOT NULL DEFAULT 10000000,
    UNIQUE(user_id, type)
  );
  CREATE TABLE IF NOT EXISTS club_catalog (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    country TEXT NOT NULL,
    rating INTEGER NOT NULL,
    balance INTEGER NOT NULL,
    city TEXT NOT NULL DEFAULT 'Brasil',
    stadium TEXT NOT NULL DEFAULT 'Estádio Municipal',
    primary_color TEXT NOT NULL DEFAULT '#c7fa54',
    secondary_color TEXT NOT NULL DEFAULT '#17351f',
    emblem TEXT NOT NULL DEFAULT '⚽',
    reputation INTEGER NOT NULL DEFAULT 10,
    facilities INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS clubs (
    id INTEGER PRIMARY KEY,
    career_id INTEGER NOT NULL UNIQUE REFERENCES careers(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    balance INTEGER NOT NULL DEFAULT 10000000,
    catalog_id INTEGER REFERENCES club_catalog(id),
    city TEXT NOT NULL DEFAULT 'Brasil',
    stadium TEXT NOT NULL DEFAULT 'Estádio Municipal',
    primary_color TEXT NOT NULL DEFAULT '#c7fa54',
    secondary_color TEXT NOT NULL DEFAULT '#17351f',
    emblem TEXT NOT NULL DEFAULT '⚽',
    formation TEXT NOT NULL DEFAULT '4-4-2',
    reputation INTEGER NOT NULL DEFAULT 10,
    facilities INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY,
    club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position TEXT NOT NULL,
    age INTEGER NOT NULL,
    overall INTEGER NOT NULL,
    potential INTEGER NOT NULL,
    pac INTEGER NOT NULL,
    fin INTEGER NOT NULL,
    pas INTEGER NOT NULL,
    dri INTEGER NOT NULL,
    def INTEGER NOT NULL,
    phy INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS matches (
    id INTEGER PRIMARY KEY,
    club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
    fixture_id INTEGER,
    opponent TEXT NOT NULL,
    tactic TEXT NOT NULL,
    home_score INTEGER NOT NULL,
    away_score INTEGER NOT NULL,
    events_json TEXT NOT NULL,
    stats_json TEXT NOT NULL,
    played_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (fixture_id, club_id)
  );
  CREATE TABLE IF NOT EXISTS leagues (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    invite_code TEXT NOT NULL UNIQUE,
    owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'private',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS league_members (
    league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    club_id INTEGER REFERENCES clubs(id) ON DELETE SET NULL,
    joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (league_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS seasons (
    id INTEGER PRIMARY KEY,
    league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
    year INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('upcoming', 'active', 'finished')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (league_id, year)
  );
  CREATE TABLE IF NOT EXISTS fixtures (
    id INTEGER PRIMARY KEY,
    league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
    season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
    round_number INTEGER NOT NULL,
    home_club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
    away_club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'live', 'finished')),
    live_minute INTEGER NOT NULL DEFAULT 0,
    lineups_json TEXT NOT NULL DEFAULT '{}',
    home_score INTEGER,
    away_score INTEGER,
    scheduled_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK(home_club_id != away_club_id),
    UNIQUE (season_id, round_number, home_club_id, away_club_id)
  );
  CREATE TABLE IF NOT EXISTS match_events (
    id INTEGER PRIMARY KEY,
    fixture_id INTEGER NOT NULL REFERENCES fixtures(id) ON DELETE CASCADE,
    minute INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS standings (
    season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
    club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
    played INTEGER NOT NULL DEFAULT 0,
    won INTEGER NOT NULL DEFAULT 0,
    drawn INTEGER NOT NULL DEFAULT 0,
    lost INTEGER NOT NULL DEFAULT 0,
    goals_for INTEGER NOT NULL DEFAULT 0,
    goals_against INTEGER NOT NULL DEFAULT 0,
    goal_difference INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (season_id, club_id)
  );
  CREATE TABLE IF NOT EXISTS lineups (
    club_id INTEGER NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
    slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 11),
    player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    PRIMARY KEY (club_id, slot),
    UNIQUE (club_id, player_id)
  );
  CREATE TABLE IF NOT EXISTS personal_leagues (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'Liga Pessoal',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS personal_seasons (
    id INTEGER PRIMARY KEY,
    league_id INTEGER NOT NULL REFERENCES personal_leagues(id) ON DELETE CASCADE,
    season_number INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'finished')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (league_id, season_number)
  );
  CREATE TABLE IF NOT EXISTS personal_clubs (
    id INTEGER PRIMARY KEY,
    league_id INTEGER NOT NULL REFERENCES personal_leagues(id) ON DELETE CASCADE,
    global_club_id INTEGER REFERENCES clubs(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    emblem TEXT NOT NULL,
    primary_color TEXT NOT NULL,
    secondary_color TEXT NOT NULL,
    division INTEGER NOT NULL CHECK(division IN (1, 2)),
    is_user INTEGER NOT NULL DEFAULT 0 CHECK(is_user IN (0, 1)),
    overall INTEGER NOT NULL,
    UNIQUE (league_id, name),
    UNIQUE (league_id, global_club_id)
  );
  CREATE TABLE IF NOT EXISTS ai_managers (
    id INTEGER PRIMARY KEY,
    personal_club_id INTEGER NOT NULL UNIQUE REFERENCES personal_clubs(id) ON DELETE CASCADE,
    manager_name TEXT NOT NULL,
    tactic TEXT NOT NULL CHECK(tactic IN ('balanced', 'attacking', 'defensive', 'possession', 'counter')),
    reputation INTEGER NOT NULL DEFAULT 50
  );
  CREATE TABLE IF NOT EXISTS personal_players (
    id INTEGER PRIMARY KEY,
    personal_club_id INTEGER NOT NULL REFERENCES personal_clubs(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position TEXT NOT NULL,
    age INTEGER NOT NULL,
    overall INTEGER NOT NULL,
    potential INTEGER NOT NULL,
    pac INTEGER NOT NULL,
    fin INTEGER NOT NULL,
    pas INTEGER NOT NULL,
    dri INTEGER NOT NULL,
    def INTEGER NOT NULL,
    phy INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_personal_leagues_user_club
    ON personal_clubs(league_id) WHERE is_user = 1;
  CREATE TABLE IF NOT EXISTS personal_fixtures (
    id INTEGER PRIMARY KEY,
    season_id INTEGER NOT NULL REFERENCES personal_seasons(id) ON DELETE CASCADE,
    round_number INTEGER NOT NULL,
    home_club_id INTEGER NOT NULL REFERENCES personal_clubs(id) ON DELETE CASCADE,
    away_club_id INTEGER NOT NULL REFERENCES personal_clubs(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'live', 'finished')),
    live_minute INTEGER NOT NULL DEFAULT 0,
    lineups_json TEXT NOT NULL DEFAULT '{}',
    home_score INTEGER,
    away_score INTEGER,
    events_json TEXT NOT NULL DEFAULT '[]',
    stats_json TEXT NOT NULL DEFAULT '{}',
    scheduled_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    CHECK(home_club_id != away_club_id),
    UNIQUE (season_id, round_number, home_club_id, away_club_id)
  );
  CREATE TABLE IF NOT EXISTS personal_standings (
    season_id INTEGER NOT NULL REFERENCES personal_seasons(id) ON DELETE CASCADE,
    club_id INTEGER NOT NULL REFERENCES personal_clubs(id) ON DELETE CASCADE,
    played INTEGER NOT NULL DEFAULT 0,
    won INTEGER NOT NULL DEFAULT 0,
    drawn INTEGER NOT NULL DEFAULT 0,
    lost INTEGER NOT NULL DEFAULT 0,
    goals_for INTEGER NOT NULL DEFAULT 0,
    goals_against INTEGER NOT NULL DEFAULT 0,
    goal_difference INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (season_id, club_id)
  );
  CREATE TABLE IF NOT EXISTS personal_match_events (
    id INTEGER PRIMARY KEY,
    fixture_id INTEGER NOT NULL REFERENCES personal_fixtures(id) ON DELETE CASCADE,
    minute INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS league_messages (
    id INTEGER PRIMARY KEY,
    league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const clubColumns = database
  .prepare("PRAGMA table_info(clubs)")
  .all()
  .map((column) => column.name);
if (!clubColumns.includes("catalog_id")) {
  database.exec("ALTER TABLE clubs ADD COLUMN catalog_id INTEGER REFERENCES club_catalog(id)");
}
function ensureColumns(table, definitions) {
  const columns = database
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((column) => column.name);
  for (const [name, definition] of Object.entries(definitions)) {
    if (!columns.includes(name)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
}
const clubProfileColumns = {
  city: "TEXT NOT NULL DEFAULT 'Brasil'",
  stadium: "TEXT NOT NULL DEFAULT 'Estádio Municipal'",
  primary_color: "TEXT NOT NULL DEFAULT '#c7fa54'",
  secondary_color: "TEXT NOT NULL DEFAULT '#17351f'",
  reputation: "INTEGER NOT NULL DEFAULT 10",
  facilities: "INTEGER NOT NULL DEFAULT 1",
  emblem: "TEXT NOT NULL DEFAULT '⚽'",
};
ensureColumns("clubs", clubProfileColumns);
ensureColumns("club_catalog", clubProfileColumns);
ensureColumns("leagues", { kind: "TEXT NOT NULL DEFAULT 'private'" });
ensureColumns("league_members", { club_id: "INTEGER REFERENCES clubs(id) ON DELETE SET NULL" });
ensureColumns("clubs", { formation: "TEXT NOT NULL DEFAULT '4-4-2'" });
ensureColumns("fixtures", { live_minute: "INTEGER NOT NULL DEFAULT 0" });
ensureColumns("fixtures", { lineups_json: "TEXT NOT NULL DEFAULT '{}'" });
ensureColumns("personal_fixtures", { lineups_json: "TEXT NOT NULL DEFAULT '{}'" });
ensureColumns("personal_seasons", { archive: "TEXT", ended_at: "TEXT" });
ensureColumns("personal_clubs", { city: "TEXT", country: "TEXT NOT NULL DEFAULT 'Brasil'" });
ensureColumns("players", { injury: "INTEGER NOT NULL DEFAULT 0" });
ensureColumns("clubs", { duties: "TEXT NOT NULL DEFAULT '{}'" });
ensureColumns("clubs", { strategy: "TEXT NOT NULL DEFAULT 'balanced'" });
ensureColumns("seasons", { archive: "TEXT", ended_at: "TEXT" });
ensureColumns("matches", { fixture_id: "INTEGER" });
setupClubHub(database, ensureColumns);
database.exec(
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_matches_fixture_club ON matches(fixture_id, club_id) WHERE fixture_id IS NOT NULL",
);
database.exec(`
  DELETE FROM match_events WHERE fixture_id IN (SELECT id FROM fixtures WHERE status = 'live');
  UPDATE fixtures SET status = 'scheduled', live_minute = 0, home_score = NULL, away_score = NULL, started_at = NULL
    WHERE status = 'live';
  DELETE FROM personal_match_events WHERE fixture_id IN (SELECT id FROM personal_fixtures WHERE status = 'live');
  UPDATE personal_fixtures SET status = 'scheduled', live_minute = 0, home_score = NULL, away_score = NULL,
    events_json = '[]', stats_json = '{}', started_at = NULL WHERE status = 'live';
`);
database.exec(
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_clubs_catalog_id ON clubs(catalog_id) WHERE catalog_id IS NOT NULL",
);
database.exec(
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_league_members_club ON league_members(league_id, club_id) WHERE club_id IS NOT NULL",
);
const seedCatalog = database.prepare(`
  INSERT INTO club_catalog (name, country, rating, balance, city, stadium, primary_color, secondary_color, emblem, reputation, facilities)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(name) DO UPDATE SET country = excluded.country, rating = excluded.rating, balance = excluded.balance,
    city = excluded.city, stadium = excluded.stadium, primary_color = excluded.primary_color,
    secondary_color = excluded.secondary_color, emblem = excluded.emblem,
    reputation = excluded.reputation, facilities = excluded.facilities
`);
[
  [
    "Estrela do Norte",
    "Brasil",
    69,
    10000000,
    "Manaus",
    "Estádio da Floresta",
    "#71d7a1",
    "#173b31",
    "🦅",
    28,
    2,
  ],
  [
    "União Central",
    "Brasil",
    74,
    14000000,
    "Belo Horizonte",
    "Arena Central",
    "#f0ca55",
    "#432d1b",
    "🛡️",
    36,
    3,
  ],
  [
    "Atlético da Serra",
    "Brasil",
    78,
    18000000,
    "Caxias do Sul",
    "Estádio da Serra",
    "#e66d5e",
    "#292b48",
    "🐺",
    45,
    3,
  ],
  ["Porto Azul FC", "Brasil", 82, 24000000, "Santos", "Arena Porto Azul", "#6db9ed", "#172d56", "🦈", 56, 4],
  ["Real do Vale", "Brasil", 86, 32000000, "Curitiba", "Estádio Real", "#dfc15a", "#344b36", "⭐", 68, 5],
].forEach((club) => seedCatalog.run(...club));

const io = new SocketServer(httpServer);
const secureCookie = process.env.NODE_ENV === "production" ? "; Secure" : "";
const scrypt = promisify(crypto.scrypt);

app.disable("x-powered-by");
const attempts = new Map();
setInterval(() => {
  for (const [ip, b] of attempts) if (Date.now() > b.until) attempts.delete(ip);
}, 60000).unref();
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'",
  );
  if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
  if (!["GET", "HEAD"].includes(req.method) && req.get("sec-fetch-site") === "cross-site")
    return res.status(403).json({ error: "Origem inválida." });
  if (req.method === "POST" && ["/api/auth/login", "/api/auth/register"].includes(req.path)) {
    const ip = req.ip;
    if (!attempts.has(ip) || Date.now() > attempts.get(ip).until)
      attempts.set(ip, { until: Date.now() + 60000, count: 0 });
    if (++attempts.get(ip).count > 30)
      return res.status(429).json({ error: "Muitas tentativas. Aguarde um minuto." });
  }
  next();
});
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function parseCookies(header = "") {
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => {
        const [key, ...value] = part.trim().split("=");
        return [key, value.join("=")];
      })
      .filter(([key]) => key),
  );
}

function getUserFromToken(token) {
  if (!token) return null;
  return (
    database
      .prepare(
        `
    SELECT users.id, users.username, users.email
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `,
      )
      .get(hashToken(token), Date.now()) || null
  );
}

function requestUser(req, res, next) {
  const user = getUserFromToken(parseCookies(req.headers.cookie).fmo_session);
  if (!user) return res.status(401).json({ error: "Faça login para continuar." });
  req.user = user;
  next();
}

function errorResponse(res, error) {
  if (error.errcode === 2067 || error.code === "SQLITE_CONSTRAINT_UNIQUE") {
    return res.status(409).json({ error: "Esse nome, e-mail ou clube já está em uso." });
  }
  console.error(error);
  return res.status(500).json({ error: "Ocorreu um erro interno. Tente novamente." });
}

let writing = false;
function transaction(work) {
  if (writing) return work();
  database.exec("BEGIN IMMEDIATE");
  writing = true;
  try {
    const result = work();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  } finally {
    writing = false;
  }
}

function getOrCreateSeason(leagueId) {
  const active = database
    .prepare("SELECT * FROM seasons WHERE league_id = ? AND status = 'active' ORDER BY year DESC LIMIT 1")
    .get(leagueId);
  if (active) return active;
  const year = new Date().getFullYear();
  database
    .prepare("INSERT OR IGNORE INTO seasons (league_id, year, status) VALUES (?, ?, 'active')")
    .run(leagueId, year);
  return database.prepare("SELECT * FROM seasons WHERE league_id = ? AND year = ?").get(leagueId, year);
}

function refreshStandings(seasonId, persist = true) {
  const season = database.prepare("SELECT league_id FROM seasons WHERE id = ?").get(seasonId);
  if (!season) return [];
  const clubs = database
    .prepare(
      `
    SELECT clubs.id, clubs.name, clubs.emblem, clubs.primary_color, clubs.secondary_color
    FROM league_members JOIN clubs ON clubs.id = league_members.club_id
    WHERE league_members.league_id = ? ORDER BY clubs.name
  `,
    )
    .all(season.league_id);
  const table = new Map(
    clubs.map((club) => [
      club.id,
      {
        clubId: club.id,
        clubName: club.name,
        emblem: club.emblem,
        primaryColor: club.primary_color,
        secondaryColor: club.secondary_color,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        goalDifference: 0,
        points: 0,
      },
    ]),
  );
  const finishedFixtures = database
    .prepare(
      `
    SELECT home_club_id, away_club_id, home_score, away_score
    FROM fixtures WHERE season_id = ? AND status = 'finished'
  `,
    )
    .all(seasonId);
  for (const fixture of finishedFixtures) {
    const home = table.get(fixture.home_club_id);
    const away = table.get(fixture.away_club_id);
    if (!home || !away) continue;
    home.played += 1;
    away.played += 1;
    home.goalsFor += fixture.home_score;
    home.goalsAgainst += fixture.away_score;
    away.goalsFor += fixture.away_score;
    away.goalsAgainst += fixture.home_score;
    if (fixture.home_score > fixture.away_score) {
      home.won += 1;
      away.lost += 1;
      home.points += 3;
    } else if (fixture.home_score < fixture.away_score) {
      away.won += 1;
      home.lost += 1;
      away.points += 3;
    } else {
      home.drawn += 1;
      away.drawn += 1;
      home.points += 1;
      away.points += 1;
    }
  }

  const ordered = [...table.values()]
    .map((row) => ({
      ...row,
      goalDifference: row.goalsFor - row.goalsAgainst,
    }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.goalDifference - a.goalDifference ||
        b.goalsFor - a.goalsFor ||
        a.clubName.localeCompare(b.clubName, "pt-BR"),
    );
  const save = database.prepare(`
    INSERT INTO standings (season_id, club_id, played, won, drawn, lost, goals_for, goals_against, goal_difference, points, position, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(season_id, club_id) DO UPDATE SET
      played = excluded.played, won = excluded.won, drawn = excluded.drawn, lost = excluded.lost,
      goals_for = excluded.goals_for, goals_against = excluded.goals_against,
      goal_difference = excluded.goal_difference, points = excluded.points,
      position = excluded.position, updated_at = CURRENT_TIMESTAMP
  `);
  if (persist)
    ordered.forEach((row, index) =>
      save.run(
        seasonId,
        row.clubId,
        row.played,
        row.won,
        row.drawn,
        row.lost,
        row.goalsFor,
        row.goalsAgainst,
        row.goalDifference,
        row.points,
        index + 1,
      ),
    );
  return ordered.map((row, index) => ({ ...row, position: index + 1 }));
}

function scheduleDoubleRoundRobin(leagueId, seasonId, clubIds, roundOffset = 0) {
  if (clubIds.length < 2) return;
  const insertFixture = database.prepare(`
    INSERT OR IGNORE INTO fixtures (league_id, season_id, round_number, home_club_id, away_club_id, scheduled_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const schedule = (round, homeClubId, awayClubId) => {
    const scheduledAt = new Date(Date.now() + (round + roundOffset) * 24 * 60 * 60 * 1000).toISOString();
    insertFixture.run(leagueId, seasonId, round + roundOffset, homeClubId, awayClubId, scheduledAt);
  };
  const rotation = [...clubIds];
  if (rotation.length % 2 !== 0) rotation.push(null);
  const rounds = rotation.length - 1;
  for (let round = 0; round < rounds; round += 1) {
    for (let pair = 0; pair < rotation.length / 2; pair += 1) {
      let home = rotation[pair];
      let away = rotation[rotation.length - 1 - pair];
      if (home === null || away === null) continue;
      if ((round + pair) % 2 !== 0) [home, away] = [away, home];
      schedule(round + 1, home, away);
      schedule(round + rounds + 1, away, home);
    }
    rotation.splice(1, 0, rotation.pop());
  }
}

function scheduleNewClubFixtures(leagueId, seasonId, clubId, opponents, roundOffset) {
  const insertFixture = database.prepare(`
    INSERT OR IGNORE INTO fixtures (league_id, season_id, round_number, home_club_id, away_club_id, scheduled_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  opponents.forEach((opponentId, index) => {
    const firstRound = roundOffset + index * 2 + 1;
    for (const [round, homeClubId, awayClubId] of [
      [firstRound, clubId, opponentId],
      [firstRound + 1, opponentId, clubId],
    ]) {
      const scheduledAt = new Date(Date.now() + round * 24 * 60 * 60 * 1000).toISOString();
      insertFixture.run(leagueId, seasonId, round, homeClubId, awayClubId, scheduledAt);
    }
  });
}

function defaultLineup(clubId) {
  const players = database
    .prepare("SELECT id, position FROM players WHERE club_id = ? ORDER BY overall DESC, id")
    .all(clubId);
  const selected = new Set();
  return formationSlots["4-4-2"].map((position, index) => {
    const player = players.find(
      (candidate) => candidate.position === position && !selected.has(candidate.id),
    );
    if (!player) throw new Error(`Elenco do clube ${clubId} não tem jogadores suficientes para a escalação.`);
    selected.add(player.id);
    return { slot: index + 1, playerId: player.id };
  });
}

function ensureDefaultLineup(clubId) {
  const current = database
    .prepare("SELECT COUNT(*) AS count FROM lineups WHERE club_id = ?")
    .get(clubId).count;
  if (current === 11) return;
  database.prepare("DELETE FROM lineups WHERE club_id = ?").run(clubId);
  const save = database.prepare("INSERT INTO lineups (club_id, slot, player_id) VALUES (?, ?, ?)");
  defaultLineup(clubId).forEach(({ slot, playerId }) => save.run(clubId, slot, playerId));
}

function activePlayersForClub(clubId) {
  const { formation, duties } = database.prepare("SELECT formation,duties FROM clubs WHERE id=?").get(clubId);
  const assignments = JSON.parse(duties);
  const roles = formationSlots[formation];
  ensureDefaultLineup(clubId);
  return database
    .prepare(
      `
    SELECT players.* FROM lineups JOIN players ON players.id = lineups.player_id
    WHERE lineups.club_id = ? ORDER BY lineups.slot
  `,
    )
    .all(clubId)
    .map((p, i) => ({
      ...p,
      role: roles[i],
      formation,
      ...Object.fromEntries(Object.entries(assignments).map(([k, id]) => [k, p.id === id])),
    }));
}

const personalClubCatalog = [
  {
    name: "Atlético Imperial",
    emblem: "🔴",
    primary: "#e75b57",
    secondary: "#391d28",
    division: 1,
    overall: 76,
  },
  {
    name: "União Nacional",
    emblem: "🔵",
    primary: "#5898e5",
    secondary: "#172d56",
    division: 1,
    overall: 74,
  },
  { name: "Real Capital", emblem: "⚫", primary: "#9da5a2", secondary: "#202622", division: 1, overall: 73 },
  {
    name: "Phoenix Athletic",
    emblem: "🟡",
    primary: "#f0ca55",
    secondary: "#432d1b",
    division: 1,
    overall: 72,
  },
  { name: "Águias FC", emblem: "🦅", primary: "#71d7a1", secondary: "#173b31", division: 1, overall: 71 },
  { name: "Lobo Azul", emblem: "🐺", primary: "#7a9bd1", secondary: "#202b45", division: 1, overall: 70 },
  { name: "Dragon FC", emblem: "🐉", primary: "#db665d", secondary: "#3d2124", division: 1, overall: 69 },
  {
    name: "Estrela Dourada",
    emblem: "⭐",
    primary: "#dfc15a",
    secondary: "#344b36",
    division: 1,
    overall: 68,
  },
  { name: "Nova Geração", emblem: "🟢", primary: "#65bc78", secondary: "#173b31", division: 2, overall: 65 },
  { name: "Cidade Azul", emblem: "🔷", primary: "#6db9ed", secondary: "#172d56", division: 2, overall: 64 },
  { name: "União Real", emblem: "🔴", primary: "#d9666b", secondary: "#45232c", division: 2, overall: 63 },
  { name: "Porto do Sol", emblem: "🌞", primary: "#e8b84c", secondary: "#533719", division: 2, overall: 62 },
  { name: "Vale Verde", emblem: "🌿", primary: "#78b46d", secondary: "#233b25", division: 2, overall: 61 },
  { name: "Leões do Sul", emblem: "🦁", primary: "#cfaa59", secondary: "#41352a", division: 2, overall: 60 },
  {
    name: "Estrela do Bairro",
    emblem: "✨",
    primary: "#8e86ce",
    secondary: "#292849",
    division: 2,
    overall: 59,
  },
  {
    name: "Ferroviária do Vale",
    emblem: "🚂",
    primary: "#962743",
    secondary: "#ffffff",
    division: 1,
    overall: 72,
  },
  {
    name: "Cruzeiro da Serra",
    emblem: "🏔️",
    primary: "#3473a1",
    secondary: "#182132",
    division: 1,
    overall: 71,
  },
  {
    name: "União Portuária",
    emblem: "⚓",
    primary: "#109784",
    secondary: "#162935",
    division: 2,
    overall: 63,
  },
  {
    name: "Grêmio do Cerrado",
    emblem: "🌵",
    primary: "#ef9732",
    secondary: "#142e11",
    division: 2,
    overall: 62,
  },
];
const aiManagerNames = [
  "Marcos Tavares",
  "Helena Prado",
  "Rui Monteiro",
  "Sofia Nunes",
  "André Farias",
  "Bianca Lopes",
  "Diego Martins",
  "Lívia Rocha",
  "Paulo Teixeira",
  "Camila Freitas",
  "Igor Barros",
  "Nina Cardoso",
  "Caio Mendes",
  "Laura Campos",
  "Otávio Reis",
  "Marta Abreu",
  "Hugo Rios",
  "Luan Torres",
  "Célia Dias",
];
const aiTactics = ["attacking", "possession", "balanced", "defensive", "counter"];
personalClubCatalog.forEach((club, index) => {
  club.manager = aiManagerNames[index];
  club.tactic = aiTactics[index % aiTactics.length];
});

function ensureAIBotAssets(leagueId, division = null, expand = false, reserved = "") {
  const insertClub = database.prepare(`
    INSERT INTO personal_clubs
      (league_id, name, emblem, primary_color, secondary_color, division, is_user, overall)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `);
  const insertManager = database.prepare(`
    INSERT INTO ai_managers (personal_club_id, manager_name, tactic, reputation) VALUES (?, ?, ?, ?)
  `);
  const insertPlayer = database.prepare(`
    INSERT INTO personal_players
      (personal_club_id, name, position, age, overall, potential, pac, fin, pas, dri, def, phy)
    VALUES (@personalClubId, @name, @position, @age, @overall, @potential, @pac, @fin, @pas, @dri, @def, @phy)
  `);
  for (const [index, catalogClub] of personalClubCatalog.entries()) {
    if (division !== null && catalogClub.division !== division) continue;
    const taken = database
      .prepare("SELECT id FROM personal_clubs WHERE league_id=? AND name=? AND is_user=1")
      .get(leagueId, catalogClub.name);
    const botName =
      taken || reserved === catalogClub.name ? catalogClub.name + " Atlético" : catalogClub.name;
    let club = database
      .prepare("SELECT id,division FROM personal_clubs WHERE league_id=? AND name=? AND is_user=0")
      .get(leagueId, botName);
    if (!club && index >= 15 && !division && !expand) continue;
    if (!club) {
      const created = insertClub.run(
        leagueId,
        botName,
        catalogClub.emblem,
        catalogClub.primary,
        catalogClub.secondary,
        catalogClub.division,
        catalogClub.overall,
      );
      club = { id: Number(created.lastInsertRowid), division: catalogClub.division };
    }
    const city = [
      "Petrópolis",
      "Campinas",
      "Brasília",
      "Niterói",
      "Teresina",
      "São Luís",
      "Vitória",
      "Goiânia",
      "Belém",
      "Santos",
      "Curitiba",
      "Recife",
      "Maceió",
      "Manaus",
      "Florianópolis",
      "Joinville",
      "Lages",
      "Paranaguá",
      "Cuiabá",
    ][index];
    database.prepare("UPDATE personal_clubs SET city=? WHERE id=? AND city IS NULL").run(city, club.id);
    if (!database.prepare("SELECT 1 FROM ai_managers WHERE personal_club_id = ?").get(club.id)) {
      insertManager.run(club.id, catalogClub.manager, catalogClub.tactic, catalogClub.overall);
    }
    if (
      database
        .prepare("SELECT COUNT(*) AS count FROM personal_players WHERE personal_club_id = ?")
        .get(club.id).count === 0
    ) {
      for (const player of createRoster(club.id, catalogClub.overall)) {
        const { clubId: _clubId, ...attributes } = player;
        insertPlayer.run({ personalClubId: club.id, ...attributes });
      }
    }
  }
}

function createPersonalSeason(leagueId, seasonNumber) {
  const result = database
    .prepare("INSERT INTO personal_seasons (league_id, season_number) VALUES (?, ?)")
    .run(leagueId, seasonNumber);
  const seasonId = Number(result.lastInsertRowid);
  const clubs = database
    .prepare("SELECT id, division FROM personal_clubs WHERE league_id = ? ORDER BY id")
    .all(leagueId);
  const addStanding = database.prepare("INSERT INTO personal_standings (season_id, club_id) VALUES (?, ?)");
  for (const club of clubs) addStanding.run(seasonId, club.id);
  const insertFixture = database.prepare(`
    INSERT INTO personal_fixtures (season_id, round_number, home_club_id, away_club_id, scheduled_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const division of [1, 2]) {
    const rotation = clubs.filter((club) => club.division === division).map((club) => club.id);
    const rounds = rotation.length - 1;
    for (let round = 0; round < rounds; round += 1) {
      for (let pair = 0; pair < rotation.length / 2; pair += 1) {
        let home = rotation[pair];
        let away = rotation[rotation.length - 1 - pair];
        if ((round + pair) % 2 !== 0) [home, away] = [away, home];
        const scheduledAt = new Date(Date.now() + (round + 1.5) * 24 * 60 * 60 * 1000).toISOString();
        insertFixture.run(seasonId, round + 1, home, away, scheduledAt);
        insertFixture.run(
          seasonId,
          round + rounds + 1,
          away,
          home,
          new Date(Date.parse(scheduledAt) + rounds * 86400000).toISOString(),
        );
      }
      rotation.splice(1, 0, rotation.pop());
    }
  }
  return database.prepare("SELECT * FROM personal_seasons WHERE id = ?").get(seasonId);
}

function ensurePersonalLeague(userId, globalClubId) {
  let league = database.prepare("SELECT * FROM personal_leagues WHERE user_id = ?").get(userId);
  if (league) {
    transaction(() => ensureAIBotAssets(league.id));
    return league;
  }
  const globalClub = database.prepare("SELECT * FROM clubs WHERE id = ?").get(globalClubId);
  if (!globalClub) return null;
  const roster = database.prepare("SELECT overall FROM players WHERE club_id = ?").all(globalClubId);
  const clubOverall = Math.round(
    roster.reduce((sum, player) => sum + player.overall, 0) / Math.max(1, roster.length),
  );
  const create = () =>
    transaction(() => {
      const created = database.prepare("INSERT INTO personal_leagues (user_id) VALUES (?)").run(userId);
      const leagueId = Number(created.lastInsertRowid);
      ensureAIBotAssets(leagueId, 1, false, globalClub.name);
      database
        .prepare(
          `
      INSERT INTO personal_clubs
        (league_id, global_club_id, name, emblem, primary_color, secondary_color, division, is_user, overall)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
        )
        .run(
          leagueId,
          globalClubId,
          globalClub.name,
          globalClub.emblem,
          globalClub.primary_color,
          globalClub.secondary_color,
          2,
          1,
          clubOverall,
        );
      ensureAIBotAssets(leagueId, 2);
      const season = createPersonalSeason(leagueId, 1);
      return { leagueId, seasonId: season.id };
    });
  const created = create();
  league = database.prepare("SELECT * FROM personal_leagues WHERE id = ?").get(created.leagueId);
  refreshPersonalStandings(created.seasonId);
  return league;
}

function refreshPersonalStandings(seasonId, persist = true) {
  const season = database
    .prepare(
      "SELECT personal_seasons.*, personal_leagues.id AS league_id FROM personal_seasons JOIN personal_leagues ON personal_leagues.id = personal_seasons.league_id WHERE personal_seasons.id = ?",
    )
    .get(seasonId);
  if (!season) return [];
  const clubs = database
    .prepare(
      `
    SELECT personal_clubs.id, personal_clubs.name, personal_clubs.emblem, personal_clubs.division,
      personal_clubs.is_user, personal_clubs.overall, personal_clubs.city,personal_clubs.country, ai_managers.manager_name
    FROM personal_clubs LEFT JOIN ai_managers ON ai_managers.personal_club_id = personal_clubs.id
    WHERE personal_clubs.league_id = ?
  `,
    )
    .all(season.league_id);
  const table = new Map(
    clubs.map((club) => [
      club.id,
      {
        clubId: club.id,
        clubName: club.name,
        emblem: club.emblem,
        division: club.division,
        isUser: Boolean(club.is_user),
        managerName: club.manager_name,
        city: club.city,
        country: club.country,
        overall: club.overall,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        goalDifference: 0,
        points: 0,
      },
    ]),
  );
  const fixtures = database
    .prepare(
      "SELECT home_club_id, away_club_id, home_score, away_score FROM personal_fixtures WHERE season_id = ? AND status = 'finished'",
    )
    .all(seasonId);
  for (const fixture of fixtures) {
    const home = table.get(fixture.home_club_id);
    const away = table.get(fixture.away_club_id);
    if (!home || !away) continue;
    home.played += 1;
    away.played += 1;
    home.goalsFor += fixture.home_score;
    home.goalsAgainst += fixture.away_score;
    away.goalsFor += fixture.away_score;
    away.goalsAgainst += fixture.home_score;
    if (fixture.home_score > fixture.away_score) {
      home.won += 1;
      away.lost += 1;
      home.points += 3;
    } else if (fixture.home_score < fixture.away_score) {
      away.won += 1;
      home.lost += 1;
      away.points += 3;
    } else {
      home.drawn += 1;
      away.drawn += 1;
      home.points += 1;
      away.points += 1;
    }
  }
  const save = database.prepare(`
    UPDATE personal_standings SET played = ?, won = ?, drawn = ?, lost = ?, goals_for = ?,
      goals_against = ?, goal_difference = ?, points = ?, position = ?
    WHERE season_id = ? AND club_id = ?
  `);
  const ordered = [];
  for (const division of [1, 2]) {
    const rows = [...table.values()]
      .filter((row) => row.division === division)
      .map((row) => ({ ...row, goalDifference: row.goalsFor - row.goalsAgainst }))
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.goalDifference - a.goalDifference ||
          b.goalsFor - a.goalsFor ||
          a.clubName.localeCompare(b.clubName, "pt-BR"),
      );
    rows.forEach((row, index) => {
      const position = index + 1;
      if (persist)
        save.run(
          row.played,
          row.won,
          row.drawn,
          row.lost,
          row.goalsFor,
          row.goalsAgainst,
          row.goalDifference,
          row.points,
          position,
          seasonId,
          row.clubId,
        );
      ordered.push({ ...row, position });
    });
  }
  return ordered;
}

const promotionCount = Math.max(1, Math.min(5, Math.trunc(Number(process.env.FMO_PROMOTION_COUNT)) || 2));
function finishPersonalSeason(seasonId) {
  const season = database
    .prepare("SELECT * FROM personal_seasons WHERE id = ? AND status = 'active'")
    .get(seasonId);
  if (
    !season ||
    database
      .prepare("SELECT 1 FROM personal_fixtures WHERE season_id = ? AND status != 'finished' LIMIT 1")
      .get(seasonId)
  )
    return null;
  const standings = refreshPersonalStandings(seasonId);
  const firstDivision = standings.filter((row) => row.division === 1);
  const secondDivision = standings.filter((row) => row.division === 2);
  const places = promotionCount;
  const promoted = secondDivision.filter((row) => row.position <= places).map((row) => row.clubId);
  const relegated = firstDivision
    .filter((row) => row.position > firstDivision.length - places)
    .map((row) => row.clubId);
  return transaction(() => {
    database
      .prepare("UPDATE personal_seasons SET status = 'finished' WHERE id = ? AND status = 'active'")
      .run(seasonId);
    const changeDivision = database.prepare("UPDATE personal_clubs SET division = ? WHERE id = ?");
    promoted.forEach((clubId) => changeDivision.run(1, clubId));
    relegated.forEach((clubId) => changeDivision.run(2, clubId));
    const deals = offseason(database, season.league_id);
    ensureAIBotAssets(season.league_id, null, true);
    database
      .prepare("UPDATE personal_seasons SET archive = ?, ended_at = CURRENT_TIMESTAMP WHERE id = ?")
      .run(
        JSON.stringify({
          standings,
          deals,
          promoted,
          relegated,
          champion: firstDivision[0],
          scorers: scorers(database, seasonId, true),
        }),
        seasonId,
      );
    const nextSeason = createPersonalSeason(season.league_id, season.season_number + 1);
    return {
      season: nextSeason,
      promoted,
      relegated,
      standings: refreshPersonalStandings(nextSeason.id),
    };
  });
}

function getPersonalCompetition(userId) {
  const league = database.prepare("SELECT * FROM personal_leagues WHERE user_id = ?").get(userId);
  if (!league) return null;
  const season = database
    .prepare(
      "SELECT * FROM personal_seasons WHERE league_id = ? AND status = 'active' ORDER BY season_number DESC LIMIT 1",
    )
    .get(league.id);
  if (!season) return null;
  const standings = refreshPersonalStandings(season.id, false);
  const fixtures = database
    .prepare(
      `
    SELECT f.*, home.name AS home_name, home.emblem AS home_emblem, home.division AS home_division,
      away.name AS away_name, away.emblem AS away_emblem, away.division AS away_division
    FROM personal_fixtures f
    JOIN personal_clubs home ON home.id = f.home_club_id
    JOIN personal_clubs away ON away.id = f.away_club_id
    WHERE f.season_id = ? ORDER BY f.round_number, f.id
  `,
    )
    .all(season.id);
  fixtures.forEach((f) => live.current(f, "personal"));
  const userClub = database
    .prepare("SELECT id, division FROM personal_clubs WHERE league_id = ? AND is_user = 1")
    .get(league.id);
  return {
    league: { id: league.id, name: league.name },
    season,
    promotionCount,
    standings,
    fixtures,
    club: userClub || null,
  };
}

function getManagerClub(userId) {
  return (
    database
      .prepare(
        `
    SELECT clubs.* FROM careers JOIN clubs ON clubs.career_id = careers.id
    WHERE careers.user_id = ? AND careers.type = 'trainer'
  `,
      )
      .get(userId) || null
  );
}

function getTeamData(userId) {
  const club = getManagerClub(userId);
  if (!club) return null;
  ensureDefaultLineup(club.id);
  const roster = database
    .prepare("SELECT * FROM players WHERE club_id = ? ORDER BY overall DESC, name")
    .all(club.id)
    .map(profile);
  const history = database.prepare(
    "SELECT a.name previous,b.name current,t.kind FROM transfers t LEFT JOIN clubs a ON a.id=t.origin JOIN clubs b ON b.id=t.destination WHERE t.player=? ORDER BY t.id",
  );
  const records =
    database.prepare(`SELECT p.*,coalesce(s.year,ps.season_number) edition,coalesce(l.name,'Liga Pessoal') competitionName, c.name team
    FROM player_stats p JOIN clubs c ON c.id=p.club LEFT JOIN seasons s ON p.competition='online' AND p.season=s.id
    LEFT JOIN leagues l ON l.id=s.league_id LEFT JOIN personal_seasons ps ON p.competition='personal' AND p.season=ps.id
    WHERE p.player=? AND (p.competition='online' OR p.club=?) ORDER BY edition DESC`);
  for (const p of roster) {
    p.history = history.all(p.id);
    p.records = records.all(p.id, club.id);
  }
  const selected = database
    .prepare("SELECT slot, player_id FROM lineups WHERE club_id = ? ORDER BY slot")
    .all(club.id);
  const selectedIds = new Set(selected.map((row) => row.player_id));
  const selectedBySlot = new Map(selected.map((row) => [row.slot, row.player_id]));
  const slots = formationSlots[club.formation] || formationSlots["4-4-2"];
  return {
    club,
    duties: JSON.parse(club.duties),
    formations: formationSlots,
    formation: club.formation,
    lineup: slots.map((position, index) => ({
      slot: index + 1,
      position,
      player: roster.find((player) => player.id === selectedBySlot.get(index + 1)) || null,
    })),
    bench: roster.filter((player) => !selectedIds.has(player.id)),
  };
}

function enrollClubInLeague(leagueId, userId, clubId) {
  const current = database
    .prepare("SELECT club_id FROM league_members WHERE league_id = ? AND user_id = ?")
    .get(leagueId, userId);
  const isNewClub = !current || current.club_id !== clubId;
  database
    .prepare(
      `
    INSERT INTO league_members (league_id, user_id, club_id) VALUES (?, ?, ?)
    ON CONFLICT(league_id, user_id) DO UPDATE SET club_id = excluded.club_id
  `,
    )
    .run(leagueId, userId, clubId);
  const season = getOrCreateSeason(leagueId);
  database
    .prepare("INSERT OR IGNORE INTO standings (season_id, club_id) VALUES (?, ?)")
    .run(season.id, clubId);
  if (isNewClub) {
    const existingClubs = database
      .prepare(
        `
      SELECT club_id FROM league_members
      WHERE league_id = ? AND club_id IS NOT NULL AND club_id != ?
      ORDER BY club_id
    `,
      )
      .all(leagueId, clubId)
      .map((row) => row.club_id);
    const fixtureCount = database
      .prepare("SELECT COUNT(*) AS count FROM fixtures WHERE season_id = ?")
      .get(season.id).count;
    if (fixtureCount === 0) {
      scheduleDoubleRoundRobin(leagueId, season.id, [...existingClubs, clubId]);
    } else if (existingClubs.length) {
      const maxRound = database
        .prepare("SELECT COALESCE(MAX(round_number), 0) AS round FROM fixtures WHERE season_id = ?")
        .get(season.id).round;
      scheduleNewClubFixtures(leagueId, season.id, clubId, existingClubs, maxRound);
    }
  }
  return { season, standings: refreshStandings(season.id) };
}

function ensureGeneralLeague() {
  let league = database.prepare("SELECT * FROM leagues WHERE kind = 'general' ORDER BY id LIMIT 1").get();
  if (!league) {
    const owner = database.prepare("SELECT id FROM users ORDER BY id LIMIT 1").get();
    if (!owner) return null;
    database
      .prepare(
        `
      INSERT OR IGNORE INTO leagues (name, invite_code, owner_user_id, kind)
      VALUES ('Liga Geral', 'FMO-GERAL-2026', ?, 'general')
    `,
      )
      .run(owner.id);
    league = database.prepare("SELECT * FROM leagues WHERE invite_code = 'FMO-GERAL-2026'").get();
  }
  return league || null;
}

function initializeGeneralLeague() {
  const league = ensureGeneralLeague();
  if (!league) return;
  getOrCreateSeason(league.id);
  const managers = database
    .prepare(
      `
    SELECT users.id AS user_id, clubs.id AS club_id
    FROM users
    LEFT JOIN careers ON careers.user_id = users.id AND careers.type = 'trainer'
    LEFT JOIN clubs ON clubs.career_id = careers.id
    ORDER BY users.id
  `,
    )
    .all();
  for (const manager of managers) {
    if (manager.club_id) {
      enrollClubInLeague(league.id, manager.user_id, manager.club_id);
    } else {
      database
        .prepare("INSERT OR IGNORE INTO league_members (league_id, user_id) VALUES (?, ?)")
        .run(league.id, manager.user_id);
    }
  }
  const privateLeagues = database.prepare("SELECT id FROM leagues WHERE kind = 'private'").all();
  for (const privateLeague of privateLeagues) {
    getOrCreateSeason(privateLeague.id);
    const members = database
      .prepare(
        `
      SELECT league_members.user_id, clubs.id AS club_id
      FROM league_members
      LEFT JOIN careers ON careers.user_id = league_members.user_id AND careers.type = 'trainer'
      LEFT JOIN clubs ON clubs.career_id = careers.id
      WHERE league_members.league_id = ?
    `,
      )
      .all(privateLeague.id);
    for (const member of members) {
      if (member.club_id) enrollClubInLeague(privateLeague.id, member.user_id, member.club_id);
    }
  }
}

function addClubToGeneralLeague(userId, clubId) {
  const league = ensureGeneralLeague();
  if (!league) return null;
  return enrollClubInLeague(league.id, userId, clubId);
}

function getGeneralCompetition(userId) {
  const league = ensureGeneralLeague();
  if (!league) return null;
  const season = getOrCreateSeason(league.id);
  const standings = refreshStandings(season.id, false);
  const userClub = database
    .prepare(
      `
    SELECT clubs.id FROM careers JOIN clubs ON clubs.career_id = careers.id
    WHERE careers.user_id = ? AND careers.type = 'trainer'
  `,
    )
    .get(userId);
  const fixtures = database
    .prepare(
      `
    SELECT fixtures.id, fixtures.round_number, fixtures.status, fixtures.home_score, fixtures.away_score,
      fixtures.scheduled_at, home.name AS home_name, away.name AS away_name,
      fixtures.home_club_id, fixtures.away_club_id
    FROM fixtures
    JOIN clubs AS home ON home.id = fixtures.home_club_id
    JOIN clubs AS away ON away.id = fixtures.away_club_id
    WHERE fixtures.season_id = ? AND (? IS NULL OR fixtures.home_club_id = ? OR fixtures.away_club_id = ?)
    ORDER BY fixtures.round_number, fixtures.id
  `,
    )
    .all(season.id, userClub?.id ?? null, userClub?.id ?? null, userClub?.id ?? null);
  fixtures.forEach((f) => live.current(f, "general"));
  return {
    league: { id: league.id, name: league.name, kind: league.kind },
    season: { id: season.id, year: season.year, status: season.status },
    standings,
    fixtures,
    clubId: userClub?.id ?? null,
  };
}

async function passwordHash(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64);
  return `${salt}:${derived.toString("hex")}`;
}

async function passwordMatches(password, storedHash) {
  const [salt, expected] = storedHash.split(":");
  const actual = await scrypt(password, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(expected, "hex"), actual);
}

function issueSession(userId, res) {
  const token = crypto.randomBytes(32).toString("hex");
  database
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .run(hashToken(token), userId, Date.now() + 30 * 24 * 60 * 60 * 1000);
  res.setHeader(
    "Set-Cookie",
    `fmo_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secureCookie}`,
  );
}

function getDashboard(userId) {
  const user = database.prepare("SELECT id, username, email FROM users WHERE id = ?").get(userId);
  const careers = database
    .prepare("SELECT * FROM careers WHERE user_id = ? AND type = 'trainer'")
    .all(userId);
  const trainer = careers.find((career) => career.type === "trainer");
  let club = null;
  let roster = [];
  let recentMatches = [];
  let news = [];
  if (trainer) {
    club = database.prepare("SELECT * FROM clubs WHERE career_id = ?").get(trainer.id) || null;
    if (club) {
      roster = database
        .prepare("SELECT * FROM players WHERE club_id = ? ORDER BY position, overall DESC")
        .all(club.id)
        .map(profile);
      recentMatches = database
        .prepare(
          "SELECT id, opponent, tactic, home_score, away_score, played_at FROM matches WHERE club_id = ? ORDER BY id DESC LIMIT 5",
        )
        .all(club.id);
      news = database
        .prepare("SELECT id, kind, title, body, created_at FROM club_news WHERE club_id = ? ORDER BY id DESC LIMIT 6")
        .all(club.id);
    }
  }
  const leagues = database
    .prepare(
      `
    SELECT leagues.id, leagues.name, leagues.invite_code, leagues.kind,
      (SELECT COUNT(*) FROM league_members AS all_members WHERE all_members.league_id = leagues.id) AS members
    FROM league_members JOIN leagues ON leagues.id = league_members.league_id
    WHERE league_members.user_id = ? ORDER BY leagues.id DESC
  `,
    )
    .all(userId);
  const generalCompetition = getGeneralCompetition(userId);
  const personalCompetition = getPersonalCompetition(userId);
  return { user, careers, club, roster, recentMatches, news, leagues, generalCompetition, personalCompetition };
}

app.post("/api/auth/register", async (req, res) => {
  try {
    const { username, email, password } = req.body || {};
    if (typeof username !== "string" || !/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      return res
        .status(400)
        .json({ error: "Use um nome de usuário de 3 a 20 caracteres (letras, números ou _)." });
    }
    if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: "Informe um e-mail válido." });
    }
    if (typeof password !== "string" || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: "A senha deve ter entre 8 e 128 caracteres." });
    }
    const result = database
      .prepare("INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)")
      .run(username, email.toLowerCase(), await passwordHash(password));
    const userId = Number(result.lastInsertRowid);
    const generalLeague = ensureGeneralLeague();
    if (generalLeague) {
      getOrCreateSeason(generalLeague.id);
      database
        .prepare("INSERT OR IGNORE INTO league_members (league_id, user_id) VALUES (?, ?)")
        .run(generalLeague.id, userId);
    }
    issueSession(userId, res);
    return res.status(201).json({ user: { id: userId, username, email: email.toLowerCase() } });
  } catch (error) {
    return errorResponse(res, error);
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "Informe e-mail e senha." });
    }
    const user = database.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase());
    if (!user || user.id<0 || !(await passwordMatches(password, user.password_hash))) {
      return res.status(401).json({ error: "E-mail ou senha incorretos." });
    }
    issueSession(user.id, res);
    return res.json({ user: { id: user.id, username: user.username, email: user.email } });
  } catch (error) {
    return errorResponse(res, error);
  }
});

app.post("/api/auth/logout", (req, res) => {
  const token = parseCookies(req.headers.cookie).fmo_session;
  if (token) {
    database.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
    io.in("session:" + hashToken(token)).disconnectSockets(true);
  }
  res.setHeader("Set-Cookie", `fmo_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookie}`);
  res.json({ ok: true });
});

app.get("/api/auth/me", (req, res) => {
  const user = getUserFromToken(parseCookies(req.headers.cookie).fmo_session);
  res.json({ user });
});

app.get("/api/dashboard", requestUser, (req, res) => {
  res.json(getDashboard(req.user.id));
});

app.get("/api/team", requestUser, (req, res) => {
  const team = getTeamData(req.user.id);
  if (!team) return res.status(409).json({ error: "Crie ou assuma um clube antes de organizar o elenco." });
  res.json(team);
});

app.put("/api/team/lineup", requestUser, (req, res) => {
  const club = getManagerClub(req.user.id);
  if (!club) return res.status(409).json({ error: "Crie ou assuma um clube antes de salvar a escalação." });
  const { formation, slots } = req.body || {};
  if (
    typeof formation !== "string" ||
    !Object.hasOwn(formationSlots, formation) ||
    !Array.isArray(slots) ||
    slots.length !== 11
  ) {
    return res.status(400).json({ error: "Escolha uma formação válida e indique os 11 titulares." });
  }
  const normalized = slots.map((slot) => ({
    slot: Number(slot?.slot),
    playerId: Number(slot?.playerId),
  }));
  if (
    new Set(normalized.map((slot) => slot.slot)).size !== 11 ||
    new Set(normalized.map((slot) => slot.playerId)).size !== 11 ||
    normalized.some(
      (slot) =>
        !Number.isInteger(slot.slot) ||
        slot.slot < 1 ||
        slot.slot > 11 ||
        !Number.isInteger(slot.playerId) ||
        slot.playerId < 1,
    )
  ) {
    return res.status(400).json({ error: "Cada titular precisa ser único e ocupar uma posição válida." });
  }
  const duties = {};
  for (const role of ["captain", "freeKick", "penalty", "corner"]) {
    const id = req.body.duties?.[role];
    if (!id) continue;
    if (!normalized.some((slot) => slot.playerId === id))
      return res.status(400).json({ error: "Selecione um titular para cada função." });
    duties[role] = id;
  }
  const roles = formationSlots[formation];
  for (const slot of normalized) {
    const player = database
      .prepare("SELECT position FROM players WHERE id = ? AND club_id = ?")
      .get(slot.playerId, club.id);
    if (!player) return res.status(400).json({ error: "A escalação só pode usar jogadores do seu elenco." });
    if ((player.position === "GK") !== (roles[slot.slot - 1] === "GK")) {
      return res
        .status(400)
        .json({
          error: `A posição ${roles[slot.slot - 1]} precisa ser ocupada por um jogador dessa posição.`,
        });
    }
  }
  try {
    transaction(() => {
      database.prepare("DELETE FROM lineups WHERE club_id = ?").run(club.id);
      const save = database.prepare("INSERT INTO lineups (club_id, slot, player_id) VALUES (?, ?, ?)");
      normalized.forEach(({ slot, playerId }) => save.run(club.id, slot, playerId));
      database
        .prepare(
          "UPDATE players SET listed=0 WHERE club_id=? AND id IN (SELECT player_id FROM lineups WHERE club_id=?)",
        )
        .run(club.id, club.id);

      database
        .prepare("UPDATE clubs SET formation=?,duties=? WHERE id=?")
        .run(formation, JSON.stringify(duties), club.id);
    });
    return res.json(getTeamData(req.user.id));
  } catch (error) {
    return errorResponse(res, error);
  }
});

app.post("/api/careers", requestUser, (req, res) => {
  try {
    const { trainerName, nationality } = req.body || {};
    if (
      ![trainerName, nationality].every(
        (value) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 40,
      )
    ) {
      return res
        .status(400)
        .json({ error: "Preencha o nome do treinador e a nacionalidade (até 40 caracteres)." });
    }
    const insertCareer = database.prepare(
      "INSERT INTO careers (user_id, type, character_name, nationality) VALUES (?, ?, ?, ?)",
    );
    const createCareers = () =>
      transaction(() => {
        insertCareer.run(req.user.id, "trainer", trainerName.trim(), nationality.trim());
      });
    createCareers();
    return res.status(201).json(getDashboard(req.user.id));
  } catch (error) {
    return errorResponse(res, error);
  }
});

app.get("/api/clubs/available", requestUser, (_req, res) => {
  const clubs = database
    .prepare(
      `
    SELECT club_catalog.id, club_catalog.name, club_catalog.country, club_catalog.rating, club_catalog.balance,
      club_catalog.city, club_catalog.stadium, club_catalog.primary_color, club_catalog.secondary_color,
      club_catalog.emblem, club_catalog.reputation, club_catalog.facilities
    FROM club_catalog
    LEFT JOIN clubs ON clubs.catalog_id = club_catalog.id
    WHERE clubs.id IS NULL
    ORDER BY club_catalog.rating
  `,
    )
    .all();
  res.json({ clubs });
});

app.post("/api/clubs", requestUser, (req, res) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (name.length < 3 || name.length > 32)
      return res.status(400).json({ error: "O nome do clube deve ter entre 3 e 32 caracteres." });
    const city = typeof req.body?.city === "string" ? req.body.city.trim() : "";
    const stadium = typeof req.body?.stadium === "string" ? req.body.stadium.trim() : "";
    const primaryColor = req.body?.primaryColor;
    const secondaryColor = req.body?.secondaryColor;
    if (city.length < 2 || city.length > 40)
      return res.status(400).json({ error: "Informe uma cidade entre 2 e 40 caracteres." });
    if (stadium.length < 3 || stadium.length > 50)
      return res.status(400).json({ error: "O nome do estádio deve ter entre 3 e 50 caracteres." });
    if (
      ![primaryColor, secondaryColor].every(
        (color) => typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color),
      )
    ) {
      return res.status(400).json({ error: "Escolha duas cores válidas para o clube." });
    }
    const career = database
      .prepare("SELECT id FROM careers WHERE user_id = ? AND type = 'trainer'")
      .get(req.user.id);
    if (!career)
      return res.status(409).json({ error: "Crie sua carreira de treinador antes de fundar um clube." });
    if (database.prepare("SELECT 1 FROM clubs WHERE career_id = ?").get(career.id)) {
      return res.status(409).json({ error: "Seu treinador já está vinculado a um clube." });
    }
    let clubId;
    const insertPlayer = database.prepare(`
      INSERT INTO players (club_id, name, position, age, overall, potential, pac, fin, pas, dri, def, phy)
      VALUES (@clubId, @name, @position, @age, @overall, @potential, @pac, @fin, @pas, @dri, @def, @phy)
    `);
    transaction(() => {
      const result = database
        .prepare(
          `
        INSERT INTO clubs (career_id, name, city, stadium, primary_color, secondary_color)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
        )
        .run(career.id, name, city, stadium, primaryColor, secondaryColor);
      clubId = Number(result.lastInsertRowid);
      createRoster(clubId).forEach((player) => insertPlayer.run(player));
      ensureDefaultLineup(clubId);
      addClubToGeneralLeague(req.user.id, clubId);
      ensurePersonalLeague(req.user.id, clubId);
    });
    const general = getGeneralCompetition(req.user.id);
    io.to(`league:${general.league.id}`).emit("league:fixture:update", { leagueId: general.league.id });
    io.to(`league:${general.league.id}`).emit("league:standings:update", {
      leagueId: general.league.id,
      seasonId: general.season.id,
      standings: general.standings,
    });
    return res.status(201).json(getDashboard(req.user.id));
  } catch (error) {
    return errorResponse(res, error);
  }
});

app.post("/api/clubs/assume", requestUser, (req, res) => {
  const catalogId = Number(req.body?.clubId);
  if (!Number.isInteger(catalogId) || catalogId < 1)
    return res.status(400).json({ error: "Selecione um clube válido." });
  const career = database
    .prepare("SELECT id FROM careers WHERE user_id = ? AND type = 'trainer'")
    .get(req.user.id);
  if (!career) return res.status(409).json({ error: "Crie sua carreira de treinador primeiro." });
  if (database.prepare("SELECT 1 FROM clubs WHERE career_id = ?").get(career.id)) {
    return res.status(409).json({ error: "Seu treinador já está vinculado a um clube." });
  }

  let clubId;
  try {
    transaction(() => {
      const catalogClub = database
        .prepare(
          `
        SELECT club_catalog.* FROM club_catalog
        LEFT JOIN clubs ON clubs.catalog_id = club_catalog.id
        WHERE club_catalog.id = ? AND clubs.id IS NULL
      `,
        )
        .get(catalogId);
      if (!catalogClub) {
        const error = new Error("Esse clube não está mais disponível.");
        error.status = 409;
        throw error;
      }
      const created = database
        .prepare(
          `
        INSERT INTO clubs (career_id, name, balance, catalog_id, city, stadium, primary_color, secondary_color, emblem, reputation, facilities)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .run(
          career.id,
          catalogClub.name,
          catalogClub.balance,
          catalogClub.id,
          catalogClub.city,
          catalogClub.stadium,
          catalogClub.primary_color,
          catalogClub.secondary_color,
          catalogClub.emblem,
          catalogClub.reputation,
          catalogClub.facilities,
        );
      clubId = Number(created.lastInsertRowid);
      const insertPlayer = database.prepare(`
        INSERT INTO players (club_id, name, position, age, overall, potential, pac, fin, pas, dri, def, phy)
        VALUES (@clubId, @name, @position, @age, @overall, @potential, @pac, @fin, @pas, @dri, @def, @phy)
      `);
      createRoster(clubId, catalogClub.rating).forEach((player) => insertPlayer.run(player));
      ensureDefaultLineup(clubId);
      addClubToGeneralLeague(req.user.id, clubId);
      ensurePersonalLeague(req.user.id, clubId);
    });
    const general = getGeneralCompetition(req.user.id);
    io.to(`league:${general.league.id}`).emit("league:fixture:update", { leagueId: general.league.id });
    io.to(`league:${general.league.id}`).emit("league:standings:update", {
      leagueId: general.league.id,
      seasonId: general.season.id,
      standings: general.standings,
    });
    return res.status(201).json(getDashboard(req.user.id));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    return errorResponse(res, error);
  }
});

statsRoutes(app, database, requestUser);
market({ app, db: database, requestUser, getManagerClub, transaction, io, ensureColumns });
registerClubHubRoutes({ app, db: database, requestUser, getManagerClub, transaction });

async function streamGeneralFixture(fixture, result, manager, homeTactic, awayTactic) {
  const room = `league:${fixture.league_id}`;
  try {
    for await (const { event } of live.ticks([{ result }])) {
      const payload = {
        fixtureId: fixture.id,
        leagueId: fixture.league_id,
        seasonId: fixture.season_id,
        homeName: fixture.home_name,
        awayName: fixture.away_name,
        homeScore: event.homeScore,
        awayScore: event.awayScore,
        status: "live",
        ...event,
      };
      io.to(room).emit("match:event", payload);
      io.to(room).emit("league:fixture:update", payload);
    }

    let standings, next;
    transaction(() => {
      const updated = database
        .prepare(
          `
        UPDATE fixtures SET status = 'finished', home_score = ?, away_score = ?, live_minute = 90,
          finished_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'live'
      `,
        )
        .run(result.homeScore, result.awayScore, fixture.id);
      if (updated.changes !== 1) throw new Error("A partida deixou de estar ativa antes da finalização.");
      database
        .prepare(
          `
        INSERT INTO matches (fixture_id, club_id, opponent, tactic, home_score, away_score, events_json, stats_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?, ?)
      `,
        )
        .run(
          fixture.id,
          fixture.home_club_id,
          fixture.away_name,
          homeTactic,
          result.homeScore,
          result.awayScore,
          JSON.stringify(result.events),
          JSON.stringify(result.stats),
          fixture.id,
          fixture.away_club_id,
          fixture.home_name,
          awayTactic,
          result.awayScore,
          result.homeScore,
          JSON.stringify(result.events),
          JSON.stringify(result.stats),
        );
      live.persist(database, fixture.id, result, false);
      settle(database, result);
      standings = refreshStandings(fixture.season_id);
      next = finishOnline(database, fixture.season_id, standings, scheduleDoubleRoundRobin, refreshStandings);
    });
    const finishedPayload = {
      fixtureId: fixture.id,
      leagueId: fixture.league_id,
      seasonId: fixture.season_id,
      status: "finished",
      homeClubId: fixture.home_club_id,
      awayClubId: fixture.away_club_id,
      homeName: fixture.home_name,
      awayName: fixture.away_name,
      homeScore: result.homeScore,
      awayScore: result.awayScore,
    };
    io.to(room).emit("league:fixture:update", finishedPayload);
    io.to(room).emit("league:standings:update", {
      leagueId: fixture.league_id,
      seasonId: fixture.season_id,
      standings,
    });
    io.to(room).emit("match:finished", finishedPayload);
    if (next) io.to(room).emit("league:season:finished", next);
  } catch (error) {
    database
      .prepare(
        "DELETE FROM match_events WHERE fixture_id = ? AND EXISTS(SELECT 1 FROM fixtures WHERE id=? AND status='live')",
      )
      .run(fixture.id, fixture.id);
    database
      .prepare(
        `
      UPDATE fixtures SET status = 'scheduled', live_minute = 0, home_score = NULL,
        away_score = NULL, started_at = NULL, finished_at = NULL WHERE id = ? AND status = 'live'
    `,
      )
      .run(fixture.id);
    console.error("Falha ao processar partida da Liga Geral:", error);
    io.to(room).emit("match:error", {
      fixtureId: fixture.id,
      leagueId: fixture.league_id,
      message: "A partida foi interrompida e voltou para a agenda.",
    });
  } finally {
    live.close(result.key);
    activeMatches.delete(`general:${fixture.id}`);
  }
}

function overallSquad(overall) {
  return Array.from({ length: 11 }, () => ({ overall }));
}

async function streamPersonalRound(leagueId, seasonId, roundNumber, fixtures, userTactic) {
  const key = `personal:${leagueId}:${seasonId}:${roundNumber}`;
  const room = `personal:${leagueId}`;
  const states = new Map();
  try {
    for (const fixture of fixtures) {
      const homePlayers = fixture.home_is_user
        ? activePlayersForClub(fixture.home_global_club_id)
        : bestXI(database, fixture.home_id);
      const awayPlayers = fixture.away_is_user
        ? activePlayersForClub(fixture.away_global_club_id)
        : bestXI(database, fixture.away_id);
      const result = live.start(database, fixture, true, {
        connected: userId=>io.sockets.adapter.rooms.has("user:"+userId),
        homeName: fixture.home_name,
        awayName: fixture.away_name,
        homePlayers,
        awayPlayers,
        homeTactic: fixture.home_is_user ? userTactic : fixture.home_tactic,
        awayTactic: fixture.away_is_user ? userTactic : fixture.away_tactic,
      });
      const lineups = {
        home: homePlayers.map(({ name, position, overall }) => ({ name, position, overall })),
        away: awayPlayers.map(({ name, position, overall }) => ({ name, position, overall })),
      };
      database
        .prepare("UPDATE personal_fixtures SET lineups_json = ? WHERE id = ? AND status = 'live'")
        .run(JSON.stringify(lineups), fixture.id);
      states.set(fixture.id, { fixture, result, lineups, events: [], homeScore: 0, awayScore: 0 });
      io.to(room).emit("match:started", {
        competition: "personal",
        personalLeagueId: leagueId,
        fixtureId: fixture.id,
        roundNumber,
        status: "live",
        homeName: fixture.home_name,
        awayName: fixture.away_name,
      });
    }

    for await (const { state, event } of live.ticks([...states.values()])) {
      const payload = {
        competition: "personal",
        personalLeagueId: leagueId,
        fixtureId: state.fixture.id,
        roundNumber,
        division: state.fixture.home_division,
        homeName: state.fixture.home_name,
        awayName: state.fixture.away_name,
        status: "live",
        ...event,
      };
      io.to(room).emit("match:event", payload);
      io.to(room).emit("personal:fixture:update", payload);
    }

    const { standings, transition } = transaction(() => {
      const finish = database.prepare(`
        UPDATE personal_fixtures SET status = 'finished', live_minute = 90,
          home_score = ?, away_score = ?, stats_json = ?, finished_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'live'
      `);
      for (const state of states.values()) {
        const saved = finish.run(
          state.result.homeScore,
          state.result.awayScore,
          JSON.stringify(state.result.stats),
          state.fixture.id,
        );
        live.persist(database, state.fixture.id, state.result, true);
        settle(database, state.result, true);
        if (saved.changes !== 1) throw new Error("Uma partida da liga pessoal deixou de estar ativa.");
      }
      return { standings: refreshPersonalStandings(seasonId), transition: finishPersonalSeason(seasonId) };
    });
    for (const state of states.values()) {
      io.to(room).emit("match:finished", {
        competition: "personal",
        personalLeagueId: leagueId,
        fixtureId: state.fixture.id,
        roundNumber,
        status: "finished",
        homeName: state.fixture.home_name,
        awayName: state.fixture.away_name,
        homeScore: state.result.homeScore,
        awayScore: state.result.awayScore,
      });
    }
    io.to(room).emit("personal:standings:update", {
      personalLeagueId: leagueId,
      seasonId: transition?.season.id || seasonId,
      standings: transition?.standings || standings,
    });
    if (transition) {
      io.to(room).emit("personal:season:finished", {
        personalLeagueId: leagueId,
        finishedSeason: transition.season.season_number - 1,
        season: transition.season.season_number,
        promoted: transition.promoted,
        relegated: transition.relegated,
      });
    }
  } catch (error) {
    for (const fixture of fixtures) {
      database
        .prepare(
          "DELETE FROM personal_match_events WHERE fixture_id = ? AND EXISTS(SELECT 1 FROM personal_fixtures WHERE id=? AND status='live')",
        )
        .run(fixture.id, fixture.id);
      database
        .prepare(
          `
        UPDATE personal_fixtures SET status = 'scheduled', live_minute = 0, home_score = NULL,
            away_score = NULL, events_json = '[]', stats_json = '{}', lineups_json = '{}', started_at = NULL, finished_at = NULL
        WHERE id = ? AND status = 'live'
      `,
        )
        .run(fixture.id);
    }
    console.error("Falha ao processar rodada da Liga Pessoal:", error);
    io.to(room).emit("match:error", {
      competition: "personal",
      personalLeagueId: leagueId,
      message: "A rodada foi interrompida e voltou para a agenda.",
    });
  } finally {
    for (const { result } of states.values()) live.close(result.key);
    activeMatches.delete(key);
  }
}

app.post("/api/fixtures/:fixtureId/play", requestUser, startRoute(startOnline));
function startOnline(fixtureId, userId, tactic) {
  if (!Number.isInteger(fixtureId) || fixtureId < 1) deny(400, "Partida inválida.");
  if (!availableTactics.includes(tactic)) deny(400, "Escolha uma tática válida.");
  const fixture = database
    .prepare(
      `
    SELECT fixtures.*, home.name AS home_name, away.name AS away_name
    FROM fixtures
    JOIN clubs AS home ON home.id = fixtures.home_club_id
    JOIN clubs AS away ON away.id = fixtures.away_club_id
    WHERE fixtures.id = ?
  `,
    )
    .get(fixtureId);
  if (!fixture) deny(404, "Partida não encontrada.");
  const manager = database
    .prepare(
      `
    SELECT careers.id AS career_id, clubs.id AS club_id
    FROM careers JOIN clubs ON clubs.career_id = careers.id
    WHERE careers.user_id = ? AND careers.type = 'trainer'
  `,
    )
    .get(userId);
  if (!manager || ![fixture.home_club_id, fixture.away_club_id].includes(manager.club_id)) {
    deny(403, "Só um dos treinadores desta partida pode iniciá-la.");
  }
  if (fixture.status !== "scheduled") deny(409, "Esta partida já foi iniciada ou encerrada.");

  try {
    if (live.busy(fixture.home_club_id) || live.busy(fixture.away_club_id))
      deny(409, "Uma das equipes está em campo.");
    const key = `general:${fixtureId}`;
    if (activeMatches.has(key)) deny(409, "Esta partida já está acontecendo.");
    const changed = database
      .prepare(
        `
      UPDATE fixtures SET status = 'live', live_minute = 0, home_score = 0, away_score = 0, started_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'scheduled'
    `,
      )
      .run(fixtureId);
    if (changed.changes !== 1) deny(409, "Esta partida já foi iniciada por outro treinador.");
    activeMatches.add(key);
    const userIsHome = manager.club_id === fixture.home_club_id;
    const saved = database.prepare("SELECT strategy FROM clubs WHERE id=?");
    const homeTactic = userIsHome ? tactic : saved.get(fixture.home_club_id).strategy;
    const awayTactic = userIsHome ? saved.get(fixture.away_club_id).strategy : tactic;
    const homePlayers = activePlayersForClub(fixture.home_club_id);
    const awayPlayers = activePlayersForClub(fixture.away_club_id);
    database.prepare("UPDATE fixtures SET lineups_json = ? WHERE id = ? AND status = 'live'").run(
      JSON.stringify({
        home: homePlayers.map(({ name, position, overall }) => ({ name, position, overall })),
        away: awayPlayers.map(({ name, position, overall }) => ({ name, position, overall })),
      }),
      fixture.id,
    );
    const result = live.start(database, fixture, false, {
      connected: userId=>io.sockets.adapter.rooms.has("user:"+userId),
      homeName: fixture.home_name,
      awayName: fixture.away_name,
      homePlayers,
      awayPlayers,
      homeTactic,
      awayTactic,
    });
    const room = `league:${fixture.league_id}`;
    const payload = {
      fixtureId,
      leagueId: fixture.league_id,
      seasonId: fixture.season_id,
      status: "live",
      liveMinute: 0,
    };
    io.to(room).emit("match:started", payload);
    io.to(room).emit("league:fixture:update", payload);
    void streamGeneralFixture(fixture, result, manager, homeTactic, awayTactic);
    return { fixture: payload };
  } catch (error) {
    activeMatches.delete(`general:${fixtureId}`);
    database
      .prepare(
        "UPDATE fixtures SET status = 'scheduled', live_minute = 0, home_score = NULL, away_score = NULL, started_at = NULL WHERE id = ? AND status = 'live'",
      )
      .run(fixtureId);
    throw error;
  }
}

app.get("/api/leagues", requestUser, (req, res) => {
  const leagues = database
    .prepare(
      `
    SELECT leagues.id, leagues.name, leagues.invite_code, leagues.kind,
      (SELECT COUNT(*) FROM league_members AS all_members WHERE all_members.league_id = leagues.id) AS members
    FROM league_members JOIN leagues ON leagues.id = league_members.league_id
    WHERE league_members.user_id = ? ORDER BY leagues.id DESC
  `,
    )
    .all(req.user.id);
  res.json({ leagues });
});

app.get("/api/leagues/general", requestUser, (req, res) => {
  const competition = getGeneralCompetition(req.user.id);
  if (!competition) return res.status(503).json({ error: "A Liga Geral ainda não está disponível." });
  res.json(competition);
});

app.get("/api/leagues/personal", requestUser, (req, res) => {
  const competition = getPersonalCompetition(req.user.id);
  if (!competition)
    return res.status(409).json({ error: "Crie ou assuma um clube para iniciar sua Liga Pessoal." });
  res.json(competition);
});

app.put("/api/strategy", requestUser, (req, res) => {
  const club = getManagerClub(req.user.id);
  if (!club || !availableTactics.includes(req.body?.tactic))
    return res.status(400).json({ error: "Tática inválida." });
  database.prepare("UPDATE clubs SET strategy=? WHERE id=?").run(req.body.tactic, club.id);
  res.json({ ok: true });
});

app.get("/api/history", requestUser, (req, res) => {
  const seasons = database
    .prepare(
      "SELECT season_number, ended_at, archive FROM personal_seasons s JOIN personal_leagues l ON l.id=s.league_id WHERE l.user_id=? AND s.status='finished' ORDER BY season_number DESC",
    )
    .all(req.user.id);
  res.json(seasons.map(({ archive, ...season }) => ({ ...season, ...JSON.parse(archive || "{}") })));
});

app.get("/api/matches", requestUser, (req, res) => {
  const club = getManagerClub(req.user.id);

  const matchStats = database.prepare("SELECT stats_json FROM matches WHERE fixture_id = ? AND club_id = ?");
  const matchEvents = database.prepare(
    "SELECT payload_json FROM match_events WHERE fixture_id = ? ORDER BY minute, id",
  );
  const general = database
    .prepare(
      `
    SELECT f.id, f.round_number, f.status, f.live_minute, f.home_score, f.away_score, f.scheduled_at,
      f.home_club_id, f.away_club_id, f.lineups_json, home.name AS home_name, home.emblem AS home_emblem,
      home.primary_color AS home_color, away.name AS away_name, away.emblem AS away_emblem,
      away.primary_color AS away_color, l.name league_name,l.kind league_kind
    FROM fixtures f
    JOIN seasons s ON s.id=f.season_id AND s.status='active'
    JOIN leagues l ON l.id=s.league_id
    JOIN league_members lm ON lm.league_id=l.id AND lm.user_id=?
    JOIN clubs home ON home.id = f.home_club_id
    JOIN clubs away ON away.id = f.away_club_id
    ORDER BY f.round_number, f.id
  `,
    )
    .all(req.user.id)
    .map((fixture) => {
      const savedStats =
        fixture.status === "finished" ? matchStats.get(fixture.id, fixture.home_club_id) : null;
      return {
        id: fixture.id,
        competition: "general",
        kind: fixture.league_kind,
        competitionName: fixture.league_name,
        round: fixture.round_number,
        status: fixture.status,
        minute: fixture.live_minute,
        homeScore: fixture.home_score,
        awayScore: fixture.away_score,
        scheduledAt: fixture.scheduled_at,
        homeClubId: fixture.home_club_id,
        awayClubId: fixture.away_club_id,
        homeName: fixture.home_name,
        homeEmblem: fixture.home_emblem,
        homeColor: fixture.home_color,
        awayName: fixture.away_name,
        awayEmblem: fixture.away_emblem,
        awayColor: fixture.away_color,
        mine: Boolean(club && [fixture.home_club_id, fixture.away_club_id].includes(club.id)),
        canPlay: Boolean(
          club &&
          [fixture.home_club_id, fixture.away_club_id].includes(club.id) &&
          fixture.status === "scheduled",
        ),
        lineups: JSON.parse(fixture.lineups_json || "{}"),
        stats: savedStats ? JSON.parse(savedStats.stats_json) : null,
        events:
          fixture.status === "finished"
            ? matchEvents.all(fixture.id).map((event) => JSON.parse(event.payload_json))
            : [],
      };
    });
  const personalCompetition = getPersonalCompetition(req.user.id);
  const personalClubId = personalCompetition?.club?.id;
  const personalHasLiveRound =
    personalCompetition?.fixtures.some((fixture) => fixture.status === "live") || false;
  const personal = (personalCompetition?.fixtures || []).map((fixture) => ({
    id: fixture.id,
    competition: "personal",
    competitionName: `Liga Pessoal · ${fixture.home_division}ª divisão`,
    round: fixture.round_number,
    division: fixture.home_division,
    status: fixture.status,
    minute: fixture.live_minute,
    homeScore: fixture.home_score,
    awayScore: fixture.away_score,
    scheduledAt: fixture.scheduled_at,
    homeClubId: fixture.home_club_id,
    awayClubId: fixture.away_club_id,
    homeName: fixture.home_name,
    homeEmblem: fixture.home_emblem,
    awayName: fixture.away_name,
    awayEmblem: fixture.away_emblem,
    lineups: JSON.parse(fixture.lineups_json || "{}"),
    stats: JSON.parse(fixture.stats_json || "{}"),
    mine: Boolean(personalClubId && [fixture.home_club_id, fixture.away_club_id].includes(personalClubId)),
    canPlay: Boolean(
      personalClubId &&
      [fixture.home_club_id, fixture.away_club_id].includes(personalClubId) &&
      fixture.status === "scheduled" &&
      !personalHasLiveRound,
    ),
    events: JSON.parse(fixture.events_json || "[]"),
  }));
  const matches = [...general, ...personal].sort((a, b) => {
    const statusOrder = { live: 0, scheduled: 1, finished: 2 };
    return (
      statusOrder[a.status] - statusOrder[b.status] ||
      (a.status === "finished" ? b.round - a.round : a.round - b.round) ||
      a.competition.localeCompare(b.competition)
    );
  });
  matches.forEach((m) => {
    live.decorate(m, club?.id);
    if (req.query.focus !== undefined && req.query.focus !== m.competition + ":" + m.id) {
      delete m.events;
      delete m.stats;
      delete m.lineups;
      delete m.control;
    }
  });
  res.json({ matches });
});

app.post("/api/control/:competition/:id", requestUser, (req, res) => {
  try {
    live.control(req.params.competition + ":" + req.params.id, getManagerClub(req.user.id)?.id, req.body);
    res.json({ ok: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post("/api/personal-fixtures/:fixtureId/play", requestUser, startRoute(startPersonal));
function startPersonal(fixtureId, userId, tactic) {
  if (!Number.isInteger(fixtureId) || fixtureId < 1) deny(400, "Partida inválida.");
  if (!availableTactics.includes(tactic)) deny(400, "Escolha uma tática válida.");
  const league = database.prepare("SELECT id FROM personal_leagues WHERE user_id = ?").get(userId);
  if (!league) deny(409, "Sua Liga Pessoal ainda não foi criada.");
  const fixture = database
    .prepare(
      `
    SELECT f.*, ps.league_id, home.id AS home_id, home.is_user AS home_is_user,
      home.global_club_id AS home_global_club_id, home.overall AS home_overall,
      home.name AS home_name, home.division AS home_division,
      home_ai.tactic AS home_tactic,
      away.id AS away_id, away.is_user AS away_is_user,
      away.global_club_id AS away_global_club_id, away.overall AS away_overall,
      away.name AS away_name, away.division AS away_division, away_ai.tactic AS away_tactic
    FROM personal_fixtures f
    JOIN personal_seasons ps ON ps.id = f.season_id
    JOIN personal_clubs home ON home.id = f.home_club_id
    JOIN personal_clubs away ON away.id = f.away_club_id
    LEFT JOIN ai_managers home_ai ON home_ai.personal_club_id = home.id
    LEFT JOIN ai_managers away_ai ON away_ai.personal_club_id = away.id
    WHERE f.id = ? AND ps.league_id = ?
  `,
    )
    .get(fixtureId, league.id);
  if (!fixture) deny(404, "Partida não encontrada na sua Liga Pessoal.");
  if (!fixture.home_is_user && !fixture.away_is_user)
    deny(403, "Só o manager desta liga pode iniciar a rodada.");
  if (fixture.status !== "scheduled") deny(409, "Esta partida já foi iniciada ou encerrada.");
  if (
    database
      .prepare("SELECT 1 FROM personal_fixtures WHERE season_id = ? AND status = 'live' LIMIT 1")
      .get(fixture.season_id)
  ) {
    deny(409, "Já existe uma rodada acontecendo na sua Liga Pessoal.");
  }
  if (live.busy(getManagerClub(userId)?.id)) deny(409, "Seu time já está em campo.");
  const key = `personal:${league.id}:${fixture.season_id}:${fixture.round_number}`;
  if (activeMatches.has(key)) deny(409, "Esta rodada já está acontecendo.");
  const fixtures = database
    .prepare(
      `
    SELECT f.*, home.id AS home_id, home.is_user AS home_is_user,
      home.global_club_id AS home_global_club_id, home.overall AS home_overall,
      home.name AS home_name, home.division AS home_division,
      home_ai.tactic AS home_tactic,
      away.id AS away_id, away.is_user AS away_is_user,
      away.global_club_id AS away_global_club_id, away.overall AS away_overall,
      away.name AS away_name, away.division AS away_division, away_ai.tactic AS away_tactic
    FROM personal_fixtures f
    JOIN personal_clubs home ON home.id = f.home_club_id
    JOIN personal_clubs away ON away.id = f.away_club_id
    LEFT JOIN ai_managers home_ai ON home_ai.personal_club_id = home.id
    LEFT JOIN ai_managers away_ai ON away_ai.personal_club_id = away.id
    WHERE f.season_id = ? AND f.round_number = ? ORDER BY f.id
  `,
    )
    .all(fixture.season_id, fixture.round_number);
  try {
    transaction(() => {
      for (const match of fixtures) {
        const result = database
          .prepare(
            `
          UPDATE personal_fixtures SET status = 'live', live_minute = 0, home_score = 0, away_score = 0,
            events_json = '[]', stats_json = '{}', started_at = CURRENT_TIMESTAMP
          WHERE id = ? AND status = 'scheduled'
        `,
          )
          .run(match.id);
        if (result.changes !== 1) throw new Error("A rodada foi alterada por outro manager.");
      }
    });
    activeMatches.add(key);
    io.to(`personal:${league.id}`).emit("personal:fixture:update", {
      personalLeagueId: league.id,
      seasonId: fixture.season_id,
      roundNumber: fixture.round_number,
      status: "live",
    });
    void streamPersonalRound(league.id, fixture.season_id, fixture.round_number, fixtures, tactic);
    return {
      status: "live",
      roundNumber: fixture.round_number,
      fixtures: fixtures.map((match) => ({
        id: match.id,
        homeName: match.home_name,
        awayName: match.away_name,
      })),
    };
  } catch (error) {
    throw error;
  }
}

app.get("/api/leagues/:id/standings", requestUser, (req, res) => {
  const leagueId = Number(req.params.id);
  const member = database
    .prepare("SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?")
    .get(leagueId, req.user.id);
  if (!member) return res.status(403).json({ error: "Você não participa desta liga." });
  const season = database
    .prepare("SELECT * FROM seasons WHERE league_id = ? AND status = 'active' ORDER BY year DESC LIMIT 1")
    .get(leagueId);
  if (!season) return res.json({ season: null, standings: [] });
  return res.json({ season, standings: refreshStandings(season.id) });
});

app.get("/api/leagues/:id/fixtures", requestUser, (req, res) => {
  const leagueId = Number(req.params.id);
  const member = database
    .prepare("SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?")
    .get(leagueId, req.user.id);
  if (!member) return res.status(403).json({ error: "Você não participa desta liga." });
  const season = database
    .prepare("SELECT id FROM seasons WHERE league_id = ? AND status = 'active' ORDER BY year DESC LIMIT 1")
    .get(leagueId);
  if (!season) return res.json({ fixtures: [] });
  const fixtures = database
    .prepare(
      `
    SELECT fixtures.id, fixtures.round_number, fixtures.status, fixtures.home_score, fixtures.away_score,
      fixtures.scheduled_at, home.name AS home_name, away.name AS away_name,
      fixtures.home_club_id, fixtures.away_club_id
    FROM fixtures
    JOIN clubs AS home ON home.id = fixtures.home_club_id
    JOIN clubs AS away ON away.id = fixtures.away_club_id
    WHERE fixtures.season_id = ?
    ORDER BY fixtures.round_number, fixtures.id
  `,
    )
    .all(season.id);
  return res.json({ fixtures: fixtures.map((f) => live.current(f, "general")) });
});

app.post("/api/leagues", requestUser, (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (name.length < 3 || name.length > 40)
    return res.status(400).json({ error: "O nome da liga deve ter entre 3 e 40 caracteres." });
  const club = database
    .prepare(
      `
    SELECT clubs.id FROM careers JOIN clubs ON clubs.career_id = careers.id
    WHERE careers.user_id = ? AND careers.type = 'trainer'
  `,
    )
    .get(req.user.id);
  if (!club) return res.status(409).json({ error: "Crie ou assuma um clube antes de criar uma liga." });
  const code = crypto.randomBytes(4).toString("hex").toUpperCase();
  const createLeague = () =>
    transaction(() => {
      const result = database
        .prepare("INSERT INTO leagues (name, invite_code, owner_user_id, kind) VALUES (?, ?, ?, 'private')")
        .run(name, code, req.user.id);
      const leagueId = Number(result.lastInsertRowid);
      getOrCreateSeason(leagueId);
      enrollClubInLeague(leagueId, req.user.id, club.id);
      return leagueId;
    });
  try {
    const leagueId = createLeague();
    io.to(`league:${leagueId}`).emit("league:standings:update", {
      leagueId,
      seasonId: getOrCreateSeason(leagueId).id,
      standings: refreshStandings(getOrCreateSeason(leagueId).id),
    });
    res.status(201).json({ leagues: getDashboard(req.user.id).leagues });
  } catch (error) {
    errorResponse(res, error);
  }
});

app.post("/api/leagues/join", requestUser, (req, res) => {
  const code = typeof req.body?.inviteCode === "string" ? req.body.inviteCode.trim().toUpperCase() : "";
  const league = database.prepare("SELECT id, kind FROM leagues WHERE invite_code = ?").get(code);
  if (!league) return res.status(404).json({ error: "Código de convite não encontrado." });
  if (league.kind === "general")
    return res.status(409).json({ error: "Seu clube entra automaticamente na Liga Geral." });
  const club = database
    .prepare(
      `
    SELECT clubs.id FROM careers JOIN clubs ON clubs.career_id = careers.id
    WHERE careers.user_id = ? AND careers.type = 'trainer'
  `,
    )
    .get(req.user.id);
  if (!club) return res.status(409).json({ error: "Crie ou assuma um clube antes de entrar em uma liga." });
  try {
    const result = transaction(() => enrollClubInLeague(league.id, req.user.id, club.id));
    io.to(`league:${league.id}`).emit("league:fixture:update", { leagueId: league.id });
    io.to(`league:${league.id}`).emit("league:standings:update", {
      leagueId: league.id,
      seasonId: result.season.id,
      standings: result.standings,
    });
    return res.json({ leagues: getDashboard(req.user.id).leagues });
  } catch (error) {
    return errorResponse(res, error);
  }
});

app.get("/api/leagues/:id/messages", requestUser, (req, res) => {
  const leagueId = Number(req.params.id);
  const member = database
    .prepare("SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?")
    .get(leagueId, req.user.id);
  if (!member) return res.status(403).json({ error: "Você não participa desta liga." });
  const messages = database
    .prepare(
      `
    SELECT league_messages.id, users.username, league_messages.message, league_messages.created_at
    FROM league_messages JOIN users ON users.id = league_messages.user_id
    WHERE league_messages.league_id = ? ORDER BY league_messages.id DESC LIMIT 50
  `,
    )
    .all(leagueId)
    .reverse();
  res.json({ messages });
});

app.get("/api/health", (_req, res) => res.json({ status: "ok", apiVersion: 5 }));

io.use((socket, next) => {
  const token = parseCookies(socket.handshake.headers.cookie).fmo_session;
  const user = getUserFromToken(token);
  if (!user) return next(new Error("Autenticação necessária."));
  socket.join("session:" + hashToken(token));
  socket.user = user;
  next();
});

io.on("connection", (socket) => {
  socket.join("user:" + socket.user.id);
  const token = parseCookies(socket.handshake.headers.cookie).fmo_session;
  socket.use(([event, payload, ack], next) => {
    if (!getUserFromToken(token)) {
      socket.disconnect(true);
      return;
    }
    if (ack !== undefined && typeof ack !== "function") return;
    if (event === "league:message" && (!payload || typeof payload !== "object")) return;
    if (["personal:join", "league:join"].includes(event) && !["string", "number"].includes(typeof payload))
      return;
    next();
  });
  const memberships = database
    .prepare("SELECT league_id FROM league_members WHERE user_id = ?")
    .all(socket.user.id);
  memberships.forEach(({ league_id }) => socket.join(`league:${league_id}`));
  const personalLeague = database
    .prepare("SELECT id FROM personal_leagues WHERE user_id = ?")
    .get(socket.user.id);
  if (personalLeague) socket.join(`personal:${personalLeague.id}`);

  socket.on("league:join", (leagueId, callback = () => {}) => {
    const member = database
      .prepare("SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?")
      .get(Number(leagueId), socket.user.id);
    if (!member) return callback({ error: "Você não participa desta liga." });
    socket.join(`league:${Number(leagueId)}`);
    callback({ ok: true });
  });

  socket.on("personal:join", (leagueId, callback = () => {}) => {
    const league = database
      .prepare("SELECT id FROM personal_leagues WHERE id = ? AND user_id = ?")
      .get(Number(leagueId), socket.user.id);
    if (!league) return callback({ error: "Esta não é sua Liga Pessoal." });
    socket.join(`personal:${league.id}`);
    callback({ ok: true });
  });

  socket.on("league:message", (input, callback = () => {}) => {
    const { leagueId, message } = input || {};
    if (!["number", "string"].includes(typeof leagueId)) return callback({ error: "Liga inválida." });
    const id = Number(leagueId);
    const text = typeof message === "string" ? message.trim() : "";
    if (!text || text.length > 500)
      return callback({ error: "A mensagem deve ter entre 1 e 500 caracteres." });
    const member = database
      .prepare("SELECT 1 FROM league_members WHERE league_id = ? AND user_id = ?")
      .get(id, socket.user.id);
    if (!member) return callback({ error: "Você não participa desta liga." });
    const saved = database
      .prepare("INSERT INTO league_messages (league_id, user_id, message) VALUES (?, ?, ?)")
      .run(id, socket.user.id, text);
    const payload = {
      id: Number(saved.lastInsertRowid),
      leagueId: id,
      username: socket.user.username,
      message: text,
      created_at: new Date().toISOString(),
    };
    io.to(`league:${id}`).emit("league:message", payload);
    callback({ ok: true });
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === "entity.parse.failed" || error.type === "entity.too.large")
    return res.status(error.status).json({ error: "Corpo da solicitação inválido." });
  return errorResponse(res, error);
});

initializeGeneralLeague();
const existingManagerClubs = database
  .prepare(
    `
  SELECT careers.user_id, clubs.id AS club_id
  FROM careers JOIN clubs ON clubs.career_id = careers.id
  WHERE careers.type = 'trainer' AND clubs.id > 0
`,
  )
  .all();
for (const managerClub of existingManagerClubs) {
  ensureDefaultLineup(managerClub.club_id);
  ensurePersonalLeague(managerClub.user_id, managerClub.club_id);
}

transaction(() => {
  for (const row of database.prepare("SELECT id FROM seasons WHERE status='active'").all()) {
    finishOnline(database, row.id, refreshStandings(row.id), scheduleDoubleRoundRobin, refreshStandings);
  }
  for (const row of database.prepare("SELECT id FROM personal_seasons WHERE status='active'").all()) {
    finishPersonalSeason(row.id);
  }
});
schedule(database, startOnline, startPersonal);
console.log(`Football Manager Online rodando em http://localhost:${httpServer.address().port}`);
