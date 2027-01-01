# O leitor do painel diz como sair de uma queda, de uma falha e do que a janela não resolve

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, já diz o que oferecem uma aprovação, uma pergunta e uma parada por limite, no campo `stop`. Numa execução que caiu, que falhou, ou que parou de um jeito que a janela não resolve, ele não diz nada: a pessoa vê os passos, mas não a hora da queda, o que falhou nem o que fazer.

É o último pedaço da parte 4-1 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 33 e 35 no que toca o leitor. O desenho e o botão são da parte 4-2.

## Criteria

### S1: A caixa de uma queda, de uma falha e do que só o terminal resolve (P1)

**Acceptance Criteria**

1. WHEN a pessoa abre uma execução que caiu THEN the system SHALL pôr na linha `heading`, com o nome que o painel dá ao passo atual em `steps`, `intro`, com a hora da queda, e `stop`, com `act` igual a `resume`, `question` e `why`, iguais aos do cartão do quadro, `since`, `ago` e `resume`
   - `intro` é `O Ovenbird caiu às HH:MM`, no mesmo dia da mensagem, e `O Ovenbird caiu em DD/MM, às HH:MM`, em outro; a hora é a de `since`, na hora do computador; sem `since`, não vem
   - `resume` é `{"label":"Retomar deste passo","line":"Retomar não abre limite novo: o gasto e o tempo continuam de onde estavam."}`
   - num passo de pessoa, `heading` é `Aprovar` ou `Decidir o que apareceu`; quando o passo atual já é um fim, como `delivered`, `heading` não vem, e o resto vem
2. WHEN a pessoa abre uma execução que falhou por um motivo que o quadro sabe dizer THEN the system SHALL pôr na linha o mesmo `heading`, `intro`, com a pergunta do cartão do quadro, e `stop`, com `act` igual a `resume`, `question` igual a `Retomo?`, `since`, `ago`, o mesmo `resume` do critério 1 e, quando o cartão tem, `why`
3. IF a execução espera a pessoa e a janela não sabe resolver a parada THEN the system SHALL pôr na linha o mesmo `heading` e `stop`, com `act` igual a `terminal`, `question`, `since`, `ago` e, quando o cartão tem, `why`, sem `intro`, sem `options` e sem `resume`
   - são a espera de outra execução que precisa da pessoa, a fila presa por `machine.json` e a parada que o quadro diz não conhecer: nelas, `question` e `why` são os do cartão
   - é também a nova prova abandonada pela metade, antes das outras regras: `question` é `A nova prova estava sendo abandonada e parou no meio.`, e `why` não vem
   - `hint` é `Para cancelar: ovenbird cancel <execução>` quando o condutor está vivo, que é na espera de outra execução e com a execução rodando; na nova prova abandonada pela metade, é `Para terminar: ovenbird cancel <execução>`; nas outras, não vem

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. **O leitor** é `node src/run-feed.ts <id>`, com a entrada ligada a `/dev/null`, que escreve uma linha JSON. Se ela não traz `stop`, o caso grava `[]`.

**Uma execução** é `.local/state/ovenbird/runs/<id>/`, escrita à mão, com um `lock` vazio, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual ao caminho de uma pasta vazia, `repo`, e `flow` igual a `flow.json`), `flow/flow.json`, igual a `examples/entrega/flow/flow.json`, `ticket.md`, com `# Um ticket`, e `events.jsonl`.

Cada evento tem `v` 1, `seq` a partir de 1 e `at`, 2026-12-01 às 12:00:00 em UTC. **O começo** são três: `run_created`, com `project` igual a `loja`, `flow` igual a `f` e, em `ticket`, `version` 1, `sha256` do texto e `source` igual ao caminho inteiro de `t.md`, na pasta temporária; `asked`, com `step` igual a `approve`, `question` igual a `Aprova?` e `options` igual a `["approved"]`; e `answered`, com o mesmo `step`, `verdict` igual a `approved` e `text` vazio. **O agente começa** é `step_started`, com `step` igual a `write_proof`, `visit` 1, `interrupted` falso e `session` igual a `s1`.

## Cases

### a-queda

- criterion: 1
- level: command
- action: com o começo e o agente que começa, e a data de modificação de `events.jsonl` em 2026-12-01 às 14:32:00 em UTC, rodar o leitor. Gravar uma lista JSON com `heading`, `intro`, e `act`, `question`, `why`, `since` e `resume` de `stop`
- expected: `["Escrever a prova","O Ovenbird caiu em 01/12, às 14:32","resume","A execução parou sem terminar. Retomo?","O Ovenbird caiu no meio de Escrever a prova.","2026-12-01T14:32:00.000Z",{"label":"Retomar deste passo","line":"Retomar não abre limite novo: o gasto e o tempo continuam de onde estavam."}]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

### a-falha

- criterion: 2
- level: command
- action: com o começo, o agente que começa e `failed`, com `step` igual a `write_proof`, `reason` igual a `agent_failed` e `detail` igual a `o programa saiu com 1`, rodar o leitor. Gravar uma lista JSON com `heading`, `intro`, e `act`, `question`, `why` e `resume.label` de `stop`
- expected: `["Escrever a prova","A execução falhou em Escrever a prova.","resume","Retomo?","o programa saiu com 1","Retomar deste passo"]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

### so-no-terminal

- criterion: 3
- level: command
- action: com o começo, o agente que começa e `paused`, com `step` igual a `write_proof`, `reason` igual a `lua_cheia` e `detail` igual a `x`, rodar o leitor. Gravar uma lista JSON com `heading`, se `intro` falta, `act`, `question` e `why` de `stop`, e se faltam em `stop` `resume`, `options` e `hint`
- expected: `["Escrever a prova",true,"terminal","A execução parou por um motivo que esta janela não conhece.","lua_cheia",true,true,true]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. O que o leitor já escreve fica igual numa aprovação, numa pergunta, numa parada por limite e numa execução que não espera a pessoa; o quadro também.
- A decisão é pura, em `src/panel.ts`, que já decide as outras caixas. A execução espera a pessoa quando `columnOf`, de `src/board.ts`, diz `you`.
- A pergunta e o motivo são os de `waitOf`, de `src/board.ts`, sem os copiar. Para saber se o quadro conhece a parada, exporte de lá o que já decide isso, sem comparar a frase e sem mudar o que o quadro mostra; um erro ali conta como parada que o quadro não conhece. Quem conta a hora e o dia da queda usa a mesma regra de dia da hora da volta de um limite: uma conta só para as duas.
- A nova prova abandonada pela metade é `isHalfAbandoned`, de `src/ending.ts`, que lê o disco: quem a chama é `src/run-feed.ts`, e o resultado chega a `panel` como o resto do que vem do disco. Ela vale antes de todas as caixas, também a de uma parada por limite, porque o motor recusa retomar. Um erro ao conferir conta como não abandonada.
- `hint` é um campo novo de `stop`: acrescente-o à porta 1 de Landing, na spec. No critério 35 da spec, acrescente a pergunta da nova prova abandonada pela metade e a linha `Para terminar: ovenbird cancel <execução>`, que vale até a parte 5 pôr no lugar dela o botão do critério 38. No critério 33, acrescente a frase `Retomar não abre limite novo: o gasto e o tempo continuam de onde estavam.`, que só estava na captura.
- Os testes ficam em `tests/panel.test.ts` e em `tests/run-feed.test.ts`, com `janela, critério 33` ou `35` no nome. Todo critério deste ticket e toda linha dele ganham um, também quando um caso já os cobre. Além deles: a queda no mesmo dia e a queda no fim, sem `heading`; a queda antes de uma pergunta; os testes do projeto que já falhavam, com a frase do quadro em `intro`; uma falha sem o passo gravado, que é `terminal`; a espera de outra execução presa, e a que anda sozinha, sem a caixa; a fila presa por `machine.json`; e a nova prova abandonada pela metade, com os arquivos no disco, como o teste que já existe do `resume` que a recusa. A espera presa, a fila presa e a nova prova abandonada que vale antes de uma parada por limite são testes puros, em `tests/panel.test.ts`: no disco, sem condutor vivo, as duas primeiras viram queda. Nenhum lê o relógio: nos puros, a hora entra pelo argumento. Nenhum teste que já existe muda, a não ser o que conferir que uma dessas paradas não traz `heading` nem `stop`: nele, confira que a caixa não é a de uma aprovação.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 33 e 35, que o desenho e o botão são da parte 4-2 e o cancelar da nova prova, da parte 5, e acerte "O que falta". Em `docs/arquivos.md`, a linha de `src/panel.ts` passa a citar as quedas e as falhas.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(window): tell how to leave a crash, a failure or an unknown stop (#249)
- changes: O leitor do painel passa a dizer, numa execução que caiu ou falhou, quando e onde foi e o que retomar faz; e, no que a janela não resolve, qual comando usar. Termina a parte 4-1 da issue #249. Refs #249.
- check: rode `node src/run-feed.ts <execução>` com uma execução sua que caiu: a linha traz `stop`, com `act` igual a `resume`, e `intro`, com a hora.
- branch: feature/window-crash-stop

## Scope

- files: src/panel.ts, src/run-feed.ts, src/board.ts, tests/panel.test.ts, tests/run-feed.test.ts, docs/criterios-agir-na-janela.md, docs/arquivos.md, .specs/features/agir-na-janela/plan.md
- risk: none
