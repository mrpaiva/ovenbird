# Os critérios da fatia Plano mais barato

Estão aqui os critérios da S1 da [spec](../.specs/features/plano-mais-barato/plan.md), a parte da issue 30 que decide quando o planejador que volta continua a conversa de antes. A decisão está em `src/planner-talk.ts`; a mensagem de quem volta, em `src/prompt.ts` (`writeReturn`); e a ligação nas execuções, em `runAgent` e `agentArgs`, de `src/agent.ts` e `src/claude.ts`. Os testes têm `issue 30, critério N` no nome. O N é o da spec.

## S1: o planejador que volta continua a conversa

Conferido em 2026-12-30, fora da caixa da prova, com o `bwrap` e o Claude Code de verdade (este com a API de mentira): `tests/planner-return.test.ts`, 29 de 29; `tests/a3-claude.test.ts`, sem nenhum pulado; com os outros testes ligados à mudança, são 593 ao todo, sem falha. Quem responde em `planner-return.test.ts` é o Claude de mentira. Para repetir: `node --test tests/planner-return.test.ts tests/a3-claude.test.ts`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | o planejador continua a conversa da última resposta dele, se nenhuma linha do critério 4 vale | passou: duas paradas, pergunta respondida, dois passos de planejador, e a conversa retomada pelo Claude Code de verdade | `planner-talk.test.ts` `critério 1`; `planner-return.test.ts` `critério 1`; `a3-claude.test.ts` `critério 1` |
| 2 | a lista de arquivos mudados desde o começo da conversa, e o que volta quando a visita parou | passou, também com a pasta mudada durante a parada | `planner-message.test.ts`; `planner-return.test.ts` `critério 2` e `critério 7` |
| 3 | o que vai na mensagem de quem volta, com o defeito da revisão e a prova que falhou de novo | passou | `planner-message.test.ts`; `planner-return.test.ts` `critério 3` |
| 4 | as linhas que abrem outra conversa: 3300 s, conversa sumida, a saída de um trecho ou de todos, árvore que não pode ser lida, prova refeita, base que mudou e vaga | passou; a de 3000 s continua | `planner-talk.test.ts` `critério 4`; `planner-return.test.ts` `critério 4` |
| 5 | uma conversa que o programa resumiu não continua | passou | `planner-return.test.ts` `critério 5` |
| 6 | `--autocompact 1M` só no planejador, nova ou retomada | passou, sem abrir caixa | `planner-return.test.ts` `critério 6` |
| 7 | a visita interrompida e retomada: `go_on`, `continue`, `new`, conversa vencida, queda do condutor antes e depois de o modelo falar, resposta que ficou no disco | passou | `planner-talk.test.ts` `critério 7`; `planner-return.test.ts` `critério 7` |
| 8 | o gasto da conversa que continua é só o que ela já contou, e o limite passado é o saldo | passou | `planner-talk.test.ts` `critério 8`; `planner-return.test.ts` `critério 8` |
| 9 | a execução antiga com o `comum.md` de antes continua a conversa; os sete títulos de `roles/comum.md` | passou | `planner-return.test.ts` `critério 9` |
| 10 | a conversa do testador, do implementador e do revisor não muda: cada visita abre outra, e só o planejador continua | passou | `planner-return.test.ts` `critério 10` |

## Como a decisão lê o registro

A função pura `chooseTalk` recebe o estado calculado dos eventos e os trechos da conversa, cada um com a saída do programa e a hora da última escrita. Ela não lê disco nem relógio. `plannerTalk`, em `src/agent.ts`, lê esses trechos do disco e tira a árvore da pasta como está agora.

- O estado guarda, em `state.talks`, cada trecho do planejador por conversa, com a árvore e se o gasto dele já foi dito. Em `state.replied`, guarda a conversa da última resposta do planejador, com a base, a prova, o caminho e a versão do ticket daquela hora.
- `state.visitSeq` guarda o `seq` em que a visita em andamento começou, e é por ele que a decisão reconhece os trechos desta visita, porque o número da visita se repete quando uma nova prova é abandonada.
- `approve` esquece a última resposta. `giveUp` mantém os trechos e a resposta da prova abandonada, se ela é da mesma versão do ticket.

## O que não deu para testar

- Se um planejador de verdade, ao continuar, relê o que mudou. Só dá para ver no uso.
- Se a conversa que continua compensa: o critério 14 mede os cinco primeiros planos continuados.
- A pergunta (`ask`) com a pasta alterada não tem caso próprio. A pasta alterada durante uma parada tem (critério 7).
