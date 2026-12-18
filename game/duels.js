// All ratings are on the game's 1–99 scale. The collective phase creates
// chances. These individual duels decide who shoots and how the chance ends.
export function effective(p, minute, pressure = 1) {
  const time = Math.max(0, minute - (p.entered || 0));
  const fatigue = (time * (0.13 + pressure * 0.03) * (110 - (p.phy ?? 70) * 0.45)) / 80;
  const role = p.role || p.position;
  const fit = role === p.position ? 1 : role === p.secondary ? 0.93 : 0.79;
  return Math.max(
    1,
    (p.overall - fatigue - (100 - (p.fitness ?? 100)) * 0.21 + ((p.morale ?? 75) - 75) * 0.09) *
      fit *
      (p.injury ? 0.7 : 1),
  );
}

function pick(players, weight, random) {
  if (!players.length) return undefined;
  const weights = players.map(weight);
  let target = random() * weights.reduce((a, b) => a + b, 0);
  return players.find((p, i) => (target -= weights[i]) <= 0) || players.at(-1);
}

export function shot(t, other, minute, ratio, random) {
  const outfield = t.players.filter((p) => (p.role || p.position) !== "GK");
  const scorer = pick(
    outfield,
    (p) =>
      (({ FWD: 6, MID: 2, DEF: 0.7 })[p.role || p.position] || 1) *
      Math.max(1, p.fin ?? p.overall) *
      effective(p, minute, t.pressure),
    random,
  );
  const keeper = other.players.find((p) => p.position === "GK");
  const defenders = other.players.filter((p) => (p.role || p.position) === "DEF");
  const marker = pick(defenders, (p) => Math.max(1, p.def ?? p.overall), random);
  const quality = (p, skill, pressure) =>
    p ? effective(p, minute, pressure) * 0.7 + (p[skill] ?? p.overall) * 0.3 : 70;
  const finish = quality(scorer, "fin", t.pressure);
  const goalkeeping = quality(keeper, "def", other.pressure);
  const marking = quality(marker, "def", other.pressure);
  const probability = Math.min(
    0.65,
    Math.max(0.06, 0.29 * Math.sqrt(ratio) + (finish - goalkeeping) * 0.005 + (finish - marking) * 0.003),
  );
  const goal = random() < probability;
  const assist =
    goal && outfield.length > 1 && random() < 0.78
      ? pick(
          outfield.filter((p) => p !== scorer),
          (p) =>
            Math.max(1, p.pas ?? p.overall) *
            effective(p, minute, t.pressure) *
            ((p.role || p.position) === "MID" ? 2 : 1),
          random,
        )
      : undefined;
  return { goal, scorer, assist, keeper, marker };
}
