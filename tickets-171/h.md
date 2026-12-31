# Um opencode.ai que não responde encerra o passo, com o motivo

**Kind**: feature

## Problem

Quando o servidor do modelo está fora, o opencode tenta de novo sem parar, com um evento `retry` a cada tentativa. Sem rede nenhuma, ele pode ficar aberto sem escrever nada. Nos dois casos a execução fica presa até o limite de minutos acabar, com a vaga ocupada. E contar só o tempo sem evento encerraria um modelo que está escrevendo uma fala longa, porque a saída não traz nada até a fala terminar.

Quando este ticket estiver pronto, 10 minutos sem o programa avançar encerram o passo, e a pessoa lê por quê.

É o ticket H da issue #171: os critérios 17 e 23 da spec `.specs/features/opencode/plan.md`, que vale no que este ticket não disser.

## Criteria

### S1: O provedor que não responde não prende a execução (P1)

**Acceptance Criteria**

1. IF passam 10 minutos sem o programa avançar, e nenhum comando do agente roda ou espera, THEN the system SHALL encerrá-lo e gravar `failed` com `agent_unavailable`: `o opencode.ai não respondeu em 10 minutos`
   - avança: um evento que não seja `retry`; bytes que chegam do provedor pela saída do Ovenbird; um comando do agente, até ele terminar
   - bytes que o programa manda, ou uma conexão recusada, não são avanço
   - 9 min 59 s sem nada → continua; 10 min → encerra; o tempo conta do último avanço, ou da abertura do programa se não houve nenhum
2. IF o programa só tenta de novo THEN the system SHALL contar o tempo do primeiro `retry` da sequência, e encerrar no primeiro `retry` que chega 10 minutos depois dele ou mais, mesmo que cada recusa traga bytes
   - o critério 1 continua valendo durante a sequência: encerra o que vier primeiro
   - um evento que não seja `retry` acaba a sequência
   - depois de um `retry`, o modelo volta a escrever, e nenhum outro `retry` chega → vale o critério 1, e os bytes contam
3. WHEN o passo é encerrado assim e a sequência de `retry` não tinha acabado THEN the system SHALL dizer o motivo do último: `o opencode.ai não respondeu em 10 minutos: provider.internal: boom do servidor`
   - o motivo é `<tipo>: <mensagem>`, numa linha só, com a mensagem cortada em 1000 caracteres, e os textos de hoje para o que falta: `sem tipo` e `sem mensagem`
   - uma resposta aceita na saída vale mais que o silêncio; o cancelamento e o desvio também vêm antes; e o silêncio vem antes do limite de tempo da execução
   - um `error` já escrito, sem `step_finish` depois dele, vale mais que o silêncio: um `provider.free-limit` num programa que ficou aberto pausa em `free_limit`, com a hora
   - vale o que havia na hora de encerrar: um evento que o programa escreve depois do `SIGINT` não apaga o motivo nem vira outro, mas uma resposta aceita ainda vale
4. IF o opencode termina com um erro do provedor THEN the system SHALL gravar `failed` com o motivo e o que fazer, em português, como `turnOutcome` já diz, e o `resume` SHALL tentar de novo
   - `provider.no-route`, outro tipo que começa por `provider.`, e qualquer outro tipo → os três textos do critério 23 da spec
   - saiu sem evento nenhum → `agent_broken`, com a última linha do log do passo
   - o gasto da visita é somado em todos

## Decisões

- O relógio é o do condutor. A hora que o evento traz não entra na conta: ela vem de dentro da caixa.
- A conta fica em funções puras, com o tempo em segundos, e `src/opencode-call.ts` só lhes dá o que leu em cada volta.
- O limite não muda por configuração. Só o teste o troca, como já é com o do Claude Code.
- As regras de parada do Claude Code, `agent_idle` e `agent_endless`, não valem para o opencode, e não mudam.
- Aceito: se o programa escreve por muito tempo entre dois `retry`, sem nenhum evento, o segundo encerra a chamada pela regra do critério 2. A saída não mostra a diferença entre isso e uma recusa que traz bytes.

## Como montar os casos

Cada caso é um programa Node que importa do código em prova e grava JSON sem espaços. Nenhum abre caixa nem espera.

- **Fala** é `{"type":"step_finish","sessionID":"ses_a1","part":{"cost":0}}`. **Tenta** é `{"type":"retry","sessionID":"ses_a1","attempt":2,"error":{"type":"provider.internal","message":"boom do servidor","status":500}}`, como a 2.7.0 a escreve.
- **Preso(passos)** simula a chamada: `turn = emptyTurn()` e `p = startPulse()`; cada passo é `{ at, le, ouviu }`, com `le` a lista de eventos lidos nessa volta e `ouviu` a hora do último byte do provedor ou comando, ou `-Infinity` se falta. Em cada passo, os eventos entram por `readTurnLine`, como texto JSON, e depois `p = beat(p, { turn, at, heard: ouviu })`. O resultado é a lista de `isStuck(p, at)` de cada passo.

## O que a prova não alcança

A caixa da prova não abre outra, e ninguém espera 10 minutos. Fica para testes do projeto, com `bwrap` de verdade, um opencode de mentira e o limite trocado para poucos segundos: `runOpencode` que encerra calado, só com `retry`, e que não encerra enquanto chegam bytes ou um comando roda; a saída, em `src/exit.ts`, que conta os bytes do provedor e não os do programa; e, por `ovenbird run`, cada linha do critério 4.

## Cases

### calado

- criterion: 1
- level: command
- action: gravar Preso com os passos `{at:1}`, `{at:599}`, `{at:600}`; e Preso com `{at:1}`, `{at:100, le:[Fala]}`, `{at:699}`, `{at:700}`
- expected: `[[false,false,true],[false,false,false,true]]`
- uses: startPulse, beat, isStuck, emptyTurn, readTurnLine

### bytes-contam

- criterion: 1
- level: command
- action: gravar Preso com `{at:500, ouviu:499}`, `{at:900, ouviu:890}`, `{at:1489, ouviu:890}`, `{at:1490, ouviu:890}`
- expected: `[false,false,false,true]`
- uses: startPulse, beat, isStuck

### so-tenta

- criterion: 2
- level: command
- action: gravar Preso com `{at:10, le:[Tenta], ouviu:10}`, `{at:609, le:[Tenta], ouviu:609}`, `{at:610, ouviu:610}` e `{at:615, le:[Tenta], ouviu:615}`; e Preso, sem bytes, com `{at:0, le:[Fala]}`, `{at:5, le:[Tenta]}`, `{at:599, le:[Tenta]}` e `{at:600}`
- expected: `[[false,false,false,true],[false,false,false,true]]`
- uses: startPulse, beat, isStuck

### volta-a-andar

- criterion: 2
- level: command
- action: gravar Preso com `{at:10, le:[Tenta], ouviu:10}`, `{at:500, le:[Fala], ouviu:500}`, `{at:700, le:[Tenta], ouviu:700}` e `{at:1299, le:[Tenta], ouviu:1299}`; e Preso com `{at:10, le:[Tenta], ouviu:10}` e `{at:900, ouviu:899}`
- expected: `[[false,false,false,false],[false,false]]`
- uses: startPulse, beat, isStuck

### motivo

- criterion: 3
- level: command
- action: com `o(eventos)` igual ao `[reason, detail]` de `turnOutcome({ turn, listed: true, stop: 'provider_silent', model: 'opencode/m', run: 'r', problem: 'p' })`, com `turn` dos eventos, gravar a lista de `o([])`, `o([Fala, Tenta])`, `o([Tenta, Fala])` e `o([{"type":"error","sessionID":"ses_a1","error":{"type":"provider.free-limit"}}])`
- expected: `[["agent_unavailable","o opencode.ai não respondeu em 10 minutos"],["agent_unavailable","o opencode.ai não respondeu em 10 minutos: provider.internal: boom do servidor"],["agent_unavailable","o opencode.ai não respondeu em 10 minutos"],["free_limit","a cota gratuita do opencode acabou"]]`
- uses: turnOutcome, emptyTurn, readTurnLine

### ordem

- criterion: 3
- level: command
- action: com `turn` igual a `emptyTurn()`, gravar a lista de `callEnd({ turn, listed: true, cancelled: false, seconds: 700, limit: 9999, stuck: true, ...troca })` para `troca` igual a `{}`, a `{ cancelled: true }`, a `{ limit: 600 }`, a `{ stuck: false, limit: 600 }`, e a um `turn` com uma `ovenbird_answer` aceita
- expected: `["provider_silent","cancelled","provider_silent","time_limit","answered"]`
- uses: callEnd, emptyTurn, readTurnLine

### recusado

- criterion: 4
- level: command
- action: gravar o `[reason, detail]` de `turnOutcome({ turn, listed: true, model: 'opencode/m', run: 'r', problem: 'p' })`, com `turn` do evento `{"type":"error","sessionID":"ses_a1","error":{"type":"provider.auth","message":"não"}}`
- expected: `["agent_unavailable","o opencode.ai recusou o pedido (provider.auth: não); tente ovenbird resume r. Se repetir, o modelo pode ter saído do ar: troque o model do implementer em claude.json e rode o ticket de novo"]`
- uses: turnOutcome, emptyTurn, readTurnLine

## Names

- startPulse: função exportada em `src/opencode.ts`, sem argumentos; devolve o estado da conta na abertura do programa, no segundo 0
- beat: função exportada em `src/opencode.ts`; recebe o estado e `{ turn, at, heard }` - o resumo da saída lido até agora, a hora desta volta e a do último byte do provedor ou comando, em segundos desde a abertura - e devolve o estado novo, sem mudar o que recebeu
- isStuck: função exportada em `src/opencode.ts`; recebe o estado e a hora, e, como terceiro argumento que só o teste passa, o limite em segundos; diz se o programa parou de avançar
- provider_silent: o motivo novo de `callEnd`, que recebe `stuck`, e do `stop` de `turnOutcome` e de `runOpencode`

## Para quem escreve o código

- `readTurnLine` ignora hoje o evento `retry`. O resumo precisa dizer quantos eventos que não são `retry` já vieram, quantos `retry`, e o último da sequência de agora. `turn` muda a cada leitura: `beat` copia os números, em vez de guardar o próprio `turn`, e dois `retry` iguais são dois.
- Duas leituras seguidas podem trazer vários eventos de uma vez, por exemplo `retry`, um evento comum e outro `retry`: a sequência começa no último trecho.
- `openExit` passa a devolver também a hora do último byte que chegou do provedor, como `activeAt` de `serveCommands` faz com os comandos. `callOpencode`, em `src/agent.ts`, passa a `runOpencode` uma função que devolve a mais recente das duas, em milissegundos de `performance.now()`; `runOpencode` converte para segundos desde a abertura, e a lê depois da saída.
- Essa função é opção obrigatória de `runOpencode`, como `activeAt` em `runClaude`, para a ligação não poder faltar; só o limite, que o teste troca, é opcional. O motivo volta no próprio `turn` que `runOpencode` devolve, com o `retry` e o `error` como estavam na hora de encerrar por silêncio. Os testes de hoje que chamam `runOpencode` e `callEnd` mudam só nos argumentos.
- Os testes não leem o relógio, porque `tests/deadlines.test.ts` barra: usam `openExit` e `serveCommands` de verdade, ou uma função que devolve `-Infinity`.
- O caso `recusado` já passa no código de hoje: é guarda.
- Visto com a 2.7.0 e um provedor que responde 500: um `step_start`, e depois só `retry`, aos 0, 2, 6, 15, 24, 35 e 43 segundos.
- Os testes novos ficam em `tests/opencode-errors.test.ts`, com `issue 171, parte H, critério N` no nome, e o N é o deste ticket. Todo critério, e toda linha dele, ganha um teste: confira isso antes de responder `done`. O teste que a caixa não roda é escrito do mesmo jeito, e o comando dele vai anotado no resumo. Quem aprova uma execução num teste usa `await world.approved()`: aprovar logo depois de `world.run()` falha. Uma visita que falha grava `failed`, com o gasto, e não `step_finished`.
- `docs/criterios-opencode.md` ganha a seção do ticket H. Os trechos que `tests/sabotage/list.ts` procura nos arquivos mudados precisam continuar aparecendo uma vez só. Se um precisar mudar, atualize a lista.

## Delivery

- title: feat(opencode): stop a call when the provider goes silent (#171)
- changes: Quando o opencode.ai para de responder por 10 minutos, ou só recusa os pedidos, o passo é encerrado, com o motivo, em vez de prender a execução até o limite de tempo. Um modelo que escreve uma fala longa não é encerrado, porque os bytes que chegam contam. Refs #171.
- check: Rode `npm run limitado -- node --test tests/opencode-errors.test.ts`.
- branch: feature/opencode-errors

## Scope

- files: src/opencode.ts, src/opencode-call.ts, src/exit.ts, src/agent.ts, tests/opencode-errors.test.ts, tests/opencode-call.test.ts, tests/opencode-exit.test.ts, tests/tempos/motivos.json, docs/criterios-opencode.md, .specs/features/opencode/plan.md, tests/sabotage/list.ts
- risk: none
