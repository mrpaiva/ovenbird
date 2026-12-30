# Os critérios da onda: a chamada parada ou sem fim

É a primeira de cinco partes da [issue 114](https://github.com/mrpaiva/ovenbird/issues/114), e liga aos critérios 5, 6 e 9 da [spec da onda](../.specs/features/onda/plan.md). Os critérios 1 a 3 do ticket são os 5 e 6 da spec; o 4 é o 9 (os prazos, que não mudam) e o "para como hoje". Os testes têm `issue 114, parte 1, critério N` no nome, e o N é o deste ticket. Os de função abrem o código direto; os de processo abrem o programa do agente com o Claude de mentira, e por isso ficam fora da caixa.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | sem linha nova por 15 minutos, e sem comando rodando ou na fila, a chamada é encerrada com `agent_idle` (spec 5) | passou na parte de função e na prova `parada`. A parte de processo ainda não rodou | `tests/stalled-call.test.ts`, `critério 1, função` e `critério 1, processo`; `.ovenbird/parada.mjs` |
| 2 | mais de 400 usos de ferramenta encerram com `agent_endless`; `StructuredOutput` e um pedido repetido não contam (spec 6) | passou na parte de função e na prova `sem-fim`. A de processo ainda não rodou | `critério 2, função` e `critério 2, processo`; `.ovenbird/sem-fim.mjs` |
| 3 | a chamada encerrada usa a resposta válida que já chegou; sem ela, grava `failed` com o motivo, o detalhe e o gasto (spec 5 e 6) | passou na parte de função e na prova `o-que-grava`. A de processo (o limite de tempo vence a parada na mesma volta) ainda não rodou | `critério 3, função` e `critério 3, processo`; `.ovenbird/o-que-grava.mjs` |
| 4 | a execução para como numa falha de hoje, e `resume` volta à mesma visita e conversa; `ovenbird ticket` mostra o motivo; os prazos de 600 s e 1800 s não mudaram (spec 9) | passou na parte de função e na prova `para-como-hoje`. A de processo (pedido mínimo com 401 usos, e `ovenbird ticket`) ainda não rodou | `critério 4, função` e `critério 4, processo`; `.ovenbird/para-como-hoje.mjs` |

## Como foi conferido dentro da caixa, em 2026-12-30

- `npm run typecheck`: sem erro.
- `node --test --test-name-pattern='função' tests/stalled-call.test.ts`: 4 de 4.
- Os quatro casos de `.ovenbird/`: cada um saiu igual ao esperado.
- Os 9 arquivos de teste do comando do projeto: 76 casos, nenhum falhou, `tests/deadlines.test.ts` entre eles.
- As sabotagens em dia: 124, nenhuma desatualizada.
- O limite de tempo contra a parada: com um programa que não escreve nenhuma linha e os dois prazos em 1 s, `runClaude` termina em `time_limit`; numa cópia com a ordem trocada, termina em `agent_idle`. Foi com um `bwrap` de mentira, que só espera: não substitui o teste de processo.

## O que não deu para testar

- **Os 9 testes de processo de `tests/stalled-call.test.ts` não rodaram.** Eles abrem o programa do agente dentro de uma caixa, e a caixa daqui não deixa criar o namespace (`bwrap: No permissions to create a new namespace`). Sem a caixa, o agente nem começa, e o teste falha antes de checar o que prova. Para rodar fora: `node --test tests/stalled-call.test.ts`. Até lá, eles não contam como passou.
- **Os demais testes ligados à mudança** (`tests/a3-claude.test.ts`, `tests/a3-boxes.test.ts`, `tests/a4-outcomes.test.ts`, `tests/a5-limits.test.ts`, `tests/a6-resume.test.ts`, `tests/a7-tickets.test.ts`, `tests/a11-owner.test.ts`, `tests/c5-ticket.test.ts`, `tests/planner-talk.test.ts`, `tests/planner-return.test.ts`, `tests/dependency.test.ts`) também não rodaram aqui. Para rodar fora: `node --test tests/stalled-call.test.ts tests/a3-claude.test.ts tests/a3-boxes.test.ts tests/a4-outcomes.test.ts tests/a5-limits.test.ts tests/a6-resume.test.ts tests/a7-tickets.test.ts tests/a11-owner.test.ts tests/c5-ticket.test.ts tests/planner-talk.test.ts tests/planner-return.test.ts tests/dependency.test.ts`.
- **Esperar 15 minutos de verdade.** Os testes de processo trocam o prazo pelo parâmetro `idleSeconds` de `runClaude`, de 1 s ou 1,5 s; só o teste de função usa os 900 s do código.
- **Uma parada com o Claude de verdade.** O Claude de mentira segue o roteiro; a conta real e o modelo de verdade ficam para um uso.
