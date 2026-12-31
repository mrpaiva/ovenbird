# Os critérios da fatia opencode

Estão aqui os critérios da [spec](../.specs/features/opencode/plan.md) que já têm resultado, por parte da entrega.

## Ticket D: a cota gratuita que acaba aparece com o nome certo

O motivo `free_limit` existe e é mostrado pelo `status`, pelo `pending`, pelo `stats` e pelo quadro. Nenhuma execução para por ele ainda: quem grava a parada é outro ticket. O `resume` não libera gasto nem minutos para ele, e ele não pausa outra execução, porque não é limite do plano do Claude.

Os critérios 1 a 4 são os do ticket, e provam os critérios 21 e 22 da spec. Resultado de 2026-12-30, numa caixa Linux, com `npm run typecheck` e `node --test` nos arquivos abaixo.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | `status` mostra `estado: waiting (free_limit)`, o detalhe, `o limite volta em:` com a hora de `resets_at`, e o `resume`; sem `resets_at`, a linha da hora não aparece | passou | `critério 1` (2 testes) em `tests/opencode-limit.test.ts` |
| 2 | `pending` lista a parada como um limite, sem o campo `releases`; `resume` não libera gasto nem minutos; `stats` conta `cota gratuita do opencode` | passou | `critério 2` (3 testes) em `tests/opencode-limit.test.ts` |
| 3 | o quadro pergunta `A cota gratuita do opencode acabou no meio de <etapa>. Continuo?`, com a hora da volta em `why`; antes da etapa, diz `antes`; sem hora, ou com uma que não é data, não há `why` | passou | `critério 3` (3 testes) em `tests/board.test.ts` |
| 4 | as outras quatro paradas mantêm o texto; `isPlanLimit` não reconhece `free_limit`; a parada não pausa outra execução | passou | `critério 4` (3 testes) em `tests/opencode-limit.test.ts` e (1 teste) em `tests/board.test.ts` |

Comandos que rodaram de verdade, com o resultado:

- `node --test tests/opencode-limit.test.ts tests/board.test.ts`: 220 testes, todos passaram.
- `npm run typecheck`: sem erro.
- Os 10 arquivos de teste da lista da caixa (`testes`): 105 casos, todos passaram.
- A conferência de sabotagens: nenhum trecho procurado mudou de quantidade.
