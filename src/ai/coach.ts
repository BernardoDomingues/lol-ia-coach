import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Config } from "../config.js";
import type { PlayerMetrics } from "../metrics/engine.js";
import type { ProfileStats } from "../metrics/aggregate.js";
import type { TimelineDigest } from "../metrics/timeline.js";
import type { Preferences } from "../store/preferences.js";
import { CoachingSchema, type Coaching } from "./schema.js";
import { buildMatchUserContent, buildSystemPrompt, type RankContext } from "./prompt.js";
import { friendlyAnthropicError } from "./errors.js";

export interface CoachResult {
  coaching: Coaching;
  model: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
}

/**
 * Uma unica chamada ao Claude por partida (workflow, nao agente).
 * Prefixo estavel (system) com cache_control; dados da partida no turno do usuario.
 * A saida e validada com Zod (nao-confiavel) antes de retornar.
 */
export async function coachMatch(
  config: Config,
  prefs: Preferences | null,
  metrics: PlayerMetrics,
  digest: TimelineDigest,
  rank?: RankContext,
  history?: ProfileStats | null,
): Promise<CoachResult> {
  const client = new Anthropic({ apiKey: config.anthropicApiKey });
  const system = buildSystemPrompt(prefs, rank);
  const userContent = buildMatchUserContent(metrics, digest, history ?? null);

  let message;
  try {
    message = await client.messages.parse({
      model: config.model,
      max_tokens: 4000,
      thinking: { type: "adaptive" },
      system: [
        // cache_control marca o prefixo estavel; so paga leitura barata quando o
        // prefixo passa do minimo cacheavel do modelo (Opus 4.8: ~4096 tokens).
        { type: "text", text: system, cache_control: { type: "ephemeral" } },
      ],
      messages: [{ role: "user", content: userContent }],
      output_config: { format: zodOutputFormat(CoachingSchema) },
    });
  } catch (err) {
    throw friendlyAnthropicError(err);
  }

  if (message.stop_reason === "refusal") {
    throw new Error("O modelo recusou a solicitacao (stop_reason: refusal).");
  }
  if (!message.parsed_output) {
    throw new Error("Nao foi possivel obter um coaching estruturado valido do modelo.");
  }

  // Defesa em profundidade: revalida mesmo apos o parse do SDK.
  const coaching = CoachingSchema.parse(message.parsed_output);

  return {
    coaching,
    model: message.model,
    usage: {
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
      cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    },
  };
}
