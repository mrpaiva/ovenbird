# Os critérios da fatia Plano mais barato

Estão aqui os critérios da S1 da [spec](../.specs/features/plano-mais-barato/plan.md), a parte da issue 30 que decide quando o planejador que volta continua a conversa de antes. Esta fatia é a primeira de três tickets da issue 30: só a decisão, em `src/planner-talk.ts`. Ninguém chama a função ainda, e nenhuma execução muda. A mensagem de quem continua e a ligação nas execuções vêm nos dois tickets seguintes.

## S1: o planejador que volta continua a conversa

Resultado de 2026-12-30, fora da caixa do Ovenbird: `tests/planner-talk.test.ts` (62 de 62), `tests/a3-claude.test.ts`, com o Claude Code 2.1.358 e a API de mentira, sem nenhum pulado, `npm run typecheck` e os nove casos do ticket.

Os testes da decisão estão em `tests/planner-talk.test.ts`, com `issue 30, critério N` no nome. O N é o da spec.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a decisão continua a conversa da última resposta do planejador, se nenhuma linha do critério 4 vale | passou, como decisão pura; não ligada às execuções | `critério 1` (7 testes) |
| 2 | a mensagem de quem continua começa com o texto fixo e lista os arquivos mudados | fica para o segundo ticket | — |
| 3 | o que vai na mensagem de quem continua, e a visita interrompida | a parte da visita interrompida (decisão) passou; a mensagem fica para o segundo ticket | `critério 7` |
| 4 | as linhas que abrem outra conversa: sem o arquivo, a espera apontada, 55 minutos desde a última escrita em que o modelo falou, cache de 5 minutos, metade da janela, resumo, base, prova, caminho e versão | passou | `critério 4`, com as quatro funções que mexem na base, e `a3-claude.test.ts`, que confere a saída de verdade |
| 5 | uma conversa que o programa resumiu, ou tentou resumir, não continua | passou | `critério 5` |
| 6 | `--autocompact 1M` só no planejador | fica para o terceiro ticket | — |
| 7 | a visita interrompida e retomada: segue de onde parou, continua ou abre outra | passou, para a decisão; a mensagem de cada caso fica para o segundo ticket | `critério 7`: retomada, conversa sem resposta e nova prova abandonada |
| 8 | o gasto da conversa que continua é só o que ela já tinha contado | passou para o total já contado; a soma no fim da chamada fica para o terceiro ticket | `critério 8` |
| 9 | a execução antiga entra na decisão sem campo novo | passou para a decisão: sai dos eventos de hoje; as instruções guardadas numa execução antiga ficam para o terceiro ticket | `critério 9` |
| 10 | a conversa do testador, do implementador e do revisor não muda | não muda nada: nenhuma execução chama a função | — |

### Por que os critérios 2, 3, 6 e 10 não entram aqui

Eles dependem da mensagem de quem continua e da ligação nas execuções, que são o segundo e o terceiro ticket. Nada deste ticket os contradiz, mas não há prova deles ainda.

## Como a decisão lê o registro

A função pura `chooseTalk` recebe o estado calculado dos eventos e os trechos da conversa, cada um com a saída do programa e a hora da última escrita. Ela não lê disco nem relógio.

- O estado guarda, em `state.talks`, cada trecho do planejador por conversa, com a árvore e se o gasto dele já foi dito. Em `state.replied`, guarda a conversa da última resposta do planejador, com a base, a prova, o caminho e a versão do ticket daquela hora.
- `state.visitSeq` guarda o `seq` em que a visita em andamento começou, e é por ele que a decisão reconhece os trechos desta visita, porque o número da visita se repete quando uma nova prova é abandonada.
- `approve` esquece a última resposta. `giveUp` mantém os trechos e a resposta da prova abandonada, se ela é da mesma versão do ticket.

## O que não deu para testar

- Se um planejador de verdade, ao continuar, relê o que mudou. Só dá para ver depois do terceiro ticket, no uso.
