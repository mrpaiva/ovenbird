# A janela confere a linha do leitor do painel

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, escreve uma execução numa linha JSON, e a página já sabe desenhá-la. Falta a janela conferir a linha antes de a entregar à página, como já faz com a do quadro: uma linha com outra forma quebraria o painel no meio do desenho.

É o segundo dos três tickets da parte 1-4 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 5, 6, 7 e 9 no que toca a linha. Nada chama esta conferência ainda: quem a liga é a parte 1-5.

## Criteria

### S1: A linha de uma execução (P1)

**Acceptance Criteria**

1. WHEN uma linha é JSON, tem `v` igual a `1` e um destes três tipos THEN `understandRun`, de `app/src/reader.ts`, SHALL devolver o que ela diz:
   - `run` → `{ run: <a mensagem> }`, com `at`, `run`, `project` e `title` em texto, `seen` inteiro, `chips` uma lista de textos e `steps` uma lista de passos
   - `problem` → `{ run: <a mensagem> }`, com `text` em texto e `why` em texto ou ausente; ela não traz `at`
   - `alive`, com `at` em texto → `alive`
   - a mensagem sai igual à que veio, também com campos que a janela não conhece
2. The system SHALL conferir cada passo: `name` em texto, `kind` e `state` com um dos valores de `PanelStep`, `time` e `back` em texto ou ausentes, e `to` inteiro ou ausente
3. The system SHALL conferir o que pode faltar, quando veio:
   - `summary`, em texto
   - `ticket`, um objeto em que tudo pode faltar: `version` inteiro; `path`, `whole`, `outside`, `limits` e `source` em texto; `warnings` uma lista de textos; e `cases` uma lista com `id`, `action` e `expected` em texto
   - `proof`, com `labels`, uma lista de textos, e `rows`, uma lista com `id` em texto, `expected` em texto ou ausente e `cells`, uma célula por nome de `labels`, com `mark` igual a `✓`, `✕` ou `–` e `text` em texto ou ausente
4. IF a linha não é JSON, ou falha em qualquer conferência acima, também num só item de uma lista, THEN `understandRun` SHALL devolver nada

## Como montar os casos

Um caso roda na raiz do repositório, sem rede, e não muda a pasta do projeto. Um programa pequeno, escrito numa pasta temporária e aberto com o `node`, importa `app/src/reader.ts` pelo caminho inteiro, chama `understandRun` com uma linha, que é o `JSON.stringify` de uma mensagem, e grava o que o caso pede. Se `understandRun` não existe, o caso grava `[]`.

- **A mensagem mínima** é `{"v":1,"type":"run","at":"2026-01-01T12:00:00.000Z","run":"aaaaaa","seen":9,"project":"loja","title":"Frete","chips":[],"steps":[]}`.
- **A mensagem completa** é a mínima com `summary` igual a `s`, `chips` igual a `["5 min"]`, `steps` igual a `[{"name":"Aprovar","kind":"person","state":"done"},{"name":"Planejar","kind":"agent","state":"now","time":"1 s","back":"b","to":0}]`, `ticket` igual a `{"version":2,"path":"/x/t.md","whole":"w","cases":[{"id":"a","action":"x","expected":"0"}],"outside":"o","limits":"l","source":"f","warnings":["w"]}` e `proof` igual a `{"labels":["Hoje","1ª"],"rows":[{"id":"a","expected":"0","cells":[{"mark":"✕","text":"15"},{"mark":"–"}]}]}`.

## Cases

### aceita

- criterion: 1
- level: command
- action: chamar com a mensagem completa, com a mínima, com a mínima mais um campo `novo` igual a `1`, com `{"v":1,"type":"problem","text":"t"}`, com `{"v":1,"type":"problem","text":"t","why":"w"}` e com `{"v":1,"type":"alive","at":"x"}`. Gravar uma lista JSON que diz, para as cinco primeiras, se a resposta é um objeto só com `run`, igual à mensagem, e, para a última, a resposta
- expected: `[true,true,true,true,true,"alive"]`
- uses: app/src/reader.ts

### recusa-passo

- criterion: 2
- level: command
- action: chamar com a mensagem completa oito vezes, cada uma com uma só troca no segundo passo: nenhuma; `kind` igual a `toString`; `state` igual a `outro`; sem `name`; `time` igual a `1`; `back` igual a `null`; `to` igual a `1.5`; e o passo inteiro igual a `null`. Gravar uma lista JSON que diz em cada uma se houve resposta
- expected: `[true,false,false,false,false,false,false,false]`
- uses: app/src/reader.ts

### recusa-ticket-e-prova

- criterion: 3
- level: command
- action: chamar com a mensagem completa nove vezes, cada uma com uma só troca: `ticket` igual a `{}`; `ticket` igual a `null`; `ticket.version` igual a `"2"`; `ticket.warnings` igual a `[1]`; `ticket.cases` igual a `[{"id":"a","action":"x"}]`; a linha de `proof` sem `expected`; a primeira célula com `mark` igual a `x`; a primeira linha com uma célula só; e `proof` sem `labels`. Gravar uma lista JSON que diz em cada uma se houve resposta
- expected: `[true,false,false,false,false,true,false,false,false]`
- uses: app/src/reader.ts

### recusa-linha

- criterion: 4
- level: command
- action: chamar com os textos `lixo`, `null` e vazio, e com a mensagem mínima com `v` igual a `2`, com `type` igual a `board`, sem `at`, com `seen` igual a `"9"` e sem `steps`; e com `{"v":1,"type":"problem"}` e `{"v":1,"type":"alive"}`. Gravar um número JSON: quantas das dez deram resposta. Se `understandRun` não existe, o caso grava `[]`
- expected: `0`
- uses: app/src/reader.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. `understand` e `followBoard` continuam iguais, e nada em `src/` muda.
- `understandRun` fica em `app/src/reader.ts`, ao lado de `understand`, e usa os ajudantes que já estão lá. Os tipos vêm de `src/panel.ts`, com `import type`. Os valores de `kind` e de `state` ficam num `Record` com o tipo de `PanelStep`, como `COLUMNS` e `MARKS` fazem: um valor novo no motor quebra o `typecheck`, e não a janela da pessoa.
- `proof` ainda não existe no tipo `RunPanel`: outro ticket, que pode entrar antes ou depois deste, o acrescenta. Confira-o pelo que está escrito no critério 3, sem importar um tipo dele, e não mude `src/panel.ts`.
- Um valor herdado, como `toString`, não vale como `kind`, `state` nem `mark`.
- Os testes ficam em `app/tests/reader.test.ts`, com `janela, critério 5`, `6`, `7` ou `9` no nome. Cada conferência deste ticket ganha um valor aceito e um recusado, também os que nenhum caso cobre. Um deles abre `src/run-feed.ts` de verdade, com uma execução gravada, como o teste do quadro faz com `src/board-feed.ts`, com versão do ticket, `runtime.json`, `## Problem` e um caso, e confere que `understandRun` entende a linha e que ela trouxe `summary`, `version`, `path`, `source`, `limits` e o caso; outro faz o mesmo com uma execução que não existe. Nenhum teste que já existe muda. Rode-os com `npm --prefix app run check`.
- Os testes que abrem o Electron não rodam na caixa. Diga isso, e não os apague nem afrouxe.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado, e que a parte 1-5 é que liga a conferência.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- understandRun: função nova de `app/src/reader.ts`, que devolve `{ run }`, `alive` ou nada

## Delivery

- title: feat(app): check the line of one run before drawing it (#246)
- changes: A janela passa a saber conferir a linha do leitor do painel: uma mensagem com outra forma é recusada, em vez de quebrar o desenho. Nada a chama ainda. É o segundo ticket da parte 1-4 da issue #246. Refs #246.
- check: rode `npm --prefix app run check`: os testes de `app/tests/reader.test.ts` passam.
- branch: feature/run-line-check

## Scope

- files: app/src/reader.ts, app/tests/reader.test.ts, docs/criterios-agir-na-janela.md
- risk: none
