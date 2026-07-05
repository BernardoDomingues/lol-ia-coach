import pLimit from "p-limit";

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export interface RateLimiterOptions {
  /** Maximo de requisicoes por janela de 1s (dev key ~20/s; margem de seguranca). */
  perSecond?: number;
  /** Concorrencia maxima simultanea. */
  concurrency?: number;
}

/**
 * Limitador de taxa para a Riot API.
 * Garante espacamento por janela deslizante de 1s + concorrencia limitada.
 * Invariante do projeto: TODO acesso a API passa por aqui.
 */
export class RateLimiter {
  private readonly limit: ReturnType<typeof pLimit>;
  private readonly perSecond: number;
  private readonly window: number[] = [];

  constructor(opts: RateLimiterOptions = {}) {
    this.perSecond = opts.perSecond ?? 18;
    this.limit = pLimit(opts.concurrency ?? 10);
  }

  schedule<T>(fn: () => Promise<T>): Promise<T> {
    return this.limit(async () => {
      await this.waitForSlot();
      return fn();
    });
  }

  private async waitForSlot(): Promise<void> {
    // Bloqueia ate haver menos de `perSecond` chamadas na ultima janela de 1s.
    for (;;) {
      const now = Date.now();
      while (this.window.length > 0 && now - this.window[0]! >= 1000) {
        this.window.shift();
      }
      if (this.window.length < this.perSecond) {
        this.window.push(now);
        return;
      }
      const waitMs = 1000 - (now - this.window[0]!);
      await sleep(waitMs > 0 ? waitMs : 5);
    }
  }
}

export { sleep };
