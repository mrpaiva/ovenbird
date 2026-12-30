# Os critérios da fatia Monólito modular

Estão aqui os critérios da [spec](../.specs/features/monolito-modular/plan.md) que já têm resultado, por parte da entrega.

## S2: uma execução de antes continua valendo

Parte 2, só testes. Resultado de 2026-12-30, com Node 24.18.0, num Linux de mesa. A suíte inteira roda no CI.

`tests/fixtures/f708152/` guarda três execuções inventadas, com projeto e agente falsos, que o motor do commit `f708152` gravou, e o que esse motor mostrou ao lê-las. `record.ts`, na mesma pasta, as gravou uma vez. Não se grava de novo com um motor novo: o arquivo existe para provar que ele lê o que o antigo escreveu.

Uma mudança que altera de propósito o que `status`, `pending` ou o quadro mostram derruba o critério 7. Nesse caso, acerte à mão só a linha que mudou em `expected.json`, no mesmo PR, e diga nele por quê. O `runs.json` não muda nunca.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 7 | `status`, `pending` e o leitor do quadro mostram das três execuções o mesmo que o motor antigo mostrou | passou | `módulos, critério 7`, em `tests/saved-runs.test.ts` |
| 8 | `approved` leva até `delivered` a que esperava a aprovação | passou | `módulos, critério 8` |
| 9 | `resume` retoma do passo gravado a que caiu, e termina | passou | `módulos, critério 9` |
| 10 | os seis arquivos abertos pelo caminho estão em `src/` | passou | `módulos, critério 10` |
| 11 | com o resto do motor fora do disco, o condutor aberto termina, também num agente que roda um comando | passou | `módulos, critério 11`, sobre uma cópia do motor |
| 12 | o leitor que vê um evento desconhecido recomeça por `src/board-feed.ts` | já estava provado | `quadro, critério 7`, em `tests/board-feed.test.ts` |

O teste cai quando deveria. Em cópias do repositório:

- um evento do registro com o nome trocado no motor inteiro derruba os critérios 7 e 9;
- cada um dos seis arquivos, fora do lugar, derruba o critério 10, e todos, menos o `after-crash.ts`, derrubam também outro;
- o condutor que só abre `delivering.ts` na hora de entregar derruba o critério 11;
- dos 59 campos dos eventos gravados, trocar o nome de 43 derruba algum teste. Os outros 16 não mudam o que se lê nestas três execuções.

### O que não deu para testar

- O estado dentro da execução que o teste não cobre: agente parado no meio, revisão com defeito, espera por outra execução. As três gravadas não passam por aí.
