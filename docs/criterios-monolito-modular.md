# Os critérios da fatia Monólito modular

Estão aqui os critérios 1 a 6 da [spec](../.specs/features/monolito-modular/plan.md), da parte 1: um teste que acusa quem fura o limite entre os módulos do motor. Só o teste e os textos mudam; nenhum arquivo de `src/` nem de `app/` muda.

## S1: um teste acusa quem fura o limite

Resultado de 2026-12-30, com Node 24.18.0, numa caixa Linux. Rodaram `npm run typecheck` e `node --test tests/modules.test.ts tests/app-boundary.test.ts tests/deadlines.test.ts`: 36 testes, todos passaram. A conta do teste sobre o repositório de verdade deu os 24 pares de exceção de hoje, sem problema fora deles. A revisão achou que um comentário logo acima de um import podia escondê-lo, e um teste do critério 1 agora o prova. A revisão também achou que um import de tipo com `.js` passava sem ser acusado, e testes dos critérios 1, 2 e 4 agora o provam. Os casos de violação da prova rodaram numa cópia temporária, sem `node_modules`, com o teste contra cada mudança: os seis jeitos de importar `cli` acusados (e `proof` → `flow` passando), `import()` sem texto fixo, a porta de dentro da pasta, arquivo e pasta sem módulo, a lista com ciclo e a exceção que sumiu. A suíte inteira roda no CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | um import fora da regra falha com a frase do critério 1, em todo jeito de importar; `import()` sem texto fixo falha | passou | `critério 1` (8 testes) e o teste sobre o repositório |
| 2 | outro módulo sem ser pela porta falha com `use src/<módulo>/index.ts`; a própria porta, de dentro da pasta, falha | passou | `critério 2` (7 testes) |
| 3 | a exceção que falta e a que não acontece mais falham; a lista tem no máximo 24 pares, sem repetir | passou | `critério 3` (5 testes) |
| 4 | arquivo ou pasta de `src/` sem módulo falha, com a pasta sem barra no fim; um import de `src/` que o teste não reconhece também falha; `relay.ts` e `watch.sh` não contam | passou | `critério 4` (4 testes) |
| 5 | módulo que usa um que vem depois falha; a lista em ordem passa | passou | `critério 5` |
| 6 | o `AGENTS.md` traz a regra, o sim do dono e o motivo numa linha de `## Código`; `AD-010` está no `STATE.md` | passou | `critério 6` (2 testes) |

Os testes ficam em `tests/modules.test.ts`, com `módulos, critério N` no nome. Cada um roda bem abaixo de 2 s.
