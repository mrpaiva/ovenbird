# Cancelar só o que a pessoa viu

**Kind**: feature

## Problem

A janela vai cancelar uma execução parada. `cancelRun`, de `src/control.ts`, não confere se a execução mudou desde que a pessoa a viu, e, com um condutor vivo, deixa para ele um pedido de cancelamento que vale depois. Para um clique numa tela que pode estar velha isso é perigoso: cancelaria um trabalho que outro terminal acabou de retomar. E o programa do pedido, `src/run-order.ts`, ainda recusa `cancel`.

É a parte 5-1 da spec `.specs/features/agir-na-janela/plan.md`, sem os textos da confirmação: cobre os critérios 16, 17 e 39, e a door 2 no que toca `cancel` e `kept`.

## Criteria

### S1: O cancelamento conferido (P1)

**Acceptance Criteria**

1. WHEN `node src/run-order.ts` recebe na entrada `{"v":1,"run":"<execução>","seen":<número>,"verb":"cancel"}`, a entrada fecha e a execução está parada, sem condutor vivo, no evento `seen`, THEN the system SHALL encerrá-la como `ovenbird cancel <execução>` encerra, escrever `{"v":1,"done":true}` numa linha e sair com 0
   - se só a nova prova de uma entrega foi abandonada, a linha é `{"v":1,"done":true,"kept":"<branch>"}`, com a branch da entrega que volta a valer
   - se o motor não consegue encerrar, vale o que `ovenbird cancel` faz hoje: a recusa `a execução <execução> não foi encerrada: …` sai em `refused`, com saída 1, e o evento `failed` que ele grava fica
2. IF a execução mudou desde `seen`, ou já terminou, THEN the system SHALL não gravar nada, escrever `{"v":1,"refused":[...]}`, com uma linha do motivo em cada item, e sair com 1
   - a conferência do número vem antes de qualquer outra recusa sobre o estado, como nas respostas
3. IF a execução ainda está no evento `seen`, não terminou e há um condutor vivo THEN the system SHALL recusar o pedido com `a execução <execução> já tem um condutor ou passo vivo`, sem gravar evento e sem criar o arquivo `cancel` na pasta da execução
   - se ela muda enquanto o programa espera a trava, por até 1 s, a recusa é `a execução <execução> mudou agora há pouco; veja o status`
   - `ovenbird cancel` faz o que faz hoje, também com a execução rodando: deixa o pedido para o condutor e espera
4. IF um pedido de `cancel` traz `option` ou `text` THEN the system SHALL não gravar nada e recusá-lo com `pedido não entendido: option` ou `pedido não entendido: text`, com o primeiro dos dois nesta ordem; vale para qualquer valor, também `null`

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC`. Nenhum muda a pasta do projeto. **O programa** é `node src/run-order.ts`, do projeto, aberto pelo caminho inteiro.

A pasta temporária tem uma pasta vazia `repo`; `flow/flow.json` com `{"version":1,"flow":"f","start":"ask","steps":{"ask":{"kind":"person","question":"Sigo?","next":{"yes":"delivered","no":"cancelled"}}}}`; `project.json` com `{"version":1,"name":"demo","repository":"repo","flow":"flow/flow.json"}`; e `ticket.md` com `# Um ticket`. **Uma execução** começa com `node src/cli.ts run project.json ticket.md`, que escreve o identificador dela na saída. Ela não usa agente nem script, e para em `waiting` no evento de número 2. O estado dela é o campo `state` de `node src/cli.ts status <execução> --json`. A pasta dela é `.local/state/ovenbird/runs/<id>/`, com `events.jsonl` e `lock`. Esperar um estado é olhar a cada 100 ms, por até 20 s.

**Um condutor vivo** é imitado por um processo que segura a trava da execução: `flock -F <pasta da execução>/lock -c 'echo presa; exec sleep 30'`, que é um processo só. O caso espera a palavra `presa` antes de seguir, e encerra o processo no fim.

## Cases

### cancela

- criterion: 1
- level: command
- action: começar uma execução, esperar `waiting` e mandar ao programa o pedido de `cancel` com `seen` igual a 2. Gravar uma lista JSON com a saída do programa sem a quebra do fim, o código de saída, o estado da execução e o `type` de cada evento
- expected: `["{\"v\":1,\"done\":true}",0,"cancelled",["run_created","asked","ended"]]`
- uses: src/run-order.ts, src/cli.ts

### mudou-ou-terminou

- criterion: 2
- level: command
- action: começar uma execução, esperar `waiting` e mandar ao programa o pedido de `cancel` com `seen` igual a 1; depois, encerrá-la com `node src/cli.ts cancel <execução>` e mandar dois pedidos de `cancel`, com `seen` igual a 2 e com `seen` igual a 3. Gravar uma lista JSON com a lista `refused` de cada um, com o identificador trocado por `X`, os três códigos de saída e quantos eventos a execução tem
- expected: `[["a execução X mudou desde que você a viu: era #1 e agora está em #2; nada foi gravado","veja de novo: ovenbird status X"],["a execução X mudou desde que você a viu: era #2 e agora está em #3; nada foi gravado","veja de novo: ovenbird status X"],["a execução X já terminou: cancelled"],[1,1,1],3]`
- uses: src/run-order.ts, src/cli.ts

### condutor-vivo

- criterion: 3
- level: command
- action: começar uma execução, esperar `waiting`, prender a trava dela e mandar ao programa o pedido de `cancel` com `seen` igual a 2. Gravar uma lista JSON com a lista `refused`, com o identificador trocado por `X`, o código de saída, quantos eventos a execução tem e se o arquivo `cancel` existe na pasta dela
- expected: `[["a execução X já tem um condutor ou passo vivo"],1,2,false]`
- uses: src/run-order.ts, src/cli.ts

### campos-que-sobram

- criterion: 4
- level: command
- action: começar uma execução e esperar `waiting`. Mandar ao programa, um de cada vez, com `seen` igual a 2: `cancel` com `option` igual a `no`; `cancel` com `text` igual a `oi`; e `cancel` com `text` igual a `oi` e `option` igual a `no`. Gravar uma lista JSON com o primeiro item de `refused` de cada um e quantos eventos a execução tem
- expected: `["pedido não entendido: option","pedido não entendido: text","pedido não entendido: option",2]`
- uses: src/run-order.ts, src/cli.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. `src/cli.ts` não muda, e `ovenbird cancel` continua a chamar `cancelRun` sem `seen`.
- `cancelRun`, de `src/control.ts`, ganha um segundo argumento opcional, `{ seen, askedAt }`, como o de `resumeRun`. Com `seen`, chama `checkSeen` logo depois da leitura e pega a trava por `takeOver`, que recusa um condutor vivo e o que mudou entre a leitura e a trava; nunca escreve `run.cancel`. Sem `seen`, o caminho é o de hoje, linha por linha. O que vem depois da trava é um só para os dois, e ela é fechada sempre. Não acrescente `requireMachine`: um `machine.json` ruim não impede cancelar hoje.
- `src/run-order.ts` chama `cancelRun` com `seen` como texto e `askedAt` igual a `calledAt()`. A conferência do pedido continua numa função pura, no mesmo arquivo, e a ordem dos campos recusados é a de hoje.
- Os testes ficam em `tests/run-order.test.ts`, `tests/control.test.ts` e `tests/reprove.test.ts`, com `janela, critério 16`, `17` ou `39` no nome. Além do que os casos conferem: a nova prova abandonada devolve `kept`, em `tests/reprove.test.ts`, com a `Bench` de lá e o pedido mandado a `src/run-order.ts`; uma execução que caiu é encerrada com `died_at` no evento, como hoje; um pedido feito antes do último evento é recusado, em `tests/control.test.ts`, com `askedAt` igual a 0, como os de lá já fazem; a trava não fica aberta, nem quando o pedido vale nem quando é recusado; e, com a saída fechada por quem pediu, o cancelamento vale do mesmo jeito. Nenhum lê o relógio. Dos testes que já existem, mudam só os que esperam a recusa de `cancel` por `verb`: no lugar dele, use `pause`.
- O comentário do alto de `src/run-order.ts`, a linha dele e a de `src/control.ts` em `docs/arquivos.md` passam a citar o cancelamento conferido. Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 16, 17 e 39 numa seção da parte 5-1, e acerte, em "O que falta", a linha que diz que o programa recusa `cancel`, e diga ali que `app/src/order.ts` ainda não manda `cancel` nem aceita `kept`. `app/` não muda.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(window): cancel only the run the person saw (#250)
- changes: O programa do pedido, `src/run-order.ts`, passa a cancelar uma execução parada, só se ela ainda está no último evento que a pessoa viu e se ninguém a retomou. `ovenbird cancel` não muda. É a primeira metade da parte 5-1 da issue #250. Refs #250.
- check: rode `node --test tests/run-order.test.ts tests/control.test.ts tests/reprove.test.ts`: passa.
- branch: feature/window-run-order-cancel

## Scope

- files: src/control.ts, src/run-order.ts, tests/run-order.test.ts, tests/control.test.ts, tests/reprove.test.ts, docs/arquivos.md, docs/criterios-agir-na-janela.md
- risk: none
