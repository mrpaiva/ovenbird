# A leitura de uma execução do quadro serve a outro leitor

**Kind**: feature

## Problem

O leitor do quadro, `src/board-feed.ts`, sabe ler uma execução do disco: o título, o projeto, os casos, os limites, a hora da queda, o tempo e o gasto. Essas funções moram dentro do programa, que escreve o quadro assim que é aberto. Outro leitor, como o do painel de uma execução, não consegue usá-las.

É o primeiro dos três tickets da parte 1-1 da spec `.specs/features/agir-na-janela/plan.md`. O quadro não muda.

## Criteria

### S1: A leitura fora do programa (P1)

**Acceptance Criteria**

1. WHEN um programa importa `src/seen.ts` THEN the system SHALL não escrever nada na saída nem no erro, e não ler a entrada
2. WHEN um programa chama `look`, de `src/seen.ts`, com uma execução THEN the system SHALL devolver o mesmo que o leitor do quadro usa hoje para montar o cartão dela
   - `workOf`, do mesmo arquivo, devolve o tempo e o gasto, como hoje
3. The `src/board-feed.ts` SHALL escrever o mesmo quadro de hoje, com o que usa de `src/seen.ts`, sem uma segunda cópia das funções

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. Nos casos `so-importa` e `le-uma`, um programa pequeno, escrito pelo caso na pasta temporária e aberto com o `node`, com a entrada ligada a `/dev/null`, importa `src/seen.ts` pelo caminho inteiro. Se o arquivo não existe, o caso grava `[]`.

**A execução** é `.local/state/ovenbird/runs/aaaaaa/`, escrita à mão, com `ticket.md` (uma linha, `# Um ticket`), um `lock` vazio, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual à pasta `repo`, que existe e está vazia, e `flow` igual a `flow.json`), `flow/flow.json` com `{"version":1,"flow":"f","start":"a","steps":{"a":{"kind":"script","command":["true"],"next":{"done":"b"}},"b":{"kind":"person","question":"Segue?","next":{"yes":"delivered","cancel":"cancelled"}}}}`, e `events.jsonl`. Cada evento tem `v` 1, `seq` a partir de 1 e `at`. São quatro: `run_created` (`project` igual a `loja` e `flow` igual a `f`), às 12:00:00 de 2026-12-01, em UTC; `step_started` (`step` igual a `a`, `visit` 1 e `interrupted` falso), às 12:00:00; `step_finished` (`step` igual a `a`, `verdict` igual a `done` e `summary` igual a `feito`), às 12:01:30; e `asked` (`step` igual a `b`), às 12:01:30.

## Cases

### so-importa

- criterion: 1
- level: command
- action: um programa que só importa `src/seen.ts` e depois grava num arquivo os tipos de `look` e de `workOf`. O caso grava uma lista JSON com os dois tipos, a saída do programa, o erro dele e o código de saída
- expected: `["function","function","","",0]`
- uses: src/seen.ts

### le-uma

- criterion: 2
- level: command
- action: o programa importa também `findRun` e `viewRun`, de `src/store.ts`, chama `look(view, [view], undefined)` e `workOf(view)` com a execução, e grava uma lista JSON com `run`, `title`, `project.name`, `state.status` e `state.current` do que `look` devolveu, `times.total` do que `workOf` devolveu e se `spent` falta nele
- expected: `["aaaaaa","Um ticket","loja","waiting","b",90,true]`
- uses: src/seen.ts, src/store.ts

### o-quadro-e-o-mesmo

- criterion: 3
- level: command
- action: rodar `node src/board-feed.ts`, com a entrada ligada a `/dev/null`, e gravar uma lista JSON com `run`, `title`, `column`, `wait.question` e `wait.why` do único cartão, e com quantas linhas de `src/board-feed.ts` começam com `function look(` e quantas de `src/seen.ts` começam com `export function look(`, que é 0 se o arquivo não existe
- expected: `["aaaaaa","Um ticket","you","Segue?","feito",0,1]`
- uses: src/board-feed.ts, src/seen.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. Mova o corpo das funções sem reescrever, com os comentários.
- Vão de `src/board-feed.ts` para `src/seen.ts`, que é novo: `look`, `workOf` e tudo o que só elas usam, como `NO_COPY`, `titleOf`, `origins`, `readOrigin`, `originOf`, `projectOf`, `hasEvidence`, `failedStepOf`, `diedOf`, `awaitedOf`, `askedOf`, `positionOf` e `conductedOf`. Só `look` e `workOf` são exportadas.
- Ficam em `src/board-feed.ts` o gasto de hoje, as vagas, a leitura do quadro inteiro e o leitor aberto.
- `src/seen.ts` não tem código que rode ao ser importado, além do `Map` das origens, que vale para a vida do programa, como hoje. O comentário do topo de `src/board-feed.ts` que fala da origem no git continua verdadeiro; `src/seen.ts` ganha o seu, curto.
- Em `tests/modules.test.ts`, `seen` entra nos arquivos do módulo `board`. Nenhum outro teste que já existe muda: eles provam que o quadro continua igual. Um teste que copia os arquivos do motor um a um, se houver, ganha o arquivo novo.
- Um teste novo, em `tests/seen.test.ts`, confere o que os casos 1 e 2 conferem, com `janela, critério 5` no nome do segundo e `janela, critério 11` no do primeiro. Ele não lê o relógio: a data dos eventos é um texto fixo.
- Tire os imports que deixaram de ser usados, e termine com `npm run typecheck`.
- Em `docs/arquivos.md`, `src/seen.ts` ganha uma linha, perto da de `src/board-feed.ts`.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- src/seen.ts: arquivo novo, com a leitura de uma execução
- look: função de `src/board-feed.ts`, que passa a ser de `src/seen.ts`, com o mesmo corpo
- workOf: função de `src/board-feed.ts`, que passa a ser de `src/seen.ts`, com o mesmo corpo

## Delivery

- title: refactor(board): read one run outside the board reader (#246)
- changes: As funções que leem uma execução do disco saem do programa que escreve o quadro para `src/seen.ts`, para o leitor do painel usá-las. O quadro continua igual. É o primeiro ticket da parte 1-1 da issue #246. Refs #246.
- check: rode `node --test tests/seen.test.ts tests/board-feed.test.ts tests/modules.test.ts`: os três passam.
- branch: refactor/board-seen

## Scope

- files: src/board-feed.ts, src/seen.ts, tests/seen.test.ts, tests/modules.test.ts, docs/arquivos.md
- risk: none
