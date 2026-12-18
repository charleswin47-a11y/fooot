import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";

test("calendário offline processa 180 partidas sem injetar resultados e preserva a temporada", async () => {
  const dir = await mkdtemp(join(tmpdir(), "fmo-calendar-"));
  const path = join(dir, "season.sqlite");
  const child = spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      FMO_DB_PATH: path,
      PORT: "0",
      FMO_INTERVAL_MS: "1",
      FMO_POLL_MS: "250",
      FMO_PROMOTION_COUNT: "3",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let db;
  try {
    const [line] = await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => {
        throw Error("Servidor encerrou");
      }),
    ]);
    const url = line.toString().match(/http:\/\/localhost:\d+/)[0];
    let cookie;
    async function call(route, body) {
      const response = await fetch(url + "/api/" + route, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json", cookie: cookie || "" },
        body: JSON.stringify(body),
      });
      if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
      const data = await response.json();
      assert.ok(response.ok, JSON.stringify(data.error));
      return data;
    }
    await call("auth/register", {
      username: "offline",
      email: "offline@example.test",
      password: "test-offline-2026",
    });
    await call("careers", { trainerName: "Leandro Dias", nationality: "Brasil" });
    await call("clubs", {
      name: "Norte Atlântico",
      city: "Olinda",
      stadium: "Estádio do Norte",
      primaryColor: "#1c1d24",
      secondaryColor: "#33cc44",
    });
    const initial = await call("leagues/personal");
    assert.equal(initial.fixtures.length, 180);
    const pairs = new Set(initial.fixtures.map((f) => f.home_club_id + "-" + f.away_club_id));
    assert.equal(pairs.size, 180);
    for (const row of initial.standings) {
      const games = initial.fixtures.filter((f) => [f.home_club_id, f.away_club_id].includes(row.clubId));
      assert.equal(new Set(games.map((f) => f.round_number)).size, 18);
      assert.equal(new Set(games.map((f) => f.scheduled_at.slice(0, 10))).size, 18);
    }
    await call("auth/logout", {});
    db = new DatabaseSync(path);
    db.exec("PRAGMA busy_timeout=5000; UPDATE personal_fixtures SET scheduled_at='2001-01-01T00:00:00.000Z'");
    const check = db.prepare("SELECT * FROM personal_seasons WHERE status='finished'");
    const deadline = Date.now() + 180000;
    while (!check.get() && Date.now() < deadline) {
      if (child.exitCode !== null) throw Error("Servidor parou");
      await delay(750);
    }
    const archive = check.get();
    assert.ok(archive);
    const { standings, promoted, relegated } = JSON.parse(archive.archive);
    assert.equal(promoted.length, 3);
    assert.equal(relegated.length, 3);
    for (const row of standings) {
      assert.equal(row.played, 18);
      assert.equal(row.points, 3 * row.won + row.drawn);
      const now = db.prepare("SELECT division FROM personal_clubs WHERE id=?").get(row.clubId);
      assert.equal(
        now.division,
        promoted.includes(row.clubId) ? 1 : relegated.includes(row.clubId) ? 2 : row.division,
      );
    }
    assert.equal(db.prepare("SELECT count(*) n FROM personal_fixtures WHERE status='finished'").get().n, 180);
    assert.equal(
      db.prepare("SELECT count(*) n FROM personal_fixtures WHERE status='scheduled'").get().n,
      180,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM personal_match_events WHERE event_type='final'").get().n,
      180,
    );
    assert.equal(db.prepare("SELECT count(*) n FROM finances WHERE ref LIKE '%:pay'").get().n, 18);
    assert.equal(db.prepare("SELECT count(*) n FROM personal_seasons").get().n, 2);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    await call("auth/login", { email: "offline@example.test", password: "test-offline-2026" });
    const current = await call("leagues/personal");
    assert.equal(current.season.season_number, 2);
    assert.ok(current.standings.every((r) => r.points === 0 && r.played === 0));
  } finally {
    db?.close();
    if (child.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
