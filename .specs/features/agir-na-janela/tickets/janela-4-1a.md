# O programa do pedido também retoma uma execução

**Kind**: feature

## Problem

O programa do pedido, `src/run-order.ts`, recebe pela entrada a resposta que a janela manda a uma execução, e diz numa linha se ela valeu. Falta retomar: uma execução que caiu, falhou ou parou num limite ainda pede `ovenbird resume` no terminal, e hoje o programa recusa `resume`.

É a metade do motor que fala com `src/run-order.ts` na parte 4-1 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 16, 17 e 34 no que toca esse programa. O que o painel diz de uma parada e o botão são de outras partes, e cancelar também.

## Criteria

### S1: O pedido de retomar (P1)

**Acceptance Criteria**

1. WHEN `node src/run-order.ts` recebe na entrada `{"v":1,"run":"<execução>","seen":<número>,"verb":"resume"}` e a entrada fecha THEN the system SHALL retomar a execução como `ovenbird resume <execução> --seen <número>` retoma, escrever `{"v":1,"done":true}` numa linha e sair com 0
   - um pedido grava um evento `resumed` só, e a execução segue sozinha depois que o programa termina
2. IF o motor recusa a retomada, também porque a execução mudou desde `seen`, THEN the system SHALL não gravar nada, escrever `{"v":1,"refused":[...]}`, com uma linha do motivo em cada item, e sair com 1
3. IF um pedido de `resume` traz `option` ou `text` THEN the system SHALL não gravar nada e recusá-lo com `pedido não entendido: option` ou `pedido não entendido: text`, com o primeiro dos dois nesta ordem; vale para qualquer valor, também `null`
   - o pedido de `answer` continua igual em tudo, e qualquer outro `verb`, também `cancel`, continua recusado com `pedido não entendido: verb`

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC`. Nenhum muda a pasta do projeto. **O programa** é `node src/run-order.ts`, do projeto, aberto pelo caminho inteiro.

A pasta temporária tem uma pasta vazia `repo`; `flow/flow.json` com `{"version":1,"flow":"f","start":"ask","steps":{"ask":{"kind":"person","question":"Sigo?","next":{"yes":"delivered","no":"cancelled"}}}}`; `project.json` com `{"version":1,"name":"demo","repository":"repo","flow":"flow/flow.json"}`; e `ticket.md` com `# Um ticket`. **Uma execução** começa com `node src/cli.ts run project.json ticket.md`, que escreve o identificador dela na saída. Ela não usa agente nem script, e para em `waiting` no evento de número 2. O estado dela é o campo `state` de `node src/cli.ts status <execução> --json`, e os eventos ficam em `.local/state/ovenbird/runs/<id>/events.jsonl`. Esperar um estado é olhar a cada 100 ms, por até 20 s.

**Uma execução que caiu** é uma dessas, em `waiting`, de que se tira a última linha de `events.jsonl`: fica só o evento 1, sem condutor, e o estado passa a `failed`. Retomada, ela pergunta de novo.

## Cases

### retoma

- criterion: 1
- level: command
- action: fazer uma execução que caiu, esperar `failed`, mandar ao programa o pedido de `resume` com `seen` igual a 1 e esperar `waiting`. Gravar uma lista JSON com a saída do programa sem a quebra do fim, o código de saída e o `type` de cada evento
- expected: `["{\"v\":1,\"done\":true}",0,["run_created","resumed","asked"]]`
- uses: src/run-order.ts, src/cli.ts

### o-motor-recusa-retomar

- criterion: 2
- level: command
- action: começar uma execução, esperar `waiting` e mandar ao programa dois pedidos de `resume`, um de cada vez: com `seen` igual a 1 e com `seen` igual a 2. Gravar uma lista JSON com a lista `refused` de cada um, com o identificador trocado por `X`, os dois códigos de saída e quantos eventos a execução tem
- expected: `[["a execução X mudou desde que você a viu: era #1 e agora está em #2; nada foi gravado","veja de novo: ovenbird status X"],["só dá para retomar uma execução failed ou parada num limite; X está waiting"],[1,1],2]`
- uses: src/run-order.ts, src/cli.ts

### o-pedido-nao-serve

- criterion: 3
- level: command
- action: fazer uma execução que caiu e esperar `failed`. Mandar ao programa, um de cada vez, com `seen` igual a 1: `resume` com `option` igual a `yes`; `resume` com `text` igual a `oi`; `resume` com `text` igual a `oi` e `option` igual a `yes`; e `cancel`. Gravar uma lista JSON com o primeiro item de `refused` de cada um e quantos eventos a execução tem
- expected: `["pedido não entendido: option","pedido não entendido: text","pedido não entendido: option","pedido não entendido: verb",1]`
- uses: src/run-order.ts, src/cli.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. `src/cli.ts` e `src/control.ts` não mudam.
- O programa chama `resumeRun`, de `src/control.ts`, com `seen` como texto e `askedAt` igual a `calledAt()`, como já chama `answerRun`. A conferência do pedido continua numa função pura, no mesmo arquivo, e a ordem dos campos recusados é a de hoje: `run`, `seen`, `verb`, `option`, `text` e os que sobram.
- Os testes novos ficam em `tests/run-order.test.ts`, com `janela, critério 16`, `17` ou `34` no nome. Além do que os casos conferem: o evento `resumed` é igual ao que `ovenbird resume` grava, menos `seq`, `at` e `died_at`; dois pedidos iguais ao mesmo tempo gravam um só, e o teste não fixa a frase da recusa do outro, que varia; e, com a saída fechada por quem pediu, a retomada vale do mesmo jeito, e o programa sai com 0. Nenhum lê o relógio. Dos testes que já existem, só muda um valor que hoje espera a recusa de `resume` por `verb`: no lugar dele, use `pause`. A recusa de `cancel` fica num teste só dela.
- O comentário do alto de `src/run-order.ts` e a linha dele em `docs/arquivos.md` passam a citar a retomada. Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 16, 17 e 34 numa seção da parte 4-1, e acerte, em "O que falta", a linha que diz que o programa recusa `resume` e `cancel`.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(window): resume a run from another program through stdin (#249)
- changes: O programa do pedido, `src/run-order.ts`, passa a retomar uma execução que caiu, falhou ou parou num limite, com o número do último evento que a pessoa viu. É a primeira metade da parte 4-1 da issue #249. Refs #249.
- check: rode `node --test tests/run-order.test.ts`: passa.
- branch: feature/window-run-order-resume

## Scope

- files: src/run-order.ts, tests/run-order.test.ts, docs/arquivos.md, docs/criterios-agir-na-janela.md
- risk: none
