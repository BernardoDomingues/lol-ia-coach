import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Config } from "../config.js";
import type { ProfileStats } from "../metrics/aggregate.js";
import type { Preferences } from "../store/preferences.js";
import { ProfileInsightSchema, type ProfileInsight } from "./schema.js";
import { buildProfileSystemPrompt, buildProfileUserContent, type RankContext } from "./prompt.js";
import { friendlyAnthropicError } from "./errors.js";
import type { CoachingCheckpoint, SnapshotDelta, Snapshot } from "../store/coachingHistory.js";

export interface ProfileResult {
  insight: ProfileInsight;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export interface ProfileContext {
  rank?: RankContext;
  prior?: CoachingCheckpoint | null;
  deltas?: Record<keyof Snapshot, SnapshotDelta> | null;
}

/** Uma unica chamada ao Claude para resumir tendencias do perfil. */
export async function coachProfile(
  config: Config,
  prefs: Preferences | null,
  stats: ProfileStats,
  ctx: ProfileContext = {},
): Promise<ProfileResult> {
  const client = new Anthropic({ apiKey: config.anthropicApiKey });

  let message;
  try {
    message = await client.messages.parse({
      model: config.model,
      max_tokens: 2000,
      thinking: { type: "adaptive" },
      system: [
        {
          type: "text",
          text: buildProfileSystemPrompt(prefs, ctx.rank),
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [
        {
          role: "user",
          content: buildProfileUserContent(stats, ctx.prior ?? null, ctx.deltas ?? null),
        },
      ],
      output_config: { format: zodOutputFormat(ProfileInsightSchema) },
    });
  } catch (err) {
    throw friendlyAnthropicError(err);
  }

  if (message.stop_reason === "refusal") {
    throw new Error("O modelo recusou a solicitacao (stop_reason: refusal).");
  }
  if (!message.parsed_output) {
    throw new Error("Nao foi possivel obter um insight estruturado valido do modelo.");
  }

  return {
    insight: ProfileInsightSchema.parse(message.parsed_output),
    model: message.model,
    usage: {
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
    },
  };
}
