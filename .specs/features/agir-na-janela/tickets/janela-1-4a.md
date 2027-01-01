# A página sabe desenhar o resumo e os passos de uma execução

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, já escreve o cabeçalho e os passos de uma execução, mas a página não tem como mostrá-los.

É o primeiro dos três tickets da parte 1-4 da spec `.specs/features/agir-na-janela/plan.md`: cobre o desenho do critério 5, as mensagens do 9 e, no que aparece aqui, o 10. A conferência da linha e a coluna do ticket ficam para os outros dois. Nada abre este desenho ainda: quem o liga é a parte 1-5.

## Criteria

### S1: O resumo e os passos (P1)

**Acceptance Criteria**

1. The `RunView`, de `app/src/page/run-page.tsx`, SHALL desenhar, de uma mensagem `run`, nesta ordem: o projeto, o título, o resumo, as etiquetas, a palavra `Passos` e a lista dos passos
   - cada passo é um `li` com o nome, o tempo, se há, e o motivo da volta, se há e não está vazio, nesta ordem; só os passos são `li`
   - o que não veio não deixa elemento; com `steps` vazio, nem a palavra `Passos` nem a lista
   - com um passo em `you`, a última coisa do painel é `No terminal: ovenbird status <execução>`, com o comando num `code`; sem nenhum, a linha não vem
2. The system SHALL dizer no `li` de cada passo, em atributos, o que o desenho usa: `data-kind` e `data-state`, com o `kind` e o `state` da mensagem, e `aria-current` igual a `step` só no atual, que é o passo em `you` ou em `now`
   - WHEN um passo traz `to` THEN `data-arrow` SHALL valer `start` nele, `end` no passo a que `to` aponta e `middle` em todos os que estão entre os dois
   - um `to` que não aponta para um passo de antes dele não põe `data-arrow` em nenhum
3. WHEN não há mensagem THEN the system SHALL mostrar só `Lendo a execução…`; WHEN a mensagem é `problem`, SHALL mostrar só o `text` e, se veio, o `why`, cada um num `p`
4. The system SHALL mostrar todo texto da mensagem só como texto, limpo por `clean`, sem botão, link nem campo no painel
   - o título, o resumo e o motivo da volta têm o texto inteiro no atributo `title`

## Desenho

As medidas são das telas aprovadas, em `.specs/features/agir-na-janela/telas/Pergunta.dc.html`: o que não está aqui segue esse arquivo. Todas as cores saem das variáveis que o CSS já tem; onde a tela usa uma que ele não tem, vale a mais próxima.

- No alto, uma faixa de 44 px com o projeto, na cor de apoio, uma setinha com o traço de `ICONS.arrow`, de `board-page.tsx`, e o título, tudo em 13 px, com peso 500. Uma linha de 1 px, em `--card-edge`, a separa do resto. O título é cortado com reticências em 1 linha.
- Embaixo, duas colunas: a da esquerda tem 288 px e margem interna de 16 px em cima e embaixo e 12 px dos lados, com uma linha de 1 px à direita, em `--card-edge`, e a outra fica com o resto, com 24 px de margem interna. Cada uma rola sozinha. A linha do terminal fica na segunda.
- O resumo: 13 px, linha de 20 px, na cor `--icon`, cortado em 6 linhas. Cada etiqueta: 24 px de altura, 12 px, na cor de apoio, contorno de 1 px em `--card-edge-you`, canto de 6 px e 6 px entre elas; quebram para outra linha. `Passos`: 12 px, na cor de apoio.
- Cada passo tem no mínimo 32 px de altura, com um desenho de 20 px num círculo, o nome em 13 px, com peso 450 e na cor `--icon`, e o tempo à direita, em 12 px, na cor de apoio. O desenho muda com `data-kind`: uma pessoa, uma faísca de quatro pontas e um `>_`, os três em `svg` com `aria-hidden`, e nunca em texto. O contorno dos círculos e a linha vertical de 1 px que os liga são em `--card-edge-you`.
- O atual tem fundo `--hover`, canto de 8 px e o nome com peso 500, na cor do texto. Em `you`, um ponto de 6 px, na cor de `Sua vez`, à direita. Em `todo`, o círculo é tracejado e o nome fica na cor de apoio.
- O motivo da volta fica embaixo do nome, em 12 px, linha de 16 px, na cor `--error`, cortado em 3 linhas: ele pode trazer duas listas inteiras.
- A seta da volta é tracejada, em `--error`, à esquerda dos círculos. Ela sai do `li` de `start`, sobe pelos de `middle` e termina com a ponta no de `end`. Cada `li` desenha o seu pedaço, para a altura do motivo não a quebrar.

## Como montar os casos

Um caso roda na raiz do repositório, com `app/node_modules` já instalado e sem rede. Nenhum muda a pasta do projeto.

- **O painel** é o HTML de `renderToStaticMarkup`, de `react-dom/server`, sobre `<RunView run={mensagem} />`, de `app/src/page/run-page.tsx`. O Node não executa `.tsx`: compile a entrada do caso com o `esbuild` de `app/node_modules`, com `bundle`, `platform` igual a `node`, `format` igual a `cjs`, `jsx` igual a `automatic` e `loader` igual a `file` para `.png`, `dataurl` para `.woff2` e `empty` para `.css`. A saída fica numa pasta temporária fora de `app/`, com o fim `.cjs`. A entrada precisa resolver `react` a partir de `app/`: passe-a por `stdin`, com `loader` igual a `tsx` e `resolveDir` igual à pasta `app/`. Se o arquivo não existe, o caso grava `[]`.
- **O texto visível** é o HTML com cada marca trocada por um espaço, as entidades trocadas pelos caracteres, cada sequência de espaços reduzida a um e sem espaço nas pontas.
- **A mensagem completa** é `{"v":1,"type":"run","at":"2026-01-01T12:00:00.000Z","run":"aaaaaa","seen":9,"project":"loja","title":"Frete grátis","summary":"Quem compra R$ 100 não paga.","chips":["2ª tentativa","5 min"],"steps":[{"name":"Aprovar","kind":"person","state":"done"},{"name":"Planejar","kind":"agent","state":"done","time":"1 min 12 s","back":"faltou um"},{"name":"Implementar","kind":"agent","state":"done","time":"1 min 7 s"},{"name":"Provar a mudança","kind":"script","state":"done","time":"59 s","to":1},{"name":"Decidir o que apareceu","kind":"person","state":"you"},{"name":"Entregar","kind":"script","state":"todo"}]}`.

## Cases

### ordem

- criterion: 1
- level: command
- action: desenhar a mensagem completa e, depois, a mesma sem `summary`, com `chips` e `steps` iguais a `[]`. Gravar uma lista JSON com o texto visível de cada uma
- expected: `["loja Frete grátis Quem compra R$ 100 não paga. 2ª tentativa 5 min Passos Aprovar Planejar 1 min 12 s faltou um Implementar 1 min 7 s Provar a mudança 59 s Decidir o que apareceu Entregar No terminal: ovenbird status aaaaaa","loja Frete grátis"]`
- uses: app/src/page/run-page.tsx

### passos

- criterion: 2
- level: command
- action: desenhar a mensagem completa e gravar uma lista JSON com, para cada `li`, na ordem, uma lista com os atributos `data-kind`, `data-state`, `data-arrow` e `aria-current`, com `null` no que falta
- expected: `[["person","done",null,null],["agent","done","end",null],["agent","done","middle",null],["script","done","start",null],["person","you",null,"step"],["script","todo",null,null]]`
- uses: app/src/page/run-page.tsx

### sem-execucao

- criterion: 3
- level: command
- action: desenhar o painel sem mensagem (`run` igual a `undefined`), com `{"v":1,"type":"problem","text":"Esta execução não existe mais."}` e com `{"v":1,"type":"problem","text":"Não consigo ler esta execução.","why":"o arquivo sumiu"}`. Gravar uma lista JSON com o texto visível de cada um
- expected: `["Lendo a execução…","Esta execução não existe mais.","Não consigo ler esta execução. o arquivo sumiu"]`
- uses: app/src/page/run-page.tsx

### so-texto

- criterion: 4
- level: command
- action: desenhar a mensagem completa com `title` igual a `<button>Aprovar</button>`, `summary` igual a `<a href="x">aqui</a>`, a primeira etiqueta igual a `<b>1</b>` e o `back` do segundo passo igual a `<input>`. Gravar uma lista JSON com quantos elementos `button`, `a`, `b` e `input` o HTML tem, somados, e se o HTML com as entidades trocadas pelos caracteres contém cada um dos quatro textos, na ordem acima
- expected: `[0,true,true,true,true]`
- uses: app/src/page/run-page.tsx

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. Nada em `src/` muda. `app/src/page/page.tsx`, `board-page.tsx` e o processo principal também não: nenhum deles usa `RunView` ainda.
- `app/src/page/run-page.tsx` é novo e exporta `RunView`, com uma propriedade, `run`, que é `RunPanel`, `PanelProblem` ou nada. Os tipos vêm de `src/panel.ts`, com `import type`, sem repetir campo nenhum à mão.
- A conta do `data-arrow` é uma função pura, em `app/src/page/view.ts`, que recebe os passos e devolve um valor por passo.
- O leitor manda outros campos depois, como o ticket e a tabela das provas: ignore o que não conhece.
- Não use `dangerouslySetInnerHTML`. Nenhuma dependência nova: não há rede.
- O CSS fica em `app/src/page/page.css`, com classes próprias, que começam por `run-`. Ele já tem regras para `h2`, `h3`, `section`, `article`, `nav` e `header`: não as mude, e não use esses elementos no painel, menos o `h2` do título, com as medidas trocadas na classe dele. Não use as classes que já existem lá. Testes que já existem recusam, em qualquer seletor, `pointer-events`, `user-select`, `cursor` e `:hover` novos, e um nome com `footer`.
- Um teste só aceita `var(--you)` no CSS em regras que começam por `.you `. No ponto do passo atual, a cor vai no elemento, como `YOURS` faz em `board-page.tsx`.
- Os testes ficam em `app/tests/run-page.test.ts`, com `janela, critério 5`, `janela, critério 9` ou `janela, critério 10` no nome. Todo critério deste ticket e toda linha dele ganham um, também quando um caso já os cobre, e um confere que toda cor das regras novas é uma variável do CSS, `transparent` ou `currentColor`. Outro confere no CSS, com os números escritos no teste, as medidas e os cortes da seção Desenho, como `MEDIDAS` faz em `app/tests/board-page.test.ts`. Nenhum teste que já existe muda. Rode-os com `npm --prefix app run check`.
- Os testes que abrem o Electron não rodam na caixa. Diga isso, e não os apague nem afrouxe.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado, e que o desenho só aparece na janela na parte 1-5. O que só uma pessoa vê, como a seta e as cores, vai para o que falta ver.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- app/src/page/run-page.tsx: arquivo novo, que exporta `RunView`
- RunView: componente novo de `app/src/page/run-page.tsx`

## Delivery

- title: feat(app): draw the summary and the steps of one run (#246)
- changes: A página sabe desenhar o resumo, as etiquetas e os passos de uma execução, com a última volta, e as mensagens de quando ela não pode ser lida. Nada abre este desenho ainda. É o primeiro ticket da parte 1-4 da issue #246. Refs #246.
- check: rode `npm --prefix app run check`: os testes de `app/tests/run-page.test.ts` passam.
- branch: feature/run-page-steps

## Scope

- files: app/src/page/run-page.tsx, app/src/page/view.ts, app/src/page/page.css, app/tests/run-page.test.ts, docs/criterios-agir-na-janela.md
- risk: none
