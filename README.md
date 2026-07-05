# lol-analyst

Analista/coach pessoal de League of Legends: **algoritmos analíticos** extraem métricas
determinísticas de uma partida (Riot Match + Timeline) e o **Claude** sintetiza um coaching
acionável em PT-BR.

## Setup

```bash
npm install
cp .env.example .env    # preencha RIOT_API_KEY e ANTHROPIC_API_KEY
```

- **RIOT_API_KEY** — dev key em https://developer.riotgames.com/ (expira a cada 24h).
- **ANTHROPIC_API_KEY** — chave da Anthropic.
- Opcional: `LOL_ANALYST_MODEL` (default `claude-opus-4-8`; alternativas mais baratas:
  `claude-sonnet-5`, `claude-haiku-4-5`).

## Uso

```bash
# última partida ranqueada soloq
npm run analyst -- analyze latest --riot-id "SeuNome#TAG" --platform br1 --queue 420

# uma partida específica
npm run analyst -- analyze BR1_1234567890 --riot-id "SeuNome#TAG" --platform br1

# configurar preferências (depois disso, --riot-id/--platform ficam opcionais)
npm run analyst -- init

# tendências das últimas 20 partidas + insight do Claude
npm run analyst -- profile 20 --queue 420
npm run analyst -- profile --no-ai   # só estatísticas, sem gastar tokens
```

## Como funciona

`Riot Match+Timeline → cache em disco → metrics engine (TS puro) → resumo compacto do
timeline → Claude (1 chamada) → coaching estruturado (validado com Zod) → render`.

Ver `.ai/spec.md` para requisitos, invariantes e decisões.

## Desenvolvimento

```bash
npm test          # testes determinísticos do metrics engine
npm run typecheck
```

Milestones: **M1** `analyze` · **M2** `init`/preferências · **M3** `profile`/tendências — todos entregues.
