# Os critérios da onda: a chamada parada ou sem fim, tentar de novo, e o limite opcional

É a primeira, a segunda e a terceira de cinco partes da [issue 114](https://github.com/mrpaiva/ovenbird/issues/114). A primeira, a chamada parada ou sem fim, liga aos critérios 5, 6 e 9 da [spec da onda](../.specs/features/onda/plan.md): os critérios 1 a 3 do ticket dela são os 5 e 6 da spec, e o 4 é o 9 (os prazos, que não mudam) e o "para como hoje". A segunda, tentar de novo sozinho, é o critério 7 da spec, e o que a spec não diz está escrito nele: os testes dela têm `issue 114, parte 2, critério N` no nome. A terceira, os limites de custo e tempo opcionais, é a S1 da spec: cobre os critérios 1 a 4, 8 e 10 dela, que são os critérios 1 a 6 do ticket. Os testes têm `issue 114, parte 1, critério N` ou `issue 114, parte 3, critério N` no nome, e o N é o do ticket. Os de função abrem o código direto; os de processo abrem o programa do agente com o Claude de mentira, e por isso ficam fora da caixa.

## Parte 1: a chamada parada ou sem fim

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | sem linha nova por 15 minutos, e sem comando rodando ou na fila, a chamada é encerrada com `agent_idle` (spec 5) | passou | `tests/stalled-call.test.ts`, `critério 1, função` e `critério 1, processo` |
| 2 | mais de 400 usos de ferramenta encerram com `agent_endless`; `StructuredOutput` e um pedido repetido não contam (spec 6) | passou na função; o processo mudou na parte 2 (duas chamadas seguidas), e ainda não rodou fora da caixa | `critério 2, função` e `critério 2, processo` |
| 3 | a chamada encerrada usa a resposta válida que já chegou; sem ela, grava `failed` com o motivo, o detalhe e o gasto (spec 5 e 6) | passou | `critério 3, função` e `critério 3, processo` |
| 4 | a execução para como numa falha de hoje, e `resume` volta à mesma visita e conversa; `ovenbird ticket` mostra o motivo; os prazos de 600 s e 1800 s não mudaram (spec 9). A parada na primeira travada e a volta à mesma visita mudaram na parte 2: agora a primeira tenta de novo sozinha. | passou | `critério 4, função` e `critério 4, processo` |

## Parte 2: tentar de novo sozinho

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a primeira travada, com cada motivo, segue sozinha na visita 2, numa conversa nova, com a execução `running`; na última visita vai para a pergunta de esgotado, com a tentativa sem resultado; o planejador que travou não continua a conversa dele, nem a de antes; a `tree` do implementador e o aviso valem para a próxima visita (spec 7) | passou na função; processo: escrito; falta rodar fora da caixa | `tests/stalled-retry.test.ts`, `critério 1, função` e `critério 1, processo` |
| 2 | duas seguidas do mesmo passo, em qualquer combinação dos motivos, param em `failed` com o motivo da segunda, mesmo sem visita sobrando; um resultado, uma resposta da pessoa e uma espera de agente zeram a conta; uma pausa, uma queda e outra falha não; a conta é de um passo só (spec 7) | passou (função) | `tests/stalled-retry.test.ts`, `critério 2, função` |
| 3 | `resume` abre visita e conversa novas, com a conta zerada, e dá mais uma visita ao passo se as dele acabaram; com visitas que sobram, não dá outra; um registro antigo continua no passo (spec 7 e 21) | passou na função; processo: escrito; falta rodar fora da caixa | `tests/stalled-retry.test.ts`, `critério 3, função` e `critério 3, processo` |
| 4 | `agent_broken`, `invalid_verdict` e `agent_unavailable` param na primeira, e `resume` volta à mesma visita e conversa; no tempo por etapa, o que vem depois da primeira travada é do passo, e o que vem depois da segunda é de espera | passou (função) | `tests/stalled-retry.test.ts`, `critério 4, função`; e `critério 4, função` em `tests/stalled-call.test.ts` |

Os testes de processo dos critérios 1 e 3 não rodam na caixa do Ovenbird, porque ela não deixa abrir a caixa do agente. Fora dela: `npm run limitado -- node --test tests/stalled-retry.test.ts tests/stalled-call.test.ts`.

## Parte 3: os limites de custo e tempo opcionais

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | `claude.json` e `RuntimePlan` aceitam sem `limits`, só `usd`, só `minutes` ou os dois; os dois de hoje continuam valendo | passou | `tests/optional-limits.test.ts`, `critério 1` |
| 2 | `limits` inválido recusa `run`, `check` e `ticket` com 1 antes de gastar, com o motivo de cada defeito; campo desconhecido é recusado pelo nome; `ticket.limits` continua obrigatório, e `{}` diz os dois campos que faltam | passou | `tests/optional-limits.test.ts`, `critério 2` (função e recusa de processo) |
| 3 | sem limite de custo a execução não para em `cost_limit` nem passa `--max-budget-usd`, e sem limite de tempo não para em `time_limit`; a ausência é `Infinity` por dentro e nunca vai para JSON; `grantedLimits` e `RuntimePlan` deixam o campo ausente; o caso da issue 40 (US$ 10,38 e um defeito confirmado na revisão) começa o plano seguinte sem parada e sem `cost_limit`; a regra não cumprida volta ao planejador pelas visitas que restam e, só para o limite que existe, também pela metade do saldo | passou | `tests/optional-limits.test.ts`, `critério 3` (função e processo), e `critério 3` em `tests/opencode-run.test.ts` |
| 4 | com só `usd` para em `cost_limit`, nunca em `time_limit`, e `resume` libera só o gasto; com só `minutes` para em `time_limit`, nunca em `cost_limit`, e `resume` libera só o tempo; com os dois para no que chegar primeiro, e `resume` libera só aquele | passou | `tests/optional-limits.test.ts`, `critério 4` |
| 5 | a linha `limite:` fica no fim dos avisos do `run`, nos cinco formatos (`nenhum`, `US$ 5`, `45 min`, `US$ 5 e 45 min`, `US$ 1,50 e 0,5 min`), e não aparece em `requestWarnings` nem no `check`; projeto sem `runtime` não a mostra | passou | `tests/optional-limits.test.ts`, `critério 5` |
| 6 | `status`, `pending` e o quadro só mostram o limite que existe: ` de <limite>` no status, `usage.limits` com o que existe e ausente se nenhum, `releases` de `pending` só com o limite do plano que parou, e `Continuar libera mais …` no quadro só quando o limite existe; o `resume` continua sem o limite que o plano não tem | passou | `tests/optional-limits.test.ts`, `critério 6`, e `critério 6` em `tests/board.test.ts` e `tests/board-feed.test.ts` |

## Como foi conferido, em 2026-12-30 (parte 1)

- No computador, fora da caixa, na entrega do Ovenbird (`b3a9b0f`): 518 testes de 16 arquivos, nenhum falhou, `skipped 0`. Entram os que abrem o agente com o Claude de mentira, que a caixa da prova não deixa abrir.
- A [revisão independente](../.specs/features/onda/review.md) não achou defeito. Com o Claude Code de verdade e uma API de mentira que não responde, a chamada terminou em `agent_idle`.
- `runClaude` exige que quem chama diga `activeAt`, mesmo que seja `undefined`. Sem isso, tirar a ligação em `src/agent.ts` faria um comando longo passar por silêncio, e nenhum teste notava. Agora o `npm run typecheck` recusa.

## Como foi conferido, em 2027-01-01 (parte 3)

- No computador, fora da caixa, na entrega do Ovenbird (`125d07b`): 797 testes, nenhum falhou, `skipped 0`. Entram os que abrem o agente com o Claude de mentira, que a caixa da prova não deixa abrir.
- Na [revisão independente](../.specs/features/onda/review.md), já com a `main` em `280a693`: 34 arquivos de teste ligados, nenhuma falha. Entra um teste novo, em que o opencode de mentira escreve sem limite, recebe um lembrete e a execução vai até a entrega.
- O código foi escrito pelo opencode com o DeepSeek V4.1 Flash gratuito, na execução `h2ki5g`.

## Como foi conferido, em 2027-01-01 (parte 2)

- Na caixa do Ovenbird: `tests/stalled-retry.test.ts` e `tests/stalled-call.test.ts`, só os testes de função (17 e 4), todos passaram. Os oito casos de `.ovenbird/` batem com o esperado, e `npm run typecheck` passa.
- Os testes de processo dos dois arquivos não rodaram na caixa: a caixa não deixa criar o namespace do `bwrap`, e é ele que abre a caixa do agente. Nesta conferência, 15 testes que abrem a caixa falharam aqui: 12 de `tests/one-slot.test.ts` e 3 de `tests/c1-times.test.ts` (C1, C2 e C3). No C1 e nos de `one-slot`, a causa é o `bwrap` sem namespace; C2 e C3 rodam um passo de script na caixa. Não rodei o código de antes para comparar; pela leitura, nenhum deles passa por uma travada de agente, que é o que esta parte muda.

## O que não deu para testar

- **Esperar 15 minutos de verdade.** Os testes de processo trocam o prazo pelo parâmetro `idleSeconds` de `runClaude`, de 1 s ou 1,5 s; só o teste de função usa os 900 s do código.
- **Uma parada com a API de verdade.** Só um uso mostra.
