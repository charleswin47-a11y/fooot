import test from "node:test";
import assert from "node:assert/strict";
import { simulateMatch, createRoster } from "./match-engine.js";

test("simulates a complete match with a kickoff and final result", () => {
  const sequence = [0.1, 0.1, 0.99, 0.1];
  let index = 0;
  const result = simulateMatch({
    homeName: "Aurora FC",
    awayName: "Rivais FC",
    random: () => sequence[index++ % sequence.length],
  });

  assert.ok(result.homeScore > 0);
  assert.equal(result.awayScore, 0);
  assert.equal(result.events[0].type, "kickoff");
  assert.equal(result.events.at(-1).type, "final");
  assert.equal(result.events.at(-1).homeScore, result.homeScore);
  assert.equal(result.events.at(-1).awayScore, result.awayScore);
  assert.equal(result.stats.homePossession + result.stats.awayPossession, 100);
});

test("rejects unknown tactics and produces a full roster", () => {
  assert.throws(() => simulateMatch({ homeName: "A", awayName: "B", tactic: "invalid" }), /Tática inválida/);
  const roster = createRoster(7);
  assert.equal(roster.length, 16);
  assert.ok(roster.every((player) => player.clubId === 7 && player.potential >= player.overall));

  const establishedRoster = createRoster(8, 82);
  assert.ok(establishedRoster.every((player) => player.overall >= 76 && player.overall <= 88));
});
