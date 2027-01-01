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

## A medida dos planos continuados (critério 14)

Conta feita em 2027-01-01, só com a leitura dos registros das execuções comuns desde o [PR 183](https://github.com/mrpaiva/ovenbird/pull/183). Foram 25 planos continuados, em 20 execuções. Os cinco primeiros são os de `f2q5cf` (dois), `g22lnq`, `z25ek1` (o primeiro) e `2miohn` (o primeiro), tanto pela hora do começo como pela do desfecho. O sexto, que foi à entrega, terminou 88 segundos depois do quinto: cinco planos são uma amostra pequena.

| | Antes | Cinco primeiros | Régua | Todos os 25 |
| --- | --- | --- | --- | --- |
| Soma dos planos refeitos | | US$ 3,84 | até US$ 5,92: passa | US$ 19,20 |
| Mediana de um plano refeito | US$ 1,48 | US$ 0,68 | | US$ 0,75 |
| Foram à entrega sem outra volta | 6 de 10 | 2 de 5 | ao menos 3: não passa | 18 de 25 |
| Soma com o código, a prova e a revisão | | US$ 10,26 | | US$ 51,89 |

A régua não passou inteira, e por isso a decisão foi do dono do projeto, com estes números à vista: **"Mantém ligada"**.

O que a conta não prova:

- Os tickets não são os mesmos de antes, e parte da queda pode vir de tickets menores. Na mediana, o plano continuado custou 37% do primeiro plano da mesma execução; nos 9 planos refeitos que abriram outra conversa, nas execuções lidas, foram 79%. Esses 9 vêm de só 6 execuções, e 4 são de `azgh22`.
- Nenhum plano com código que já não existia foi visto, mas só os arquivos citados foram comparados com a pasta. Em 10 planos há arquivos que não estavam nela: em 5, abertos, são exemplos montados por testes; nos outros 5, dois deles entre os cinco primeiros, só os nomes foram vistos, e parecem do mesmo tipo.
- Três planos refeitos depois do PR 183 abriram outra conversa sem motivo no registro: um de `e7pjhe` e dois de `azgh22`. Talvez o motor fosse de antes dele; o registro não guarda a versão.

## O que não deu para testar

- Se um planejador de verdade, ao continuar, relê o que mudou. Só dá para ver no uso.
- A pergunta (`ask`) com a pasta alterada não tem caso próprio. A pasta alterada durante uma parada tem (critério 7).
