import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import os from "node:os";
import path from "node:path";
import { io as createSocketClient } from "socket.io-client";
import test from "node:test";
import { fileURLToPath } from "node:url";

const projectDirectory = path.dirname(fileURLToPath(import.meta.url));

async function unusedPort() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => (error ? reject(error) : resolve())));
  return port;
}

async function startServer(directory, port) {
  const child = spawn(process.execPath, [path.join(projectDirectory, "server.js")], {
    cwd: projectDirectory,
    env: {
      ...process.env,
      FMO_INTERVAL_MS: "35",
      PORT: String(port),
      FMO_DB_PATH: path.join(directory, "game.sqlite"),
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Server exited during startup with code ${child.exitCode}.`);
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return { child, baseUrl };
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  child.kill();
  throw new Error("Server did not become ready.");
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  child.kill();
  await Promise.race([once(child, "exit"), new Promise((resolve) => setTimeout(resolve, 3000))]);
}

async function request(baseUrl, route, { method = "GET", body, cookie } = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: response.status,
    body: await response.json(),
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}

function waitForSocketEvent(socket, eventName, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handleEvent);
      reject(new Error(`Timed out waiting for Socket.IO event "${eventName}".`));
    }, timeoutMs);
    const handleEvent = (payload) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(eventName, handleEvent);
  });
}

test("persists managers, schedules leagues, updates connected standings and prevents duplicate club claims", async () => {
  const dataDirectory = await mkdtemp(path.join(os.tmpdir(), "fmo-alpha-"));
  const port = await unusedPort();
  let server = await startServer(dataDirectory, port);
  const sockets = [];

  try {
    const firstRegistration = await request(server.baseUrl, "/api/auth/register", {
      method: "POST",
      body: { username: "manager_one", email: "one@example.test", password: "passphrase-one" },
    });
    const firstCookie = firstRegistration.cookie;
    assert.equal(firstRegistration.status, 201);

    const career = await request(server.baseUrl, "/api/careers", {
      method: "POST",
      cookie: firstCookie,
      body: { trainerName: "Joao Silva", nationality: "Brasil" },
    });
    assert.equal(career.status, 201);
    assert.deepEqual(
      career.body.careers.map((item) => item.type),
      ["trainer"],
    );

    const created = await request(server.baseUrl, "/api/clubs", {
      method: "POST",
      cookie: firstCookie,
      body: {
        name: "Aurora FC",
        city: "Sao Paulo",
        stadium: "Arena Aurora",
        primaryColor: "#ccff55",
        secondaryColor: "#17351f",
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.club.city, "Sao Paulo");
    assert.equal(created.body.club.stadium, "Arena Aurora");
    assert.equal(created.body.club.primary_color, "#ccff55");
    assert.equal(created.body.roster.length, 16);
    const team = await request(server.baseUrl, "/api/team", { cookie: firstCookie });
    assert.equal(team.body.lineup.length, 11);
    assert.equal(team.body.bench.length, 5);
    assert.equal(new Set(team.body.lineup.map((slot) => slot.player.id)).size, 11);
    assert.equal(team.body.lineup.filter((slot) => slot.position === "GK").length, 1);
    const personalLeague = await request(server.baseUrl, "/api/leagues/personal", { cookie: firstCookie });
    assert.equal(personalLeague.body.standings.length, 20);
    assert.equal(personalLeague.body.standings.filter((row) => row.division === 1).length, 10);
    assert.equal(personalLeague.body.standings.filter((row) => row.division === 2).length, 10);
    assert.equal(personalLeague.body.fixtures.length, 180);
    assert.equal(personalLeague.body.club.division, 2);

    const replacement = team.body.bench.find((player) => player.position === "DEF");
    let replacedDefender = false;
    const lineupSlots = team.body.lineup.map((slot) => {
      const playerId = slot.position === "DEF" && !replacedDefender ? replacement.id : slot.player.id;
      if (slot.position === "DEF") replacedDefender = true;
      return { slot: slot.slot, playerId };
    });
    const lineupSaved = await request(server.baseUrl, "/api/team/lineup", {
      method: "PUT",
      cookie: firstCookie,
      body: { formation: "4-4-2", slots: lineupSlots },
    });
    assert.equal(lineupSaved.status, 200);
    assert.equal(lineupSaved.body.lineup.find((slot) => slot.position === "DEF").player.id, replacement.id);
    const duplicateLineup = await request(server.baseUrl, "/api/team/lineup", {
      method: "PUT",
      cookie: firstCookie,
      body: {
        formation: "4-4-2",
        slots: lineupSlots.map((slot, index) => ({
          ...slot,
          playerId: index ? slot.playerId : lineupSlots[1].playerId,
        })),
      },
    });
    assert.equal(duplicateLineup.status, 400);

    const secondRegistration = await request(server.baseUrl, "/api/auth/register", {
      method: "POST",
      body: { username: "manager_two", email: "two@example.test", password: "passphrase-two" },
    });
    await request(server.baseUrl, "/api/careers", {
      method: "POST",
      cookie: secondRegistration.cookie,
      body: { trainerName: "Ana Costa", nationality: "Brasil" },
    });
    const available = await request(server.baseUrl, "/api/clubs/available", {
      cookie: secondRegistration.cookie,
    });
    assert.equal(available.body.clubs.length, 5);
    const selected = available.body.clubs[0];
    const assumed = await request(server.baseUrl, "/api/clubs/assume", {
      method: "POST",
      cookie: secondRegistration.cookie,
      body: { clubId: selected.id },
    });
    assert.equal(assumed.status, 201);
    assert.equal(assumed.body.club.name, selected.name);
    assert.equal(assumed.body.roster.length, 16);
    const secondPersonalLeague = await request(server.baseUrl, "/api/leagues/personal", {
      cookie: secondRegistration.cookie,
    });
    assert.notEqual(secondPersonalLeague.body.league.id, personalLeague.body.league.id);
    assert.notEqual(secondPersonalLeague.body.standings[0].clubId, personalLeague.body.standings[0].clubId);

    const calendar = await request(server.baseUrl, "/api/leagues/general", {
      cookie: secondRegistration.cookie,
    });
    assert.equal(calendar.body.standings.length, 2);
    assert.equal(calendar.body.fixtures.length, 2);

    for (const cookie of [firstCookie, secondRegistration.cookie]) {
      const socket = createSocketClient(server.baseUrl, {
        extraHeaders: { Cookie: cookie },
        transports: ["websocket"],
      });
      sockets.push(socket);
      await waitForSocketEvent(socket, "connect");
    }
    const firstTableUpdate = waitForSocketEvent(sockets[0], "league:standings:update");
    const secondTableUpdate = waitForSocketEvent(sockets[1], "league:standings:update");
    const startedEvent = waitForSocketEvent(sockets[1], "match:started");
    const matchEvent = waitForSocketEvent(sockets[1], "match:event");
    const secondFinishedMatch = waitForSocketEvent(sockets[1], "match:finished", 30000);
    const played = await request(server.baseUrl, `/api/fixtures/${calendar.body.fixtures[0].id}/play`, {
      method: "POST",
      cookie: secondRegistration.cookie,
      body: { tactic: "balanced" },
    });
    assert.equal(played.status, 202);
    const liveGames = await request(server.baseUrl, "/api/matches", { cookie: secondRegistration.cookie });
    assert.ok(
      liveGames.body.matches.some((match) => match.competition === "general" && match.status === "live"),
    );
    const playing = liveGames.body.matches.find((m) => m.competition === "general" && m.status === "live");
    const control = playing.control;
    const sub = control.bench.find((p) => p.position === "FWD");
    const out = playing.lineups[control.side].find((p) => p.position === "FWD");
    const change = { incoming: sub.id, out: out.id, tactic: "attacking", pressure: 2 };
    const instruct = () =>
      request(server.baseUrl, "/api/control/general/" + playing.id, {
        method: "POST",
        cookie: secondRegistration.cookie,
        body: change,
      });
    assert.equal((await instruct()).status, 200);
    assert.equal((await instruct()).status, 400);
    const [firstUpdate, secondUpdate, started, firstMatchEvent, finishedEvent] = await Promise.all([
      firstTableUpdate,
      secondTableUpdate,
      startedEvent,
      matchEvent,
      secondFinishedMatch,
    ]);
    assert.equal(firstUpdate.leagueId, calendar.body.league.id);
    assert.equal(secondUpdate.standings.length, 2);
    assert.equal(started.status, "live");
    assert.equal(firstMatchEvent.fixtureId, calendar.body.fixtures[0].id);
    assert.equal(finishedEvent.fixtureId, calendar.body.fixtures[0].id);
    const updatedTable = await request(server.baseUrl, "/api/leagues/general", { cookie: firstCookie });
    assert.equal(
      updatedTable.body.standings.reduce((total, row) => total + row.played, 0),
      2,
    );
    assert.ok(updatedTable.body.standings.some((row) => row.points > 0));

    const finalGames = await request(server.baseUrl, "/api/matches", { cookie: firstCookie });
    const finished = finalGames.body.matches.find((m) => m.competition === "general" && m.id === playing.id);
    assert.ok(finished.lineups[control.side].some((p) => p.id === sub.id));
    assert.ok(
      finished.lineups[control.side === "home" ? "away" : "home"].some((p) => p.id === replacement.id),
    );
    assert.equal(finished.events.filter((e) => e.type === "substitution").length, 1);
    assert.equal(
      (
        await request(server.baseUrl, "/api/fixtures/" + playing.id + "/play", {
          method: "POST",
          cookie: firstCookie,
          body: { tactic: "balanced" },
        })
      ).status,
      409,
    );
    const privateLeagueResponse = await request(server.baseUrl, "/api/leagues", {
      method: "POST",
      cookie: firstCookie,
      body: { name: "Liga dos Managers" },
    });
    const privateLeague = privateLeagueResponse.body.leagues.find((league) => league.kind === "private");
    assert.ok(privateLeague);
    await request(server.baseUrl, "/api/leagues/join", {
      method: "POST",
      cookie: secondRegistration.cookie,
      body: { inviteCode: privateLeague.invite_code },
    });
    const privateFixtures = await request(server.baseUrl, `/api/leagues/${privateLeague.id}/fixtures`, {
      cookie: secondRegistration.cookie,
    });
    const privateStandings = await request(server.baseUrl, `/api/leagues/${privateLeague.id}/standings`, {
      cookie: secondRegistration.cookie,
    });
    assert.equal(privateFixtures.body.fixtures.length, 2);
    assert.equal(privateStandings.body.standings.length, 2);

    const business = async (cookie, body) =>
      request(server.baseUrl, "/api/market", { cookie, method: body ? "POST" : "GET", body });
    const seller = secondRegistration.cookie;
    const before = (await business(firstCookie)).body;
    const beforeSeller = (await business(seller)).body;
    assert.equal(before.budget,before.club.balance-before.reserve);
    const starter=before.rivals.find(p=>p.slot&&p.position==="MID");
    assert.ok(starter&&!starter.listed);
    const unsolicited={action:"offer",id:starter.id,seller:starter.club_id,wage:starter.wage,duration:36,price:250000};
    assert.equal((await business(firstCookie,unsolicited)).status,200);
    const pendingStarter=(await business(seller)).body.offers[0];
    assert.equal((await business(seller,{action:"reject",id:pendingStarter.id})).status,200);
    const sale = beforeSeller.players.find((p) => !p.slot && p.position === "FWD");
    assert.ok(before.finances.some((f) => f.label === "Folha salarial"));
    assert.ok(beforeSeller.finances.some((f) => f.label === "Folha salarial"));
    assert.equal((await business(firstCookie, { action: "list", id: sale.id })).status, 409);
    assert.equal((await business(seller, { action: "list", id: sale.id })).status, 200);
    const proposal = { seller:beforeSeller.club.id, action: "offer", id: sale.id, wage: sale.wage, duration: 36, price: 125000 };
    assert.equal((await business(firstCookie, proposal)).status, 200);
    assert.equal((await business(firstCookie, proposal)).status, 409);
    const offer = (await business(seller)).body.offers[0];
    assert.equal((await business(seller, { action: "counter", id: offer.id, price: 150000 })).status, 200);
    const accept = { action: "accept", id: offer.id };
    assert.equal((await business(firstCookie, accept)).status, 200);
    assert.equal((await business(firstCookie, accept)).status, 409);
    const after = (await business(firstCookie)).body;
    const afterSeller = (await business(seller)).body;
    assert.equal(after.club.balance, before.club.balance - 150000);
    assert.equal(afterSeller.club.balance, beforeSeller.club.balance + 150000);
    assert.ok(!afterSeller.players.some((p) => p.id === sale.id));
    assert.equal(after.players.find((p) => p.id === sale.id).contract, 36);
    assert.equal(after.catalog.length, 507);
    assert.equal(new Set(after.catalog.map((p) => p.sourceClub)).size, 40);
    assert.equal(after.catalog.filter(p=>p.series==="A").length,324);
    assert.equal(after.catalog.filter(p=>p.series==="B").length,183);
    const star = after.catalog.find((p) => p.name === "Estêvão Willian");
    assert.equal(star.potential, 92);
    assert.equal(
      (
        await business(firstCookie, {
          action: "bidCatalog",
          id: star.id,
          wage: star.wage,
          duration: 36,
          price: star.price,
        })
      ).status,
      409,
    );
    const athlete = after.catalog.find((p) => p.name === "Matías Viña");
    const buy = { action: "bidCatalog", id: athlete.id, wage: athlete.wage, duration: 36, price: athlete.price };
    assert.equal((await business(firstCookie,{...buy,price:1})).body.status,"rejected");
    assert.equal((await business(firstCookie,{...buy,price:Math.round(athlete.price*0.8)})).body.status,"counter");
    assert.equal((await business(firstCookie)).body.club.balance,after.club.balance);
    assert.equal((await business(firstCookie,{...buy,price:after.budget})).status,409);
    assert.equal((await business(firstCookie, buy)).status, 200);
    assert.equal((await business(seller, buy)).status, 409);
    assert.equal((await business(seller)).body.catalog.length, 506);
    const jordi=after.catalog.find(p=>p.name==="Jordi"&&p.sourceClub==="Novorizontino");
    assert.equal(jordi.id,325);
    const buyB={action:"bidCatalog",price:jordi.price,id:jordi.id,wage:jordi.wage,duration:36};
    assert.equal((await business(firstCookie,buyB)).status,200);
    assert.equal((await business(seller,buyB)).status,409);
    const agent = after.agents[0];
    const sign = { action: "bidGenerated",price:Math.ceil(agent.price*1.2), id: agent.id, wage: agent.wage, duration: 54 };
    assert.equal((await business(firstCookie, sign)).status, 200);
    assert.equal((await business(firstCookie, sign)).status, 409);
    await stopServer(server.child);
    const databasePath = path.join(dataDirectory, "game.sqlite");
    const database = new DatabaseSync(databasePath);
    const personalIds = database
      .prepare("SELECT id, name, division, is_user FROM personal_clubs WHERE league_id = ? ORDER BY id")
      .all(personalLeague.body.league.id);
    const fastForward = database.prepare(`
      SELECT f.id, home.id AS home_id, away.id AS away_id
      FROM personal_fixtures f
      JOIN personal_clubs home ON home.id = f.home_club_id
      JOIN personal_clubs away ON away.id = f.away_club_id
      WHERE f.season_id = ? AND f.round_number < 18
    `);
    const seasonId = personalLeague.body.season.id;
    for (const fixture of fastForward.all(seasonId)) {
      const topTeams = [12, 13];
      const bottomTeams = [1, 2];
      let homeScore = 1;
      let awayScore = 1;
      if (topTeams.includes(fixture.home_id) && !topTeams.includes(fixture.away_id))
        [homeScore, awayScore] = [3, 0];
      else if (topTeams.includes(fixture.away_id) && !topTeams.includes(fixture.home_id))
        [homeScore, awayScore] = [0, 3];
      else if (bottomTeams.includes(fixture.home_id) && !bottomTeams.includes(fixture.away_id))
        [homeScore, awayScore] = [0, 3];
      else if (bottomTeams.includes(fixture.away_id) && !bottomTeams.includes(fixture.home_id))
        [homeScore, awayScore] = [3, 0];
      database
        .prepare(
          `
        UPDATE personal_fixtures SET status = 'finished', home_score = ?, away_score = ?, live_minute = 90
        WHERE id = ?
      `,
        )
        .run(homeScore, awayScore, fixture.id);
    }
    database.close();
    server = await startServer(dataDirectory, port);
    const login = await request(server.baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "one@example.test", password: "passphrase-one" },
    });
    const dashboard = await request(server.baseUrl, "/api/dashboard", { cookie: login.cookie });
    assert.equal(login.status, 200);
    assert.equal(dashboard.body.club.name, "Aurora FC");
    assert.equal(dashboard.body.club.stadium, "Arena Aurora");
    assert.equal(dashboard.body.roster.length, 20);
    assert.equal(
      dashboard.body.generalCompetition.standings.reduce((total, row) => total + row.played, 0),
      2,
    );
    assert.equal(dashboard.body.club.balance, after.club.balance - Math.ceil(agent.price*1.2) - athlete.price - jordi.price);
    const migrated = (await business(login.cookie)).body;
    assert.equal(migrated.catalog.length, 505);
    const acquired=migrated.players.find(p=>p.catalog_id===jordi.id);
    assert.equal(acquired.series,"B");
    assert.equal(acquired.overall,71);
    assert.equal(acquired.value,450000);
    const signed = migrated.players.find((p) => p.catalog_id === athlete.id);
    for (const key of [
      "overall",
      "potential",
      "name",
      "nationality",
      "age",
      "specialty",
      "sourceClub",
      "value",
    ])
      assert.equal(signed[key], athlete[key]);
    assert.equal(dashboard.body.roster.filter((p) => p.id === sale.id).length, 1);
    const finalRound = await request(server.baseUrl, "/api/leagues/personal", { cookie: login.cookie });
    const lastUserFixture = finalRound.body.fixtures.find(
      (fixture) =>
        fixture.round_number === 18 &&
        (fixture.home_club_id === finalRound.body.club.id ||
          fixture.away_club_id === finalRound.body.club.id),
    );
    const personalSocket = createSocketClient(server.baseUrl, {
      extraHeaders: { Cookie: login.cookie },
      transports: ["websocket"],
    });
    sockets.push(personalSocket);
    await waitForSocketEvent(personalSocket, "connect");
    const personalFinished = waitForSocketEvent(personalSocket, "personal:standings:update", 30000);
    const finalRoundResult = await request(
      server.baseUrl,
      `/api/personal-fixtures/${lastUserFixture.id}/play`,
      {
        method: "POST",
        cookie: login.cookie,
        body: {},
      },
    );
    assert.equal(finalRoundResult.status, 202);
    await personalFinished;
    const nextSeason = await request(server.baseUrl, "/api/leagues/personal", { cookie: login.cookie });
    assert.equal(nextSeason.body.season.season_number, 2);
    const history = await request(server.baseUrl, "/api/history", { cookie: login.cookie });
    assert.equal(history.body[0].standings.length, 20);
    assert.equal(history.body[0].promoted.length, 2);
    assert.ok(nextSeason.body.standings.every((row) => row.points === 0));
    const changedDivisions = new Map(personalIds.map(({ id }) => [id, null]));
    const stateDb = new DatabaseSync(databasePath);
    stateDb
      .prepare("SELECT id, division FROM personal_clubs WHERE league_id = ?")
      .all(personalLeague.body.league.id)
      .forEach((club) => changedDivisions.set(club.id, club.division));
    stateDb.close();
    assert.equal(changedDivisions.get(12), 1);
    assert.equal(changedDivisions.get(13), 1);
    assert.equal(changedDivisions.get(1), 2);
    assert.equal(changedDivisions.get(2), 2);
    const finishShared = waitForSocketEvent(personalSocket, "league:season:finished", 30000);
    const returnGame = calendar.body.fixtures.find((f) => f.id !== playing.id);
    const kick = await request(server.baseUrl, "/api/fixtures/" + returnGame.id + "/play", {
      method: "POST",
      cookie: login.cookie,
      body: { tactic: "counter" },
    });
    assert.equal(kick.status, 202);
    const transition = await finishShared;
    const online = (await request(server.baseUrl, "/api/leagues/general", { cookie: login.cookie })).body;
    assert.equal(online.season.year, calendar.body.season.year + 1);
    assert.ok(online.standings.every((r) => r.played === 0));
    assert.equal(online.fixtures.length, 2);
    const stats = (await request(server.baseUrl, "/api/statistics", { cookie: login.cookie })).body;
    assert.equal(stats.history.length, 1);
    assert.equal(stats.history[0].champion.clubId, transition.champion.clubId);
    assert.equal(
      stats.history[0].standings.reduce((n, r) => n + r.goalsFor, 0),
      stats.history[0].scorers.reduce((n, r) => n + r.goals, 0),
    );
    const temporary = (await business(seller)).body.players.find((p) => !p.slot && p.position === "MID");
    assert.equal((await business(seller, { action: "list", id: temporary.id })).status, 200);
    assert.equal((await business(login.cookie, { ...proposal, id: temporary.id, loan: true })).status, 200);
    const pending = (await business(seller)).body.offers[0];
    assert.equal((await business(seller, { action: "accept", id: pending.id })).status, 200);
    assert.equal(
      (await business(login.cookie)).body.players.find((p) => p.id === temporary.id).loan_games,
      6,
    );
    const games = nextSeason.body.fixtures.filter((f) =>
      [f.home_club_id, f.away_club_id].includes(nextSeason.body.club.id),
    );
    for (const f of games.slice(0, 6)) {
      const done = waitForSocketEvent(personalSocket, "personal:standings:update", 30000);
      const start = await request(server.baseUrl, "/api/personal-fixtures/" + f.id + "/play", {
        method: "POST",
        cookie: login.cookie,
        body: { tactic: "possession" },
      });
      assert.equal(start.status, 202);
      if (f === games[0]) {
        const other = await request(server.baseUrl, "/api/control/personal/" + f.id, {
          method: "POST",
          cookie: seller,
          body: { pressure: 2 },
        });
        assert.equal(other.status, 400);
        const own = await request(server.baseUrl, "/api/control/personal/" + f.id, {
          method: "POST",
          cookie: login.cookie,
          body: { pressure: 2 },
        });
        assert.equal(own.status, 200);
      }
      await done;
    }
    const returned = (await business(seller)).body.players.find((p) => p.id === temporary.id);
    assert.equal(returned.loan_owner, null);
    assert.equal(returned.club_id, assumed.body.club.id);
    assert.ok(!(await business(login.cookie)).body.players.some((p) => p.id === temporary.id));
    assert.ok((await business(login.cookie)).body.history.some((h) => h.kind === "Retorno"));
    const disconnect = waitForSocketEvent(personalSocket, "disconnect");
    await request(server.baseUrl, "/api/auth/logout", { method: "POST", cookie: login.cookie, body: {} });
    await disconnect;
    assert.equal((await business(login.cookie)).status, 401);
  } finally {
    sockets.forEach((socket) => socket.disconnect());
    await stopServer(server.child);
    await rm(dataDirectory, { recursive: true, force: true });
  }
});
