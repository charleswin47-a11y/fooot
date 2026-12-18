import { shot } from "./duels.js";
import { strength, profile } from "./player-engine.js";
const TACTICS = {
  balanced: { attack: 1, defense: 1, control: 1 },
  attacking: { attack: 1.24, defense: 0.78, control: 0.98 },
  defensive: { attack: 0.78, defense: 1.24, control: 1.02 },
  possession: { attack: 0.96, defense: 1, control: 1.24 },
  counter: { attack: 1.12, defense: 1.08, control: 0.84 },
};

const NAMES = [
  "Davi",
  "Lucas",
  "Mateus",
  "Rafael",
  "Caio",
  "Bruno",
  "Enzo",
  "Theo",
  "Gabriel",
  "Pedro",
  "Nicolas",
  "Arthur",
  "Joao",
  "Vitor",
  "Felipe",
  "Andre",
];

export function createRoster(clubId, rating = null) {
  const positions = [
    "GK",
    "GK",
    "DEF",
    "DEF",
    "DEF",
    "DEF",
    "DEF",
    "MID",
    "MID",
    "MID",
    "MID",
    "MID",
    "FWD",
    "FWD",
    "FWD",
    "FWD",
  ];
  return positions.map((position, index) => {
    const overall =
      rating === null
        ? 58 + Math.floor(Math.random() * 25)
        : Math.max(50, Math.min(90, rating - 6 + Math.floor(Math.random() * 13)));
    return {
      clubId,
      name: `${NAMES[index]} ${["Silva", "Pereira", "Alves", "Moura", "Faria", "Costa", "Rios", "Pinto", "Santos", "Oliveira", "Freitas", "Paiva", "Barros", "Reis", "Montes", "Brito"][Math.floor(Math.random() * 16)]}`,
      position,
      age: 18 + Math.floor(Math.random() * 15),
      overall,
      potential: Math.min(95, overall + 5 + Math.floor(Math.random() * 15)),
      pac: Math.min(99, overall + Math.floor(Math.random() * 15)),
      fin: Math.min(99, overall + Math.floor(Math.random() * 15)),
      pas: Math.min(99, overall + Math.floor(Math.random() * 15)),
      dri: Math.min(99, overall + Math.floor(Math.random() * 15)),
      def: Math.min(99, overall + Math.floor(Math.random() * 15)),
      phy: Math.min(99, overall + Math.floor(Math.random() * 15)),
    };
  });
}

export const availableTactics = Object.keys(TACTICS);

export function createMatch(options) {
  const { homeName, awayName, random = Math.random } = options;
  const teams = ["home", "away"].map((side, i) => {
    const tactic = options[side + "Tactic"] ?? (!i ? options.tactic : null) ?? "balanced";
    if (!availableTactics.includes(tactic)) throw Error("Tática inválida.");
    const players = options[side + "Players"] ?? (i ? [] : options.players || []);
    return {
      side,
      formation: players[0]?.formation,
      name: i ? awayName : homeName,
      tactic,
      pressure: 1,
      players: players.map(profile),
      bench: (options[side + "Bench"] || []).map(profile),
      subs: 0,
      score: 0,
      ball: 0,
    };
  });
  const stats = { homePossession: 50, awayPossession: 50 };
  for (const t of teams)
    for (const k of ["Shots", "ShotsOnTarget", "Corners", "Fouls", "Cards", "Offsides"])
      stats[t.side + k] = 0;
  const events = [];
  let minute = -1;
  function emit(type, text, t, extra = {}) {
    events.push({
      minute,
      type,
      text,
      team: t?.side,
      homeScore: teams[0].score,
      awayScore: teams[1].score,
      ...extra,
    });
  }
  function command(index, { tactic, pressure, out, incoming, delegated }) {
    const t = teams[index];
    if (!t || minute >= 90) throw Error("Partida indisponível.");
    if (delegated !== undefined) {
      if (typeof delegated !== "boolean") throw Error("Comando inválido.");
      t.delegated = delegated;
      emit("manager", t.name + (delegated ? " entregou o comando à IA." : " retomou o comando manual."), t);
      return;
    }
    if (tactic !== undefined && !availableTactics.includes(tactic)) throw Error("Tática inválida.");
    if (pressure !== undefined && ![0, 1, 2].includes(pressure)) throw Error("Pressão inválida.");
    if (out !== undefined || incoming !== undefined) {
      const i = t.players.findIndex((p) => p.id === out),
        j = t.bench.findIndex((p) => p.id === incoming);
      if (i < 0 || j < 0 || t.subs >= 5) throw Error("Substituição inválida ou limite atingido.");
      const old = t.players[i],
        replacement = t.bench[j];
      if ((old.position === "GK") !== (replacement.position === "GK"))
        throw Error("Troque o goleiro por outro goleiro.");
      (t.removed ??= []).push({ ...old, left: minute });
      t.players[i] = {
        ...replacement,
        captain: old.captain,
        role: old.role || old.position,
        entered: minute,
      };
      t.bench.splice(j, 1);
      t.subs++;
      emit("substitution", t.name + ": entra " + replacement.name + ", sai " + old.name, t, {
        out,
        incoming,
      });
    }
    if (tactic !== undefined || pressure !== undefined) {
      t.tactic = tactic ?? t.tactic;
      t.pressure = pressure ?? t.pressure;
      emit("tactic", t.name + " ajustou a estratégia.", t);
    }
  }
  function setPiece(t, kind) {
    const kickers = t.players.filter((p) => p.position !== "GK");
    if (!kickers.length) return;
    const penalty = kind === "penalty",
      corner = kind === "corner";
    const kicker =
      kickers.find((p) => p[kind]) || kickers.sort((a, b) => (corner ? b.pas - a.pas : b.fin - a.fin))[0];
    const scorer = corner
      ? kickers.filter((p) => p !== kicker).sort((a, b) => b.attributes.Cabeceio - a.attributes.Cabeceio)[0]
      : kicker;
    if (!scorer) return;
    const label = penalty ? "Pênalti" : corner ? "Escanteio" : "Falta";
    emit(kind, label + " · " + kicker.name + " cobra para " + t.name, t);
    if (corner && random() > 0.35) return;
    stats[t.side + "Shots"]++;
    const skill = corner
      ? (kicker.attributes.Cruzamento + scorer.attributes.Cabeceio) / 2
      : (kicker.fin + kicker.attributes.Compostura) / 2;
    if (random() > (penalty ? 0.9 : 0.46)) return;
    stats[t.side + "ShotsOnTarget"]++;
    if (random() < ((penalty ? 0.8 : 0.18) * skill) / 75) {
      t.score++;
      emit("goal", "GOL! " + scorer.name + " · " + t.name, t, {
        scorer: scorer.id,
        scorerName: scorer.name,
        assist: corner ? kicker.id : null,
      });
    } else emit("save", "Defesa na cobrança de " + kicker.name, t);
  }
  function step() {
    if (minute >= 90) return;
    minute++;
    if (!minute) return emit("kickoff", "Bola rolando!");
    const [h, a] = teams.map((t) => strength(t.players, minute, t.pressure));
    const weights = teams.map(
      (t, i) => (i ? a : h).control * TACTICS[t.tactic].control * (0.94 + t.pressure * 0.06) * (i ? 1 : 1.05),
    );
    const share = weights[0] / (weights[0] + weights[1] || 1);
    stats.homePossession = Math.round(share * 100);
    stats.awayPossession = 100 - stats.homePossession;
    if (random() < 0.2) {
      const i = random() < share ? 0 : 1,
        t = teams[i],
        other = teams[1 - i];
      const ratio =
        (((i ? a : h).attack * TACTICS[t.tactic].attack) /
          Math.max(1, (i ? h : a).defense * TACTICS[other.tactic].defense)) *
        (i ? 1 : 1.07);
      const chance = random();
      if (chance < 0.15) {
        stats[other.side + "Fouls"]++;
        const card = random() < 0.18 + 0.09 * other.pressure;
        const culpritPool = other.players.filter((p) => p.position !== "GK");
        const culprit = culpritPool.length ? culpritPool[Math.floor(random() * culpritPool.length)] : null;
        if (card && culprit) {
          stats[other.side + "Cards"]++;
          culprit.yellows = (culprit.yellows || 0) + 1;
          const directRed = random() < 0.08 + 0.04 * other.pressure;
          if (directRed || culprit.yellows >= 2) {
            const idx = other.players.indexOf(culprit);
            if (idx >= 0) other.players.splice(idx, 1);
            emit(
              "red",
              (directRed ? "Cartão vermelho direto · " : "Segundo amarelo · ") + culprit.name + " expulso (" + other.name + ")",
              other,
              { playerId: culprit.id },
            );
          } else {
            emit("card", "Cartão amarelo · " + culprit.name + " (" + other.name + ")", other, { playerId: culprit.id });
          }
        } else {
          emit("foul", "Falta · " + other.name, other);
        }
        if (chance < 0.014) setPiece(t, "penalty");
        else if (chance < 0.065) setPiece(t, "freeKick");
        else if (chance > 0.132 && t.players.length) {
          const hurt = t.players[Math.floor(random() * t.players.length)];
          if (!hurt.injury) {
            const severities = [
              { level: 2, label: "Leve", diag: "Fadiga muscular" },
              { level: 2, label: "Leve", diag: "Contusão" },
              { level: 3, label: "Moderada", diag: "Distensão muscular" },
              { level: 4, label: "Grave", diag: "Torção no tornozelo" },
            ];
            const pick = severities[Math.floor(random() * severities.length)];
            hurt.injury = pick.level;
            emit("injury", `Lesão (${pick.label}) · ${hurt.name} — ${pick.diag}.`, t, { playerId: hurt.id });
          }
        }
      } else if (chance < 0.2) {
        stats[t.side + "Offsides"]++;
        emit("offside", "Impedimento de " + t.name, t);
      } else {
        stats[t.side + "Shots"]++;
        if (chance > Math.max(0.35, 0.99 - 0.32 * ratio)) {
          stats[t.side + "ShotsOnTarget"]++;
          const { goal, scorer, assist, keeper, marker } = shot(t, other, minute, ratio, random);
          if (goal) {
            if (random() < 0.12) emit("var", "VAR revisando lance de gol de " + t.name + "… Gol confirmado!", t);
            t.score++;
            emit(
              "goal",
              "GOL! " +
                (scorer?.name || t.name) +
                " · " +
                t.name +
                (assist ? " · Passe de " + assist.name : ""),
              t,
              { scorer: scorer?.id, scorerName: scorer?.name, assist: assist?.id, assistName: assist?.name },
            );
          } else
            emit("save", "Defesa de " + (keeper?.name || other.name), other, {
              keeper: keeper?.id,
              shooter: scorer?.id,
              marker: marker?.id,
            });
        } else if (chance < 0.26) {
          emit("post", "Na trave! " + t.name + " quase marca.", t);
        } else if (chance < 0.38) {
          stats[t.side + "Corners"]++;
          setPiece(t, "corner");
        } else emit("shot", t.name + " finaliza para fora.", t);
      }
    }
    if (minute === 45) emit("halftime", "Intervalo");
    if (minute === 90)
      emit(
        "final",
        "Fim de jogo! " + homeName + " " + teams[0].score + " × " + teams[1].score + " " + awayName,
      );
  }
  return {
    teams,
    events,
    stats,
    command,
    step,
    get minute() {
      return minute;
    },
    get homeScore() {
      return teams[0].score;
    },
    get awayScore() {
      return teams[1].score;
    },
  };
}

export function simulateMatch(options) {
  const game = createMatch(options);
  while (game.minute < 90) game.step();
  const { homeScore, awayScore, stats, events } = game;
  return { homeScore, awayScore, stats, events };
}
