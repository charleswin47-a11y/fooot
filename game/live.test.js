import assert from "node:assert/strict";
import test from "node:test";
import { createMatch, createRoster } from "./match-engine.js";
import { formations, profile, strength } from "./player-engine.js";

test("as sete formações têm 11 vagas e a improvisação reduz o desempenho", () => {
  assert.equal(Object.keys(formations).length, 7);
  for (const positions of Object.values(formations)) {
    assert.equal(positions.length, 11);
    assert.equal(positions.filter((x) => x === "GK").length, 1);
  }
  const p = profile(createRoster(1).at(-1));
  assert.equal(Object.keys(p.attributes).length, 24);
  assert.ok(strength([p], 0, 1).attack > strength([{ ...p, role: "DEF" }], 0, 1).attack);
  assert.ok(strength([p], 0, 1).attack > strength([p], 85, 2).attack);
});

test("as decisões mudam a posse futura e o motor impede reentrada ou sexta troca", () => {
  const roster = createRoster(1).map((p, i) => ({ ...p, id: i + 1 }));
  const bench = [roster[1], roster[6], roster[11], roster[14], roster[15], { ...roster[14], id: 99 }];
  const players = roster.filter((p) => !bench.includes(p));
  const game = createMatch({
    homePlayers: players,
    awayPlayers: players,
    homeName: "A",
    awayName: "B",
    homeBench: bench,
    random: () => 0.98,
  });
  for (let i = 0; i < 10; i++) game.step();
  const old = game.stats.homePossession;
  game.command(0, { tactic: "possession", pressure: 2 });
  game.step();
  assert.ok(game.stats.homePossession > old);
  for (let i = 0; i < 5; i++) game.command(0, { out: players[i].id, incoming: bench[i].id });
  assert.throws(() => game.command(0, { out: players[5].id, incoming: 99 }), /limite/);
  assert.throws(() => game.command(0, { out: players[5].id, incoming: players[1].id }), /inválida/);
  assert.equal(new Set(game.teams[0].players.map((p) => p.id)).size, 11);
  while (game.minute < 90) game.step();
  assert.throws(() => game.command(0, { pressure: 1 }), /indisponível/);
  assert.equal(game.events.filter((e) => e.type === "final").length, 1);
});

test("a identidade de um atleta livre permanece após receber o ID do clube", () => {
  const p = createRoster(null)[2];
  const a = profile({ ...p, id: 1 });
  const b = profile({ ...p, id: 344, club_id: 19 });
  for (const key of ["nationality", "height", "foot", "weight", "attributes", "value"])
    assert.deepEqual(a[key], b[key]);
});

test("500 jogos mantêm placar, finalizações e cronologia coerentes e respondem à qualidade", () => {
  let seed = 202612;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const squad = rating => formations["4-4-2"].map((position, i) => ({
    id: i + 1, name: "Atleta " + i, position, overall: rating, potential: rating,
    fin: rating, phy: rating, def: rating, pas: rating, pac: rating, dri: rating
  }));
  let stronger = 0;
  let weaker = 0;
  for (let i = 0; i < 500; i++) {
    const game = createMatch({
      random, homeName: "A", awayName: "B",
      homePlayers: squad(i % 2 ? 85 : 55),
      awayPlayers: squad(i % 2 ? 55 : 85)
    });
    while (game.minute < 90) game.step();
    let minute = 0;
    const score = { home: 0, away: 0 };
    for (const event of game.events) {
      assert.ok(event.minute >= minute && event.minute <= 90);
      minute = event.minute;
      if (event.type === "goal") score[event.team]++;
      assert.equal(event.homeScore, score.home);
      assert.equal(event.awayScore, score.away);
    }
    for (const side of ["home", "away"]) {
      assert.equal(score[side], game[side+"Score"]);
      assert.ok(score[side] <= game.stats[side+"ShotsOnTarget"]);
      assert.ok(game.stats[side+"ShotsOnTarget"] <= game.stats[side+"Shots"]);
    }
    assert.equal(game.stats.homePossession + game.stats.awayPossession, 100);
    stronger += i % 2 ? score.home : score.away;
    weaker += i % 2 ? score.away : score.home;
  }
  assert.ok(stronger > weaker);
});
