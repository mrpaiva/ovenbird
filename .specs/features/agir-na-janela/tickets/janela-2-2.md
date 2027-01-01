# Um programa grava a resposta que outro programa manda pela entrada

**Kind**: feature

## Problem

A janela vai responder a uma execução por outro processo. O comando `ovenbird answer` não serve: o texto da pessoa iria como argumento, que aparece na lista de processos e pode ser lido como opção, e a recusa sai misturada com textos do terminal. Falta um programa pequeno que receba o pedido pela entrada e diga, numa linha, se ele valeu.

É a parte 2-2 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 15, 16, 17 e 23 no que toca esse programa, e a door 2. Retomar e cancelar entram em outras partes.

## Criteria

### S1: O programa do pedido (P1)

**Acceptance Criteria**

1. WHEN `node src/run-order.ts` recebe na entrada `{"v":1,"run":"<execução>","seen":<número>,"verb":"answer","option":"<resposta>","text":"<texto>"}` e a entrada fecha THEN the system SHALL gravar a resposta como `ovenbird answer <execução> <resposta> <texto> --seen <número>` grava, escrever `{"v":1,"done":true}` numa linha e sair com 0
   - `text` pode faltar, e vale vazio; um texto que começa com `--` é só texto
   - a execução segue sozinha depois que o programa termina
2. IF o motor recusa a resposta, também porque a execução mudou desde `seen`, THEN the system SHALL não gravar nada, escrever `{"v":1,"refused":[...]}`, com uma linha do motivo em cada item, e sair com 1
3. IF a entrada não é um objeto JSON inteiro, de `v` igual a 1, com `run`, `seen`, `verb` e `option` na forma do critério 1 e sem nenhum outro campo, THEN the system SHALL não gravar nada e recusá-la como no critério 2
   - o que não é JSON, não é um objeto, ou termina no meio: `pedido não entendido: a entrada não é um JSON inteiro`
   - outra versão: `pedido não entendido: este motor só entende a versão 1`
   - um campo que falta, sobra ou tem a forma errada: `pedido não entendido: <campo>`, com o nome do primeiro, na ordem `run`, `seen`, `verb`, `option`, `text` e depois os que sobram; `seen` é um inteiro de 1 para cima, e `verb` só pode ser `answer`
   - `text` com mais de 10.000 caracteres: `o texto passa de 10000 caracteres; nada foi gravado`; com 10.000 exatos, passa
4. IF quem abriu o programa some depois de mandar o pedido inteiro THEN the system SHALL gravar a resposta do mesmo jeito, e sair com 0
   - um erro que não é uma recusa do motor não vira `refused`, porque pode ter vindo depois da gravação: nada sai na saída, a mensagem vai para o erro, e o código é 1

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC`. Nenhum muda a pasta do projeto. **O programa** é `node src/run-order.ts`, do projeto, aberto pelo caminho inteiro. Se o arquivo não existe, o caso grava `[]`.

A pasta temporária tem uma pasta vazia `repo`; `flow/flow.json` com `{"version":1,"flow":"f","start":"ask","steps":{"ask":{"kind":"person","question":"Sigo?","next":{"yes":"delivered","no":"cancelled"}}}}`; `project.json` com `{"version":1,"name":"demo","repository":"repo","flow":"flow/flow.json"}`; e `ticket.md` com `# Um ticket`. **Uma execução** começa com `node src/cli.ts run project.json ticket.md`, que escreve o identificador dela na saída. Ela não usa agente nem script, e para em `waiting` no evento de número 2. O estado dela é o campo `state` de `node src/cli.ts status <execução> --json`, e os eventos ficam em `.local/state/ovenbird/runs/<id>/events.jsonl`. Esperar um estado é olhar a cada 100 ms, por até 20 s.

## Cases

### responde

- criterion: 1
- level: command
- action: começar uma execução, esperar `waiting`, mandar ao programa o pedido com `seen` igual a 2, `option` igual a `yes` e `text` igual a `--seen 9`, e esperar `delivered`. Gravar uma lista JSON com a saída do programa sem a quebra do fim, o código de saída, e o `verdict` e o `text` de cada evento `answered`
- expected: `["{\"v\":1,\"done\":true}",0,[["yes","--seen 9"]]]`
- uses: src/run-order.ts, src/cli.ts

### o-motor-recusa

- criterion: 2
- level: command
- action: começar uma execução, esperar `waiting` e mandar ao programa três pedidos, um de cada vez: com `seen` igual a 1 e `option` igual a `yes`; com `seen` igual a 2 e `option` igual a `talvez`; e com `run` igual a `zzzzzz`. Gravar uma lista JSON com a lista `refused` de cada um, com o identificador trocado por `X`, os três códigos de saída e quantos eventos a execução tem
- expected: `[["a execução X mudou desde que você a viu: era #1 e agora está em #2; nada foi gravado","veja de novo: ovenbird status X"],["\"talvez\" não é uma resposta possível","respostas possíveis: yes, no"],["a execução zzzzzz não existe"],[1,1,1],2]`
- uses: src/run-order.ts, src/cli.ts

### a-entrada-nao-serve

- criterion: 3
- level: command
- action: começar uma execução e esperar `waiting`. Partindo do pedido certo, com `seen` igual a 2 e `option` igual a `yes`, mandar ao programa, um de cada vez: o pedido sem os 5 últimos caracteres; com `v` igual a 2; com `seen` igual a `"2"`; com `verb` igual a `resume`; com mais um campo, `extra`; e com `text` de 10.001 letras `a`. Gravar uma lista JSON com o primeiro item de `refused` de cada um e quantos eventos a execução tem
- expected: `["pedido não entendido: a entrada não é um JSON inteiro","pedido não entendido: este motor só entende a versão 1","pedido não entendido: seen","pedido não entendido: verb","pedido não entendido: extra","o texto passa de 10000 caracteres; nada foi gravado",2]`
- uses: src/run-order.ts, src/cli.ts

### quem-pediu-some

- criterion: 4
- level: command
- action: começar uma execução e esperar `waiting`. Abrir o programa com a saída num cano, fechar a ponta de leitura do cano antes de mandar qualquer coisa, e só então mandar o pedido certo, com `seen` igual a 2 e `option` igual a `yes`, e fechar a entrada. Esperar o programa terminar e a execução chegar a `delivered`. Gravar uma lista JSON com o código de saída, o estado e quantos eventos `answered` há
- expected: `[0,"delivered",1]`
- uses: src/run-order.ts, src/cli.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. `src/cli.ts` e `src/control.ts` não mudam.
- `src/run-order.ts` lê a entrada até o fim, confere o pedido numa função pura, chama `answerRun`, de `src/control.ts`, com `seen` como texto e `askedAt` igual a `calledAt()`, de `src/process.ts`, e escreve uma linha. A conferência e o resto ficam nesse arquivo.
- Só `Refused`, de `src/errors.ts`, vira `refused`. As linhas são as da mensagem, separadas na quebra, sem mudar o texto.
- A saída fechada não pode derrubar o programa antes nem depois da gravação: `EPIPE` ao escrever é ignorado, e o código continua o do pedido. Nada é escrito antes de o motor responder.
- O tamanho do texto é o `length` dele, o mesmo que um campo de página conta.
- Em `tests/modules.test.ts`, `run-order` entra no módulo `window`. Se o módulo ainda não existe, crie-o depois de `control` e de `board`, com `uses` igual a `system`, `run`, `repository`, `ticket`, `proof`, `delivery`, `parallel`, `preparation`, `evaluation`, `control` e `board`. Em `tests/saved-runs.test.ts`, `run-order.ts` entra em `DOORS`, em ordem alfabética: o aplicativo o abre pelo caminho. Nenhum outro teste que já existe muda.
- Os testes novos ficam em `tests/run-order.test.ts`, com `janela, critério 15`, `16`, `17` ou `23` no nome, e usam `World`, de `tests/world.ts`. Além do que os casos conferem: 10.000 caracteres exatos passam; uma aprovação de ticket grava o mesmo evento que `ovenbird answer`, menos `seq` e `at`; e dois pedidos iguais ao mesmo tempo gravam um só. Nenhum lê o relógio.
- Em `docs/arquivos.md`, `src/run-order.ts` ganha uma linha. Em `docs/criterios-agir-na-janela.md`, que nasce aqui se ainda não existe, e entra então no índice de `docs/README.md`, escreva o que ficou provado dos critérios 15, 16, 17 e 23, e que o lado do aplicativo é da parte 2-3.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- src/run-order.ts: programa novo, que recebe o pedido da janela

## Delivery

- title: feat(window): take an answer from another program through stdin (#247)
- changes: Um programa novo, `src/run-order.ts`, recebe pela entrada a resposta a uma execução, com o número do último evento que a pessoa viu, e diz numa linha se ela valeu ou por que foi recusada. É a parte 2-2 da issue #247. Refs #247.
- check: rode `node --test tests/run-order.test.ts`: passa.
- branch: feature/window-run-order

## Scope

- files: src/run-order.ts, tests/run-order.test.ts, tests/modules.test.ts, tests/saved-runs.test.ts, docs/arquivos.md, docs/criterios-agir-na-janela.md, docs/README.md
- risk: none
