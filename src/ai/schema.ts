import { z } from "zod";

/**
 * Formato do coaching produzido pelo Claude. Saida do modelo = nao-confiavel:
 * validada com Zod antes de renderizar (invariante do projeto).
 */
export const CoachingSchema = z.object({
  resumo: z.string().describe("1-2 frases sobre o que definiu a partida para o jogador."),
  desempenhoIndividual: z
    .string()
    .describe(
      "Diagnostico qualitativo da performance do JOGADOR (nao do time), calibrado ao elo dele. Sem nota numerica.",
    ),
  causaResultado: z
    .string()
    .describe("Por que a partida foi ganha/perdida, ligada a fatores concretos (ex.: 'derrota por mortes evitaveis no mid game')."),
  pontosFortes: z.array(z.string()).min(1).max(4).describe("O que o jogador fez bem."),
  pontosFracos: z
    .array(z.string())
    .min(1)
    .max(4)
    .describe("Onde perdeu vantagem. Respeite a role: CS/XP baixo de suporte NAO e problema."),
  focoPrincipal: z
    .string()
    .describe(
      "A coisa #1 para treinar, ANCORADA em timestamps/eventos reais fornecidos (ex.: 'suas mortes 12.7/16.3/18.4 foram apos X'). Nada generico.",
    ),
  acoes: z
    .array(z.string())
    .min(1)
    .max(3)
    .describe(
      "No maximo 3 passos, ORDENADOS por impacto (o 1o e o mais importante). So atacam os pontos fracos.",
    ),
});

export type Coaching = z.infer<typeof CoachingSchema>;

/** Insight de perfil: tendencias ao longo de varias partidas. */
export const ProfileInsightSchema = z.object({
  resumo: z.string().describe("1-2 frases sobre o padrao geral do jogador."),
  progressoMetaAnterior: z
    .string()
    .nullable()
    .describe(
      "Se houver META ANTERIOR: avaliacao do progresso (atingida/parcial/regrediu) com os numeros. null se nao houver historico.",
    ),
  padroesFortes: z.array(z.string()).min(1).max(4).describe("Forcas consistentes."),
  padroesFracos: z.array(z.string()).min(1).max(4).describe("Fraquezas recorrentes."),
  prioridade: z.string().describe("A unica coisa mais importante para subir de elo."),
  metaSemana: z.string().describe("Uma meta concreta e mensuravel para a semana."),
});

export type ProfileInsight = z.infer<typeof ProfileInsightSchema>;
