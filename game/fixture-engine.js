// One queue per process. SQLite claims and live team locks are checked again by the match starters.
export function schedule(db, startOnline, startPersonal) {
  const online = db.prepare(`SELECT f.id, c.user_id, h.strategy FROM fixtures f
    JOIN seasons s ON s.id=f.season_id JOIN clubs h ON h.id=f.home_club_id
    JOIN careers c ON c.id=h.career_id
    WHERE s.status='active' AND f.status='scheduled' AND f.scheduled_at<=?
    ORDER BY f.scheduled_at,f.id LIMIT 50`);
  const personal = db.prepare(`SELECT f.id,l.user_id,h.strategy FROM personal_fixtures f
    JOIN personal_seasons s ON s.id=f.season_id JOIN personal_leagues l ON l.id=s.league_id
    JOIN personal_clubs p ON p.league_id=l.id AND p.is_user=1 AND p.id IN(f.home_club_id,f.away_club_id)
    JOIN clubs h ON h.id=p.global_club_id
    WHERE s.status='active' AND f.status='scheduled' AND f.scheduled_at<=?
    ORDER BY f.scheduled_at,f.id LIMIT 50`);
  function processDue(now = new Date()) {
    for (const [query, start] of [
      [online, startOnline],
      [personal, startPersonal],
    ]) {
      for (const row of query.all(now.toISOString())) {
        try {
          start(row.id, row.user_id, row.strategy);
        } catch (error) {
          if (error.status !== 409) console.error("Falha no calendário", row.id, error);
        }
      }
    }
  }
  const timer = setInterval(() => processDue(), Number(process.env.FMO_POLL_MS) || 30000);
  timer.unref();
  return processDue;
}

export function startRoute(start) {
  return (req, res, next) => {
    try {
      const data = start(Number(req.params.fixtureId), req.user.id, req.body?.tactic ?? "balanced");
      res.status(202).json(data);
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  };
}

export function deny(status, message) {
  throw Object.assign(Error(message), { status });
}
