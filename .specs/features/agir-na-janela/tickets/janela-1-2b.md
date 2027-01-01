# O leitor do painel mostra o que cada prova viu

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, já dá os casos do ticket. Falta o que as provas mostraram: o que cada caso viu no código de hoje e em cada tentativa. Sem isso, quem responde a uma pergunta não sabe o que mudou de uma tentativa para a outra.

É a segunda metade da parte 1-2 da spec `.specs/features/agir-na-janela/plan.md`: cobre o critério 6 no que toca o leitor.

## Criteria

### S1: A tabela das provas (P1)

**Acceptance Criteria**

1. WHEN uma prova da versão atual do ticket já terminou THEN the system SHALL pôr na linha o campo `proof`, com `labels`, os nomes das colunas, e `rows`, uma linha por caso, com `id`, `expected` e `cells`, uma célula por coluna e na ordem delas
   - a primeira coluna é `Hoje`, o que a prova atual mostrou no código de partida; depois vem uma por tentativa provada, com o número dela na lista de tentativas: `1ª`, `2ª`
   - sem o resultado de hoje, a coluna `Hoje` não vem; sem nenhum resultado, ou num fluxo sem prova, `proof` não vem
   - com mais de 3 tentativas provadas, só as 3 últimas, e `Hoje`
   - as linhas são os casos do ticket, na ordem dele; com a cópia do ticket alterada, são os da prova, na ordem dela
   - `expected` é o valor que a prova atual compara; um caso sem ele traz o `expected` do ticket, e sem os dois o campo não vem
2. The system SHALL dar a cada célula `mark`, igual a `✓`, `✕` ou `–`, e `text`, o que se viu
   - passou → `✓` e o que o programa mostrou
   - falhou → `✕` e o que ele mostrou; sem resposta, a frase que o Ovenbird já usa, como `passou de 120 segundos` ou `não respondeu: <última linha>`
   - não deu para testar, ou a máquina não conseguiu rodar → `–` e o motivo, como `caso de tela`
   - a prova não traz o caso, ou a tentativa não mudou nada e nada rodou → `–`, sem `text`

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. Um programa pequeno, escrito nela e aberto com o `node`, importa `proofTable` de `src/panel.ts` pelo caminho inteiro, chama-a com os dados do caso e grava o que ela devolve. Se ela não existe, o caso grava `[]`.

`proofTable(tem, prova, tentativas, casos)` recebe: se o fluxo prova; a prova atual, como `state.proof`; a lista de tentativas, como `state.attempts`; e os casos do ticket, ou nada. **Um resultado** é `{ side, proof: 1, cases, checks: [] }`, e o de hoje não traz `checks`. **A prova** é `{ proof: { number: 1, cases: [{ case: "a", command: ["x"], expected: "0" }, { case: "b", command: ["x"], expected: "15" }], files: {} }, late: false, flaky: [], old: <o de hoje> }`. **Uma tentativa provada** é `{ step: "implement", check: { step: "prove", verdict: "failed", summary: "", data: <um resultado> } }`. **Os casos do ticket** são `b` e `a`, nesta ordem, e `t`, os três com `criterion` 1, `level` `command`, `action` `x`, `uses` vazio e `expected` igual a `do ticket`.

## Cases

### tabela

- criterion: 1
- level: command
- action: o de hoje com `a` (`outcome` `failed`, `why` `different`, `expected` `0`, `observed` `15`) e `b` (`passed`, `expected` `15`, `observed` `15`). Cinco tentativas: quatro provadas, a primeira, a segunda, a quarta e a quinta, todas com `a` e `b` `passed` e `observed` igual ao número da tentativa; e a terceira sem `check`. Gravar uma lista JSON com: `labels`; `id` e `expected` de cada linha; os `text` da linha `a`; e se, sem `old` e sem tentativas, e com o fluxo que não prova, não vem nada
- expected: `[["Hoje","2ª","4ª","5ª"],[["b","15"],["a","0"],["t","do ticket"]],["15","2","4","5"],true,true]`
- uses: src/panel.ts

### celulas

- criterion: 2
- level: command
- action: sem os casos do ticket, e com o de hoje com `a` (`failed`, `why` `timeout`, `expected` `0`, `detail` `120`) e `b` (`inconclusive`, `why` `screen`). Duas tentativas: a primeira com `a` (`passed`, `expected` `0`, `observed` `0` e uma quebra de linha) e `b` (`failed`, `why` `silent`, `expected` `15`, `detail` `caiu`); a segunda com `why` igual a `unchanged` e `cases` vazia. Gravar uma lista JSON com as `cells` de cada linha
- expected: `[[{"mark":"✕","text":"passou de 120 segundos"},{"mark":"✓","text":"0"},{"mark":"–"}],[{"mark":"–","text":"caso de tela"},{"mark":"✕","text":"não respondeu: caiu"},{"mark":"–"}]]`
- uses: src/panel.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. O que o leitor já escreve fica igual, e o quadro também.
- `proofTable` é pura, fica em `src/panel.ts`, e `panel` a chama com o que já recebe da execução. Não leia `events.jsonl` de novo: a tentativa provada é a que tem `check`, e o número dela é o lugar na lista, como faz `rowsOf`, de `src/board.ts`. As tentativas de uma versão anterior do ticket já não estão na lista.
- Um resultado com outra forma, de uma execução antiga, não derruba a linha: a coluna dele não vem. `casesOf`, de `src/board.ts`, confere parte disso para o quadro, mas não serve sozinha: não devolve nada com `cases` vazia, e não confere `observed` nem `detail`.
- Uma tentativa com `why` igual a `unchanged` tem `cases` vazia e tem coluna, com `–` em todas as linhas. Já a prova do código de partida com `cases` vazia não mostrou nada: a coluna `Hoje` não vem.
- Uma tentativa provada por uma prova anterior, refeita depois na mesma versão do ticket, continua na tabela, com o que se viu na época. O `expected` da linha é sempre o da prova atual.
- As frases sem resposta são `silenceText` e `untestedText`, de `src/proof.ts`; para a máquina que não rodou, use a de `caseLine`, sem o identificador do caso. O que o programa mostrou passa por `normalize` e por `shorten`, de `src/text.ts`, e o `expected` da linha também: um texto com mais de 2.000 letras sai cortado, com ` [cortado]` no fim, e as quebras de linha viram espaço. Registre isso no critério 6 da spec `.specs/features/agir-na-janela/plan.md`.
- Os testes ficam em `tests/panel.test.ts`, com `janela, critério 6` no nome, e um em `tests/run-feed.test.ts` confere `proof` numa execução gravada, pelo programa. Um deles confere a tentativa provada por uma prova anterior, e outro, um resultado com outra forma, sem `observed`. Nenhum lê o relógio, e nenhum teste que já existe muda.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado do critério 6, e que o desenho da tabela é da parte 1-4. Em `docs/arquivos.md`, a linha de `src/panel.ts` passa a citar a tabela das provas.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- proofTable: função nova de `src/panel.ts`, que devolve `{ labels, rows }`, ou `undefined` quando não há tabela

## Delivery

- title: feat(window): show what each proof saw in the panel (#246)
- changes: O leitor do painel passa a dar a tabela das provas: o que cada caso viu no código de hoje e em cada tentativa. Com isto, a parte 1-2 da issue #246 fica completa. Refs #246.
- check: rode `node src/run-feed.ts <execução>` com uma execução sua que já provou: a linha traz `proof`, com a coluna `Hoje`.
- branch: feature/window-panel-proof

## Scope

- files: src/panel.ts, src/run-feed.ts, src/board.ts, tests/panel.test.ts, tests/run-feed.test.ts, docs/criterios-agir-na-janela.md, docs/arquivos.md, .specs/features/agir-na-janela/plan.md
- risk: none
