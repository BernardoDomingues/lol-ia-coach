# Spec — lol-analyst

Analista/coach pessoal de League of Legends. CLI local, um único usuário, chave própria.
Este documento é a fonte durável de requisitos, invariantes e decisões. Link, não duplique
o código.

## Objetivo

Dar feedback acionável por partida combinando **algoritmos analíticos** (métricas
determinísticas extraídas de Match + Timeline da Riot) com **IA (Claude)** que sintetiza o
coaching em linguagem natural, personalizado pelas preferências do jogador.

## Requisitos

### Funcionais (MoSCoW)
- **[M]** `analyze <matchId|latest>`: buscar match+timeline, extrair métricas, gerar
  coaching por partida. (M1)
- **[M]** `init`: onboarding de preferências (riot id, região, role/rank alvo, estilo,
  objetivos) persistidas localmente. (M2)
- **[S]** `profile [n]`: agregar métricas de N partidas recentes → tendências + resumo. (M3)
- **[C]** Escolha de modelo Claude por config (`LOL_ANALYST_MODEL`).

### Não-funcionais (com métrica)
- **Custo IA:** ~1 chamada LLM por partida; prefixo estável em cache → leitura ~0.1×.
- **Rate limit:** nunca exceder a dev key; retry honrando `Retry-After`.
- **Determinismo:** métricas 100% reproduzíveis a partir do mesmo match/timeline (testável).
- **Privacidade:** chaves só em `.env`; nunca em prompt, log ou commit.

## Invariantes (sempre verdadeiros)
1. Match e Timeline são **imutáveis** → cache em disco por `matchId`; nunca re-buscar.
2. **Todo** acesso à Riot API passa pelo rate-limiter.
3. A saída do modelo é **não-confiável**: validar com Zod, renderizar, sem efeitos colaterais.
4. Chaves nunca entram em prompt/log/commit.
5. O Claude **não** dirige chamadas de API (sem agência/tools com efeito).

## Decisões (ADR curtas)
- **Stack:** TypeScript + Node ≥20 (convenções do repo: TS puro, Zod nas bordas, vitest).
- **Estilo:** monólito/CLI de pipeline determinístico; IA como um único passo de síntese.
- **Modelo:** `claude-opus-4-8` (default), `thinking: adaptive`; alternativas por config:
  `claude-sonnet-5`, `claude-haiku-4-5`.
- **Roteamento Riot:** platform (br1…) para summoner/league; regional (americas…) para
  account-v1/match-v5. Mapa platform→regional em `src/riot/routing.ts`.
- **Cache:** cache-aside em disco (`<home>/cache/matches/<matchId>.json` e `.timeline.json`).
- **Idioma da saída:** PT-BR por padrão.

## Riot API — endpoints usados
- Account-V1: `riotId (gameName#tagLine) → puuid` (regional).
- Match-V5: `by-puuid/{puuid}/ids`, `matches/{id}`, `matches/{id}/timeline` (regional).
- Summoner-V4: `by-puuid/{puuid}` (platform).
- League-V4: `entries/by-puuid/{puuid}` (platform).

## Milestones
- **M1** analyze (fatia vertical) — feito.
- **M2** init/preferências (flags ou interativo) — feito.
- **M3** profile/tendências (agregacao + insight do Claude, `--no-ai` opcional) — feito.

## Refinos de coaching (pós-feedback)
- Sem nota numérica: `desempenhoIndividual` + `causaResultado`.
- Regra de role no prompt (CS/XP de suporte não é bug).
- Foco ancorado em timestamps reais; proibido conselho genérico.
- Calibração pelo rank real (League-V4) + elo alvo; sem inventar médias por elo.
- Reducer enriquecido: contexto de morte (pick vs teamfight) + spikes de item do oponente
  (Data Dragon, `src/riot/ddragon.ts`).
- Banner de partida curta (<20min) no render. Ver `.ai/corrections.md`.
- Item spikes = de QUEM MATOU o jogador (causal), nao do oponente de rota.
- Plano de acao: max 3 bullets ordenados por impacto; regra anti-contradicao;
  nao sugerir melhoria em metrica ja forte; enquadramento correto do papel da role.
- Cascata de morte no early: `computeEarlyDeathCascades` (em `src/metrics/timeline.ts`) mede o
  swing de goldDiff/csDiff vs oponente nos 2min apos cada morte < 10min; flag quando
  `swing <= -350` E `>= 1.5x` a media de swing da partida (dado puro). O prompt conecta a morte
  ao deficit @10/@14 em linguagem hedge — timeline nao expoe "wave perdida", so o swing.
- Profundidade por elo: Diamante+ recebe analise mais cirurgica do early (cascata, recall
  timing, micro); elos baixos focam fundamentos. Regra ancorada no rank real (`RankContext`).
- `analyze` inclui CONTEXTO DE HISTORICO agregado das partidas JA em cache (cache-only,
  sem fetch/Claude extra) para citar padroes repetitivos. Fonte: `aggregateProfile`
  sobre `readCached`/`listCachedMatchIds`. **So Ranked Solo/Duo (queueId 420)** — ignora
  ARAM, Ranked Flex e Normal. Pega ate as 20 solo/duo mais recentes; ativa com >= 3.

## Persistência & tilt (loop de coaching)
- **Tilt computado:** `aggregate` calcula `tilt` (maior sequência de derrotas, streaks 3+,
  KDA/mortes em vitórias vs derrotas). Prompt do profile só sugere tilt se streak ≥4 E a
  performance cai nas derrotas; senão chama de variância.
- **Persistência:** `~/.lol-analyst/coaching-history.json` (`src/store/coachingHistory.ts`).
  Cada `profile` salva `{data, rank, meta, prioridade, snapshot}` (dedupe por dia, últimos 30).
  No próximo `profile`, carrega o checkpoint anterior, computa deltas determinísticos e o
  modelo avalia o progresso da meta anterior → campo `progressoMetaAnterior`.
- **Analyze ciente de padrão:** o prompt do `analyze` compara os pontos fracos recorrentes do
  histórico (cache-only) com a partida atual; se repetiu um erro, marca como padrão e eleva a
  prioridade.

## Fila (queue)
- Default de `analyze latest` e `profile` = **Ranked Solo/Duo (420)** — produto é analista
  de soloq. Override: `--queue <id>` (fila específica) ou `--queue all` (todas). Helper
  `resolveQueue` em `cli.ts`. O histórico do `analyze` (cache-only) também filtra 420.

## Aberto / a confirmar
- Região default definida no `init` (provável BR1/americas).
- **Fase 3 opcional:** benchmark de stats por elo (pipeline de amostragem via Riot) para
  uma nota calibrada de verdade. Custo alto; ainda não implementado.
