# Os critérios da onda: a issue 114 e as partes 1 a 7 e 11 da issue 115

São as cinco partes da [issue 114](https://github.com/mrpaiva/ovenbird/issues/114), e as partes 1 a 7 e 11 da [issue 115](https://github.com/mrpaiva/ovenbird/issues/115), que conferem o arquivo da onda, a spec, o fluxo da onda, os tickets e o que já está no repositório, mostram em que pé está uma onda, recusam mover por fora uma execução da onda, e dizem o próximo ato dela. A primeira, a chamada parada ou sem fim, liga aos critérios 5, 6 e 9 da [spec da onda](../.specs/features/onda/plan.md): os critérios 1 a 3 do ticket dela são os 5 e 6 da spec, e o 4 é o 9 (os prazos, que não mudam) e o "para como hoje". A segunda, tentar de novo sozinho, é o critério 7 da spec, e o que a spec não diz está escrito nele: os testes dela têm `issue 114, parte 2, critério N` no nome. A terceira, os limites de custo e tempo opcionais, é a S1 da spec: cobre os critérios 1 a 4, 8 e 10 dela, que são os critérios 1 a 6 do ticket. A quarta, o limite opcional de `ovenbird ticket`, é o último item do critério 8 da spec. A quinta, o `setup` e os exemplos sem limite, é o critério 1 da S1 da spec. O nome dos testes diz a parte, como `issue 114, parte 4, critério N`, e o N é o do ticket. Os de função abrem o código direto; os de processo abrem o programa do agente com o Claude de mentira, e por isso ficam fora da caixa.

## Parte 1: a chamada parada ou sem fim

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | sem linha nova por 15 minutos, e sem comando rodando ou na fila, a chamada é encerrada com `agent_idle` (spec 5) | passou | `tests/stalled-call.test.ts`, `critério 1, função` e `critério 1, processo` |
| 2 | mais de 400 usos de ferramenta encerram com `agent_endless`; `StructuredOutput` e um pedido repetido não contam (spec 6) | passou; o teste de processo mudou na parte 2, e trava duas vezes seguidas | `critério 2, função` e `critério 2, processo` |
| 3 | a chamada encerrada usa a resposta válida que já chegou; sem ela, grava `failed` com o motivo, o detalhe e o gasto (spec 5 e 6) | passou | `critério 3, função` e `critério 3, processo` |
| 4 | a execução para como numa falha de hoje, mas desde a parte 2 só na segunda travada seguida, e `resume` abre visita e conversa novas; `ovenbird ticket` mostra o motivo; os prazos de 600 s e 1800 s não mudaram (spec 9) | passou | `critério 4, função` e `critério 4, processo` |

## Parte 2: tentar de novo sozinho

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a primeira travada, com cada motivo, segue sozinha na visita 2, numa conversa nova, com a execução `running`; na última visita vai para a pergunta de esgotado, com a tentativa sem resultado; o planejador que travou não continua a conversa dele, nem a de antes; a `tree` do implementador e o aviso valem para a próxima visita (spec 7) | passou | `tests/stalled-retry.test.ts`, `critério 1:` e `critério 1, processo` |
| 2 | duas seguidas do mesmo passo, em qualquer combinação dos motivos, param em `failed` com o motivo da segunda, mesmo sem visita sobrando; um resultado, uma resposta da pessoa e uma espera de agente zeram a conta; uma pausa, uma queda e outra falha não; a conta é de um passo só (spec 7) | passou | `tests/stalled-retry.test.ts`, `critério 2:` |
| 3 | `resume` abre visita e conversa novas, com a conta zerada, e dá mais uma visita ao passo se as dele acabaram; com visitas que sobram, não dá outra; um registro antigo continua no passo (spec 7 e 21) | passou | `tests/stalled-retry.test.ts`, `critério 3:` e `critério 3, processo` |
| 4 | `agent_broken`, `invalid_verdict` e `agent_unavailable` param na primeira, e `resume` volta à mesma visita e conversa; no tempo por etapa, o que vem depois da primeira travada é do passo, e o que vem depois da segunda é de espera | passou | `tests/stalled-retry.test.ts`, `critério 4:`; e `critério 4, função` em `tests/stalled-call.test.ts` |

Os testes de processo dos critérios 1 e 3 não rodam na caixa do Ovenbird, porque ela não deixa abrir a caixa do agente. Fora dela: `npm run limitado -- node --test tests/stalled-retry.test.ts tests/stalled-call.test.ts`.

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
| 2 | `ticket.limits` inválido recusa com 1 antes de gastar, com as frases de `limits` depois de `ticket: `; `{}` diz o que fazer, e sem o campo `ticket` a recusa não pede o teto | passou | `tests/optional-ticket-limits.test.ts`, `critério 2` (função e recusa de processo) |
| 3 | `ovenbird ticket` para só no limite que existe, diz `limite: nenhum` ou o limite que vale, não passa `--max-budget-usd` sem limite de custo e para no gasto e no tempo de cada limite | passou | `tests/optional-ticket-limits.test.ts`, `critério 3`, e `tests/c5-ticket.test.ts` |

## Parte 5: o que nasce sem limite

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | o `setup` não grava `limits` nem `ticket.limits`, e diz `limite: nenhum`, com como pôr um, no lugar da linha `limits:` | passou | `tests/no-default-limits.test.ts`, `critério 1`, e `tests/c4-setup.test.ts` |
| 2 | os três exemplos saem sem `limits` e sem `ticket.limits`; cada `testar.sh` põe, na cópia dele, os limites que o exemplo tinha, e eles cabem no que o script promete | passou | `tests/no-default-limits.test.ts`, `critério 2`, `tests/a8-example.test.ts` e `tests/d6-example.test.ts` |

## Issue 115, parte 1: conferir o arquivo da onda e a spec

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | com o arquivo e a spec certos, `wave check` sai com 0 e mostra a ordem das issues, o que cada uma libera e o que ainda não foi conferido (spec 11) | passou | `tests/wave-check.test.ts`, `critério 1` |
| 2 | o arquivo e a spec são lidos sem gastar nem gravar; o projeto por caminho parte da pasta da onda; um nome configurado vale primeiro, mesmo que termine em `.json`; a spec vem do commit de partida; um nome sem configuração é recusado (spec 11) | passou | `tests/wave-check.test.ts`, `critério 2` |
| 3 | um formato errado sai com 1 e só com os erros do formato, um por linha, e um campo errado diz o que falta e onde (spec 12) | passou | `tests/wave-check.test.ts`, `critério 3` |
| 4 | uma lista que não faz sentido sai com 1: issue repetida, `after` fora da onda e voltas de uma, duas ou três issues (spec 12) | passou | `tests/wave-check.test.ts`, `critério 4` |
| 5 | uma spec que não serve sai com 1: fora do commit, sem aprovação, com critério ausente, repetido ou sem critérios; a spec da própria onda é conferida (spec 12) | passou | `tests/wave-check.test.ts`, `critério 5` |
| 6 | os erros vêm juntos: os da lista, depois os do projeto, e os da spec só se o projeto serve; na spec, a aprovação antes dos critérios (spec 12) | passou | `tests/wave-check.test.ts`, `critério 6` |
| 7 | argumentos errados saem com 2, e `--seen` não vale em `wave check` (spec 11 e 12) | passou | `tests/wave-check.test.ts`, `critério 7` |

## Issue 115, parte 2: conferir o fluxo da onda

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | o `project.json` aceita o campo opcional `wave`, com `flow`; um `wave` errado é recusado em todo comando que lê o projeto, com o que falta e onde; com `wave` certo, `check` e `run` fazem o mesmo que sem ele, e não leem o fluxo da onda, nem quando ele falta ou está quebrado (spec 11 e 12) | passou | `tests/wave-flow.test.ts`, `critério 1` |
| 2 | um fluxo da onda que não serve sai com 1, com uma linha por erro: a falta de `wave`, os erros de `ovenbird check` com `fluxo da onda: ` antes, e a falta de um passo que aprova o ticket ou que entrega numa branch (spec 12) | passou | `tests/wave-flow.test.ts`, `critério 2` |
| 3 | com o fluxo certo, a última linha diz o que falta conferir (a parte 3 a trocou, e a parte 5 a trocou de novo: ver abaixo), e a lista de arquivos não muda (spec 11) | passou | `tests/wave-flow.test.ts`, `critério 3` |
| 4 | os erros saem juntos, na ordem lista, projeto, fluxo da onda e spec; com o projeto errado, nem o fluxo nem a spec são lidos; com o fluxo errado, a spec ainda é (spec 12) | passou | `tests/wave-flow.test.ts`, `critério 4` |

Os tickets são conferidos na parte 3 da issue 115, e o que já está no repositório, na parte 5. A máquina e o login só são conferidos ao começar, e `wave start` ainda não existe.

## Issue 115, parte 3: conferir o ticket de cada issue

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | cada ticket é lido do caminho que parte da pasta da onda, ou é absoluto; um que não existe, está vazio, não é arquivo comum ou não está em UTF-8 sai com a issue antes; um mesmo arquivo em dois itens sai uma vez, com o caminho do segundo (spec 12) | passou | `tests/wave-tickets.test.ts`, `critério 1` |
| 2 | o `after` de `## Scope` só pode pedir o que a onda já garante, direta ou indiretamente; o que não está lá sai com a issue antes, depois dos outros erros do ticket (spec 12) | passou | `tests/wave-tickets.test.ts`, `critério 2` |
| 3 | um nome que falta no ticket, de uma issue que espera outra da onda, é aviso com saída 0, e diz quando vai ser conferido; sem espera, é o erro de hoje (spec 12) | passou | `tests/wave-tickets.test.ts`, `critério 3` |
| 4 | com tudo certo, a última linha é `o arquivo, a spec, o fluxo e os tickets estão certos; ainda não foram conferidas as branches e a máquina` (spec 11); a parte 5 a trocou por `válido; a máquina e o login só são conferidos ao começar` | passou | `tests/wave-tickets.test.ts`, `critério 4` |
| 5 | os erros dos tickets vêm por último, depois da lista, do projeto, do fluxo e da spec, na ordem do arquivo; com o projeto ou o fluxo errado, nenhum ticket é lido (spec 12) | passou | `tests/wave-tickets.test.ts`, `critério 5` |

## Issue 115, parte 4: ler da spec só o que aparece na página

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | uma aprovação dentro de um comentário HTML, inteira ou em parte, não vale; um comentário que começa a linha e nunca fecha esconde o que vem depois; uma marca de comentário entre crases, ou que não fecha no parágrafo, é texto e não esconde a aprovação (spec 12) | passou | `tests/wave-spec.test.ts`, `critério 1` |
| 2 | um critério dentro de um comentário HTML não conta nem repete, e um critério só com o texto num comentário não é critério; um comentário aberto no meio de um parágrafo que não fecha nele é texto (spec 12) | passou | `tests/wave-spec.test.ts`, `critério 2` |
| 3 | a data da aprovação precisa existir no calendário: 30 de fevereiro e o mês 13 não valem, e 29 de fevereiro de ano bissexto vale (spec 12) | passou | `tests/wave-spec.test.ts`, `critério 3` |

## Issue 115, parte 5: conferir o que já está no repositório

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | um `after` que cita uma issue de fora da lista, já entregue pelo Ovenbird e juntada na branch de partida, é aceito e sai com ` (já na main)`; um nome que não existe no ticket continua sendo erro; a #47 avisa só sobre a que falta; squash e base `trunk` contam (spec 11) | passou | `tests/wave-repository.test.ts`, `critério 1` |
| 2 | uma issue de fora que não está nem na lista nem na partida sai com 1 e diz em que pé está, ou o motivo, quando não dá para saber se foi entregue; sem projeto legível, sai `não está nesta onda` (spec 12) | passou | `tests/wave-repository.test.ts`, `critério 2` |
| 3 | uma branch `onda`, `onda/<nome>` ou dentro de `onda/<nome>/` no repositório sai com 1, depois da lista e do projeto e antes do fluxo; só as do repositório contam (spec 12) | passou | `tests/wave-repository.test.ts`, `critério 3` |
| 4 | com tudo certo, a última linha é `válido; a máquina e o login só são conferidos ao começar`, a saída de erro é vazia e nada é criado nem apagado (spec 11) | passou | `tests/wave-repository.test.ts`, `critério 4` |

## Issue 115, parte 6: ver em que pé está uma onda

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | o estado sai só dos eventos da onda: uma linha por issue, na ordem do arquivo, com a execução de cada parte, e `aside` e `blocked` como os eventos dizem (spec 14) | passou | `tests/wave-status.test.ts`, `critério 1` |
| 2 | o fim que os eventos dizem, `finished` ou `cancelled`, no lugar de `running` (spec 14) | passou | `tests/wave-status.test.ts`, `critério 2` |
| 3 | uma onda que anda sem ninguém a segurar sai como `failed (interrupted)`, e as linhas das issues não mudam (spec 19) | passou | `tests/wave-status.test.ts`, `critério 3` |
| 4 | sem onda, `nenhuma onda`; com ondas, uma linha por onda, da mais nova para a mais antiga, e a que não pode ser lida no fim (spec 14) | passou | `tests/wave-status.test.ts`, `critério 4` |
| 5 | o identificador ou o nome acha a onda; um nome de mais de uma, ou de nenhuma, sai com 1 (spec 14) | passou | `tests/wave-status.test.ts`, `critério 5` |
| 6 | uma onda que não pode ser lida diz a linha e o motivo, e sai com 1; só a última linha cortada é ignorada (spec 14) | passou | `tests/wave-status.test.ts`, `critério 6` |

Nenhum comando cria uma onda ainda: `wave start` grava os eventos, e vem numa parte seguinte.

## Issue 115, parte 7: uma execução da onda só anda pela onda

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | `answer`, `resume` (também com `--now`), `cancel`, `reprove` e `publish` (com e sem destino) numa execução da onda saem com 1, dizendo `esta execução é da onda n; use ovenbird wave`, sem gravar nem enviar nada; a recusa vem antes da máquina, de `--seen` e do estado (spec 20) | passou | `tests/wave-run.test.ts`, `critério 1` |
| 2 | `status <execução>` mostra `onda: n, parte 46` logo depois de `estado:`, e o `--json` traz `wave`, com `id`, `name` e `part`; fora da onda, nem a linha nem o campo aparecem (spec 20 e decisão 6) | passou | `tests/wave-run.test.ts`, `critério 2` |

O `wave cancel` fica para uma parte seguinte, e o condutor da onda passa pela recusa quando existir.

## Issue 115, parte 11: decidir o próximo ato de uma onda

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | com nada que impeça a onda, diz o próximo ato, uma parte por vez: começar, esperar, aprovar, juntar ou terminar (spec 14) | passou | `tests/wave-next.test.ts`, `critério 1` |
| 2 | a parte cuja execução para de um jeito que a onda não resolve fica de lado, com o motivo (spec 14) | passou | `tests/wave-next.test.ts`, `critério 2` |
| 3 | a execução que para por `usage_limit`, `paid_credits`, `free_limit`, `checks_failing` ou `agent_unavailable` pausa a onda, e não larga a parte; o limite de custo e o de tempo põem de lado (spec 14) | passou | `tests/wave-next.test.ts`, `critério 3` |

Nenhum comando usa esta função ainda: o condutor da onda, que executa o ato, vem numa parte seguinte.


## Como foi conferido, em 2026-12-30 (parte 1)

- No computador, fora da caixa, na entrega do Ovenbird (`b3a9b0f`): 518 testes de 16 arquivos, nenhum falhou, `skipped 0`. Entram os que abrem o agente com o Claude de mentira, que a caixa da prova não deixa abrir.
- A [revisão independente](../.specs/features/onda/review.md) não achou defeito. Com o Claude Code de verdade e uma API de mentira que não responde, a chamada terminou em `agent_idle`.
- `runClaude` exige que quem chama diga `activeAt`, mesmo que seja `undefined`. Sem isso, tirar a ligação em `src/agent.ts` faria um comando longo passar por silêncio, e nenhum teste notava. Agora o `npm run typecheck` recusa.

## Como foi conferido, em 2027-01-01 (parte 3)

- No computador, fora da caixa, na entrega do Ovenbird (`125d07b`): 797 testes, nenhum falhou, `skipped 0`. Entram os que abrem o agente com o Claude de mentira, que a caixa da prova não deixa abrir.
- Na [revisão independente](../.specs/features/onda/review.md), já com a `main` em `280a693`: 34 arquivos de teste ligados, nenhuma falha. Entra um teste novo, em que o opencode de mentira escreve sem limite, recebe um lembrete e a execução vai até a entrega.
- O código foi escrito pelo opencode com o DeepSeek V4.1 Flash gratuito, na execução `h2ki5g`.

## Como foi conferido, em 2027-01-01 (parte 2)

- No computador, fora da caixa, na entrega do Ovenbird (`060f414`): 983 testes de 33 arquivos, com `skipped 0`. Um falhou, e era defeito do próprio teste: o planejador de mentira não falava, e sem fala nenhuma conversa continua. Corrigido.
- Na [revisão independente](../.specs/features/onda/review.md): 3.000 registros sorteados com travada, contra um modelo da regra, e 1.200 sem travada, contra o código antigo, sem diferença. Três defeitos pequenos foram corrigidos, com teste.
- **Registro gravado antes desta parte.** Ele é lido pela regra nova: a travada e a continuação dela contam duas visitas. Por isso, uma resposta `continue` pode cair de novo na mesma pergunta, e a segunda segue. Se a pessoa cancelou uma execução parada na primeira travada, as horas paradas contam no passo, porque os eventos não dizem que ela estava parada. Nada é migrado.

## Como foi conferido, em 2027-01-01 (parte 4)

- No computador, fora da caixa, na entrega do Ovenbird (`9f1adf2`): 252 testes, nenhuma falha, `skipped 0`. Entram os do ticket, `deadlines`, `a3-claude`, `a7-tickets`, `a5-limits`, `c4-setup`, `readme`, `modules` e `opencode-docs`.
- Na [revisão independente](../.specs/features/onda/review.md): `ovenbird ticket` de processo em 16 situações, com o Claude de mentira. Nenhum defeito.
- O código foi escrito pelo opencode com o DeepSeek V4.1 Flash gratuito, na execução `5e96o3`.

## Como foi conferido, em 2027-01-01 (parte 5)

- No computador, fora da caixa, na entrega do Ovenbird (`4bf52d5`): 159 testes de 15 arquivos, nenhuma falha, `skipped 0`. Entram os do ticket, `deadlines`, `a3-claude`, `a7-tickets`, `a8-example`, `c4-setup`, `d6-example` e `p9-example`.
- Na [revisão independente](../.specs/features/onda/review.md): o `setup` numa pasta pessoal com espaço, e cada `testar.sh` até o primeiro `run`, com um `ovenbird` falso e com o motor de verdade e o Claude de mentira. Nenhum defeito.
- Na junção entrou um teste que roda cada `testar.sh` até o primeiro `run` e exige o limite já posto.

## Como foi conferido, em 2027-01-02 (issue 115, parte 1)

- No computador, fora da caixa, na entrega do Ovenbird (`56dd576`): 1.645 testes de 50 arquivos, nenhuma falha, `skipped 0`.
- Na [revisão independente](../.specs/features/onda/review.md): os sete critérios com entradas próprias, e a ordem e as voltas comparadas com outra conta em 40 mil listas sorteadas. Nenhum defeito que mude o resultado.
- Na junção entraram seis testes, para as sabotagens que a revisão viu passar.

## Como foi conferido, em 2027-01-02 (issue 115, parte 2)

- No computador, fora da caixa, na entrega do Ovenbird (`9d4a013`): 1.555 testes de 48 arquivos, nenhuma falha, `skipped 0`.
- Na [revisão independente](../.specs/features/onda/review.md): os quatro critérios com entradas próprias, e `check`, `run` e `status` comparados antes e depois. Nenhum defeito.
- Na junção entraram três conferências, para as sabotagens que a revisão viu passar.

## Como foi conferido, em 2027-01-02 (issue 115, parte 3)

- No computador, fora da caixa, na entrega do Ovenbird (`938cbe7`): 756 testes de 30 arquivos, nenhuma falha, `skipped 0`.
- Na [revisão independente](../.specs/features/onda/review.md): os cinco critérios com entradas próprias, e 21 tickets comparados com o `ovenbird check`. Nenhum defeito.
- Na junção entraram seis testes, e um foi refeito, para as sabotagens que a revisão viu passar.

## Como foi conferido, em 2027-01-02 (issue 115, parte 4)

- No computador, fora da caixa, na entrega do Ovenbird (`c4cb377`): 340 testes de 13 arquivos, nenhuma falha, `skipped 0`.
- Na [revisão independente](../.specs/features/onda/review.md): 20 mil specs montadas por combinação, comparadas com um leitor de CommonMark. Um critério escondido no meio de um parágrafo ainda contava, e foi corrigido na junção, com teste. Os casos raros que ficam estão na revisão.

## Como foi conferido, em 2027-01-02 (issue 115, parte 5)

- No computador, fora da caixa, na entrega do Ovenbird (`20c840e`): 404 testes de 15 arquivos, nenhuma falha, `skipped 0`.
- Na [revisão independente](../.specs/features/onda/review.md): cerca de 55 repositórios montados à mão, sem defeito. Os testes que faltavam entraram na junção.

## Como foi conferido, em 2027-01-02 (issue 115, parte 6)

- No computador, fora da caixa, na entrega do Ovenbird (`4ad1fcb`): 1.685 testes de 56 arquivos, nenhuma falha, `skipped 0`.
- Na [revisão independente](../.specs/features/onda/review.md): nenhum defeito. Leitura do registro de execuções igual à de antes em 123 comparações de comandos. Os testes que faltavam entraram na junção.

## Como foi conferido, em 2027-01-02 (issue 115, parte 7)

- No computador, fora da caixa, na entrega do Ovenbird (`f42c879`): 1.796 testes de 60 arquivos, nenhuma falha, `skipped 0`.
- Na [revisão independente](../.specs/features/onda/review.md): os dois critérios com entradas próprias, e 896 comparações de comandos fora da onda iguais às de antes. Nenhum defeito. Os testes que faltavam entraram na junção.

## Como foi conferido, em 2027-01-02 (issue 115, parte 11)

- No computador, fora da caixa, na entrega do Ovenbird (`07757cc`): 255 testes de 14 arquivos, nenhuma falha, `skipped 0`.
- Na [revisão independente](../.specs/features/onda/review.md): os três critérios em cerca de 50 situações próprias. Nenhum defeito. Os testes que faltavam entraram na junção.

## O que não deu para testar

- **Esperar 15 minutos de verdade.** Os testes de processo trocam o prazo pelo parâmetro `idleSeconds` de `runClaude`, de 1 s ou 1,5 s; só o teste de função usa os 900 s do código.
- **Uma parada com a API de verdade.** Só um uso mostra.
- **Os três `testar.sh` inteiros, com estes limites.** Eles chamam o Claude de verdade, e por isso não rodaram aqui. Os testes da parte 5 rodam cada um até o primeiro `run`, com um `ovenbird` falso, e conferem o limite e o que o script promete.
