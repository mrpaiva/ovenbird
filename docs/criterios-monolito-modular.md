# Os critérios da fatia Monólito modular

Estão aqui os critérios da [spec](../.specs/features/monolito-modular/plan.md) que já têm resultado, por parte da entrega.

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

## S2: uma execução de antes continua valendo

Parte 2, só testes. Resultado de 2026-12-30, com Node 24.18.0, num Linux de mesa. A suíte inteira roda no CI.

`tests/fixtures/f708152/` guarda três execuções inventadas, com projeto e agente falsos, que o motor do commit `f708152` gravou, e o que esse motor mostrou ao lê-las. `record.ts`, na mesma pasta, as gravou uma vez. Não se grava de novo com um motor novo: o arquivo existe para provar que ele lê o que o antigo escreveu.

Uma mudança que altera de propósito o que `status`, `pending` ou o quadro mostram derruba o critério 7. Nesse caso, acerte à mão só a linha que mudou em `expected.json`, no mesmo PR, e diga nele por quê. O `runs.json` não muda nunca.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 7 | `status`, `pending` e o leitor do quadro mostram das três execuções o mesmo que o motor antigo mostrou, mais `seen` e `dir` no `status <execução> --json`, da issue #65, e `leads_to`, da issue #66, na que espera uma resposta | passou | `módulos, critério 7`, em `tests/saved-runs.test.ts` |
| 8 | `approved` leva até `delivered` a que esperava a aprovação | passou | `módulos, critério 8` |
| 9 | `resume` retoma do passo gravado a que caiu, e termina | passou | `módulos, critério 9` |
| 10 | os sete arquivos abertos pelo caminho estão em `src/` | passou | `módulos, critério 10` |
| 11 | com o resto do motor fora do disco, o condutor aberto termina, também num agente que roda um comando | passou | `módulos, critério 11`, sobre uma cópia do motor |
| 12 | o leitor que vê um evento desconhecido recomeça por `src/board-feed.ts` | já estava provado | `quadro, critério 7`, em `tests/board-feed.test.ts` |

O teste cai quando deveria. Em cópias do repositório:

- um evento do registro com o nome trocado no motor inteiro derruba os critérios 7 e 9;
- cada um dos sete arquivos, fora do lugar, derruba o critério 10, e todos, menos o `after-crash.ts`, derrubam também outro;
- o condutor que só abre `delivering.ts` na hora de entregar derruba o critério 11;
- dos 59 campos dos eventos gravados, trocar o nome de 43 derruba algum teste. Os outros 16 não mudam o que se lê nestas três execuções.

### O que não deu para testar

- O estado dentro da execução que o teste não cobre: agente parado no meio, revisão com defeito, espera por outra execução. As três gravadas não passam por aí.

## S3: os ciclos somem

Parte 9. Resultado de 2026-12-30, com Node 24.18.0, numa caixa Linux. A suíte inteira roda no CI.

As contas de tempo, gasto e casos saíram de `src/report.ts` para `src/figures.ts`, com o mesmo corpo. O leitor do quadro (`src/board-feed.ts`) não importa mais o terminal. Só muda o tipo que `toUsage` devolve: `RunUsage`, com os dois campos que `Row` usa.

Rodaram:

- `npm run typecheck`: passou.
- Os testes da lista do projeto (`app-boundary`, `c2-suggest`, `called-at`, `compile-cache`, `deadlines`, `flow`, `journal`, `junit`, `modules`, `proof`, `state`): 108 casos, nenhuma falha.
- `tests/figures.test.ts`, `tests/modules.test.ts`, `tests/deadlines.test.ts` e `tests/app-boundary.test.ts`: passaram.
- Sabotagens em dia: passou.
- `tests/board-feed.test.ts`, `tests/saved-runs.test.ts` e os outros testes do `status` e do quadro, fora da caixa: 732 testes em 24 arquivos, todos passaram. Dentro dela, 21 não rodam, porque ela não deixa abrir outra caixa.
- Antes e depois, numa pasta de execução igual: o quadro do `src/board-feed.ts` sai igual, salvo o `at` e o `ago`, e o `status` sai igual.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 13 | o leitor do quadro abre e escreve o quadro sem `report.ts` nem `cli.ts`; a exceção de `board-feed` com `report` saiu, e a lista e o máximo foram de 24 para 23 | em parte | `módulos, critério 13`, em `tests/figures.test.ts`, e `tests/modules.test.ts` |
| 24 | as cinco contas estão em `figures.ts`, com o mesmo corpo; `report.ts` não as declara nem as exporta; nenhum teste que já existia mudou, salvo o mapa, a exceção e o máximo de `tests/modules.test.ts` | passou | `módulos, critério 24`, em `tests/figures.test.ts` |

### Parte 8

Resultado de 2026-12-31, com Node 24.18.0, numa caixa Linux.

Os formatos da resposta de quem escreve o ticket (`toDraft`, `toAdvice`, `ADVICE_REASONS`, `MAX_WRONG` e os tipos `Draft`, `WrongFix` e `Advice`) e a leitura deles saíram de `src/draft.ts` para `src/answers.ts`, com o mesmo corpo. `src/claude.ts` não depende mais do preparo do ticket.

Rodaram, fora da caixa e com a `main` em `6e19622` junta:

- `npm run typecheck`: passou.
- Os testes ligados e os três arquivos fixos do `AGENTS.md`, 14 arquivos: 415 testes, nenhuma falha, `skipped 0`.

Dentro da caixa, parte de `tests/c5-ticket.test.ts` e dos testes que chamam o agente não consegue abrir outra caixa. Fora dela, todos passam. A suíte inteira ficou para o CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 13 | `src/claude.ts` é importado sem `src/draft.ts`; a exceção de `claude` com `draft` saiu, e a lista e o máximo foram de 23 para 22 | em parte | `módulos, critério 13`, em `tests/answers.test.ts`, e `tests/modules.test.ts` |
| 24 | os sete nomes estão em `answers.ts`, com o mesmo corpo; `draft.ts` não os declara, exporta nem repassa; dos testes que já existiam, só mudaram o mapa, a exceção e o máximo de `tests/modules.test.ts` e o caminho de um import de `tests/c5-ticket.test.ts` | passou | `módulos, critério 24`, em `tests/answers.test.ts` |

### Parte 3

Resultado de 2026-12-31, com Node 24.18.0, numa caixa Linux.

Os textos de base (`shorten`, `CUT`, `normalize`, `joinSome`, `shortId`, `sha256` e o tipo `Language`) saíram de `src/proof.ts`, `src/delivery.ts`, `src/versions.ts` e `src/habits.ts` para `src/text.ts`, e o nome da pasta da prova (`PROOF_DIR`) saiu de `src/proof.ts` para `src/paths.ts`, com o mesmo corpo. Quem usava os nomes passou a importá-los dos arquivos novos. Os quatro arquivos antigos não declaram nem repassam nenhum deles.

Rodaram:

- Fora da caixa, com a `main` em `4cfcd83` junta: `npm run typecheck` e 47 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 1.354 testes, nenhuma falha, `skipped 0`.
- Na revisão: `tests/m1-check.test.ts` e `tests/m2-round.test.ts`, que usam um arquivo de `tests/revisor/` em que mudou um import. Passaram.

A suíte inteira ficou para o CI, com `tests/memory-limit.test.ts` e `tests/connection-limit.test.ts`, que forçam limites de propósito.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 13 | `src/text.ts` e `src/paths.ts` são importados só com `src/errors.ts`; as quatro exceções com `src/proof.ts` saíram, e a lista e o máximo foram de 22 para 18 | em parte | `módulos, critério 13`, em `tests/text.test.ts`, e `tests/modules.test.ts` |
| 24 | os nomes e os valores estão nos arquivos novos, com o mesmo corpo; `proof.ts`, `delivery.ts`, `versions.ts` e `habits.ts` não os declaram nem repassam; dos testes que já existiam, só mudaram caminhos de import, e o mapa, as exceções e o máximo de `tests/modules.test.ts` | passou | `módulos, critério 24`, em `tests/text.test.ts` |

### Parte 4

Resultado de 2026-12-31, com Node 24.18.0, numa caixa Linux.

Os tipos dos resultados que uma execução grava (os da prova, da revisão, das regras e da entrega) e `itemsBy` saíram de `src/proof.ts`, `src/junit.ts`, `src/findings.ts`, `src/habits.ts`, `src/rules.ts` e `src/pull-text.ts` para `src/results.ts`, com o mesmo corpo. `src/results.ts` não importa nada do motor, e o diário e o estado (`src/journal.ts` e `src/state.ts`) não dependem mais da prova, das regras nem da entrega. Os seis arquivos antigos não declaram nem repassam esses nomes.

Rodaram, fora da caixa:

- Na branch, no computador: `npm run typecheck` e 54 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 1.465 testes, nenhuma falha, `skipped 0`.
- Na revisão, com a `main` em `e5a4bf5` junta: `npm run typecheck` e 53 arquivos de teste: 1.439 testes, 1.438 passaram. O outro, de `tests/endless-line.test.ts`, confere uma pasta sem permissão de leitura e não vale para o administrador, que era o usuário da máquina da revisão. Com um usuário comum, os 13 testes desse arquivo passam.

Dentro da caixa, parte de `tests/p1-proof.test.ts` e de `tests/r3-pull.test.ts` não consegue abrir outra caixa. Fora dela, todos passam. A suíte inteira ficou para o CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 13 | `src/results.ts` é importado sozinho; as sete exceções de `journal` e `state` saíram, e a lista e o máximo foram de 18 para 11 | em parte | `módulos, critério 13`, em `tests/results.test.ts`, e `tests/modules.test.ts` |
| 24 | os vinte tipos e `itemsBy` estão em `results.ts`, com o mesmo corpo; os seis arquivos antigos não os declaram nem repassam; dos testes que já existiam, só mudaram caminhos de import, e o mapa, as exceções e o máximo de `tests/modules.test.ts` | passou | `módulos, critério 24`, em `tests/results.test.ts` |

### Parte 5

Resultado de 2026-12-31, com Node 24.18.0, numa caixa Linux.

O que marca uma mudança delicada (`Changed`, `ERASES_POSIX`, `ERASES_LINE`, `isUnsure`, `speaksOfAccess`, `readAttention` e `pathWords`) saiu de `src/delivery.ts` para `src/attention.ts`. Os nomes de branch (`branchName` e `shortName`) saíram para `src/branch.ts`, e o tipo `Planned` com `plannedBranch` saíram de `src/habits-report.ts` para `src/planned.ts`. Tudo com o mesmo corpo. O leitor do repositório, o caminho curto e a prova não dependem mais da entrega. `deliveryLanguage` declara só os dois campos que lê, `changes` e `check`, no lugar do tipo `Promised`.

Rodaram:

- Fora da caixa, no computador, com a `main` em `6ce21c1` junta: `npm run typecheck` e 23 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 603 testes, nenhuma falha, `skipped 0`.
- Na revisão, também com a `main` junta: `npm run typecheck` e as quatro sabotagens que mudaram de arquivo. Os testes pegaram as quatro.

A suíte inteira ficou para o CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 13 | `src/attention.ts`, `src/branch.ts` e `src/planned.ts` não importam a entrega, e `src/habits.ts` não importa o ticket; as quatro exceções saíram, e a lista e o máximo foram de 11 para 7 | em parte | `módulos, critério 13`, em `tests/attention.test.ts`, e `tests/modules.test.ts` |
| 24 | os onze nomes estão nos arquivos novos, com o mesmo corpo; `src/delivery.ts` e `src/habits-report.ts` não os declaram nem repassam; dos testes que já existiam, só mudaram caminhos de import, o `file` de quatro sabotagens, e o mapa, as exceções e o máximo de `tests/modules.test.ts` | passou | `módulos, critério 24`, em `tests/attention.test.ts` |

### Parte 6

Resultado de 2026-12-31, com Node 24.18.0, numa caixa Linux.

A conferência do ticket (`checkTicket`, `checkUnwritten`, `privateDirs` e a classe `Blocked`) saiu de `src/intake.ts` para `src/check.ts`, com o mesmo corpo. `takenStart` e `describeTaken` foram junto, porque só `checkTicket` e `checkUnwritten` as usam. A espera por outra execução (`src/dependency.ts`) e o aviso de arquivos em comum (`src/overlap.ts`) não dependem mais da entrada da execução. `overlapWarnings` declara só os campos que lê, no tipo `Starting`, no lugar de `Request`.

Rodaram:

- Fora da caixa, no computador: `npm run typecheck` e 18 arquivos de teste, os ligados, com `tests/dependency.test.ts`, e os três fixos do `AGENTS.md`: 435 testes, nenhuma falha, `skipped 0`.
- Na revisão, com a `main` em `ff22376` junta: `npm run typecheck`, `tests/check.test.ts`, `tests/modules.test.ts` e a sabotagem que mudou de arquivo. Os testes a pegaram.

A suíte inteira ficou para o CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 13 | `src/check.ts`, `src/dependency.ts` e `src/overlap.ts` não importam `src/intake.ts`; as duas exceções saíram, e a lista e o máximo foram de 7 para 5 | em parte | `módulos, critério 13`, em `tests/check.test.ts`, e `tests/modules.test.ts` |
| 24 | os quatro nomes estão em `src/check.ts`, com o mesmo corpo, e `src/intake.ts` não os declara nem repassa; dos testes que já existiam, só mudaram o caminho de um import de `tests/dependency.test.ts`, o `file` de uma sabotagem, e o mapa, as exceções e o máximo de `tests/modules.test.ts` | passou | `módulos, critério 24`, em `tests/check.test.ts` |

### Parte 7

Resultado de 2026-12-31, com Node 24.18.0, numa caixa Linux.

O motivo do aviso (`reasonToNotify`) saiu de `src/notify.ts` para `src/notice.ts`, e o log com limite (`openLog` e `MAX_LOG_BYTES`) saiu de `src/commands.ts` para `src/log.ts`, com o mesmo corpo. `isExample` saiu de `src/stats.ts` para `src/store.ts`. `ENDING` continua em `src/notify.ts`, que agora o exporta. `launchConductor` recebe só o caminho da pasta da execução, em texto, e não o objeto `RunDir`.

Rodaram:

- Fora da caixa, no computador: `npm run typecheck` e 34 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 1.113 testes, nenhuma falha, `skipped 0`.
- Na revisão: `npm run typecheck`, `tests/notice.test.ts`, `tests/modules.test.ts` e quatro sabotagens do aviso, com a que mudou de arquivo. Os testes pegaram as quatro.

A suíte inteira ficou para o CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 13 | `src/notify.ts`, `src/launch.ts` e `src/log.ts` não importam o estado, a execução nem as medidas, e `src/prover.ts` não importa `src/commands.ts`; as quatro exceções saíram, e a lista e o máximo foram de 5 para 1 | em parte | `módulos, critério 13`, em `tests/notice.test.ts`, e `tests/modules.test.ts` |
| 24 | os quatro nomes estão nos arquivos novos, com o mesmo corpo, e `src/commands.ts`, `src/notify.ts` e `src/stats.ts` não os declaram nem repassam; dos testes que já existiam, só mudaram caminhos de import, o `file` da sabotagem `fluxo-t7`, e o mapa, as exceções e o máximo de `tests/modules.test.ts` | passou | `módulos, critério 24`, em `tests/notice.test.ts` |

A lista de exceções ficou vazia na parte 12, com o máximo em 0: o critério 13 fechou.

## S4: o sistema operacional num módulo só

Parte 10, primeira metade. Resultado de 2026-12-31, com Node 24.18.0, numa caixa Linux.

A pasta pessoal (`homeDir`, lida a cada chamada), as pastas do Ovenbird dentro dela (`stateRoot` e `configRoot`), os caminhos que o motor abre e o programa do Node saíram para `src/paths.ts`. Os treze arquivos de `src/` que os procuravam por conta própria usam esse arquivo agora, e `tests/modules.test.ts` acusa outro que traga um desses textos fora de comentário.

Rodaram:

- Fora da caixa, no computador, com a `main` em `51200dc` junta: `npm run typecheck` e 38 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 943 testes, nenhuma falha, `skipped 0`.
- Na revisão: `npm run typecheck`, `tests/paths.test.ts` e `tests/modules.test.ts`.

A suíte inteira ficou para o CI, com `tests/connection-limit.test.ts`, que também usa um arquivo que mudou.

Parte 10, segunda metade. Resultado de 2026-12-31, numa caixa Linux.

A conferência do disco e da caixa (`freeBytes`, `freeSpaceProblem`, `bwrapProblem`, `checkIsolation` e `runInBox`) saiu de `src/preflight.ts` para `src/machine.ts`, e a espera pela trava das cópias virou `waitForLock`, em `src/lock.ts`. `tests/modules.test.ts` acusa um texto do sistema ou um `sh` fora do módulo `system`.

Rodaram:

- Fora da caixa, no computador, com a `main` em `f37fe4a` junta: `npm run typecheck` e 26 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 535 testes, nenhuma falha, `skipped 0`.
- Na revisão, também com a `main` junta: `npm run typecheck`, `tests/machine.test.ts` e `tests/modules.test.ts`.

A suíte inteira ficou para o CI, com `tests/m2-round.test.ts`, que também usa um arquivo que mudou.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 14 | fora do módulo `system`, uma linha de código com `'bwrap'`, `'flock'`, `'notify-send'`, `process.kill` ou `/proc/`, ou que abre um `sh`, falha; a conferência do disco e da caixa fica em `src/machine.ts`, e a espera pela trava das cópias, em `src/lock.ts` | passou | `módulos, critério 14`, em `tests/modules.test.ts` e `tests/machine.test.ts` |
| 15 | só `src/paths.ts` usa `import.meta.dirname`, `process.execPath` ou `homedir`; a pasta pessoal é lida a cada chamada | passou | `módulos, critério 15`, em `tests/modules.test.ts` e `tests/paths.test.ts` |

## S5: só o agente conhece o fornecedor

Parte 11, primeira metade. Resultado de 2027-01-01, com Node 24.18.0, numa caixa Linux.

O que é do Claude Code saiu de `src/sandbox.ts`, do módulo `system`, e foi para `src/claude-box.ts`, do módulo `agent`: a caixa do programa (`programBox`, com `PROGRAM` e as variáveis que desligam o que ele faria por conta própria), a montagem do login (`loginArgs`) e a pasta do login padrão (`defaultLogin`, lida a cada chamada). A caixa, o login e os textos são os mesmos. `checkIsolation` agora pede `own` obrigatório: `src/preflight.ts` passa `'.claude'` e o opencode passa `'.local'`. `src/sandbox.ts`, `src/machine.ts` e `src/intake.ts` não trazem mais `claude` fora de comentário e de import.

Rodaram:

- Na caixa: `npm run typecheck`; `node --test tests/claude-box.test.ts`, com 3 testes e nenhuma falha; os 3 programas da prova em `.ovenbird/`, com a saída igual à esperada; a conferência `testes`, com 112 casos e nenhuma falha; e a conferência `sabotagens em dia`, sem trecho desatualizado.
- Fora da caixa, no computador: `npm run typecheck` e 33 arquivos de teste, os ligados e os três fixos, com 900 testes, nenhuma falha e `skipped 0`. Entre eles estão `tests/opencode-box.test.ts` e `tests/stalled-call.test.ts`, que mudaram e não rodam inteiros na caixa.
- Na revisão: `tests/paths.test.ts`, que passou.

A suíte inteira ficou para o CI.

Parte 11, segundo ticket. Resultado de 2027-01-01, com Node 24.18.0, numa caixa Linux.

O que o motor sabia de cada programa de agente saiu de `src/runtime.ts`, do módulo `run`, e foi para `src/programs.ts`, do módulo `agent`: o nome de cada programa, o formato do modelo e do esforço, quem pode usar o opencode, os modelos que uma execução pede e o aviso da nuvem. `checkRuntime` recebe de quem chama a função que confere um papel (`checkWorker`, de `src/programs.ts`), e `src/intake.ts` e `src/figures.ts` passam essa função. `src/runtime.ts` e `src/panel.ts` não trazem mais `claude` fora de comentário. Os textos de recusa são os mesmos.

Rodaram:

- Na caixa: `npm run typecheck`, sem erro; `node --test tests/programs.test.ts tests/modules.test.ts`, com 36 testes e nenhuma falha; os 3 programas da prova em `.ovenbird/`, com a saída igual à esperada; a conferência `testes`, com 112 casos e nenhuma falha; e a conferência `sabotagens em dia`, sem trecho desatualizado.
- Fora da caixa: 30 arquivos ligados à mudança, com 998 testes, nenhuma falha e nenhum pulado. Entre eles estão os nove que a caixa não deixa rodar inteiros, porque abrem outra caixa.
- `npm --prefix app run check`: 306 testes e nenhuma falha.

Parte 11, terceiro e último ticket. Resultado de 2027-01-02, com Node 24.18.0, numa caixa Linux.

`src/drafting.ts` não traz mais `claude` fora de comentário e de import. `runClaude` virou `callProgram`, em `src/claude.ts`. A frase do programa que sumiu do PATH é `PROGRAM_GONE`, em `src/claude-box.ts`, com o mesmo texto. `tests/modules.test.ts` acusa o nome numa linha de código de `src/` fora de `agent`, menos os nomes de arquivos da pessoa (`claude.json`, `claude.md` e `.claude`) e o caminho de um import.

Rodaram:

- Na caixa: `npm run typecheck`, sem erro; `node --test tests/modules.test.ts tests/claude-box.test.ts`, com 39 testes e nenhuma falha; os 3 programas da prova em `.ovenbird/`, com a saída igual à esperada (`[0,"o programa claude não está mais no PATH"]`, `true` e `0`); a conferência `testes`, com 114 casos e nenhuma falha; e a conferência `sabotagens em dia`, sem trecho desatualizado. `tests/stalled-call.test.ts`, que mudou, não roda inteiro na caixa, porque abre outra caixa.
- Fora da caixa: 25 arquivos ligados à mudança, com 715 testes, nenhuma falha e nenhum pulado. `tests/stalled-call.test.ts` está entre eles.
- `npm --prefix app run check`: 306 testes e nenhuma falha.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 16 | só o agente conhece o fornecedor: a caixa, as variáveis e a pasta do login do Claude Code ficam em `src/claude-box.ts`; os nomes dos programas ficam em `src/programs.ts`; `src/sandbox.ts`, `src/machine.ts`, `src/intake.ts`, `src/runtime.ts`, `src/panel.ts` e `src/drafting.ts` não trazem o nome `claude`; e uma linha de código de `src/` fora de `agent` que traga `claude` falha | passou | `módulos, critério 16`, em `tests/modules.test.ts`, `tests/claude-box.test.ts` e `tests/programs.test.ts` |
| 17 | `checkRuntime` recebe de quem chama a função que confere um papel, e um `program` que o papel não aceita é recusado com o texto de hoje | passou | `módulos, critério 17`, em `tests/programs.test.ts` |

## S6: o motor sem o terminal

Parte 12. Resultado de 2026-12-31, com Node 24.18.0, numa caixa Linux.

Começar, retomar, seguir sem esperar, cancelar e provar de novo saíram de `src/cli.ts` para `src/control.ts`, que não imprime nada e devolve o que o comando mostra. `src/cli.ts` ficou com os argumentos e as frases de sucesso. Um programa que continua aberto não segura a trava depois de abrir o condutor, e um pedido é conferido pela hora em que foi feito, e não pela hora em que o programa abriu. `não consegui iniciar o condutor` não derruba mais o programa que chamou, e `tests/modules.test.ts` tem a lista de exceções vazia, com o máximo em 0.

A única diferença no que um comando mostra: o rastro que vinha depois de `não consegui iniciar o condutor` some. Responder, avaliar e publicar ficaram para a parte 13. A suíte inteira fica para o CI.

Rodaram:

- Fora da caixa, no computador: `npm run typecheck` e 40 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 762 testes, nenhuma falha, `skipped 0`.
- Na revisão: `npm run typecheck`, `tests/control.test.ts`, `tests/modules.test.ts` e as três sabotagens que mudaram de arquivo. Os testes pegaram as três.

A suíte inteira ficou para o CI, com `tests/m2-round.test.ts`, que também usa um arquivo que mudou.

Parte 13, primeiro de três tickets. Resultado de 2027-01-01, com Node 24.18.0, numa caixa Linux.

Responder saiu de `src/cli.ts` para `answerRun`, em `src/control.ts`, com as mesmas conferências e na mesma ordem. Um programa que responde não escreve na saída nem no erro, e a trava é fechada também quando a resposta é recusada. A saída do comando não muda. Faltam avaliar e publicar.

Rodaram:

- Fora da caixa, no computador: `npm run typecheck` e 71 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 1.553 testes, nenhuma falha, `skipped 0`.
- Na revisão: `npm run typecheck`, `tests/control.test.ts` e a sabotagem que mudou de arquivo. O teste a pegou.

A suíte inteira ficou para o CI, com `tests/m2-round.test.ts`, que também usa um arquivo que mudou.

Parte 13, segundo de três tickets. Resultado de 2027-01-01, com Node 24.18.0, numa caixa Linux.

Avaliar saiu de `src/cli.ts` para `reviewRun`, em `src/control.ts`, com as mesmas conferências e na mesma ordem. Ele devolve os dados e não imprime nada, e a trava é fechada também quando a gravação falha. A saída do comando não muda. Falta publicar.

Rodaram:

- Fora da caixa, no computador: `npm run typecheck` e 45 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 1.435 testes, nenhuma falha, `skipped 0`.
- Na revisão: `npm run typecheck`, `tests/control.test.ts`, `tests/v1-review.test.ts` e `tests/v2-items.test.ts`.

A suíte inteira ficou para o CI.

Parte 13, último de três tickets. Resultado de 2027-01-01, com Node 24.18.0, numa caixa Linux.

Publicar saiu de `src/cli.ts` para `previewPublish` e `publishDelivery`, em `src/control.ts`, com as mesmas conferências e na mesma ordem. Cada linha vai a quem chama na hora em que acontece, e a trava é fechada também quando a descrição, o envio ou a gravação falha. A exceção é que, durante o envio, o `git` e os ganchos da pessoa escrevem no erro do programa, como no comando. A única diferença do comando é que, sem destino, as linhas saem juntas no fim, e não uma a uma. Com isto, os critérios 18, 19 e 20 fecham para `src/control.ts`, com a suíte inteira no CI.

Rodaram:

- Fora da caixa, no computador: `npm run typecheck` e 25 arquivos de teste, os ligados e os três fixos do `AGENTS.md`: 547 testes, nenhuma falha, `skipped 0`.
- Na revisão: `npm run typecheck`, `tests/control.test.ts` e `tests/d7-publish.test.ts`.

A suíte inteira ficou para o CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 18 | um programa começa, responde, acompanha até `delivered`, avalia uma entrega, publica uma, vê o que iria num PR e cancela uma execução sem escrever na saída nem no erro, e não segura a trava depois de abrir o condutor; na publicação, a exceção é o que o `git` e os ganchos escrevem no erro durante o envio | passou | `módulos, critério 18`, em `tests/control.test.ts` |
| 19 | `control` lança `Refused` com o mesmo texto que o comando mostra hoje, nas cinco recusas de retomar, cancelar e refazer, nas quatro recusas de `answerRun`, nas recusas de `reviewRun` e nas recusas de `publishDelivery`; a resposta do `gh` que não é JSON passa como erro de JSON | passou | `módulos, critério 19`, em `tests/control.test.ts` |
| 20 | `run`, `resume`, `cancel`, `reprove`, `answer`, `review` e `publish` mantêm a saída, o erro e o código de saída de hoje; sem destino, as linhas de `publish` saem juntas no fim | passou | os testes que já existiam: `tests/s1-run.test.ts`, `tests/s5-resume.test.ts`, `tests/s5-cancel.test.ts`, `tests/reprove.test.ts`, `tests/s4-person.test.ts`, `tests/t1-approval.test.ts`, `tests/seen.test.ts`, `tests/said.test.ts`, `tests/v1-review.test.ts`, `tests/v2-items.test.ts`, `tests/adjusted.test.ts`, `tests/stats-overall.test.ts`, `tests/unwritable-run.test.ts`, `tests/d7-publish.test.ts`, `tests/publish-invitation.test.ts`, `tests/outdated-proof.test.ts` e `tests/r3-pull.test.ts` |

## S7: cada arquivo na pasta do seu módulo

Partes 14 a 23, feitas por um script que move os arquivos e troca os caminhos. Nada muda no uso. Resultado de 2027-01-02, com Node 24.18.0, na nuvem.

Em cada parte rodaram o `npm run typecheck` e os testes dos limites, dos documentos e dos caminhos em texto, sem falha. A suíte inteira fica para o CI. Os que usam o Claude Code instalado rodaram com as dez partes juntas: `tests/a3-claude.test.ts`, `tests/a7-tickets.test.ts` e `tests/deadlines.test.ts`, 19 testes, `skipped 0`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 26 | sem quem encerre os processos largados, o teste da queda falha, e o condutor de mentira prova que abriu | passou | a sabotagem `modulos-26`, e `tests/crash-window.test.ts` |
| 21 | `src/` tem só as nove portas do programa e as quinze pastas | passou | `módulos, critério 21`, em `tests/modules.test.ts` |
| 22 | cada porta do programa importa só a porta do módulo dela, e `relay` e `bridge` não importam nada do motor | passou | `módulos, critério 22`, em `tests/modules.test.ts` |
| 23 | `docs/arquivos.md` mostra os módulos na ordem, o que cada um pode usar e os arquivos de cada um | passou | `módulos, critério 23`, em `tests/modules.test.ts` |
