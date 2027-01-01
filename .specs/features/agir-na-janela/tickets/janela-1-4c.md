# A página sabe desenhar o que o ticket diz e o que cada prova viu

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, já escreve os casos, o resultado das provas, o que fica de fora, os limites e a origem do ticket. A página ainda não os desenha: a coluna da direita do painel só tem a linha do terminal.

É o último dos três tickets da parte 1-4 da spec `.specs/features/agir-na-janela/plan.md`: cobre o desenho dos critérios 6 e 7 e, no que aparece aqui, o 10. Nada abre este desenho ainda: quem o liga é a parte 1-5.

## Criteria

### S1: A tabela dos casos (P1)

**Acceptance Criteria**

1. WHEN a mensagem traz `proof` THEN o `RunView`, de `app/src/page/run-page.tsx`, SHALL desenhar na coluna da direita uma tabela com as colunas `Caso`, `Tem que dar` e uma por nome de `proof.labels`, e uma linha por item de `proof.rows`, na ordem deles
   - `Caso` é o `id`, com a ação do caso de mesmo `id` de `ticket.cases` embaixo; sem ele, só o `id`
   - cada célula tem um atributo `data-mark`, igual ao `mark`; `✓` e `✕` são um desenho com `role` igual a `img` e `aria-label` igual a `passou` e `falhou`, seguido do texto; `–` é o próprio sinal, seguido do texto, se há
2. WHEN a mensagem não traz `proof` e `ticket.cases` tem itens THEN a tabela SHALL ter só `Caso` e `Tem que dar`, com uma linha por caso
   - sem nenhum caso, ou com `proof.rows` vazia, não há tabela

### S2: O resto do ticket (P1)

**Acceptance Criteria**

3. The system SHALL mostrar embaixo da tabela, nesta ordem e só o que veio: `Fica de fora`, `Limite` e `De onde veio`, cada um com o texto de `outside`, `limits` e `source`; um parágrafo por item de `warnings`; e `Ler o ticket inteiro`, que abre o texto de `whole`
   - o texto inteiro começa fechado, e aberto sai sem formatar, com as quebras de linha e os recuos dele: os espaços e as tabulações do começo de cada linha ficam como vieram
   - `Fica de fora` também mantém as quebras de linha
   - a linha `No terminal:` continua a ser a última coisa do painel
4. The system SHALL mostrar todo texto da mensagem só como texto, sem botão, link nem campo
   - a ação, `Tem que dar` e o texto de cada célula têm o texto inteiro no atributo `title`

## Desenho

As medidas são das telas aprovadas, em `.specs/features/agir-na-janela/telas/`: `Aprovar.dc.html`, com a tabela de antes da prova e os três textos, `Pergunta.dc.html`, com as colunas das tentativas, e `ovenbird.css`, com a tabela. O que não está aqui segue esses arquivos. Todas as cores saem das variáveis que o CSS já tem; onde a tela usa uma que ele não tem, vale a mais próxima.

- As partes da coluna ficam uma embaixo da outra, com 20 px entre elas.
- A tabela ocupa a largura toda, com contorno de 1 px em `--card-edge` e canto de 10 px. Cada célula tem 7 px em cima e embaixo e 12 px dos lados, 13 px, linha de 20 px, na cor `--icon`, com uma linha de 1 px embaixo, menos na última. As do cabeçalho têm 6 px em cima e embaixo, 12 px dos lados e texto de 12 px, linha de 16 px, na cor de apoio. O `id` tem peso 500, na cor do texto, e a ação embaixo tem 12 px, linha de 16 px, na cor de apoio.
- Sem prova, as duas colunas têm 52% e 48%. Com prova, `Caso` tem 30%, `Tem que dar` tem 18%, e as outras dividem o resto por igual. As larguras não mudam com o texto.
- O desenho de `✓` e de `✕` tem 12 px, a 5 px do texto, em `--passed` e em `--error`, e o texto da célula tem a mesma cor. O `–` e o texto dele ficam na cor de apoio.
- A ação, `Tem que dar` e o texto de cada célula são cortados com reticências em 4 linhas. Abrir o texto cortado com um clique é da parte 1-5, que roda no Electron: aqui ele só aparece cortado.
- `Fica de fora`, `Limite` e `De onde veio` ficam lado a lado, em colunas de no mínimo 172 px, com 16 px entre as linhas e 24 px entre as colunas, e quebram para a linha de baixo. Cada nome tem 12 px, peso 500, na cor de apoio, a 4 px do texto, que tem 13 px, linha de 20 px, na cor `--icon`.
- Os avisos e `Ler o ticket inteiro` têm 12 px, linha de 16 px, na cor de apoio. O texto do ticket aberto fica numa caixa com contorno de 1 px em `--card-edge`, canto de 10 px e 12 px de margem interna, na letra de código que `.run-terminal code` já usa, e quebra na largura.

## Como montar os casos

Um caso roda na raiz do repositório, com `app/node_modules` já instalado e sem rede. Nenhum muda a pasta do projeto.

- **O painel** é o HTML de `renderToStaticMarkup`, de `react-dom/server`, sobre `<RunView run={mensagem} />`, de `app/src/page/run-page.tsx`. O Node não executa `.tsx`: compile a entrada do caso com o `esbuild` de `app/node_modules`, com `bundle`, `platform` igual a `node`, `format` igual a `cjs`, `jsx` igual a `automatic` e `loader` igual a `file` para `.png`, `dataurl` para `.woff2` e `empty` para `.css`. A saída fica numa pasta temporária fora de `app/`, com o fim `.cjs`. A entrada precisa resolver `react` a partir de `app/`: passe-a por `stdin`, com `loader` igual a `tsx` e `resolveDir` igual à pasta `app/`.
- **O texto visível** é o HTML com cada marca trocada por um espaço, as entidades trocadas pelos caracteres, cada sequência de espaços reduzida a um e sem espaço nas pontas. Os atributos não entram.
- **A mensagem mínima** é `{"v":1,"type":"run","at":"2026-01-01T12:00:00.000Z","run":"aaaaaa","seen":9,"project":"loja","title":"Frete","chips":[],"steps":[]}`.
- **O ticket** é `{"version":1,"path":"/x/t.md","whole":"# Frete\n\n  recuado","cases":[{"id":"cem","action":"comprar R$ 100","expected":"grátis"},{"id":"menos","action":"comprar R$ 99","expected":"paga"}],"outside":"O cupom.\nO resto.","limits":"US$ 5,00 de trabalho.","source":"Do arquivo /x/t.md.","warnings":["Aviso um.","Aviso dois."]}`.
- **A prova** é `{"labels":["Hoje","1ª"],"rows":[{"id":"cem","expected":"0","cells":[{"mark":"✕","text":"15"},{"mark":"✓","text":"0"}]},{"id":"outro","cells":[{"mark":"–","text":"caso de tela"},{"mark":"–"}]}]}`.

## Cases

### com-prova

- criterion: 1
- level: command
- action: desenhar a mensagem mínima com o ticket só com `cases` e com a prova. Gravar uma lista JSON com: o texto visível de cada `tr`, na ordem; os `data-mark`, na ordem; e os `aria-label` da tabela, na ordem
- expected: `[["Caso Tem que dar Hoje 1ª","cem comprar R$ 100 0 15 0","outro – caso de tela –"],["✕","✓","–","–"],["falhou","passou"]]`
- uses: app/src/page/run-page.tsx

### sem-prova

- criterion: 2
- level: command
- action: desenhar a mensagem mínima com o ticket só com `cases` e, depois, com `ticket` igual a `{"cases":[]}`. Gravar uma lista JSON com o texto visível de cada `tr` da primeira e quantos elementos `table` tem a segunda
- expected: `[["Caso Tem que dar","cem comprar R$ 100 grátis","menos comprar R$ 99 paga"],0]`
- uses: app/src/page/run-page.tsx

### resto-do-ticket

- criterion: 3
- level: command
- action: desenhar a mensagem mínima com o ticket inteiro, menos `cases`, e `steps` igual a `[{"name":"Aprovar","kind":"person","state":"you"}]`. Gravar uma lista JSON com: o texto visível a partir de `Fica de fora`; se há um elemento `details` sem o atributo `open`; e se o HTML com as entidades trocadas contém `# Frete`, duas quebras de linha e `  recuado`, e também `O cupom.`, uma quebra e `O resto.`
- expected: `["Fica de fora O cupom. O resto. Limite US$ 5,00 de trabalho. De onde veio Do arquivo /x/t.md. Aviso um. Aviso dois. Ler o ticket inteiro # Frete recuado No terminal: ovenbird status aaaaaa",true,true,true]`
- uses: app/src/page/run-page.tsx

### so-texto

- criterion: 4
- level: command
- action: desenhar a mensagem mínima com o ticket inteiro e a prova, trocando por `<button>x</button>` a ação do primeiro caso, `outside`, `limits`, `source`, `whole`, o primeiro aviso, e o `expected` e o texto da primeira célula da primeira linha da prova. Gravar uma lista JSON com quantos elementos `button`, `a`, `input` e `textarea` o HTML tem, somados, e quantas vezes `<button>x</button>` aparece no texto visível
- expected: `[0,8]`
- uses: app/src/page/run-page.tsx

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. Nada em `src/` muda. `app/src/page/page.tsx`, `board-page.tsx` e o processo principal também não.
- Os tipos vêm de `src/panel.ts`, com `import type`, sem repetir campo nenhum à mão.
- `clean`, de `app/src/page/view.ts`, troca as quebras de linha por espaço. Para `outside` e `whole`, passe-a em cada linha, sem tirar o recuo: ela apara as pontas. Se precisar de outra função pura, ela fica em `view.ts`, com teste próprio, e `clean` não muda. Nos outros textos, use `clean`.
- `Ler o ticket inteiro` é o `summary` de um `details`: abre sem código. O texto dentro dele fica num `pre`.
- Um `expected` que não veio deixa a célula vazia. Um texto que `clean` deixa vazio conta como ausente.
- Não use `dangerouslySetInnerHTML`. Nenhuma dependência nova: não há rede.
- O CSS fica em `app/src/page/page.css`, com classes próprias, que começam por `run-`. Ele já tem regras para `h2`, `h3`, `section`, `article`, `nav` e `header`: não as mude, e não use esses elementos no que desenhar. Testes que já existem recusam, em qualquer seletor, `white-space`, `pointer-events`, `user-select`, `cursor` e `:hover` novos, e um nome com `footer`. Para manter as quebras e os recuos, use `white-space-collapse: preserve`, com `text-wrap-mode: wrap` no `pre`. Um deles trata como cor toda propriedade que começa por `border`, menos as medidas: não escreva `border-collapse`, porque `separate` já é o padrão, nem `color: inherit`.
- Os testes ficam em `app/tests/run-page.test.ts`, com `janela, critério 6`, `janela, critério 7` ou `janela, critério 10` no nome. Todo critério deste ticket e toda linha dele ganham um, também quando um caso já os cobre, e outro confere no CSS, com os números escritos no teste, as medidas e os cortes da seção Desenho, como os do primeiro ticket já fazem. Nenhum teste que já existe muda. Rode-os com `npm --prefix app run check`.
- Os testes que abrem o Electron não rodam na caixa. Diga isso, e não os apague nem afrouxe.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado, que o desenho só aparece na janela na parte 1-5, e que o clique que abre um texto cortado também é dela. Na tabela de issues de `.specs/features/agir-na-janela/plan.md`, acrescente o critério 6 aos da parte 1-5, pelo mesmo motivo. O que só uma pessoa vê vai para o que falta ver.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(app): draw the ticket and what each proof saw (#246)
- changes: A página sabe desenhar a tabela dos casos, com o que cada prova viu, o que fica de fora, os limites, a origem, os avisos e o ticket inteiro. Com isto, a parte 1-4 da issue #246 fica completa, menos o clique que abre um texto cortado, que vai para a 1-5. Nada abre este desenho ainda. Refs #246.
- check: rode `npm --prefix app run check`: os testes de `app/tests/run-page.test.ts` passam.
- branch: feature/run-page-ticket

## Scope

- files: app/src/page/run-page.tsx, app/src/page/view.ts, app/src/page/page.css, app/tests/run-page.test.ts, docs/criterios-agir-na-janela.md, .specs/features/agir-na-janela/plan.md
- risk: none
