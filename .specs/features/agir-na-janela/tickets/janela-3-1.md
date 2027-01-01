# O leitor do painel diz o que uma pergunta oferece

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, já diz o que uma aprovação oferece, no campo `stop`. Numa execução parada em outra pergunta ele não diz nada: a janela não sabe o que foi perguntado, por que o agente parou nem que respostas o motor aceita, e a pessoa volta ao terminal.

É a parte 3-1 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 26, 27 e 29 no que toca o leitor. O desenho, as teclas e o clique são da parte 3-2.

## Criteria

### S1: A caixa de uma pergunta (P1)

**Acceptance Criteria**

1. WHEN a execução espera a resposta de um passo de pessoa que não aprova o ticket THEN the system SHALL pôr na linha `heading`, igual a `Decidir o que apareceu`, e `stop`, com `act` igual a `answer`, `question`, com a pergunta do fluxo, `since`, `ago` e `options`; e, quando há, `why`, `reason` e `tried`
   - `why` é o resumo do último trabalho, o mesmo do cartão do quadro
   - `reason` e `tried` só vêm se foi o último passo que chamou a pessoa, e ele parou: depois de outra resposta, não valem mais
   - `reason` é o texto que o motor já tem para o motivo, com a primeira letra maiúscula e ponto no fim; `tried` são os itens gravados, na ordem, sem os vazios; sem nenhum, não vem; com um motivo gravado que o motor não conhece, não vêm os dois
2. The system SHALL dar em `options` uma opção por resposta do passo, na ordem do fluxo, com `verdict`, `title` e `help`, menos a que leva a `cancelled`. Vale a primeira linha que serve:

   | A resposta | `title` | `help` |
   | --- | --- | --- |
   | `accept`, no passo com `accepts` igual a `unproven` | `Aceitar sem prova` | `a entrega registra o que não foi provado` |
   | `as_is`, no passo com `accepts` igual a `old_base` | `Entregar na base de antes` | `a prova vale para ela` |
   | leva à aprovação | `Mudar o ticket` | `edite <caminho> antes de clicar; você aprova de novo` |
   | leva ao passo que entrega, ou a `delivered` | `Entregar assim` | `sem corrigir o que foi apontado` |
   | leva a um passo que roda a prova | `Provar de novo` | `roda a prova outra vez, sem mudar nada` |
   | `continue` | `Continuar` | `o próximo passo é <etapa>` |
   | leva a quem escreve a prova | `Escrever a prova de novo` | `quem a escreve lê o seu texto` |
   | leva a quem planeja | `Continuar` | `o próximo passo é <etapa>` |
   | qualquer outra | `Seguir para <etapa>` | o nome da resposta |

   - `<caminho>` é o do arquivo de origem do ticket, e `<etapa>`, o nome que o quadro dá ao passo de destino
   - se duas ou mais opções da pergunta têm o mesmo título, o `help` de cada uma ganha, no fim, um espaço e o nome da resposta entre parênteses; o da última linha da tabela, que já é o nome, fica como está
3. WHEN alguma opção leva a quem planeja ou a quem escreve a prova THEN `stop` SHALL trazer `textGoesTo`, com o `verdict` da primeira delas, na ordem do fluxo
   - `accept` e `as_is`, nos passos das duas primeiras linhas, nunca são ela; sem nenhuma, o campo não vem
4. WHEN a execução espera uma dessas respostas e alguma tentativa tem casos provados THEN the system SHALL pôr na linha `intro`, igual a `N de N casos passaram na Nª tentativa.`
   - vale a última tentativa com casos, com o número que a tabela das provas lhe dá; o primeiro número é o dos que passaram, e o segundo, o de todos, contados no que a prova gravou, e não no ticket
   - com um caso só, `1 de 1 caso passou na 1ª tentativa.` ou `0 de 1 caso passou na 1ª tentativa.`
   - sem nenhuma, também com a prova já rodada só no código de hoje, o campo não vem; num fluxo sem prova, também não

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. **O leitor** é `node src/run-feed.ts <id>`, com a entrada ligada a `/dev/null`, que escreve uma linha JSON. Se ela não traz `stop`, o caso grava `[]`.

**Uma execução** é `.local/state/ovenbird/runs/<id>/`, escrita à mão, com um `lock` vazio, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual ao caminho de uma pasta vazia, `repo`, e `flow` igual a `flow.json`), `flow/flow.json`, `ticket.md`, com `# Um ticket`, e `events.jsonl`. Cada evento tem `v` 1, `seq` a partir de 1 e `at`, 2026-12-01 às 12:00:00 em UTC. O primeiro é `run_created`, com `project` igual a `loja`, `flow` igual a `f` e, em `ticket`, `version` 1, `sha256` do texto e `source` igual ao caminho inteiro de `t.md`, na pasta temporária.

**O fluxo da entrega** é `examples/entrega/flow/flow.json`. Nele, **o começo** são os eventos `run_created`; `asked`, com `step` igual a `approve`, `question` igual a `Aprova?` e `options` igual a `["approved"]`; e `answered`, com o mesmo `step`, `verdict` igual a `approved` e `text` vazio. **Um passo feito** são dois eventos: `step_started`, com `step`, `visit` 1 e `interrupted` falso, e `step_finished`, com `step`, `verdict` e, se o caso diz, `summary` e `data`. Nos passos `implement` e `prove`, o `step_started` traz também `tree` igual a `c`.

**O fluxo à mão** tem `version` 1, `flow` igual a `f`, `start` igual a `ask` e estes passos: `approve`, de pessoa, com `approves` igual a `ticket`, `question` igual a `Aprova?` e `next` igual a `{"approved":"write"}`; `write`, `plan`, `code` e `look`, de agente, com `role` igual a `tester`, `planner`, `implementer` e `reviewer` e `next` igual a `{"ok":"send"}`; `old`, um script com `prove` igual a `old` e o mesmo `next`; `send`, um script com `deliver` igual a `branch` e `next` igual a `{"done":"delivered"}`; e `ask`, de pessoa, com `question` igual a `Sigo?` e o `next` de cada caso. Os eventos são dois: `run_created` e `asked`, com `step` igual a `ask`, `question` igual a `Sigo?` e `options` igual a `[]`.

## Cases

### a-pergunta

- criterion: 1
- level: command
- action: com o fluxo da entrega, o começo, o passo `write_proof` feito com `verdict` igual a `product_question`, `summary` igual a `Não sei a cidade.` e `data` igual a `{"stop":{"reason":"missing","tried":["li o README"," ","procurei no código"]}}`, e `asked` no passo `ask_tester`, rodar o leitor. Gravar uma lista JSON com `heading`, se `intro` falta, e `act`, `question`, `since`, `why`, `reason` e `tried` de `stop`
- expected: `["Decidir o que apareceu",true,"answer","Quem escreve a prova tem uma dúvida. Como seguir?","2026-12-01T12:00:00.000Z","Não sei a cidade.","Falta um fato, acesso ou dependência que só outra pessoa tem.",["li o README","procurei no código"]]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

### as-respostas

- criterion: 2
- level: command
- action: com o fluxo à mão e `next` igual a `{"a":"send","b":"old","c":"write","continue":"write","d":"code","e":"look","f":"approve","g":"cancelled"}`, rodar o leitor. Gravar uma lista JSON com `verdict`, `title` e `help` de cada opção, com `<caminho>` no lugar do caminho de `t.md`
- expected: `[["a","Entregar assim","sem corrigir o que foi apontado"],["b","Provar de novo","roda a prova outra vez, sem mudar nada"],["c","Escrever a prova de novo","quem a escreve lê o seu texto"],["continue","Continuar","o próximo passo é Escrever a prova"],["d","Seguir para Implementar","d"],["e","Seguir para Revisar","e"],["f","Mudar o ticket","edite <caminho> antes de clicar; você aprova de novo"]]`
- uses: src/run-feed.ts

### titulos-iguais

- criterion: 2
- level: command
- action: com o fluxo à mão e `next` igual a `{"continue":"plan","fix":"plan","x":"code","y":"code","accept":"send"}`, rodar o leitor duas vezes: com `ask` como está e com `accepts` igual a `unproven` nele. Gravar uma lista JSON com a lista de `title` e `help` das opções da primeira e o `title` da última opção da segunda
- expected: `[[["Continuar","o próximo passo é Planejar (continue)"],["Continuar","o próximo passo é Planejar (fix)"],["Seguir para Implementar","x"],["Seguir para Implementar","y"],["Entregar assim","sem corrigir o que foi apontado"]],"Aceitar sem prova"]`
- uses: src/run-feed.ts

### para-onde-vai-o-texto

- criterion: 3
- level: command
- action: com o fluxo à mão, rodar o leitor com três `next`: `{"a":"old","b":"write","c":"plan"}`; `{"accept":"plan","fix":"plan"}`, com `accepts` igual a `unproven` em `ask`; e `{"as_is":"send","d":"code"}`, com `accepts` igual a `old_base`. Gravar uma lista JSON com o `textGoesTo` das duas primeiras e se ele falta na terceira
- expected: `["b","fix",true]`
- uses: src/run-feed.ts

### quantos-passaram

- criterion: 4
- level: command
- action: com o fluxo da entrega, o começo e estes passos feitos: `write_proof`, com `proof_ready` e `data` igual a `{"proof":{"number":1,"cases":[{"case":"um","command":["x"],"expected":"1"},{"case":"dois","command":["x"],"expected":"1"}],"files":{}}}`; `prove_old`, com `ready` e `data` igual a `{"side":"old","proof":1,"cases":[{"case":"um","outcome":"failed","why":"different","expected":"1","observed":"2"}]}`; `plan`, com `planned`; `implement`, com `done`; e `prove`, com `inconclusive` e `data` igual a `{"side":"new","proof":1,"checks":[],"cases":[{"case":"um","outcome":"passed","expected":"1","observed":"1"},{"case":"dois","outcome":"inconclusive","detail":"sem tela"}]}`; e, por fim, `asked` no passo `ask_unproven`. Rodar o leitor e gravar uma lista JSON com `intro` e a lista de `verdict` das opções
- expected: `["1 de 2 casos passaram na 1ª tentativa.",["accept","recheck","fix","change_ticket"]]`
- uses: src/run-feed.ts, examples/entrega/flow/flow.json

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. O que o leitor já escreve fica igual, também na aprovação, e o quadro e o `status` também.
- A decisão é pura, em `src/panel.ts`, que já decide a caixa da aprovação: use a mesma condição de "espera a resposta". Uma execução à espera de outra, ou parada por limite, não espera uma resposta, também num passo de pergunta.
- O que o agente tentou e por que parou já sai no `status`, por `toHalt`, em `src/report.ts`, que o painel não pode importar. Mude `toHalt`, `triedOf` e o tipo `HaltInfo` para `src/state.ts`, exporte os três de lá e use-os nos dois lugares, sem copiar a conta; `toAttempts`, que também usa `triedOf`, fica onde está. O `status` não muda.
- Use `declaredVerdicts`, `ticketChanges`, `isProve`, `isDeliver` e as constantes `ACCEPT` e `AS_IS`, de `src/flow.ts`, e `stageOf`, de `src/board.ts`. A contagem dos casos sai da mesma leitura que dá a tabela das provas: uma prova fora da forma tira só o `intro`.
- Todo texto que vem do fluxo, do ticket ou do agente passa por `oneLine`, menos `verdict` e `textGoesTo`, que saem como o fluxo os escreve, porque o motor os compara.
- O painel não recusa nada aqui: quem diz que uma resposta não aceita texto, ou pede um, é o motor.
- Na porta 1 da tabela Landing da spec, acrescente `reason` a `stop`, e diga no critério 26 que o motivo sai com maiúscula e ponto, e o singular de "casos passaram"; no 27, que em "Seguir para <etapa>" o nome da resposta já é o apoio, e não se repete.
- Os testes ficam em `tests/panel.test.ts` e em `tests/run-feed.test.ts`, com `janela, critério 26`, `27` ou `29` no nome. Todo critério deste ticket e toda linha dele, também cada linha da tabela, ganham um, também quando um caso já os cobre. Além deles: uma parada sem motivo, só com o que foi tentado; uma pergunta que volta depois de outra resposta, sem `reason` nem `tried`; duas tentativas em que só a primeira tem casos provados; uma execução à espera de outra num passo de pergunta; e um fluxo sem prova cujo script grava `cases`, sem `intro`. Nenhum lê o relógio. Nenhum teste que já existe muda.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 26, 27 e 29, que o desenho, as teclas, o clique e a conferência dos campos novos na janela são da parte 3-2, e acerte "O que falta". Registre ali que `Provar de novo` também aparece quando a mudança ainda não foi provada, com o texto fixo da spec. Em `docs/arquivos.md`, a linha de `src/panel.ts` passa a citar a caixa da pergunta.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(window): tell what a question offers in the panel (#248)
- changes: O leitor do painel passa a dizer, numa execução parada numa pergunta, o que foi perguntado, por que o agente parou, o que ele tentou, as respostas que o motor aceita e para qual delas vai um texto livre. É a parte 3-1 da issue #248. Refs #248.
- check: rode `node src/run-feed.ts <execução>` com uma execução sua parada numa pergunta: a linha traz `stop`, com `act` igual a `answer`.
- branch: feature/window-question-stop

## Scope

- files: src/panel.ts, src/state.ts, src/report.ts, tests/panel.test.ts, tests/run-feed.test.ts, docs/criterios-agir-na-janela.md, docs/arquivos.md, .specs/features/agir-na-janela/plan.md
- risk: none
