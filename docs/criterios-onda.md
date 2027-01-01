# Os critérios da onda: a chamada parada ou sem fim e o limite opcional

É a primeira, a terceira e a quarta de cinco partes da [issue 114](https://github.com/mrpaiva/ovenbird/issues/114). A primeira, a chamada parada ou sem fim, liga aos critérios 5, 6 e 9 da [spec da onda](../.specs/features/onda/plan.md): os critérios 1 a 3 do ticket dela são os 5 e 6 da spec, e o 4 é o 9 (os prazos, que não mudam) e o "para como hoje". A terceira, os limites de custo e tempo opcionais, é a S1 da spec: cobre os critérios 1 a 4, 8 e 10 dela, que são os critérios 1 a 6 do ticket. A quarta, o limite opcional de `ovenbird ticket`, é o último item do critério 8 da spec. Os testes têm `issue 114, parte 1, critério N`, `issue 114, parte 3, critério N` ou `issue 114, parte 4, critério N` no nome, e o N é o do ticket. Os de função abrem o código direto; os de processo abrem o programa do agente com o Claude de mentira, e por isso ficam fora da caixa.

## Parte 1: a chamada parada ou sem fim

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | sem linha nova por 15 minutos, e sem comando rodando ou na fila, a chamada é encerrada com `agent_idle` (spec 5) | passou | `tests/stalled-call.test.ts`, `critério 1, função` e `critério 1, processo` |
| 2 | mais de 400 usos de ferramenta encerram com `agent_endless`; `StructuredOutput` e um pedido repetido não contam (spec 6) | passou | `critério 2, função` e `critério 2, processo` |
| 3 | a chamada encerrada usa a resposta válida que já chegou; sem ela, grava `failed` com o motivo, o detalhe e o gasto (spec 5 e 6) | passou | `critério 3, função` e `critério 3, processo` |
| 4 | a execução para como numa falha de hoje, e `resume` volta à mesma visita e conversa; `ovenbird ticket` mostra o motivo; os prazos de 600 s e 1800 s não mudaram (spec 9) | passou | `critério 4, função` e `critério 4, processo` |

## Parte 3: os limites de custo e tempo opcionais

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | `claude.json` e `RuntimePlan` aceitam sem `limits`, só `usd`, só `minutes` ou os dois; os dois de hoje continuam valendo | passou | `tests/optional-limits.test.ts`, `critério 1` |
| 2 | `limits` inválido recusa `run`, `check` e `ticket` com 1 antes de gastar, com o motivo de cada defeito; campo desconhecido é recusado pelo nome; `ticket.limits` é a parte 4 | passou | `tests/optional-limits.test.ts`, `critério 2` (função e recusa de processo) |
| 3 | sem limite de custo a execução não para em `cost_limit` nem passa `--max-budget-usd`, e sem limite de tempo não para em `time_limit`; a ausência é `Infinity` por dentro e nunca vai para JSON; `grantedLimits` e `RuntimePlan` deixam o campo ausente; o caso da issue 40 (US$ 10,38 e um defeito confirmado na revisão) começa o plano seguinte sem parada e sem `cost_limit`; a regra não cumprida volta ao planejador pelas visitas que restam e, só para o limite que existe, também pela metade do saldo | passou | `tests/optional-limits.test.ts`, `critério 3` (função e processo), e `critério 3` em `tests/opencode-run.test.ts` |
| 4 | com só `usd` para em `cost_limit`, nunca em `time_limit`, e `resume` libera só o gasto; com só `minutes` para em `time_limit`, nunca em `cost_limit`, e `resume` libera só o tempo; com os dois para no que chegar primeiro, e `resume` libera só aquele | passou | `tests/optional-limits.test.ts`, `critério 4` |
| 5 | a linha `limite:` fica no fim dos avisos do `run`, nos cinco formatos (`nenhum`, `US$ 5`, `45 min`, `US$ 5 e 45 min`, `US$ 1,50 e 0,5 min`), e não aparece em `requestWarnings` nem no `check`; projeto sem `runtime` não a mostra | passou | `tests/optional-limits.test.ts`, `critério 5` |
| 6 | `status`, `pending` e o quadro só mostram o limite que existe: ` de <limite>` no status, `usage.limits` com o que existe e ausente se nenhum, `releases` de `pending` só com o limite do plano que parou, e `Continuar libera mais …` no quadro só quando o limite existe; o `resume` continua sem o limite que o plano não tem | passou | `tests/optional-limits.test.ts`, `critério 6`, e `critério 6` em `tests/board.test.ts` e `tests/board-feed.test.ts` |

## Parte 4: os limites de `ovenbird ticket` opcionais

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | `ticket` aceita sem `limits`, só `usd`, só `minutes` ou os dois; os dois de hoje continuam valendo | passou | `tests/optional-ticket-limits.test.ts`, `critério 1` |
| 2 | `ticket.limits` inválido recusa com 1 antes de gastar, com as frases de `limits` depois de `ticket: `; `{}` diz o que fazer, e sem o campo `ticket` a recusa não pede o teto | falta rodar fora da caixa | `tests/optional-ticket-limits.test.ts`, `critério 2` (função e recusa de processo) |
| 3 | `ovenbird ticket` para só no limite que existe, diz `limite: nenhum` ou o limite que vale, não passa `--max-budget-usd` sem limite de custo e para no gasto e no tempo de cada limite | falta rodar fora da caixa | `tests/optional-ticket-limits.test.ts`, `critério 3`, e `tests/c5-ticket.test.ts` |

## Como foi conferido, em 2026-12-30 (parte 1)

- No computador, fora da caixa, na entrega do Ovenbird (`b3a9b0f`): 518 testes de 16 arquivos, nenhum falhou, `skipped 0`. Entram os que abrem o agente com o Claude de mentira, que a caixa da prova não deixa abrir.
- A [revisão independente](../.specs/features/onda/review.md) não achou defeito. Com o Claude Code de verdade e uma API de mentira que não responde, a chamada terminou em `agent_idle`.
- `runClaude` exige que quem chama diga `activeAt`, mesmo que seja `undefined`. Sem isso, tirar a ligação em `src/agent.ts` faria um comando longo passar por silêncio, e nenhum teste notava. Agora o `npm run typecheck` recusa.

## Como foi conferido, em 2027-01-01 (parte 3)

- No computador, fora da caixa, na entrega do Ovenbird (`125d07b`): 797 testes, nenhum falhou, `skipped 0`. Entram os que abrem o agente com o Claude de mentira, que a caixa da prova não deixa abrir.
- Na [revisão independente](../.specs/features/onda/review.md), já com a `main` em `280a693`: 34 arquivos de teste ligados, nenhuma falha. Entra um teste novo, em que o opencode de mentira escreve sem limite, recebe um lembrete e a execução vai até a entrega.
- O código foi escrito pelo opencode com o DeepSeek V4.1 Flash gratuito, na execução `h2ki5g`.

## O que não deu para testar

- **Esperar 15 minutos de verdade.** Os testes de processo trocam o prazo pelo parâmetro `idleSeconds` de `runClaude`, de 1 s ou 1,5 s; só o teste de função usa os 900 s do código.
- **Uma parada com a API de verdade.** Só um uso mostra.
