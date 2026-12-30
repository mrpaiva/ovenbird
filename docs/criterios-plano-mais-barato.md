# Os critérios da fatia Plano mais barato

Estão aqui os critérios da S1 da [spec](../.specs/features/plano-mais-barato/plan.md), a parte da issue 30 que decide quando o planejador que volta continua a conversa de antes. Esta fatia é a primeira de três tickets da issue 30: só a decisão, em `src/planner-talk.ts`. Ninguém chama a função ainda, e nenhuma execução muda. A mensagem de quem continua e a ligação nas execuções vêm nos dois tickets seguintes.

## S1: o planejador que volta continua a conversa

Resultado de 2026-12-30, no ambiente de teste da caixa do Ovenbird. Rodaram `node --test tests/planner-talk.test.ts` (57 de 57), `npm run typecheck`, a conferência das sabotagens, os nove programas de `.ovenbird/` e a lista de testes da caixa (76 casos, nenhum falhou). `tests/a3-claude.test.ts` foi pulado: não há Claude Code instalado na caixa.

Os testes da decisão estão em `tests/planner-talk.test.ts`, com `issue 30, critério N` no nome. O N é o da spec.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a decisão continua a conversa da última resposta do planejador, se nenhuma linha do critério 4 vale | passou, como decisão pura; não ligada às execuções | `critério 1` (7 testes) |
| 2 | a mensagem de quem continua começa com o texto fixo e lista os arquivos mudados | fica para o segundo ticket | — |
| 3 | o que vai na mensagem de quem continua, e a visita interrompida | a parte da visita interrompida (decisão) passou; a mensagem fica para o segundo ticket | `critério 7` |
| 4 | as linhas que abrem outra conversa: sem o arquivo, a espera apontada, 55 minutos desde a última escrita em que o modelo falou, cache de 5 minutos, metade da janela, resumo, base, prova, caminho e versão | passou | `critério 4` (31 testes, com as quatro funções que mexem na base), e `a3-claude.test.ts`, que confere a saída de verdade (pulado aqui) |
| 5 | uma conversa que o programa resumiu, ou tentou resumir, não continua | passou | `critério 5` (3 testes) |
| 6 | `--autocompact 1M` só no planejador | fica para o terceiro ticket | — |
| 7 | a visita interrompida e retomada: segue de onde parou, continua ou abre outra | passou, para a decisão; a mensagem de cada caso fica para o segundo ticket | `critério 7` (14 casos: 9 de retomada, 3 de conversa sem resposta e 2 depois de uma nova prova abandonada) |
| 8 | o gasto da conversa que continua é só o que ela já tinha contado | passou para o total já contado; a soma no fim da chamada fica para o terceiro ticket | `critério 8` |
| 9 | a execução antiga entra na decisão sem campo novo | passou para a decisão: sai dos eventos de hoje; a recusa das instruções antigas fica para o segundo ticket | `critério 9` |
| 10 | a conversa do testador, do implementador e do revisor não muda | não muda nada: nenhuma execução chama a função | — |

### Por que os critérios 2, 3, 6 e 10 não entram aqui

Eles dependem da mensagem de quem continua e da ligação nas execuções, que são o segundo e o terceiro ticket. Nada deste ticket os contradiz, mas não há prova deles ainda.

## Como a decisão lê o registro

A função pura `chooseTalk` recebe o estado calculado dos eventos e os trechos da conversa, cada um com a saída do programa e a hora da última escrita. Ela não lê disco nem relógio.

- O estado guarda, em `state.talks`, cada trecho do planejador por conversa, com a árvore e se o gasto dele já foi dito. Em `state.replied`, guarda a conversa da última resposta do planejador, com a base, a prova, o caminho e a versão do ticket daquela hora.
- `state.visitSeq` guarda o `seq` em que a visita em andamento começou, e é por ele que a decisão reconhece os trechos desta visita, porque o número da visita se repete quando uma nova prova é abandonada.
- `approve` esquece a última resposta. `giveUp` mantém os trechos e a resposta da prova abandonada, se ela é da mesma versão do ticket.

## O que não deu para testar

- `tests/a3-claude.test.ts`, o teste `issue 30, critério 4: a saída do Claude Code de verdade dá o tamanho da conversa e a janela do modelo`, foi pulado: não há Claude Code instalado nesta máquina. Para rodar: `node --test tests/a3-claude.test.ts` numa máquina com o Claude Code instalado.
