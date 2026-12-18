export function scorers(db, seasonId, personal = false) {
  const table = personal ? "personal_" : "";
  const events = db
    .prepare(
      `
    SELECT e.payload_json, home.name home,away.name away
    FROM ${table}match_events e JOIN ${table}fixtures f ON e.fixture_id=f.id
    JOIN ${table}clubs home ON home.id=f.home_club_id
    JOIN ${table}clubs away ON away.id=f.away_club_id
    WHERE f.season_id=? AND f.status='finished' AND e.event_type='goal'
  `,
    )
    .all(seasonId);
  const goals = new Map();
  for (const row of events) {
    const event = JSON.parse(row.payload_json);
    if (!event.scorerName) continue;
    const club = row[event.team];
    const key = JSON.stringify([club, event.scorer]);
    const player = goals.get(key) || { name: event.scorerName, club, goals: 0 };
    player.goals++;
    goals.set(key, player);
  }
  return [...goals.values()].sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name));
}

export function finishOnline(db, seasonId, standings, generate, refresh) {
  const season = db.prepare("SELECT * FROM seasons WHERE id=? AND status='active'").get(seasonId);
  if (!season || standings.length < 2) return;
  const incomplete = db
    .prepare("SELECT count(*) n,sum(status!='finished') pending FROM fixtures WHERE season_id=?")
    .get(seasonId);
  if (!incomplete.n || incomplete.pending) return;
  const archive = { standings, champion: standings[0], scorers: scorers(db, seasonId) };
  const saved = db
    .prepare(
      "UPDATE seasons SET status='finished',ended_at=CURRENT_TIMESTAMP,archive=? WHERE id=? AND status='active'",
    )
    .run(JSON.stringify(archive), seasonId);
  if (!saved.changes) return;
  const next = db
    .prepare("INSERT INTO seasons(league_id,year) VALUES(?,?)")
    .run(season.league_id, season.year + 1);
  const id = Number(next.lastInsertRowid);
  generate(
    season.league_id,
    id,
    standings.map((row) => row.clubId),
  );
  return { year: season.year + 1, id, standings: refresh(id), champion: standings[0] };
}

export function statsRoutes(app, db, requestUser) {
  app.get("/api/statistics", requestUser, (req, res) => {
    const league = db.prepare("SELECT id FROM leagues WHERE kind='general'").get();
    const personal = db.prepare("SELECT id FROM personal_leagues WHERE user_id=?").get(req.user.id);
    const generalSeason = db
      .prepare("SELECT id,year FROM seasons WHERE league_id=? AND status='active'")
      .get(league?.id ?? null);
    const personalSeason = db
      .prepare("SELECT id,season_number FROM personal_seasons WHERE league_id=? AND status='active'")
      .get(personal?.id ?? null);
    const history = db
      .prepare(
        "SELECT year,archive,ended_at FROM seasons WHERE league_id=? AND status='finished' ORDER BY year DESC",
      )
      .all(league?.id ?? null);
    res.json({
      online: generalSeason ? scorers(db, generalSeason.id) : [],
      local: personalSeason ? scorers(db, personalSeason.id, true) : [],
      history: history.map(({ archive, ...s }) => ({ ...s, ...JSON.parse(archive || "{}") })),
    });
  });
}
