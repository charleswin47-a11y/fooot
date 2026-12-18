import { catalog } from "./catalog.js";
export const formations = Object.fromEntries(
  ["4-4-2", "4-3-3", "3-5-2", "4-2-3-1", "3-4-3", "5-3-2", "4-1-4-1"].map((name) => {
    const lines = name.split("-").map(Number);
    return [
      name,
      [
        "GK",
        ...lines.flatMap((count, i) =>
          Array(count).fill(i === 0 ? "DEF" : i === lines.length - 1 ? "FWD" : "MID"),
        ),
      ],
    ];
  }),
);

export function profile(p) {
  const source = catalog[p.catalog_id - 1];
  const seed =
    [...(p.name || "")].reduce((n, c) => n + c.codePointAt(0), 0) * 173 +
    (p.potential ?? 70) * 37 +
    (p.pac ?? 70);
  const attributes = {};
  const groups = {
    fin: ["Finalização", "Cabeceio", "Compostura"],
    pas: ["Passe", "Visão", "Cruzamento", "Decisões", "Trabalho em equipe"],
    dri: ["Drible", "Primeiro toque", "Técnica", "Agilidade"],
    def: ["Marcação", "Desarme", "Posicionamento", "Antecipação", "Concentração"],
    pac: ["Velocidade", "Aceleração"],
    phy: ["Força", "Resistência", "Impulsão", "Determinação", "Liderança"],
  };
  let i = 0;
  for (const [key, labels] of Object.entries(groups))
    for (const label of labels) {
      attributes[label] = Math.min(99, Math.max(1, (p[key] ?? p.overall) - 7 + ((seed * ++i + i * i) % 15)));
    }
  const height = 168 + (seed % 26);
  return {
    ...p,
    sourceClub: source?.sourceClub,
    series: source?.series,
    specialty: source?.specialty,
    fullback: source ? ["RB", "LB"].includes(source.specialty) : p.position === "DEF" && p.pac >= p.def,
    attributes,
    height,
    weight: height - 107 + (seed % 9),
    foot: seed % 4 ? "Direito" : "Esquerdo",
    nationality:
      source?.nationality ?? ["Brasil", "Argentina", "Uruguai", "Brasil", "Portugal", "Colômbia"][seed % 6],
    secondary: p.position === "GK" ? "" : p.position === "MID" ? (seed % 2 ? "DEF" : "FWD") : "MID",
    value: source?.value ?? Math.round((p.overall / 70) ** 5 * (1 + (p.potential - p.overall) / 50) * 850000),
    fitness: p.fitness ?? 100,
    morale: p.morale ?? 75,
  };
}

export function strength(players, minute, pressure) {
  if (!players.length) return { attack: 70, defense: 70, control: 70 };
  let attack = 0,
    defense = 0,
    control = 0;
  for (const p of players) {
    const role = p.role || p.position;
    const fit = role === p.position ? 1 : role === p.secondary ? 0.93 : 0.79;
    const a = p.attributes || {};
    const skills = Object.values(a);
    const technique = skills.length ? skills.reduce((x, y) => x + y, 0) / skills.length : p.overall;
    const age = p.age ?? 24;
    const ageFatigue = age <= 21 ? 0.88 : age >= 31 ? 1.12 : 1;
    const expBonus = age >= 30 ? 1.03 : 1;
    const fatigue =
      ((Math.max(0, minute - (p.entered || 0)) *
        (pressure === 2 ? 0.0026 : 0.0016) *
        (110 - (a.Resistência ?? 70) * 0.45)) /
        80) *
      ageFatigue;
    const factor =
      fit * (p.injury ? 0.7 : 1) * (0.75 + (p.morale ?? 75) / 500 + (p.fitness ?? 100) / 1000 - fatigue);
    const base = p.overall * 0.4 + technique * 0.35;
    attack +=
      (base + 0.25 * (p.fin ?? p.overall)) * factor * ({ FWD: 1.9, MID: 1, DEF: 0.48, GK: 0.1 }[role] ?? 1);
    defense +=
      (base + 0.25 * (p.def ?? p.overall)) * factor * expBonus * ({ GK: 2, DEF: 1.5, MID: 0.62, FWD: 0.15 }[role] ?? 1);
    control += (base + 0.25 * (p.pas ?? p.overall)) * factor * expBonus * (role === "MID" ? 1.7 : 0.62);
  }
  const captain = players.find((p) => p.captain);
  const chemistry = players.reduce((n, p) => n + Math.min(p.appearances || 0, 20), 0) / players.length;
  const cohesion = 1 + chemistry * 0.001 + (captain?.attributes?.Liderança || 0) / 4000;
  return {
    attack: (attack / players.length) * cohesion,
    defense: (defense / players.length) * cohesion,
    control: (control / players.length) * cohesion,
  };
}
