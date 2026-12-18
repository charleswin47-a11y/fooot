import { test } from "node:test";
import assert from "node:assert/strict";
import { shot } from "./duels.js";
import { manage } from "./ai-manager.js";
import { createMatch } from "./match-engine.js";
import { formations } from "./player-engine.js";

function team() {
  return {
    pressure: 1,
    players: formations["4-4-2"].map((position, index) => ({
      position,
      id: index + 1,
      name: "Jogador " + index,
      overall: 70,
      fin: 70,
      def: 70,
      pas: 70,
      phy: 70,
    })),
  };
}

test("OVR de um único jogador altera a conversão das mesmas finalizações no alvo", (t) => {
  function evaluate(striker, keeper) {
    const a = team(),
      b = team();
    a.players[10].overall = striker;
    b.players[0].overall = keeper;
    let goals = 0,
      seed = 123;
    for (let i = 0; i < 10000; i++) {
      // Reset each run so an extra draw for an assist cannot shift later shots.
      seed = Math.imul(i + 1, 2654435761) >>> 0;
      const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
      if (shot(a, b, 45, 1, random).goal) goals++;
    }
    return goals;
  }
  const normal = evaluate(70, 70),
    striker = evaluate(85, 70),
    keeper = evaluate(70, 85);
  t.diagnostic(JSON.stringify({ normal, striker, keeper }));
  assert.ok(striker > normal && normal > keeper);
});

test("bot reage ao placar e substitui o titular com pior condição", () => {
  const home = team().players;
  home[10].injury = 2;
  const game = createMatch({
    homeName: "A",
    awayName: "B",
    homePlayers: home,
    awayPlayers: team().players,
    homeBench: [{ ...home[9], id: 30, overall: 73 }],
    random: () => 0.99,
  });
  while (game.minute < 55) game.step();
  game.teams[1].score = 1;
  manage(game, 0);
  assert.equal(game.teams[0].tactic, "attacking");
  assert.equal(game.teams[0].pressure, 2);
  assert.equal(game.teams[0].players[10].id, 30);
  assert.equal(game.teams[0].subs, 1);
});
