# Os critérios da fatia Plano mais barato

Estão aqui os critérios da S1 da [spec](../.specs/features/plano-mais-barato/plan.md), a parte da issue 30 que decide quando o planejador que volta continua a conversa de antes. A decisão está em `src/planner-talk.ts`; a mensagem de quem volta, em `src/prompt.ts` (`writeReturn`); e a ligação nas execuções, em `runAgent` e `agentArgs`, de `src/agent.ts` e `src/claude.ts`. Os testes têm `issue 30, critério N` no nome. O N é o da spec.

## S1: o planejador que volta continua a conversa

Há três situações, e cada resultado abaixo diz em qual delas está.

- **Rodou na caixa do Ovenbird.** Sem `bwrap` de verdade: é o que a caixa deixa rodar.
- **Rodou numa cópia do projeto, na caixa, com um `bwrap` de mentira.** O de mentira não isola nada: ele só roda o programa, como o `bwrap` de verdade faria, e responde o Claude de mentira. Serve para os testes que abrem caixa, mas não prova o isolamento.
- **Escrito, e ainda não rodou com o `bwrap` ou o Claude Code de verdade.** Para rodar fora da caixa, com o comando.

Resultados de 2026-12-30:

- Na caixa: `npm run typecheck`; os nove arquivos do item `testes`, com 76 casos e nenhum falhou; o item `sabotagens em dia`; `tests/deadlines.test.ts`, `tests/planner-talk.test.ts` e `tests/planner-message.test.ts`, com 88 de 88; `tests/planner-return.test.ts` com `critério 6|os sete títulos`, 2 de 2; e os cinco comandos da prova em `.ovenbird/` (`volta`, `mudo`, `falou`, `autocompact`, `titulos`), que deram o esperado de cada um.
- Na cópia, com o `bwrap` de mentira: `tests/planner-return.test.ts`, 26 de 26. Sem a linha que confere a árvore do começo (`lostTree` em `src/agent.ts`), os dois casos de árvore que não pode ser lida falham, e por isso eles pegam o defeito.
- Escritos e não rodados com o `bwrap` de verdade: os casos de `tests/planner-return.test.ts` que abrem caixa. Rodar fora: `node --test tests/planner-return.test.ts`.
- Escrito e não rodado com o Claude Code de verdade: `tests/a3-claude.test.ts`, critérios 1 e 4, que ficam pulados sem ele. Rodar fora: `node --test --test-name-pattern='critério 1' tests/a3-claude.test.ts`, com o Claude Code e a API de mentira.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | o planejador continua a conversa da última resposta dele, se nenhuma linha do critério 4 vale | a decisão passou; a ligação passou no `bwrap` de mentira (duas paradas; pergunta respondida); o de verdade, `a3-claude`, não rodou | `planner-talk.test.ts` `critério 1`; `planner-return.test.ts` `critério 1`; `a3-claude.test.ts` `critério 1` |
| 2 | a lista de arquivos mudados desde o começo da conversa, e o que volta quando a visita parou | passou no `bwrap` de mentira; a lista com a pasta como está agora também | `planner-message.test.ts`; `planner-return.test.ts` `critério 2` e `critério 7` |
| 3 | o que vai na mensagem de quem volta, com o defeito da revisão e a prova que falhou de novo | passou no `bwrap` de mentira | `planner-message.test.ts`; `planner-return.test.ts` `critério 3` |
| 4 | as linhas que abrem outra conversa: 3300 s, conversa sumida, logs, árvore que não pode ser lida, prova refeita, base que mudou e vaga | passou no `bwrap` de mentira; a de 3000 s continua | `planner-talk.test.ts` `critério 4`; `planner-return.test.ts` `critério 4` |
| 5 | uma conversa que o programa resumiu não continua | passou no `bwrap` de mentira | `planner-return.test.ts` `critério 5` |
| 6 | `--autocompact 1M` só no planejador, nova ou retomada | passou, sem abrir caixa | `planner-return.test.ts` `critério 6` |
| 7 | a visita interrompida e retomada: `go_on`, `continue`, `new`, conversa vencida, queda do condutor, resposta que ficou no disco | passou no `bwrap` de mentira | `planner-talk.test.ts` `critério 7`; `planner-return.test.ts` `critério 7` |
| 8 | o gasto da conversa que continua é só o que ela já contou, e o limite passado é o saldo | passou no `bwrap` de mentira | `planner-talk.test.ts` `critério 8`; `planner-return.test.ts` `critério 8` |
| 9 | a execução antiga com o `comum.md` de antes continua a conversa; os sete títulos de `roles/comum.md` | passou: os sete títulos na caixa; a execução antiga no `bwrap` de mentira | `planner-return.test.ts` `critério 9` |
| 10 | a conversa do testador, do implementador e do revisor não muda: cada visita abre outra, e só o planejador continua | passou no `bwrap` de mentira | `planner-return.test.ts` `critério 10` |

## Como a decisão lê o registro

A função pura `chooseTalk` recebe o estado calculado dos eventos e os trechos da conversa, cada um com a saída do programa e a hora da última escrita. Ela não lê disco nem relógio. `plannerTalk`, em `src/agent.ts`, lê esses trechos do disco e tira a árvore da pasta como está agora.

- O estado guarda, em `state.talks`, cada trecho do planejador por conversa, com a árvore e se o gasto dele já foi dito. Em `state.replied`, guarda a conversa da última resposta do planejador, com a base, a prova, o caminho e a versão do ticket daquela hora.
- `state.visitSeq` guarda o `seq` em que a visita em andamento começou, e é por ele que a decisão reconhece os trechos desta visita, porque o número da visita se repete quando uma nova prova é abandonada.
- `approve` esquece a última resposta. `giveUp` mantém os trechos e a resposta da prova abandonada, se ela é da mesma versão do ticket.

## O que não deu para testar

- Se um planejador de verdade, ao continuar, relê o que mudou. Só dá para ver no uso.
- Os casos de `tests/planner-return.test.ts` que abrem caixa, com o `bwrap` de verdade, e `tests/a3-claude.test.ts`, com o Claude Code de verdade. Estão escritos, e os comandos estão acima.
- A pergunta (`ask`) com a pasta alterada não tem caso próprio. A pasta alterada durante uma parada tem (critério 7).
