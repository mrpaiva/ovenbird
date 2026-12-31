# Os critérios da onda: a chamada parada ou sem fim

É a primeira de cinco partes da [issue 114](https://github.com/mrpaiva/ovenbird/issues/114), e liga aos critérios 5, 6 e 9 da [spec da onda](../.specs/features/onda/plan.md). Os critérios 1 a 3 do ticket são os 5 e 6 da spec; o 4 é o 9 (os prazos, que não mudam) e o "para como hoje". Os testes têm `issue 114, parte 1, critério N` no nome, e o N é o deste ticket. Os de função abrem o código direto; os de processo abrem o programa do agente com o Claude de mentira, e por isso ficam fora da caixa.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | sem linha nova por 15 minutos, e sem comando rodando ou na fila, a chamada é encerrada com `agent_idle` (spec 5) | passou | `tests/stalled-call.test.ts`, `critério 1, função` e `critério 1, processo` |
| 2 | mais de 400 usos de ferramenta encerram com `agent_endless`; `StructuredOutput` e um pedido repetido não contam (spec 6) | passou | `critério 2, função` e `critério 2, processo` |
| 3 | a chamada encerrada usa a resposta válida que já chegou; sem ela, grava `failed` com o motivo, o detalhe e o gasto (spec 5 e 6) | passou | `critério 3, função` e `critério 3, processo` |
| 4 | a execução para como numa falha de hoje, e `resume` volta à mesma visita e conversa; `ovenbird ticket` mostra o motivo; os prazos de 600 s e 1800 s não mudaram (spec 9) | passou | `critério 4, função` e `critério 4, processo` |

## Como foi conferido, em 2026-12-30

- No computador, fora da caixa, na entrega do Ovenbird (`b3a9b0f`): 518 testes de 16 arquivos, nenhum falhou, `skipped 0`. Entram os que abrem o agente com o Claude de mentira, que a caixa da prova não deixa abrir.
- A [revisão independente](../.specs/features/onda/review.md) não achou defeito. Com o Claude Code de verdade e uma API de mentira que não responde, a chamada terminou em `agent_idle`.
- `runClaude` exige que quem chama diga `activeAt`, mesmo que seja `undefined`. Sem isso, tirar a ligação em `src/agent.ts` faria um comando longo passar por silêncio, e nenhum teste notava. Agora o `npm run typecheck` recusa.

## O que não deu para testar

- **Esperar 15 minutos de verdade.** Os testes de processo trocam o prazo pelo parâmetro `idleSeconds` de `runClaude`, de 1 s ou 1,5 s; só o teste de função usa os 900 s do código.
- **Uma parada com a API de verdade.** Só um uso mostra.
