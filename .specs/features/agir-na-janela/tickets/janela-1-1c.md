# O painel de uma execução mostra os passos dela

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, escreve o cabeçalho de uma execução, mas não diz por onde ela já passou, onde está e o que falta. Sem isso, a pessoa que vai decidir não vê se houve uma volta, nem por quê.

É o último dos três tickets da parte 1-1 da spec `.specs/features/agir-na-janela/plan.md`, e fecha o critério 5 no que toca o leitor.

## Criteria

### S1: Os passos (P1)

**Acceptance Criteria**

1. The `src/run-feed.ts` SHALL escrever, na mensagem `run`, a lista `steps`, com um item para cada passo do fluxo que não é de pessoa e para o que aprova o ticket, na ordem em que o fluxo os escreve, com `name`, `kind` e `state`
   - `name` é a etapa, como no quadro: `Escrever a prova`, `Planejar`, `Entregar`; o que aprova o ticket é `Aprovar`; sem etapa própria, o nome do passo
   - `kind` é `person`, `agent` ou `script`
   - um passo de pergunta só entra quando é o atual, com o nome `Decidir o que apareceu`, logo depois do último trabalho feito
2. The system SHALL dizer em `state` onde cada passo está: `you`, no atual, quando a execução está em "Sua vez" no quadro; `now`, no atual, nos outros casos; `done`, no que já deu um resultado nesta versão do ticket; e `todo`, no resto
   - o atual ganha de `done`; numa execução terminada não há atual
   - o que aprova o ticket é `done` com o ticket aprovado
   - um passo `done` que não é de pessoa traz `time`, o tempo somado de todas as visitas, como `1 min 12 s`; os outros não trazem
3. WHEN um passo mandou a execução de volta a um que vem antes dele na lista THEN the system SHALL pôr, no passo a que se voltou, `back`, com o motivo, e, no que mandou voltar, `to`, com a posição do outro em `steps`, a partir de 0
   - vale a última volta desta versão do ticket, também depois de o passo passar; só conta a que aconteceu: o passo de destino começou depois dela, ou é o atual
   - o motivo é o que o cartão do quadro escreve depois de `Voltou: `; sem motivo, `back` é um texto vazio

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. **O leitor** é `node src/run-feed.ts aaaaaa`, com a entrada ligada a `/dev/null`. **Os passos** são o campo `steps` da única linha que ele escreve.

**A execução** é `.local/state/ovenbird/runs/aaaaaa/`, escrita à mão, com um `lock` vazio, que ninguém prende, `ticket.md` (uma linha, `# Um ticket`), `project.json` (`version` 1, `name` igual a `loja`, `repository` igual à pasta `repo`, que existe e está vazia, e `flow` igual a `flow.json`), `flow/flow.json` e `events.jsonl`. Cada evento tem `v` 1, `seq` a partir de 1 e `at`. O primeiro é `run_created`, com `project` igual a `loja` e `flow` igual a `f`, às 12:00:00 de 2026-12-01, em UTC.

**O fluxo de quatro passos** é `{"version":1,"flow":"f","start":"a","steps":{"a":{"kind":"script","command":["true"],"max_visits":2,"next":{"done":"b","exhausted":"q"}},"b":{"kind":"script","command":["true"],"next":{"again":"a","done":"q"}},"d":{"kind":"script","command":["true"],"next":{"done":"delivered"}},"q":{"kind":"person","question":"Segue?","next":{"yes":"d","cancel":"cancelled"}}}}`. **Uma visita** é `step_started` (`step`, `visit` com o número da visita e `interrupted` falso) e `step_finished` (`step`, `verdict` e `summary`), com os segundos depois das 12:00:00 que o caso diz. **A pergunta** é `asked`, com `step`, `question` igual a `Segue?` e `options` igual a `["yes"]`, na hora do último evento.

## Cases

### a-aprovar

- criterion: 1
- level: command
- action: o fluxo é `examples/entrega/flow/flow.json`; `run_created` ganha `ticket`, com `version` 1, `sha256` do texto de `ticket.md` e `source` igual a um caminho da pasta temporária; e o segundo evento é a pergunta em `approve`. Rodar o leitor e gravar uma lista JSON com `[name, kind, state]` de cada passo
- expected: `[["Aprovar","person","you"],["Escrever a prova","agent","todo"],["Provar o código de hoje","script","todo"],["Planejar","agent","todo"],["Implementar","agent","todo"],["Provar a mudança","script","todo"],["Revisar","agent","todo"],["Entregar","script","todo"]]`
- uses: src/run-feed.ts

### voltou-e-passou

- criterion: 3
- level: command
- action: com o fluxo de quatro passos, as visitas `a` de 0 a 10, com `done`; `b` de 10 a 15, com `again` e `summary` igual a `faltou um`; `a` de 15 a 27, com `done`; e `b` de 27 a 30, com `done` e `summary` igual a `feito`; e a pergunta em `q`. Rodar o leitor e gravar os passos
- expected: `[{"name":"a","kind":"script","state":"done","time":"22 s","back":"faltou um"},{"name":"b","kind":"script","state":"done","time":"8 s","to":0},{"name":"Decidir o que apareceu","kind":"person","state":"you"},{"name":"d","kind":"script","state":"todo"}]`
- uses: src/run-feed.ts

### nao-chegou-a-voltar

- criterion: 3
- level: command
- action: com o fluxo de quatro passos e `max_visits` de `a` igual a 1, as visitas `a` de 0 a 10, com `done`, e `b` de 10 a 15, com `again` e `summary` igual a `faltou um`; e a pergunta em `q`. Rodar o leitor e gravar uma lista JSON com `[name, state]` de cada passo e com se algum passo tem `back` ou `to`
- expected: `[["a","done"],["b","done"],["Decidir o que apareceu","you"],["d","todo"],false]`
- uses: src/run-feed.ts

### caiu-e-terminou

- criterion: 2
- level: command
- action: com o fluxo de quatro passos, as visitas `a` de 0 a 80, com `done`, e `b` de 80 a 90, com `done`; a pergunta em `q`; `answered` (`step` igual a `q`, `verdict` igual a `yes` e `text` vazio); e `step_started` de `d`. Rodar o leitor e guardar `[name, state, time]` de cada passo, com `null` no que falta. Acrescentar `step_finished` de `d`, com `done`, 5 segundos depois, e `ended`, com `state` igual a `delivered`, e rodar de novo. Gravar uma lista JSON com as duas listas
- expected: `[[["a","done","1 min 20 s"],["b","done","10 s"],["d","you",null]],[["a","done","1 min 20 s"],["b","done","10 s"],["d","done","5 s"]]]`
- uses: src/run-feed.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. O quadro e o cabeçalho do painel continuam iguais.
- A conta fica em `src/panel.ts`, em funções puras. `src/run-feed.ts` só passa a ela os eventos, com `readEvents`, de `src/store.ts`.
- A etapa vem de `stageOf`, de `src/board.ts`, e o atual em "Sua vez", de `columnOf`. `stageOf` passa a ser exportada, sem mudar.
- O motivo da volta é o de `backOf`, de `src/board.ts`, que olha só o resultado de agora. Separe dele uma função exportada que dá o motivo de um resultado, e deixe `backOf` usá-la, para não haver duas contas: a prova da mudança e a revisão têm o seu motivo, e os outros passos, a primeira linha do resumo.
- O destino de um resultado é `next[verdict]` do passo. O começo desta versão do ticket é o último `answered` com `ticket` ou com a aprovação dele.
- O tempo vem de `times.stages`, com `kind` igual a `step`, escrito por `duration`, de `src/times.ts`. Os testes do projeto na base não entram em nenhum passo.
- Um fluxo ou um evento fora da forma não derruba o leitor: sem os passos, `steps` é uma lista vazia.
- Os testes novos entram em `tests/panel.test.ts` e em `tests/run-feed.test.ts`, com `janela, critério 5` no nome. Um deles confere a volta de uma prova da mudança que falhou, com o mesmo motivo que o cartão do quadro mostra, e um, que uma versão nova do ticket esquece a volta e os passos da anterior. Dois, com o programa aberto, conferem o `state` do passo atual onde o quadro decide por algo de fora da execução: a fila com `machine.json` inválido é `you`, e a espera de outra execução que ainda anda é `now`. Nenhum lê o relógio. Dos testes que já existem, só os de `tests/panel.test.ts` e `tests/run-feed.test.ts` podem mudar, e só para ganhar `steps` no esperado de uma mensagem inteira.
- Na spec `.specs/features/agir-na-janela/plan.md`, a door 1 passa a dizer o que são `kind`, `state`, `back` e `to`. `docs/criterios-agir-na-janela.md` diz o que ficou provado do critério 5, e que o desenho é da parte 1-4.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- steps: campo novo da mensagem `run` de `src/run-feed.ts`

## Delivery

- title: feat(window): show the steps of one run in the panel (#246)
- changes: O leitor do painel diz por quais passos a execução já passou, com o tempo de cada um, onde ela está, o que falta e qual foi a última volta. É o fim da parte 1-1 da issue #246. Refs #246.
- check: rode `node src/run-feed.ts <execução>` com uma execução que voltou: o passo a que ela voltou traz `back`, com o motivo.
- branch: feature/window-run-steps

## Scope

- files: src/panel.ts, src/run-feed.ts, src/board.ts, tests/panel.test.ts, tests/run-feed.test.ts, docs/criterios-agir-na-janela.md, .specs/features/agir-na-janela/plan.md
- risk: none
