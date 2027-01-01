# O leitor do painel diz o que retomar libera numa parada por limite

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, já diz o que oferecem uma aprovação e uma pergunta, no campo `stop`. Numa execução parada num limite ele não diz nada: a janela não sabe qual limite acabou, quanto já foi gasto nem o que um "Retomar" liberaria, e a pessoa volta ao terminal.

É a segunda metade da parte 4-1 da spec `.specs/features/agir-na-janela/plan.md`, sem as quedas e as falhas: cobre os critérios 31 e 32 no que toca o leitor. O desenho e o botão são da parte 4-2.

## Criteria

### S1: A caixa de uma parada por limite (P1)

**Acceptance Criteria**

1. WHEN a execução espera a pessoa porque um limite acabou THEN the system SHALL pôr na linha `heading`, com o nome que o quadro dá ao passo atual, e `stop`, com `act` igual a `resume`, `question`, igual à do cartão do quadro, `since`, `ago` e `resume`, com `label` e `line`
   - vale para o limite de tempo, o de gasto, o do plano, a cota gratuita e o crédito pago; a espera por outra execução não é uma delas
2. WHEN o limite é o de tempo ou o de gasto THEN the system SHALL dizer o que retomar libera, e pôr também `intro`
   - `intro` é `Parei no limite de tempo. O que já foi feito está guardado.` ou `Parei no limite de gasto. O que já foi feito está guardado.`
   - `label` é `Retomar com mais <N> min` ou `Retomar com mais US$ <N>`, com o limite de `runtime.json`, sem o que já foi liberado: os minutos com vírgula, se não são inteiros, e o dinheiro com duas casas; sem esse limite, ou sem um `runtime.json` que se possa ler, `Retomar`
   - `line` é `Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro.` quando o passo atual é de agente, já começou, tem conversa (`state.session`) e o papel dele usa o Claude Code; no de quem planeja, só se essa conversa ainda não teve uma resposta, porque depois dela o motor pode abrir outra; senão, `Retomar segue de <etapa>, com um limite igual ao primeiro.`, com o nome de `heading`
   - `why` não vem: o que o quadro diz ali já está no botão
3. WHEN o limite é o de tempo ou o de gasto THEN the system SHALL pôr na linha `usage`, só com números, com o que os agentes já usaram e o que já foi liberado
   - `minutes` são os minutos inteiros, para baixo, e `of_minutes`, o limite de tempo com o que já foi liberado; `usd` e `of_usd`, o mesmo do gasto, com até duas casas; os segundos são arredondados antes, como no `status`, e `of_minutes` tem até quatro casas
   - sem um dos limites, falta o `of_` dele; se o motor marca o gasto como incompleto, vem `at_least`, igual a `true`; sem nenhum evento com `usage`, como nas etiquetas, o campo não vem
4. WHEN o limite é o do plano, o da cota gratuita ou o do crédito pago THEN `label` SHALL ser `Retomar` e `line`, `Retomar tenta de novo. Se o limite ainda valer, eu paro outra vez.`
   - `why` é a hora da volta, com a frase do quadro, e só vem quando ela vem no cartão; `intro` e `usage` não vêm

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. **O leitor** é `node src/run-feed.ts <id>`, com a entrada ligada a `/dev/null`, que escreve uma linha JSON. Se ela não traz `stop`, o caso grava `[]`.

**Uma execução** é `.local/state/ovenbird/runs/<id>/`, escrita à mão, com um `lock` vazio, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual ao caminho de uma pasta vazia, `repo`, e `flow` igual a `flow.json`), `flow/flow.json`, igual a `examples/entrega/flow/flow.json`, `ticket.md`, com `# Um ticket`, `runtime.json` e `events.jsonl`. **Os limites** são os do `runtime.json`: `{"version":1,"roles":{"tester":{"program":"claude-code","model":"sonnet","effort":"medium"}},"limits":{"usd":2,"minutes":30}}`, se o caso não diz outros.

Cada evento tem `v` 1, `seq` a partir de 1 e `at`, 2026-12-01 às 12:00:00 em UTC. **O começo** são três: `run_created`, com `project` igual a `loja`, `flow` igual a `f` e, em `ticket`, `version` 1, `sha256` do texto e `source` igual ao caminho inteiro de `t.md`, na pasta temporária; `asked`, com `step` igual a `approve`, `question` igual a `Aprova?` e `options` igual a `["approved"]`; e `answered`, com o mesmo `step`, `verdict` igual a `approved` e `text` vazio. **O agente começa** é `step_started`, com `step` igual a `write_proof`, `visit` 1, `interrupted` falso e `session` igual a `s1`. **Uma parada** é `paused`, com `step` igual a `write_proof`, `detail` igual a `acabou`, o `reason` do caso e, se ele diz, `usage`, com `usd`, `seconds` e `models` igual a `["sonnet"]`.

## Cases

### acabou-o-tempo

- criterion: 1
- level: command
- action: com o começo, o agente que começa e uma parada por `time_limit`, com `usage` de 1,12 dólar e 1859 segundos, rodar o leitor. Gravar uma lista JSON com `heading`, `intro`, e `act`, `question`, `since` e `resume` de `stop`, e se `why` falta nele
- expected: `["Escrever a prova","Parei no limite de tempo. O que já foi feito está guardado.","resume","O tempo acabou no meio de Escrever a prova. Continuo?","2026-12-01T12:00:00.000Z",{"label":"Retomar com mais 30 min","line":"Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro."},true]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

### o-que-libera

- criterion: 2
- level: command
- action: rodar o leitor com três execuções, cada uma com o começo e uma parada, sem o agente que começa: por `cost_limit`; por `time_limit`, com os limites `{"minutes":7.5}`; e por `cost_limit`, com os limites `{"minutes":30}`. Gravar uma lista JSON com o `label` de cada uma e o `line` da primeira
- expected: `["Retomar com mais US$ 2,00","Retomar com mais 7,5 min","Retomar","Retomar segue de Escrever a prova, com um limite igual ao primeiro."]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

### quanto-foi

- criterion: 3
- level: command
- action: rodar o leitor com três execuções. A primeira tem o começo, o agente que começa e uma parada por `time_limit` com `usage` de 0,5 dólar e 1800 segundos; `resumed`, com `step` igual a `write_proof` e `reason` igual a `time_limit`; o agente que começa de novo, com `interrupted` verdadeiro; e outra parada igual, com 0,25 dólar e 1859 segundos. A segunda é a do caso `acabou-o-tempo`, com os limites `{"usd":2}` e `reason` igual a `cost_limit`. A terceira tem só o começo e uma parada por `cost_limit`, sem `usage`. Gravar uma lista JSON com `usage` das duas primeiras e se ele falta na terceira
- expected: `[{"minutes":60,"of_minutes":60,"usd":0.75,"of_usd":2},{"minutes":30,"usd":1.12,"of_usd":2},true]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

### o-limite-do-plano

- criterion: 4
- level: command
- action: rodar o leitor com três execuções, cada uma com o começo, o agente que começa e uma parada: por `usage_limit`, com `resets_at` igual a `2026-12-02T15:04:00.000Z`; por `free_limit`; e por `paid_credits`. Gravar uma lista JSON com `question` de cada uma, `why` e `resume` da primeira, e se faltam, na primeira, `intro` e `usage` e, na segunda, `why`
- expected: `["O limite do seu plano acabou no meio de Escrever a prova. Continuo?","A cota gratuita do opencode acabou no meio de Escrever a prova. Continuo?","O limite do plano acabou, e o agente passou a usar créditos pagos. Continuo?","O limite volta em 02/12, às 15:04.",{"label":"Retomar","line":"Retomar tenta de novo. Se o limite ainda valer, eu paro outra vez."},true,true,true]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. O que o leitor já escreve fica igual, também na aprovação e na pergunta, e o quadro também.
- A decisão é pura, em `src/panel.ts`, que já decide as outras caixas. O limite de `runtime.json` e o papel de cada programa são lidos em `src/run-feed.ts` e chegam a `panel` como os limites já liberados já chegam. Sem um `runtime.json` que se possa ler, a caixa vem do mesmo jeito, com `Retomar`.
- A pergunta e a hora da volta são as de `waitOf`, de `src/board.ts`: exporte-a, sem a copiar e sem mudar o que o quadro mostra. A caixa vale só quando `reason` é um dos cinco limites de `PAUSES`, de `src/journal.ts`; com outro, `heading` e `stop` não vêm: essa caixa, e a de uma nova prova abandonada pela metade, são de outro ticket.
- O programa de um papel sai de `roleRuntime`, de `src/runtime.ts`, com o caminho da execução; o que já foi liberado, de `grantedLimits`. O dinheiro dos textos é o de `money`, de `src/figures.ts`.
- Em `usage`, `usd` é arredondado para duas casas, e nenhum número sai como texto. Não confira se o arquivo da conversa existe: os casos não o têm.
- No critério 31 da spec, diga que `usage` conta o trabalho dos agentes, que é o que o limite mede. A etiqueta de tempo do painel conta também as provas, e pode ser maior.
- Os testes ficam em `tests/panel.test.ts` e em `tests/run-feed.test.ts`, com `janela, critério 31` ou `32` no nome. Todo critério deste ticket e toda linha dele ganham um, também quando um caso já os cobre. Além deles: um papel que usa o opencode, com a frase de `Retomar segue de`; quem planeja, antes e depois de a conversa ter uma resposta; uma parada em que nenhum evento trouxe `usage`; um gasto perdido numa queda, com `at_least`; um `runtime.json` que não é JSON; e uma execução à espera de outra, sem a caixa. Nenhum lê o relógio. Nenhum teste que já existe muda, a não ser o que conferir que uma parada por limite não traz `heading` nem `stop`: nele, confira que a caixa não é a de uma aprovação.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 31 e 32, que o desenho e o botão são da parte 4-2, e acerte "O que falta". Em `docs/arquivos.md`, a linha de `src/panel.ts` passa a citar a caixa de uma parada por limite.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(window): tell what resuming frees after a limit (#249)
- changes: O leitor do painel passa a dizer, numa execução parada num limite, qual limite acabou, quanto já foi usado e o que retomar libera. É mais um pedaço da parte 4-1 da issue #249. Refs #249.
- check: rode `node src/run-feed.ts <execução>` com uma execução sua parada num limite: a linha traz `stop`, com `act` igual a `resume`.
- branch: feature/window-limit-stop

## Scope

- files: src/panel.ts, src/run-feed.ts, src/board.ts, tests/panel.test.ts, tests/run-feed.test.ts, docs/criterios-agir-na-janela.md, docs/arquivos.md, .specs/features/agir-na-janela/plan.md
- risk: none
