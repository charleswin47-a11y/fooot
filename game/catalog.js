import serieB from "./serie-b-2026.json" with { type: "json" };
import rows from "./serie-a-2026.json" with { type: "json" };

// Persistent catalog IDs: 1–324 for Série A and 325–507 for Série B. Never reorder these rows.
if(rows.length !== 324 || serieB.length !== 183) throw Error("Catálogo de 2026 incompleto.");
const groups = {
  GK: "GK",
  RB: "DEF",
  LB: "DEF",
  CB: "DEF",
  CDM: "MID",
  CM: "MID",
  CAM: "MID",
  RM: "MID",
  LM: "MID",
  LW: "FWD",
  RW: "FWD",
  ST: "FWD",
};
const offsets = {
  GK: [-24, -49, -12, -30, 3, 1],
  CB: [-8, -26, -7, -12, 3, 4],
  RB: [5, -18, 0, 1, -1, -1],
  CDM: [-4, -13, 2, -2, 2, 2],
  CM: [-2, -5, 5, 1, -5, -3],
  CAM: [0, 0, 4, 5, -22, -7],
  RM: [5, -4, 2, 4, -12, -5],
  RW: [6, 0, -2, 5, -32, -6],
  ST: [1, 5, -7, 0, -35, 2],
};
offsets.LB = offsets.RB;
offsets.LM = offsets.RM;
offsets.LW = offsets.RW;
export const catalog = [...rows, ...serieB].map(
  ([sourceClub, name, age, nationality, specialty, overall, potential, value], index) => {
    const rating = offsets[specialty].map((delta, i) =>
      Math.max(10, Math.min(99, overall + delta + ((index * 17 + i * 11) % 5) - 2)),
    );
    const [pac, fin, pas, dri, def, phy] = rating;
    return {
      id: index + 1,
      series: index < rows.length ? "A" : "B",
      sourceClub,
      name,
      age,
      nationality,
      specialty,
      overall,
      potential,
      value,
      position: groups[specialty],
      pac,
      fin,
      pas,
      dri,
      def,
      phy,
      price: value,
      wage: Math.round(2500 * (overall / 65) ** 5),
    };
  },
);
export function available(db) {
  const signed = new Set(
    db
      .prepare("SELECT catalog_id FROM players WHERE catalog_id IS NOT NULL")
      .all()
      .map((r) => r.catalog_id),
  );
  return catalog.filter((p) => !signed.has(p.id));
}
