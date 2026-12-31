# A resposta do agente é conferida na hora em que ele a dá

**Kind**: feature

## Problem

O Claude Code devolve a resposta final num formato que ele mesmo confere. O opencode não tem isso: a resposta dele vai chegar por uma ferramenta, `answer`, que o condutor atende ao lado da de comando. O opencode não confere o formato, então quem confere é o condutor. Se a resposta não vale, o modelo recebe o motivo e pode corrigir na mesma conversa.

Quando este ticket estiver pronto, `serveCommands` sabe atender essa ferramenta, e ninguém a pede ainda.

É o ticket B da issue #171: critérios 11 e 12 da spec `.specs/features/opencode/plan.md`, que vale no que este ticket não disser.

## Criteria

### S1: A ferramenta de resposta (P1)

**Acceptance Criteria**

1. WHERE `serveCommands` recebe a opção `answer` the system SHALL oferecer duas ferramentas, `run` e `answer`, e em `answer` o mesmo formato que o papel recebe hoje no Claude Code
   - sem a opção → só `run`, como hoje, e uma chamada a `answer` é tratada como hoje
2. WHEN o agente chama `answer` com uma resposta que vale THEN the system SHALL responder `Resposta recebida. Pode encerrar.`, sem erro
   - vale pela mesma regra que confere a resposta do Claude, a de `readAnswer`
   - `done` sem `summary` → vale, com o resumo vazio, como em `readAnswer`
   - a conferência é na hora, sem esperar um comando que está rodando ou na fila, e vale também com os 100 comandos do limite esperando
3. IF a resposta não vale THEN the system SHALL devolver erro, com o texto que hoje vai em `invalid_verdict`, e continuar atendendo
   - `contradiction` sem motivo da lista, `blocked` sem `tried`, `reviewed`, `no_change`, ou nada em `answer` → erro
   - depois de um erro, uma resposta que vale é aceita
4. The system SHALL atender `run` como hoje: um comando por vez, na mesma caixa, sem rede e com o prazo de 600 s, com e sem a opção
5. The system SHALL saber dizer se a lista de ferramentas já foi pedida: `listed()` é falso até o primeiro `tools/list`, e verdadeiro depois

## Decisões

- O condutor guarda a resposta em nenhum lugar: quem lê a saída do programa a acha lá, e confere de novo. É do ticket A.
- `answerTool(papel)`, em `src/claude.ts`, junta o formato e a conferência: assim o que é oferecido e o que é aceito saem do mesmo lugar, e `src/commands.ts` não importa o adaptador do Claude.
- Uma ferramenta desconhecida continua como hoje.

## Como montar os casos

Cada caso é um programa Node, numa pasta temporária curta, que importa do código em prova e grava JSON sem espaços. Nenhum abre caixa: `box` é uma função que lança um erro.

- **Atender** é `serveCommands({ socketPath, logPath, lockPath, box, answer: answerTool('implementer') })`.
- **Pedir(método, params)** escreve no socket uma linha JSON-RPC com um `id` novo e devolve o `result` da resposta com esse `id`. **Responder(x)** é Pedir(`tools/call`, `{"name":"answer","arguments":x}`), e devolve a lista de `isError` e do `text` do primeiro `content`.

## O que a prova não alcança

- Um comando rodando ao mesmo tempo que a resposta, e o critério 4: a caixa da prova não abre outra. Ficam para testes do projeto, fora dela: com um comando de 2 s rodando, a resposta é aceita antes de ele terminar; e dois comandos pedidos juntos continuam um depois do outro.

## Cases

### ferramentas

- criterion: 1
- level: command
- action: atender e fazer Pedir(`tools/list`); numa segunda vez, atender sem a opção `answer` e fazer o mesmo pedido. Gravar uma lista com os nomes das ferramentas da primeira, os nomes da segunda, e os vereditos que o formato de `answer` aceita, que estão em `inputSchema.properties.answer.anyOf`, cada um em `properties.verdict.enum`, e o `required` de cada uma dessas formas
- expected: `[["run","answer"],["run"],["done","contradiction","blocked"],[["verdict","summary"],["verdict","summary","stop"],["verdict","summary","stop"]]]`
- uses: serveCommands, answerTool

### vale

- criterion: 2
- level: command
- action: atender e gravar a lista de Responder(`{"answer":{"verdict":"done","summary":"feito"}}`), Responder(`{"answer":{"verdict":"contradiction","summary":"x","stop":{"reason":"missing","tried":["li o ticket"]}}}`) e Responder(`{"answer":{"verdict":"blocked","summary":"x","stop":{"tried":["rodei os testes"]}}}`)
- expected: `[[false,"Resposta recebida. Pode encerrar."],[false,"Resposta recebida. Pode encerrar."],[false,"Resposta recebida. Pode encerrar."]]`
- uses: serveCommands, answerTool

### nao-vale

- criterion: 3
- level: command
- action: atender e gravar a lista de Responder(x) para `{"answer":{"verdict":"reviewed","summary":"x","findings":[]}}`, `{"answer":{"verdict":"no_change","summary":"x"}}`, `{"answer":{"verdict":"blocked","summary":"x","stop":{"tried":[]}}}`, `{}` e, por fim, `{"answer":{"verdict":"done","summary":"feito"}}`
- expected: `[[true,"veredito \"reviewed\"; o papel implementer responde done, contradiction, blocked"],[true,"veredito \"no_change\"; o papel implementer responde done, contradiction, blocked"],[true,"blocked não diz o que já foi tentado (stop.tried)"],[true,"a resposta não traz um veredito: vazia"],[false,"Resposta recebida. Pode encerrar."]]`
- uses: serveCommands, answerTool

### motivo-de-fora

- criterion: 3
- level: command
- action: atender e fazer Responder(`{"answer":{"verdict":"contradiction","summary":"x","stop":{"reason":"grande","tried":["li"]}}}`); gravar uma lista com `isError` e se o texto começa por `motivo "grande" em stop.reason; contradiction só vale por um destes: suspicious, `
- expected: `[true,true]`
- uses: serveCommands, answerTool

### comando-vazio

- criterion: 4
- level: command
- action: atender e fazer Pedir(`tools/call`, `{"name":"run","arguments":{"command":" "}}`); gravar a lista de `isError` e do texto
- expected: `[true,"falta o texto do comando em command"]`
- uses: serveCommands, answerTool

### pediu-a-lista

- criterion: 5
- level: command
- action: atender e gravar a lista de `listed()` antes de tudo, depois de Pedir(`initialize`, `{"protocolVersion":"2025-06-18"}`) e depois de Pedir(`tools/list`)
- expected: `[false,false,true]`
- uses: serveCommands, answerTool

## Names

- answerTool: função exportada em `src/claude.ts`; recebe um papel, como `implementer`, e devolve o que `serveCommands` recebe na opção `answer`: o formato da resposta desse papel, e a conferência dela, que usa `readAnswer`

## Para quem escreve o código

- Hoje `serveCommands` não olha o nome da ferramenta em `tools/call`. Sem a opção `answer`, isso não muda.
- `parseRequest` guarda de um pedido só o que o condutor usa. O nome da ferramenta e a resposta do agente entram ali, e a resposta não fica guardada enquanto um comando espera. Os limites de `src/commands.ts` (conexões, fila, tamanho do pedido e respostas não lidas) continuam como estão, e `tests/connection-limit.test.ts` continua passando sem mudança.
- `serveCommands` devolve hoje `{ close }`, e o que mais houver quando você ler: `listed` entra ao lado.
- Os testes novos ficam em `tests/opencode-answer.test.ts`, com `issue 171, parte B, critério N` no nome, e o N é o deste ticket. Todo critério, e toda linha dele, ganha um teste: confira isso antes de responder `done`. O teste que a caixa não roda é escrito do mesmo jeito, e o comando dele vai anotado no resumo.
- `docs/criterios-opencode.md` ganha a seção do ticket B.
- Os trechos que `tests/sabotage/list.ts` procura nos arquivos mudados precisam continuar aparecendo uma vez só. Se um precisar mudar, atualize a lista.

## Delivery

- title: feat(commands): check the agent's answer when it is given (#171)
- changes: Prepara o opencode como segundo programa de agente. O condutor sabe receber a resposta do agente por uma ferramenta, conferir na hora e devolver o motivo quando ela não vale. Ninguém a usa ainda. Refs #171.
- check: Rode `node --test tests/opencode-answer.test.ts`.
- branch: feature/opencode-answer

## Scope

- files: src/commands.ts, src/claude.ts, tests/opencode-answer.test.ts, docs/criterios-opencode.md, tests/sabotage/list.ts
- risk: none
