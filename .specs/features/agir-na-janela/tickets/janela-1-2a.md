# O leitor do painel mostra o que o ticket diz

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, dá o cabeçalho e os passos de uma execução. Falta o ticket: os casos, o que fica de fora, os limites, de onde ele veio e o texto inteiro. Sem isso, a pessoa teria de abrir o arquivo para saber o que aprova.

É a primeira metade da parte 1-2 da spec `.specs/features/agir-na-janela/plan.md`: cobre o critério 7, e as colunas "Caso" e "Tem que dar" do critério 6, no que toca o leitor. O resultado das provas fica para a segunda metade.

## Criteria

### S1: O ticket no painel (P1)

**Acceptance Criteria**

1. WHEN o leitor lê uma execução cuja cópia do ticket está como foi guardada THEN the system SHALL pôr na linha o campo `ticket`, com `whole`, `cases`, `outside` e `warnings`
   - `whole` é o texto inteiro da cópia da versão atual, sem mudar nada
   - `cases` traz, na ordem do ticket, `id`, `action` e `expected` de cada caso
   - `outside` é o texto da seção de nível 2 `Out of scope` ou `Fora do escopo`, em maiúsculas ou minúsculas, sem o título e sem as linhas vazias das pontas; com mais de uma, elas vêm separadas por uma linha vazia; sem nenhuma, ou vazia, o campo não vem
   - `warnings` é uma lista, vazia quando não há aviso
2. WHEN o ticket tem seções que o painel não mostra à parte THEN `warnings` SHALL trazer `O ticket também diz: <nomes>. Os agentes leem tudo.`, com os nomes sem o `#`, na ordem do ticket e separados por vírgula
   - são as que `readTicket` devolve em `others`, menos as de nível 2 `Out of scope` e `Fora do escopo`, também quando vazias; um título sem nome não entra, e sem nenhum nome o aviso não vem
   - IF o arquivo de onde o ticket veio mudou depois da versão guardada, pela regra de `sourceState`, de `src/versions.ts`, THEN `warnings` SHALL trazer, depois dessa, `O arquivo do ticket mudou. Aqui está a versão N.`; um arquivo que sumiu não gera aviso
3. The system SHALL pôr em `ticket.limits` a frase dos limites que valem agora, com o que já foi liberado: `US$ 5,00 e 30 min de trabalho. Se passar, eu paro e pergunto.`
   - só um limite → `US$ 5,00 de trabalho. Se passar, eu paro e pergunto.` ou `30 min de trabalho. Se passar, eu paro e pergunto.`; nenhum → `Sem limite de gasto nem de tempo.`
   - sem `runtime.json`, ou com um que não pode ser lido, o campo não vem
4. The system SHALL pôr em `ticket`, numa execução com versão de ticket, `version`, `path` com o caminho do arquivo de onde ele veio, e `source` igual a `Do arquivo <caminho>.`
   - com a cópia alterada ou ausente, `ticket` traz só estes três e `limits`, e a linha sai do mesmo jeito

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. **O leitor** é `node src/run-feed.ts <id>`, com a entrada ligada a `/dev/null`; o que se compara é o campo `ticket` da linha.

**Uma execução** é `.local/state/ovenbird/runs/<id>/`, escrita à mão, com um `lock` vazio, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual à pasta `repo`, que existe e está vazia, e `flow` igual a `flow.json`), `flow/flow.json`, igual a `examples/entrega/flow/flow.json`, `ticket.md`, `runtime.json` e `events.jsonl`. **O ticket** tem estas linhas, com uma vazia entre um bloco e outro: `# Frete grátis`; `## Problem`; `Paga frete.`; `## Cases`; `### um`, e logo abaixo dele, depois de uma linha vazia, `- criterion: 1`, `- level: command`, `- action: pedir`, `- expected: ok` e `- uses: none`, sem linhas vazias entre si; `## Fora do escopo`; `O cupom.`; `## Notas`; `Nada.`. **O arquivo de origem** é `t.md`, na pasta temporária, com o mesmo texto. **O `runtime.json`** tem `version` 1, `roles` igual a `{}` e, quando o caso não diz outro, `limits` igual a `{"usd":5,"minutes":30}`.

Cada evento tem `v` 1, `seq` a partir de 1 e `at`, 2026-12-01 às 12:00:00 em UTC. O primeiro é `run_created`, com `project` igual a `loja`, `flow` igual a `f` e, em `ticket`, `version` 1, `sha256` do texto e `source` igual ao caminho inteiro de `t.md`. O segundo é `asked`, com `step` igual a `approve`, `question` igual a `Aprova?` e `options` igual a `["approved"]`.

## Cases

### o-ticket

- criterion: 1
- level: command
- action: rodar o leitor com uma execução e gravar uma lista JSON com se `whole` é igual ao texto do ticket, e com `cases` e `outside`. Se `ticket` não vem, gravar `[]`
- expected: `[true,[{"id":"um","action":"pedir","expected":"ok"}],"O cupom."]`
- uses: src/run-feed.ts

### avisos

- criterion: 2
- level: command
- action: rodar o leitor com três execuções: a primeira como está; a segunda com uma linha a mais no fim do arquivo de origem dela; e a terceira com o arquivo de origem apagado. Cada uma tem o seu arquivo de origem. Gravar uma lista JSON com `warnings` de cada uma. Se `ticket` não vem, gravar `[]`
- expected: `[["O ticket também diz: Notas. Os agentes leem tudo."],["O ticket também diz: Notas. Os agentes leem tudo.","O arquivo do ticket mudou. Aqui está a versão 1."],["O ticket também diz: Notas. Os agentes leem tudo."]]`
- uses: src/run-feed.ts

### limites

- criterion: 3
- level: command
- action: rodar o leitor com cinco execuções: com os dois limites; com `limits` só com `usd`; só com `minutes`; sem `limits`; e sem `runtime.json`. Gravar uma lista JSON com `limits` das quatro primeiras e com se o campo falta na quinta. Se `ticket` não vem, gravar `[]`
- expected: `["US$ 5,00 e 30 min de trabalho. Se passar, eu paro e pergunto.","US$ 5,00 de trabalho. Se passar, eu paro e pergunto.","30 min de trabalho. Se passar, eu paro e pergunto.","Sem limite de gasto nem de tempo.",true]`
- uses: src/run-feed.ts

### copia-alterada

- criterion: 4
- level: command
- action: uma execução cuja cópia, `ticket.md`, ganhou uma linha a mais depois de o `sha256` ser gravado. Rodar o leitor e gravar uma lista JSON com o código de saída, os nomes dos campos de `ticket` em ordem alfabética, `version`, e se `source` é igual a `Do arquivo `, o caminho de `t.md` e um ponto. Se `ticket` não vem, gravar `[]`
- expected: `[0,["limits","path","source","version"],1,true]`
- uses: src/run-feed.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. O que o leitor já escreve fica igual, e o quadro, o `status` e a aprovação no terminal também.
- As frases e as regras ficam em `panel`, de `src/panel.ts`, que é pura. `src/run-feed.ts` lê o disco: a cópia, por `readCopy`; o estado do original, por `sourceState`, de `src/versions.ts`; e os limites, por `runtimeIfThere`, de `src/figures.ts`, com `grantedLimits`, de `src/runtime.ts`. O dinheiro é escrito com `money`, e os minutos com vírgula no lugar do ponto.
- `readTicket`, de `src/ticket.ts`, ganha `outside` no que devolve, ao lado de `problem`, só quando a seção existe e tem texto. `others` não muda: a aprovação no terminal depende dele.
- Num fluxo sem aprovação, a execução não tem versão de ticket: `ticket` traz `whole`, `cases`, `outside`, `warnings` sem o aviso do arquivo, e `limits`, tirados de `run.ticket`. Um erro ao ler uma parte tira só os campos dela; sem nenhum campo, `ticket` não vem.
- `whole`, `action`, `expected` e `outside` podem ter várias linhas e saem como estão: a página os mostra só como texto. Os nomes das seções e o caminho passam por `oneLine` nas frases.
- Os testes ficam em `tests/panel.test.ts`, para as frases, e em `tests/run-feed.test.ts`, para o programa, com `janela, critério 6` ou `janela, critério 7` no nome. Um deles prova que o limite liberado por uma retomada entra na frase. Nenhum lê o relógio. Dos testes que já existem, só os de `tests/panel.test.ts` e `tests/run-feed.test.ts` podem mudar, e só para ganhar `ticket` no esperado de uma mensagem inteira.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 6 e 7, e o que falta. Em `docs/arquivos.md`, a linha de `src/panel.ts` passa a citar o ticket.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(window): show what the ticket says in the panel (#246)
- changes: O leitor do painel passa a dar os casos do ticket, o que fica de fora, os limites, o arquivo de onde ele veio, o texto inteiro e os avisos de seção extra e de arquivo mudado. É a primeira metade da parte 1-2 da issue #246. Refs #246.
- check: rode `node src/run-feed.ts <execução>` com o identificador de uma execução sua: a linha traz `ticket`, com os casos dela.
- branch: feature/window-panel-ticket

## Scope

- files: src/panel.ts, src/run-feed.ts, src/ticket.ts, tests/panel.test.ts, tests/run-feed.test.ts, docs/criterios-agir-na-janela.md, docs/arquivos.md
- risk: none
