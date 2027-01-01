# Um leitor mostra o cabeçalho do painel de uma execução

**Kind**: feature

## Problem

A janela só recebe o cartão de cada execução. Para abrir um painel, ela precisa do resumo do ticket, das etiquetas e do número do último evento, e nenhum programa os escreve numa forma que outro leia.

É o segundo dos três tickets da parte 1-1 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 5, 9 e 11 no que toca o leitor e o cabeçalho, e a door 3. Os passos ficam para o terceiro.

## Criteria

### S1: O cabeçalho do painel (P1)

**Acceptance Criteria**

1. WHEN a pessoa roda `node src/run-feed.ts <execução>` THEN the system SHALL escrever uma linha JSON com `v` igual a 1, `type` igual a `run`, `at`, `run`, `seen`, `project`, `title`, `summary` e `chips`, e sair com 0
   - `seen` é o número do último evento, e `project` é o nome do projeto, como no cartão do quadro; sem título, `title` é o identificador
   - `summary` é o primeiro parágrafo de `## Problem` do ticket guardado, numa linha só; sem a seção, ou com a cópia do ticket alterada, o campo não vem
   - `chips`, nesta ordem: o ticket ou a tentativa, o tempo e o gasto. O primeiro é `Nª tentativa` depois que há uma; sem ela, `Ticket novo` na versão 1 ainda sem aprovação, e `Ticket, versão N` da 2 em diante. Na versão 1 já aprovada, e num fluxo sem aprovação, sem tentativa, ele não vem
   - o tempo e o gasto são os do pé do cartão, cada um numa etiqueta: `6 min` e `US$ 0,22`; o que o pé não mostraria não vem
2. IF a execução não existe THEN the system SHALL escrever `{"v":1,"type":"problem","text":"Esta execução não existe mais."}`; IF ela não pode ser lida, SHALL escrever `text` igual a `Não consigo ler esta execução.` e `why` com o erro do motor, numa linha só; nos dois, sair com 0
   - um texto que não é um identificador, como `../x`, é uma execução que não existe
   - sem argumento, ou com mais de um, a mensagem vai para o erro, nada sai na saída, e o código é 1
3. The `src/run-feed.ts` SHALL não gravar nada, e não importar, direto ou por outro arquivo, `src/control.ts`, `src/launch.ts` nem `src/cli.ts`

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. **O leitor** é `node src/run-feed.ts`, com a entrada ligada a `/dev/null`. Se o arquivo não existe, o caso grava `[]`.

**Uma execução** é `.local/state/ovenbird/runs/<id>/`, escrita à mão, com um `lock` vazio, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual à pasta `repo`, que existe e está vazia, e `flow` igual a `flow.json`), `flow/flow.json`, igual a `examples/entrega/flow/flow.json`, `ticket.md` e `events.jsonl`. O texto do ticket é `# Frete grátis`, linha vazia, `## Problem`, linha vazia, `Quem compra R$ 100`, `paga o frete.`, linha vazia, `Outro parágrafo.`. A cópia da versão 1 é o próprio `ticket.md`; a da versão 2, `ticket-2.md`, na mesma pasta, com o mesmo texto. Cada evento tem `v` 1, `seq` a partir de 1 e `at`, 2026-12-01 às 12:00:00 em UTC. O primeiro é `run_created`, com `project` igual a `loja`, `flow` igual a `f` e, em `ticket`, `version` 1, `sha256` do texto e `source` igual a um caminho da pasta temporária. O segundo é `asked`, com `step` igual a `approve`, `question` igual a `Aprova?` e `options` igual a `["approved"]`. Todo `asked` e todo `answered` destes casos têm esses campos, com `text` vazio no `answered`.

## Cases

### espera-aprovacao

- criterion: 1
- level: command
- action: rodar o leitor com uma execução e gravar uma lista JSON com `v`, `type`, `run`, `seen`, `project`, `title`, `summary` e `chips`, e com o código de saída
- expected: `[1,"run","aaaaaa",2,"loja","Frete grátis","Quem compra R$ 100 paga o frete.",["Ticket novo"],0]`
- uses: src/run-feed.ts

### etiquetas

- criterion: 1
- level: command
- action: três execuções. Na `aaaaa1`, entra o evento `answered` (`step` igual a `approve`, `verdict` igual a `change_ticket`, e `ticket` com `version` 2 e `sha256`), e depois `asked` de `approve`. Na `aaaaa2`, entram `answered` (`step` igual a `approve` e `verdict` igual a `approved`), `step_started` e `step_finished` de `write_proof` (`visit` 1, `interrupted` falso, `verdict` igual a `product_question`, `summary` igual a `dúvida`, `data` vazio e `usage` com `usd` 0.216, `seconds` 90 e `models` igual a `["m"]`), com o `at` do último 1 min 30 s depois, e `asked` de `ask_tester`. Na `aaaaa3`, igual à `aaaaa2`, a cópia do ticket ganha uma linha a mais. Rodar o leitor com cada uma e gravar uma lista JSON com `chips` de cada uma e com se `summary` falta na terceira
- expected: `[["Ticket, versão 2"],["1 min","US$ 0,22"],["1 min","US$ 0,22"],true]`
- uses: src/run-feed.ts

### nao-da-para-ler

- criterion: 2
- level: command
- action: uma execução `aaaaaa` com `events.jsonl` igual a `nada` e uma quebra de linha. Rodar o leitor com `aaaaaa`, com `zzzzzz` e com `../x`, e sem argumento. Gravar uma lista JSON com: o `text` do primeiro e se o `why` dele é um texto não vazio; o JSON inteiro do segundo; o `text` do terceiro; os três códigos de saída; e, do quarto, a saída, se o erro não é vazio e o código
- expected: `["Não consigo ler esta execução.",true,{"v":1,"type":"problem","text":"Esta execução não existe mais."},"Esta execução não existe mais.",0,0,0,"",true,1]`
- uses: src/run-feed.ts

### so-le

- criterion: 3
- level: command
- action: com a execução do caso `espera-aprovacao`, guardar o nome, o conteúdo e a data de cada arquivo de `.local` antes e depois de rodar o leitor. Seguir os imports relativos a partir de `src/run-feed.ts`, menos os de `import type`, e gravar uma lista JSON com: se os arquivos de `.local` são os mesmos; se `.config` continua sem existir; e quais de `src/cli.ts`, `src/control.ts` e `src/launch.ts` foram alcançados
- expected: `[true,true,[]]`
- uses: src/run-feed.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. O quadro continua igual.
- `src/panel.ts` é novo, e só tem funções puras: exporta `panel`, que recebe o que foi lido de uma execução e devolve a linha, e o tipo `RunPanel` da mensagem `run`. O aplicativo vai importar esse tipo, só como tipo. `src/run-feed.ts` lê o disco com `findRun` e `viewRun`, de `src/store.ts`, e com `look` e `workOf`, de `src/seen.ts`, chama `panel` e escreve a linha. `look` recebe o que o quadro lhe dá em `read`, de `src/board-feed.ts`: todas as execuções, por `listRuns` e `viewRun`, e o `problem` de `readMachine`. Com menos, uma espera por outra execução, ou uma fila presa, sairia diferente do quadro.
- O texto do ticket é o da cópia da versão atual, por `readCopy`, de `src/versions.ts`; num fluxo sem aprovação, é `run.ticket`. O parágrafo vem de `problem`, que `readTicket`, de `src/ticket.ts`, já devolve: o primeiro é o que vem antes da primeira linha vazia.
- O pé do cartão é `footOf`, de `src/board.ts`. Separe nele uma função exportada que devolve as partes, e deixe `footOf` juntá-las com ` · `, para não haver duas contas. O nome do projeto é o que `projectOf`, de `src/board.ts`, já decide: exporte-a, sem mudar.
- Um erro ao ler só o ticket, o tempo ou o gasto tira o campo, e não a linha. Os textos de fora, como o resumo e o erro, passam por `oneLine`.
- Em `tests/modules.test.ts`, os arquivos `panel` e `run-feed` entram no módulo `window`. Se ele ainda não existe, crie-o depois de `control` e de `board`, com `uses` igual a `system`, `run`, `repository`, `ticket`, `proof`, `delivery`, `parallel`, `preparation`, `evaluation`, `control` e `board`. Em `tests/saved-runs.test.ts`, `run-feed.ts` entra em `DOORS`, em ordem alfabética: o aplicativo o abre pelo caminho. Nenhum outro teste que já existe muda.
- Os testes novos ficam em `tests/panel.test.ts`, para `panel`, e em `tests/run-feed.test.ts`, para o programa, com `janela, critério 5`, `janela, critério 9` ou `janela, critério 11` no nome. O do critério 11 segue os imports a partir de `src/run-feed.ts` e falha se alcança `control.ts`, `launch.ts` ou `cli.ts`. Nenhum lê o relógio.
- Na spec `.specs/features/agir-na-janela/plan.md`, a door 1 passa a dizer que `problem` traz também `why`, com o erro do motor, quando a execução não pode ser lida.
- Em `docs/arquivos.md`, `src/panel.ts` e `src/run-feed.ts` ganham uma linha cada. `docs/criterios-agir-na-janela.md`, que nasce aqui se ainda não existe, diz em português o que já está provado dos critérios 5, 9 e 11, e o que falta, e entra no índice de `docs/README.md`.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- src/run-feed.ts: programa novo, que lê uma execução
- panel: função nova de `src/panel.ts`
- RunPanel: tipo novo de `src/panel.ts`

## Delivery

- title: feat(window): read the header of one run for the panel (#246)
- changes: Um programa novo, `src/run-feed.ts`, escreve numa linha JSON o cabeçalho do painel de uma execução: o título, o resumo do ticket, a tentativa, o tempo e o gasto. Ele só lê. É o segundo ticket da parte 1-1 da issue #246. Refs #246.
- check: rode `node src/run-feed.ts <execução>` com o identificador de uma execução sua: sai uma linha com o título dela.
- branch: feature/window-run-feed

## Scope

- files: src/panel.ts, src/run-feed.ts, src/board.ts, tests/panel.test.ts, tests/run-feed.test.ts, tests/modules.test.ts, tests/saved-runs.test.ts, docs/arquivos.md, docs/criterios-agir-na-janela.md, docs/README.md, .specs/features/agir-na-janela/plan.md
- risk: none
