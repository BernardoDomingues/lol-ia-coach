import Anthropic from "@anthropic-ai/sdk";

/** Traduz erros do SDK da Anthropic em mensagens claras em PT-BR. */
export function friendlyAnthropicError(err: unknown): Error {
  if (err instanceof Anthropic.AuthenticationError) {
    return new Error(
      "Chave da Anthropic invalida (401). Verifique ANTHROPIC_API_KEY no .env: gere uma nova em console.anthropic.com, cole a chave COMPLETA (comeca com 'sk-ant-'), sem espacos, e confirme que ela esta ativa na organizacao certa.",
    );
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return new Error(
      "Chave da Anthropic sem permissao (403). A chave pode nao ter acesso a este modelo ou organizacao.",
    );
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new Error("Limite de uso da Anthropic atingido (429). Tente novamente em instantes.");
  }
  if (err instanceof Anthropic.NotFoundError) {
    return new Error(
      "Modelo nao encontrado (404). Verifique LOL_ANALYST_MODEL (ex.: claude-opus-4-8, claude-sonnet-5, claude-haiku-4-5).",
    );
  }
  if (err instanceof Anthropic.APIError) {
    return new Error(`Erro da API Anthropic (${err.status ?? "?"}): ${err.message}`);
  }
  return err instanceof Error ? err : new Error(String(err));
}
