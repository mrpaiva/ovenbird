# A janela só manda o pedido que o painel ofereceu

**Kind**: feature

## Problem

O leitor do painel já diz o que uma aprovação oferece, no campo `stop`, e a janela já sabe abrir o programa do pedido, com `sendOrder`. Entre os dois falta a conferência. Hoje a linha passa com um `stop` de qualquer forma, e nada impede que um pedido montado na página por um texto hostil chegue ao motor com outra execução, outro número ou uma resposta que a pessoa não viu.

É a segunda metade da parte 2-3 da spec `.specs/features/agir-na-janela/plan.md`, sem os estados da caixa: cobre o critério 17 no que toca a forma do pedido; recusar o que vem de outra página ou quadro é da parte 2-4. Nada chama esta conferência ainda: quem a liga é a parte 2-4.

## Criteria

### S1: O que a caixa oferece e o que a página pede (P1)

**Acceptance Criteria**

1. WHEN uma mensagem `run` traz `heading`, `intro` ou `stop` THEN `understandRun`, de `app/src/reader.ts`, SHALL conferi-los, e devolver nada se algum tem outra forma
   - `heading` e `intro`, em texto
   - `stop`, um objeto com `act` igual a `approve`, `answer`, `resume` ou `terminal` e `question` em texto; e, quando vieram, `since` e `ago` em texto, `options`, `paths` e `errors`
   - `options`, uma lista com `verdict` e `title` em texto e `help` em texto ou ausente
   - `paths`, um objeto com `chosen` igual a `short` ou `full`, `locked` verdadeiro ou falso, `line` em texto e `why` em texto ou ausente
   - `errors`, uma lista de textos
   - a mensagem continua saindo igual à que veio, também com campos que a janela não conhece
2. WHEN a página pede `{"run","seen","verb","option","text"}`, com `text` podendo faltar, e o pedido cabe na última mensagem entregue à página THEN `orderFrom`, de `app/src/order.ts`, SHALL devolver um objeto novo com esses campos, que `sendOrder` aceita
   - caber é: a mensagem é uma execução, e não um `problem`; `run` e `seen` são os dela; `stop.act` é `approve` ou `answer`, e `verb`, `answer`; `option` é o `verdict` de um item de `options`; `text`, se veio, é texto de até 10.000 caracteres, contados pelo `length`
   - sem `text` no pedido, o objeto não traz o campo
3. IF o pedido não é um objeto, não cabe na última mensagem, traz uma chave a mais, também `v` ou uma de valor `undefined`, ou ainda não há mensagem, THEN `orderFrom` SHALL devolver nada, sem lançar erro

## Como montar os casos

Um caso roda na raiz do repositório, sem rede, e não muda a pasta do projeto. Um programa pequeno, escrito numa pasta temporária e aberto com o `node`, importa `app/src/reader.ts` ou `app/src/order.ts` pelo caminho inteiro, chama a função e grava o que o caso pede. Se a função não existe, o caso grava `[]`.

**A mensagem** é `{"v":1,"type":"run","at":"2026-01-01T12:00:00.000Z","run":"aaaaaa","seen":9,"project":"loja","title":"Frete","chips":[],"steps":[],"heading":"Aprovar","intro":"i","stop":{"act":"approve","question":"Aprova este caso?","since":"2026-01-01T11:00:00.000Z","ago":"1 h","options":[{"verdict":"approved_short","title":"Curto","help":"h"},{"verdict":"approved","title":"Completo"}],"paths":{"chosen":"short","locked":false,"line":"l","why":"w"}}}`.

**O pedido** é `{"run":"aaaaaa","seen":9,"verb":"answer","option":"approved"}`.

## Cases

### a-caixa-tem-forma

- criterion: 1
- level: command
- action: chamar `understandRun` com o `JSON.stringify` da mensagem doze vezes, cada uma com uma só troca: nenhuma; sem `heading`, `intro` e `stop`; `stop` igual a `{"act":"terminal","question":"q"}`; `stop.errors` igual a `["e"]`; `heading` igual a `1`; `stop` igual a `null`; `stop.act` igual a `toString`; `stop.question` ausente; um item de `options` sem `title`; `paths.chosen` igual a `outro`; `paths.locked` igual a `"false"`; e `stop.errors` igual a `[1]`. Gravar uma lista JSON que diz em cada uma se houve resposta
- expected: `[true,true,true,true,false,false,false,false,false,false,false,false]`
- uses: app/src/reader.ts

### o-pedido-cabe

- criterion: 2
- level: command
- action: chamar `orderFrom` com o pedido e a mensagem; com o pedido mais `text` igual a `oi`; com `text` de 10.000 letras `a`; e com a mensagem de `stop.act` igual a `answer`. Gravar uma lista JSON com as duas primeiras respostas, o tamanho do `text` da terceira e se a quarta é igual à primeira
- expected: `[{"run":"aaaaaa","seen":9,"verb":"answer","option":"approved"},{"run":"aaaaaa","seen":9,"verb":"answer","option":"approved","text":"oi"},10000,true]`
- uses: app/src/order.ts

### o-pedido-nao-cabe

- criterion: 3
- level: command
- action: chamar `orderFrom` com a mensagem e o pedido com uma só troca: `run` igual a `bbbbbb`; `seen` igual a `8`; `seen` igual a `"9"`; `verb` igual a `cancel`; `option` igual a `cancel`; `option` igual a `["approved"]`; `text` igual a `1`; `text` de 10.001 letras `a`; e um campo `extra` a mais. Depois, com o pedido certo e, no lugar da mensagem, nada, `{"v":1,"type":"problem","text":"t"}`, a mensagem sem `stop` e a mensagem com `stop.act` igual a `resume`; e com a mensagem e, no lugar do pedido, `null` e `"approved"`. Gravar um número JSON: quantas das quinze deram resposta. Se `orderFrom` não existe, o caso grava `[]`
- expected: `0`
- uses: app/src/order.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. `sendOrder`, `orderEnvironment`, `understand` e a página continuam iguais, e nada em `src/` muda.
- `orderFrom(asked: unknown, shown: RunPanel | PanelProblem | undefined)` é pura, e fica ao lado de `sendOrder`. O objeto que ela devolve é montado campo a campo, com os valores já conferidos: o que veio da página nunca segue adiante inteiro. Devolva `option` do item de `options`, e não do pedido. `text` igual a `undefined` conta como ausente; `null`, não.
- O limite de 10.000 é o mesmo de `src/run-order.ts`. O aplicativo importa do motor só tipos: escreva o número aqui, com um comentário que diga de onde ele vem, e um teste que mostre que o motor aceita 10.000 e recusa 10.001 já existe lá.
- `understandRun` confere os campos novos ao lado dos que já confere, com os ajudantes que estão lá. Os valores de `act` e de `chosen` ficam num `Record` com o tipo do motor, como `KINDS` e `STATES`: um valor novo no motor quebra o `typecheck`. Se o tipo do motor ainda não traz `answer`, `resume` e `terminal` em `act`, use uma lista escrita com os quatro, e não mude `src/`.
- Um valor herdado, como `toString`, não vale como `act` nem como `chosen`.
- Os testes ficam em `app/tests/reader.test.ts` e em `app/tests/order.test.ts`, com `janela, critério 17` no nome. Cada conferência deste ticket ganha um valor aceito e um recusado, também os que nenhum caso cobre. O teste de `app/tests/reader.test.ts` que abre `src/run-feed.ts` de verdade, com uma execução com ticket, ganha um vizinho com uma execução à espera da aprovação: `understandRun` entende a linha, ela oferece ao menos um `verdict`, e `orderFrom` aceita cada um deles. Nenhum teste que já existe muda. Rode-os com `npm --prefix app run check`.
- Os testes que abrem o Electron não rodam na caixa. Diga isso, e não os apague nem afrouxe.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado do critério 17, numa seção da segunda metade da parte 2-3, e tire-o do item de "O que falta" que cita os critérios 17 a 21. Escreva ali o que fica para a parte 2-4: ligar a conferência, recusar outra página ou quadro, e responder sempre à página, também quando o pedido não cabe e nenhum programa abre, com `{ refused: [...] }`, porque nada foi gravado. Em `app/README.md`, a linha de `src/order.ts` passa a citá-la.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- orderFrom: função nova de `app/src/order.ts`, que devolve o pedido conferido ou nada

## Delivery

- title: feat(app): send only an order the panel offered (#247)
- changes: A janela passa a conferir o que a caixa oferece e a aceitar da página só um pedido que cabe nela: a mesma execução, o mesmo número e uma resposta oferecida. Nada a chama ainda. É a segunda metade da parte 2-3 da issue #247, sem os estados da caixa. Refs #247.
- check: rode `npm --prefix app run check`: os testes de `app/tests/reader.test.ts` e de `app/tests/order.test.ts` passam.
- branch: feature/window-order-check

## Scope

- files: app/src/reader.ts, app/src/order.ts, app/tests/reader.test.ts, app/tests/order.test.ts, app/README.md, docs/criterios-agir-na-janela.md
- risk: none
