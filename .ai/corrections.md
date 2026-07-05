# Correções aprendidas

Registro de feedback do usuário → regra geral a lembrar (ver CONTRACT).

## Coaching (prompt builder) — 1ª rodada de feedback

1. **Nota numérica isolada é ego check inútil.**
   - Correção: removida a `notaGeral` 0-10. Coaching passou a ter `desempenhoIndividual`
     (qualitativo) + `causaResultado`.
   - Regra: não dar score sem benchmark real; separar performance individual do resultado.

2. **O modelo julgava CS/XP de suporte como problema.**
   - Correção: regra de role explícita no system prompt (UTILITY: CS<2/min é normal, déficit
     de XP early pode ser roam correto; JUNGLE: cs inclui selva; laners: diffs de rota centrais).
   - Regra: sempre contextualizar métricas pela role ANTES de julgar.

3. **Foco principal genérico ("melhore o posicionamento").**
   - Correção: system prompt obriga ancorar o foco em timestamps/eventos reais já processados.
   - Regra: o produto tem os dados — forçar especificidade, proibir conselho de guia.

4. **Coaching julgava mortes sem o contexto da luta / spikes do inimigo.**
   - Correção: reducer enriquecido — contexto de cada morte (pick isolado vs teamfight, ±20s)
     e spikes de item core do oponente (via Data Dragon, `src/riot/ddragon.ts`).
   - Regra: cruzar a morte com o que acontecia ao redor antes de atribuir causa.

5. **Partida curta (<20min) tratada como amostra normal.**
   - Correção: banner `⚠️ Partida curta` no render + instrução no prompt para não concluir
     sobre late game.
   - Regra: sinalizar amostra pequena antes de análises de fase tardia.

## Coaching — 2ª rodada de feedback (V2 → V3)

6. **Item spike irrelevante virou "insight" (Moonstone da Lulu como ameaça).**
   - Causa: eu alimentava itens do OPONENTE DE ROTA; pra suporte, isso é o suporte inimigo
     (itens de sustain), não quem mata.
   - Correção: reducer passou a listar itens de QUEM MATOU o jogador (`threatItemSpikes`),
     até 2 principais assassinos. + filtro no prompt: ignorar utility/sustain como spike.
   - Regra: item spike só importa se causalmente ligado às mortes e ameaçador pra role.

7. **Plano de ação com 5 bullets dispersa.**
   - Correção: schema `acoes` max 3; prompt exige ordenar por impacto (1º = maior).
   - Regra: menos é mais; 3 no máximo, priorizados.

8. **Conselhos contraditórios ("engaje na Vayne" + "fuja da Vayne").**
   - Correção: regra anti-contradição no prompt — escolher UM conselho pelos dados e explicar.
     Heurística: se foi sempre alcançado, o certo é recuar, não engajar.
   - Regra: nunca listar dois conselhos opostos; resolver a ambiguidade com o dado.

9. **Meta de melhoria numa métrica já forte (vision 1.53→2.0).**
   - Correção: prompt proíbe propor melhoria em métrica classificada como ponto forte;
     ações atacam só os pontos fracos.
   - Regra: não redirecionar foco pro que já está verde.

## Profile — feedback sobre dados agregados

10. **Regra de role NÃO estava aplicada no `profile` (só no `analyze`).**
    - Bug: o profile dizia "csDiff negativo mostra que o bot perde a rota de recursos" —
      errado para suporte (csDiff negativo é esperado; o suporte não rouba farm do ADC).
    - Correção: regra de role no `buildProfileSystemPrompt` — para UTILITY, o indicador de
      lane é goldDiff, nunca csDiff.
    - Regra: toda regra de contexto de role deve valer nos DOIS prompts (individual e agregado).

11. **Winrate por campeão não virava recomendação de pool.**
    - Correção: prompt manda comparar campeões com amostra >=5 e recomendar explicitamente o
      main (ex.: "Seraphine como main, não Neeko"); ignorar amostras de 1-2 jogos.

12. **Tendência de gold diff (@10 vs @14) tratada como detalhe.**
    - Correção: prompt prioriza a piora goldDiff10 -> goldDiff14 como perda da transição
      lane->mid (a CAUSA), e as mortes como sintoma. + menção a streak de 3+ derrotas.

## Decisão em aberto
- **Benchmark populacional por elo:** a Riot NÃO expõe stats agregados por elo (endpoints
  de stats foram removidos). Um benchmark real exigiria amostrar N jogadores do elo →
  matches → médias (pipeline pesado, pré-cálculo/cache). Fica como **Fase 3 opcional**.
  Por ora, calibramos com o rank REAL do jogador (League-V4) + elo alvo, sem inventar médias.
