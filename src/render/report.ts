import type { CoachResult } from "../ai/coach.js";
import type { ProfileResult } from "../ai/profile.js";
import type { PlayerMetrics } from "../metrics/engine.js";
import type { ProfileStats } from "../metrics/aggregate.js";

const c = {
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
};

function diff(n: number | null): string {
  if (n === null) return c.dim("s/d");
  const s = n > 0 ? c.green(`+${n}`) : n < 0 ? c.red(`${n}`) : `${n}`;
  return s;
}

export function renderMetrics(m: PlayerMetrics): string {
  const opp = m.laneOpponent ? `${m.laneOpponent.championName}` : "?";
  const result = m.win ? c.green("VITORIA") : c.red("DERROTA");
  const lines = [
    "",
    c.bold(`${m.championName} (${m.role})  vs  ${opp}   ${result}   ${m.gameDurationMin}min`),
    c.dim(`Partida ${m.matchId}${m.queueId ? ` · fila ${m.queueId}` : ""}`),
    ...(m.gameDurationMin < 20
      ? [
          c.yellow(
            `⚠️  Partida curta (${m.gameDurationMin}min) — analise de late game indisponivel. Foco no early/mid.`,
          ),
        ]
      : []),
    "",
    `KDA ${c.bold(`${m.kills}/${m.deaths}/${m.assists}`)} (${m.kda})   KP ${
      m.killParticipation !== null ? `${Math.round(m.killParticipation * 100)}%` : "s/d"
    }   Dano ${m.damageShare !== null ? `${Math.round(m.damageShare * 100)}%` : "s/d"} do time`,
    `CS ${m.cs} (${m.csPerMin}/min)   Ouro ${m.goldPerMin}/min   Dano ${m.damagePerMin}/min`,
    `Visao ${m.visionScore} (${m.visionPerMin}/min)   wards ${m.wardsPlaced}   controle ${m.controlWards}   destruidas ${m.wardsKilled}`,
    "",
    c.bold("Rota vs oponente:"),
    `  @10min  ouro ${diff(m.snapshots.at10.goldDiff)}  xp ${diff(m.snapshots.at10.xpDiff)}  cs ${diff(m.snapshots.at10.csDiff)}`,
    `  @14min  ouro ${diff(m.snapshots.at14.goldDiff)}  xp ${diff(m.snapshots.at14.xpDiff)}  cs ${diff(m.snapshots.at14.csDiff)}`,
    "",
    `Mortes: ${m.deaths}  (early ${m.deathsByPhase.early} · mid ${m.deathsByPhase.mid} · late ${m.deathsByPhase.late})` +
      (m.deathMinutes.length ? c.dim(`  min: ${m.deathMinutes.join(", ")}`) : ""),
    `Objetivos: dragoes ${m.objectives.dragons} · araruta ${m.objectives.heralds} · barao ${m.objectives.barons} · torres ${m.objectives.towers} · participou ${m.objectives.participation}`,
  ];
  return lines.join("\n");
}

function num(n: number | null, suffix = ""): string {
  return n === null ? c.dim("s/d") : `${n}${suffix}`;
}

function signed(n: number | null): string {
  if (n === null) return c.dim("s/d");
  return n > 0 ? c.green(`+${n}`) : n < 0 ? c.red(`${n}`) : `${n}`;
}

export function renderProfile(s: ProfileStats): string {
  const form = s.recentForm
    .slice(0, 10)
    .map((w) => (w ? c.green("V") : c.red("D")))
    .join("");
  const wr = s.winrate >= 50 ? c.green(`${s.winrate}%`) : c.red(`${s.winrate}%`);

  const champs = s.byChampion
    .slice(0, 5)
    .map(
      (ch) =>
        `  ${ch.champion.padEnd(14)} ${ch.games}j  ${ch.winrate}% wr  KDA ${ch.avgKda}`,
    )
    .join("\n");
  const roles = s.byRole.map((r) => `${r.role} ${r.games}j (${r.winrate}%)`).join("  ·  ");

  return [
    "",
    c.bold(`Perfil — ${s.games} partidas   winrate ${wr}   (${s.wins}V ${s.games - s.wins}D)`),
    c.dim(`Forma recente: ${form}`),
    "",
    `KDA medio ${c.bold(String(s.avg.kda))}  (${s.avg.kills}/${s.avg.deaths}/${s.avg.assists})   KP ${num(
      s.avg.killParticipation !== null ? Math.round(s.avg.killParticipation * 100) : null,
      "%",
    )}   Dano ${num(s.avg.damageShare !== null ? Math.round(s.avg.damageShare * 100) : null, "%")}`,
    `CS ${s.avg.csPerMin}/min   Ouro ${s.avg.goldPerMin}/min   Visao ${s.avg.visionPerMin}/min`,
    `Diff medio de rota: ouro @10 ${signed(s.avg.goldDiff10)} · @14 ${signed(s.avg.goldDiff14)}   cs @10 ${signed(
      s.avg.csDiff10,
    )} · @14 ${signed(s.avg.csDiff14)}`,
    `Mortes/jogo por fase: early ${s.deathsByPhase.early} · mid ${s.deathsByPhase.mid} · late ${s.deathsByPhase.late}`,
    "",
    c.bold("Campeoes mais jogados:"),
    champs,
    "",
    c.bold("Roles: ") + roles,
  ].join("\n");
}

export function renderProfileInsight(result: ProfileResult): string {
  const { insight: p, usage } = result;
  const bullets = (items: string[]) => items.map((i) => `  • ${i}`).join("\n");
  return [
    "",
    c.cyan(c.bold("── Tendencias (Claude) ──")),
    "",
    p.resumo,
    ...(p.progressoMetaAnterior
      ? ["", `${c.cyan(c.bold("Progresso da meta anterior:"))} ${p.progressoMetaAnterior}`]
      : []),
    "",
    c.green(c.bold("Padroes fortes")),
    bullets(p.padroesFortes),
    "",
    c.yellow(c.bold("Padroes fracos")),
    bullets(p.padroesFracos),
    "",
    c.bold("Prioridade para subir de elo"),
    `  ${p.prioridade}`,
    "",
    c.bold("Meta da semana"),
    `  ${p.metaSemana}`,
    "",
    c.dim(`[${result.model}] tokens: in ${usage.inputTokens} · out ${usage.outputTokens}`),
  ].join("\n");
}

export function renderCoaching(result: CoachResult): string {
  const { coaching: k, usage } = result;
  const bullets = (items: string[]) => items.map((i) => `  • ${i}`).join("\n");
  const lines = [
    "",
    c.cyan(c.bold("── Coaching ──")),
    "",
    k.resumo,
    "",
    `${c.bold("Desempenho individual:")} ${k.desempenhoIndividual}`,
    `${c.bold("Resultado:")} ${k.causaResultado}`,
    "",
    c.green(c.bold("Pontos fortes")),
    bullets(k.pontosFortes),
    "",
    c.yellow(c.bold("Pontos a melhorar")),
    bullets(k.pontosFracos),
    "",
    c.bold("Foco principal"),
    `  ${k.focoPrincipal}`,
    "",
    c.bold("Plano de acao"),
    bullets(k.acoes),
    "",
    c.dim(
      `[${result.model}] tokens: in ${usage.inputTokens} · out ${usage.outputTokens} · cache read ${usage.cacheReadTokens} · cache write ${usage.cacheWriteTokens}`,
    ),
  ];
  return lines.join("\n");
}
