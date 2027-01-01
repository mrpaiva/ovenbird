# O leitor do painel diz o que cancelar faz

**Kind**: feature

## Problem

A janela vai pedir uma confirmação antes de cancelar. O leitor do painel, `src/run-feed.ts`, já traz a caixa de cada parada no campo `stop`, mas não diz o que a confirmação mostra: o que sai do quadro, o que fica guardado, quanto já foi gasto e, numa nova prova, qual entrega volta a valer.

É o último pedaço da parte 5-1 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 36 e 38 no que toca o leitor. O desenho, o foco e o clique são da parte 5-2.

## Criteria

### S1: Os textos da confirmação (P2)

**Acceptance Criteria**

1. WHEN a linha traz `stop` com `act` igual a `approve`, `answer` ou `resume`, e a execução não é a nova prova de uma entrega, THEN the system SHALL pôr em `stop` o campo `cancel`, com `title`, `line`, `points` e `button`
   - `title` é `Cancelar esta execução?`, e `button`, `Cancelar a execução`
   - `line` é `“<título>” sai do quadro e não pode ser retomada. Para tentar de novo, você começa outra com o mesmo ticket.`, com o título da linha, entre as aspas curvas
   - `points` são, nesta ordem, `O ticket, o registro e a mudança feita até aqui ficam guardados.`, `Nenhuma branch é criada.` e `O gasto até aqui, US$ <N>, continua contado.`
   - o gasto é o da etiqueta do painel, também com o `ao menos` na frente do `US$`, quando ela o tem; sem etiqueta de gasto, esse item não vem
   - se a execução já gravou uma branch, como numa queda no meio da entrega, o item `Nenhuma branch é criada.` não vem: cancelar não apaga a que existe
2. WHEN a execução é a nova prova de uma entrega e a linha traz `stop` com um desses três `act` THEN `cancel` SHALL ter só `title`, igual a `Abandonar a nova prova?`, `line`, igual a `“<título>” volta a valer como foi entregue, na branch <branch>. O que a nova prova fez não fica guardado.`, e `button`, igual a `Abandonar a nova prova`
   - `<branch>` é a da entrega que volta a valer, e não a que a nova prova possa ter criado
   - a nova prova abandonada pela metade ganha o mesmo `cancel`, e deixa de trazer `hint`: o `act` dela continua `terminal`
3. WHEN `act` é `terminal` por outro motivo THEN the system SHALL não pôr `cancel`

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. **O leitor** é `node src/run-feed.ts <id>`, com a entrada ligada a `/dev/null`, que escreve uma linha JSON. Se ela não traz `stop`, o caso grava `[]`.

**Uma execução** é `.local/state/ovenbird/runs/<id>/`, escrita à mão, com um `lock` vazio, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual ao caminho de uma pasta vazia, `repo`, e `flow` igual a `flow.json`), `flow/flow.json`, igual a `examples/entrega/flow/flow.json`, `ticket.md`, com `# Um ticket`, e `events.jsonl`.

Cada evento tem `v` 1, `seq` a partir de 1 e `at`, 2026-12-01 às 12:00:00 em UTC. **O começo** são três: `run_created`, com `project` igual a `loja`, `flow` igual a `f`, `base` igual a `b0` e, em `ticket`, `version` 1, `sha256` do texto e `source` igual ao caminho inteiro de `t.md`, na pasta temporária; `asked`, com `step` igual a `approve`, `question` igual a `Aprova?` e `options` igual a `["approved"]`; e `answered`, com o mesmo `step`, `verdict` igual a `approved` e `text` vazio. **Uma parada** é `paused`, com `step` igual ao passo atual, `reason` igual a `paid_credits` e `detail` igual a `acabou`.

## Cases

### cancelar

- criterion: 1
- level: command
- action: rodar o leitor com duas execuções: uma com o começo e uma parada em `write_proof`, com `usage` de 0,47 dólar, 60 segundos e `models` igual a `["sonnet"]`; e outra só com os dois primeiros eventos do começo. Gravar uma lista JSON com `cancel` da primeira e `cancel.points` da segunda
- expected: `[{"title":"Cancelar esta execução?","line":"“Um ticket” sai do quadro e não pode ser retomada. Para tentar de novo, você começa outra com o mesmo ticket.","points":["O ticket, o registro e a mudança feita até aqui ficam guardados.","Nenhuma branch é criada.","O gasto até aqui, US$ 0,47, continua contado."],"button":"Cancelar a execução"},["O ticket, o registro e a mudança feita até aqui ficam guardados.","Nenhuma branch é criada."]]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

### abandonar

- criterion: 2
- level: command
- action: com o começo; `step_started` de `write_proof`, com `visit` 1 e `interrupted` falso, e `step_finished` dele, com `verdict` igual a `proof_ready` e `data` igual a `{"proof":{"number":1}}`; os mesmos dois de `prove`, o primeiro também com `tree` igual a `T1`, com `verdict` igual a `passed` e `data` igual a `{}`; os mesmos dois de `deliver`, sem `tree`, com `verdict` igual a `done` e `data` igual a `{"delivery":{"branch":"fix/x","commit":"c1","base":"b0","from":"refs/heads/main","attention":[]}}`; `ended`, com `state` igual a `delivered`; `reopened`, com `step` igual a `deliver`, `base` igual a `b1` e `tree` igual a `T2`; e uma parada em `prove_old`, rodar o leitor. Gravar uma lista JSON com `act` e `cancel` de `stop`
- expected: `["resume",{"title":"Abandonar a nova prova?","line":"“Um ticket” volta a valer como foi entregue, na branch fix/x. O que a nova prova fez não fica guardado.","button":"Abandonar a nova prova"}]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

### so-no-terminal

- criterion: 3
- level: command
- action: com o começo e uma parada em `write_proof`, com `reason` igual a `lua_cheia`, rodar o leitor. Gravar uma lista JSON com `act` de `stop` e se `cancel` falta nele
- expected: `["terminal",true]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona: os outros campos da linha ficam iguais, e o quadro também.
- A decisão é pura, em `src/panel.ts`. O texto do gasto sai da mesma conta da etiqueta, de `src/board.ts`, sem outra conta: separe lá a parte do gasto da do tempo, sem mudar o que o quadro mostra. As branches gravadas são as de `state.branches`. O título é o que a linha já mostra.
- A nova prova é a de `state.reopened`, e a branch que volta a valer é a da última de `state.earlier`. O nome de uma branch passa por `oneLine`.
- No critério 35 da spec, tire a linha `Para terminar: ovenbird cancel <execução>`, que o botão do critério 38 substitui. Em Differences, diga que o item `Nenhuma branch é criada.` não vem quando já há uma.
- Os testes ficam em `tests/panel.test.ts` e em `tests/run-feed.test.ts`, com `janela, critério 36` ou `38` no nome. Todo critério deste ticket e toda linha dele ganham um, também quando um caso já os cobre. Além deles: uma aprovação, uma pergunta, um limite, uma queda e uma falha, cada uma com `cancel`; o gasto com `ao menos`; uma queda depois de a branch ser gravada, sem o item dela; uma nova prova que já criou outra branch; e a nova prova abandonada pela metade, sem `hint`. Nenhum lê o relógio. Os testes que já existem só mudam onde comparam o `stop` inteiro, que ganha o campo novo, ou onde conferem o `hint` da nova prova abandonada.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 36 e 38, que o desenho e o clique são da parte 5-2, e acerte "O que falta". Em `docs/arquivos.md`, a linha de `src/panel.ts` passa a citar a confirmação de cancelar.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(window): tell what canceling does (#250)
- changes: O leitor do painel passa a trazer os textos da confirmação de cancelar, e os de abandonar uma nova prova, com a branch que volta a valer. Termina a parte 5-1 da issue #250. Refs #250.
- check: rode `node src/run-feed.ts <execução>` com uma execução sua que espera você: `stop` traz `cancel`.
- branch: feature/window-cancel-texts

## Scope

- files: src/panel.ts, src/board.ts, tests/panel.test.ts, tests/run-feed.test.ts, docs/criterios-agir-na-janela.md, docs/arquivos.md, .specs/features/agir-na-janela/plan.md
- risk: none
