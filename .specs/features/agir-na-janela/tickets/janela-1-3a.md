# Outro leitor pode acompanhar as execuções como o do quadro

**Kind**: feature

## Problem

O leitor do quadro, `src/board-feed.ts`, sabe ficar aberto: escreve de novo quando algo muda, dá um sinal de vida, sai quando a entrada fecha e recomeça com o motor novo. Esse laço mora dentro do programa e só serve ao quadro. O leitor do painel precisa do mesmo, e uma cópia dele envelheceria.

É o primeiro dos dois tickets da parte 1-3 da spec `.specs/features/agir-na-janela/plan.md`: prepara o critério 8.

## Criteria

### S1: O laço fora do quadro (P1)

**Acceptance Criteria**

1. WHEN um programa chama `followRuns(read, same)`, de `src/follow.ts`, THEN the system SHALL escrever numa linha JSON o que `read` devolve, e de novo sempre que `same(<o último escrito>, <o novo>)` devolve `false`, até a entrada fechar, e então sair com 0
   - `read` recebe todas as execuções, como o leitor do quadro as recebe hoje
   - importar `src/follow.ts` não faz nada
2. The `node src/board-feed.ts --follow` SHALL continuar igual: o quadro logo, outro em até 2 s depois de uma mudança, um sinal de vida a cada 5 s, e o recomeço diante de um evento que não conhece

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. Se `src/follow.ts` não existe, o caso grava `[]`. **Uma execução** é `.local/state/ovenbird/runs/<id>/`, escrita à mão, com `lock` vazio, `ticket.md` igual a `# Um ticket`, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual à pasta `repo`, que existe e está vazia, e `flow` igual a `flow.json`), `flow/flow.json` com `version` 1, `flow` igual a `f`, `start` igual a `b` e um só passo, `b`, de `kind` igual a `person`, `question` igual a `Segue?` e `next` igual a `{"yes":"delivered","cancel":"cancelled"}`, e `events.jsonl`. Cada evento tem `v` 1, `seq` a partir de 1 e `at`, 2026-12-01 às 12:00:00 em UTC: `run_created`, com `project` igual a `loja` e `flow` igual a `f`, e `asked`, com `step` igual a `b`, `question` igual a `Segue?` e `options` igual a `["yes","cancel"]`. Para pôr uma execução com o leitor aberto, monte a pasta fora de `runs` e a leve para lá com um `rename`.

## Cases

### outro-leitor

- criterion: 1
- level: command
- action: com a execução `aaaaaa`, abrir um programa pequeno, com a entrada num cano, que importa `followRuns` pelo caminho inteiro e a chama com um `read` que devolve `{ type: 'conta', n: <quantas execuções recebeu> }` e um `same` que compara `n`. Depois da primeira linha, pôr a execução `aaaaab`; depois da segunda, fechar a entrada. Gravar uma lista JSON com os `n` das linhas de `type` igual a `conta` e o código de saída
- expected: `[[1,2],0]`
- uses: src/follow.ts

### o-quadro-e-o-mesmo

- criterion: 2
- level: command
- action: com a execução `aaaaaa`, abrir `node src/board-feed.ts --follow`, com a entrada num cano. Depois da primeira linha, esperar um sinal de vida; pôr a execução `aaaaab`; depois de outro quadro, fechar a entrada. Gravar uma lista JSON com quantos cartões tem cada linha de `type` igual a `board`, se houve um sinal de vida entre elas, o código de saída, e se `src/board-feed.ts` chama `followRuns`
- expected: `[[1,2],true,0,true]`
- uses: src/follow.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. O código muda de lugar com os comentários, sem ser reescrito; só num comentário, "o quadro" vira o que `read` devolve: `write`, `READ_MS`, `ALIVE_MS`, `RESTARTED`, `isUsable`, `restart` e `follow` saem de `src/board-feed.ts` para `src/follow.ts`. Lá, `follow` passa a se chamar `followRuns`, e recebe `read`, que ganha a lista de `RunView`, e `same`, no lugar de `read` e `sameBoard` do quadro. `write` também é exportada.
- O recomeço usa `process.argv`, e por isso serve ao programa que o chamou, sem mudar.
- `src/board-feed.ts` chama `followRuns` com o que já usava. O comentário do topo dele segue dizendo o que o leitor faz.
- Em `tests/modules.test.ts`, `follow` entra no módulo `board`. Nenhum outro teste que já existe muda: os de `tests/board-feed.test.ts` provam o critério 2.
- O teste do critério 1 fica em `tests/follow.test.ts`, com `janela, critério 8` no nome: um programa de fora vê uma execução nova, sai com 0 quando a entrada fecha, e importar o arquivo não escreve nada. Não leia o relógio: espere com `until`, de `tests/world.ts`.
- Em `docs/arquivos.md`, `src/follow.ts` ganha uma linha. Em `docs/criterios-agir-na-janela.md`, a parte 1-3 ganha a dela: critério 8, em parte, só com o laço.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- src/follow.ts: arquivo novo, com o laço do leitor aberto
- followRuns: função nova de `src/follow.ts`

## Delivery

- title: refactor(board): let another reader follow the runs (#246)
- changes: O laço do leitor do quadro, que acompanha as execuções até a entrada fechar, sai de `src/board-feed.ts` e vira `src/follow.ts`, para o leitor do painel também o usar. O quadro não muda. É o primeiro ticket da parte 1-3 da issue #246. Refs #246.
- check: rode `npm run limitado -- node --test tests/board-feed.test.ts tests/follow.test.ts`: passa.
- branch: refactor/follow-runs

## Scope

- files: src/follow.ts, src/board-feed.ts, tests/follow.test.ts, tests/modules.test.ts, docs/arquivos.md, docs/criterios-agir-na-janela.md
- risk: none
