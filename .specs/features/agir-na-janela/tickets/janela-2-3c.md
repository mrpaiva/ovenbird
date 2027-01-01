# A caixa do painel sabe em que pé está um pedido

**Kind**: feature

## Problem

Quando a pessoa aprovar pela janela, a caixa vai ter de dizer se o pedido está a caminho, se valeu, se foi recusado ou se ninguém sabe, e parar de aceitar cliques quando a execução muda por fora. São regras de tempo e de ordem, fáceis de errar no meio do desenho: um clique duplo, uma resposta que chega depois da leitura nova, uma versão do ticket trocada debaixo do ponteiro. Falta decidi-las numa função pura, com teste, antes de haver botão.

É mais um pedaço da parte 2-3 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 18 a 21 no que toca a decisão. Nada a chama ainda: o desenho, os cliques e o aviso no alto da janela são da parte 2-4.

## Criteria

### S1: Os estados da caixa (P1)

`app/src/page/box.ts` exporta `openBox(run)`, que dá a caixa de uma mensagem `run` recém-aberta, e `nextBox(box, event)`, que dá a caixa seguinte. Nenhuma das duas muda o que recebe. Uma caixa tem `run`, a mensagem que a pessoa vê; `latest`, a última que chegou; `isOff`, se os botões estão desligados; `notes`, uma lista de textos para mostrar; `canLook`, se mostra o botão "Ver o que mudou"; e `sending`, a resposta do pedido que está a caminho, ou `null`. A de `openBox` tem `run` e `latest` iguais, `isOff` e `canLook` falsos, `notes` vazia e `sending` igual a `null`.

Os eventos são `{"type":"read","run":<mensagem>}`, `{"type":"sent","option":"<resposta>"}`, `{"type":"slow"}`, `{"type":"answered","outcome":<o que sendOrder devolve>}` e `{"type":"look"}`. Uma mensagem **espera a pessoa** quando traz `stop`.

**Acceptance Criteria**

1. WHEN chega uma leitura, nenhum pedido está a caminho e não vale o que os critérios 3 e 5 dizem da leitura seguinte THEN the system SHALL trocar `latest` e:
   - se a caixa está travada, com `canLook` ligado, não mudar mais nada, também com uma leitura de `seen` igual ao de `run`; só `look` a abre, e a caixa passa a ser a de `openBox` com `latest`
   - senão, se `run` não espera a pessoa e a leitura espera, a caixa é a de `openBox` com ela
   - senão, se `seen` é o de `run`, ou se `run` não espera a pessoa, trocar também `run`, com o resto como estava
   - senão, **travar** a caixa: manter `run`, ligar `isOff` e `canLook` e pôr `A execução mudou.` no fim de `notes`, sem apagar o que havia
2. WHEN um pedido é mandado THEN the system SHALL pôr a resposta em `sending`, ligar `isOff` e esvaziar `notes`; `slow`, com o pedido ainda a caminho, põe em `notes` só `Ainda estou esperando o motor. Não precisa clicar de novo.`
   - `sent` com `isOff` ligado, ou numa caixa cujo `run` não espera a pessoa, não muda nada, e `slow` sem pedido a caminho também não
   - uma leitura com o pedido a caminho só troca `latest`
3. WHEN o motor responde que gravou THEN the system SHALL voltar `sending` a `null`, manter `isOff` e pôr em `notes` só `Gravado. O Ovenbird segue daqui.`, até `latest` ter um `seen` diferente do de `run`, também se ela já chegou: aí a caixa é a de `openBox` com `latest`
4. IF o motor recusa THEN the system SHALL voltar `sending` a `null` e pôr em `notes` `O Ovenbird não aceitou:` e as linhas dele, uma por item, como vieram
   - se `latest` tem o `seen` de `run`, `run` passa a ser `latest` e os botões voltam; senão, a caixa trava, como no critério 1
5. IF ninguém sabe o que o motor respondeu THEN the system SHALL voltar `sending` a `null`, manter `isOff` e pôr em `notes` só `Não sei se o pedido foi gravado: <motivo>. Confira abaixo como a execução ficou.`, e esperar uma leitura que venha depois
   - se ela tem o `seen` de `run`, ou não espera a pessoa, `run` passa a ser ela e os botões voltam, com a frase ainda em `notes`
   - senão, a caixa trava, como no critério 1, também com a frase ainda em `notes`: a pessoa não responde a uma pergunta que ainda não viu

## Como montar os casos

Um caso roda na raiz do repositório, sem rede, e não muda a pasta do projeto. Um programa pequeno, escrito numa pasta temporária e aberto com o `node`, importa `app/src/page/box.ts` pelo caminho inteiro. Se o arquivo não existe, o caso grava `[]`.

**A leitura N** é a mensagem `{"v":1,"type":"run","at":"2026-01-01T12:00:00.000Z","run":"aaaaaa","seen":N,"project":"loja","title":"Frete","chips":[],"steps":[],"stop":{"act":"approve","question":"Aprova este caso?","options":[]}}`. **A leitura N andando** é a mesma, sem `stop`. **O resumo** de uma caixa é a lista `[run.seen, latest.seen, isOff, canLook, sending, notes]`. Cada caixa começa com `openBox` da leitura 2, e os eventos são aplicados um a um com `nextBox`.

## Cases

### mudou-por-fora

- criterion: 1
- level: command
- action: numa caixa, aplicar a leitura 2, a leitura 3, a leitura 2 e `look`; noutra, a leitura 3 andando, `look`, a leitura 4 andando e a leitura 5. Gravar uma lista JSON com os quatro resumos da primeira e os quatro da segunda
- expected: `[[2,2,false,false,null,[]],[2,3,true,true,null,["A execução mudou."]],[2,2,true,true,null,["A execução mudou."]],[2,2,false,false,null,[]],[2,3,true,true,null,["A execução mudou."]],[3,3,false,false,null,[]],[4,4,false,false,null,[]],[5,5,false,false,null,[]]]`
- uses: none

### a-caminho

- criterion: 2
- level: command
- action: aplicar `sent` com `approved`, `sent` com `approved_short`, `slow` e a leitura 3. Gravar a lista JSON dos quatro resumos
- expected: `[[2,2,true,false,"approved",[]],[2,2,true,false,"approved",[]],[2,2,true,false,"approved",["Ainda estou esperando o motor. Não precisa clicar de novo."]],[2,3,true,false,"approved",["Ainda estou esperando o motor. Não precisa clicar de novo."]]]`
- uses: none

### gravado

- criterion: 3
- level: command
- action: numa caixa, aplicar `sent` com `approved`, `answered` com `{"done":true}`, a leitura 3 andando e a leitura 4 andando; noutra, `sent` com `approved`, a leitura 3 e `answered` com `{"done":true}`. Gravar uma lista JSON com os três últimos resumos da primeira e o último da segunda
- expected: `[[2,2,true,false,null,["Gravado. O Ovenbird segue daqui."]],[3,3,false,false,null,[]],[4,4,false,false,null,[]],[3,3,false,false,null,[]]]`
- uses: none

### recusado

- criterion: 4
- level: command
- action: numa caixa, aplicar `sent` com `approved`, `answered` com `{"refused":["um","dois"]}` e a leitura 3; noutra, `sent` com `approved`, a leitura 3 e `answered` com `{"refused":["um"]}`; e noutra, `sent` com `approved`, a leitura 2 com `title` igual a `Novo` e `answered` com `{"refused":["um"]}`. Gravar uma lista JSON com os dois últimos resumos da primeira, o último da segunda e o `title` de `run` no fim da terceira
- expected: `[[2,2,false,false,null,["O Ovenbird não aceitou:","um","dois"]],[2,3,true,true,null,["O Ovenbird não aceitou:","um","dois","A execução mudou."]],[2,3,true,true,null,["O Ovenbird não aceitou:","um","A execução mudou."]],"Novo"]`
- uses: none

### sem-resposta

- criterion: 5
- level: command
- action: em três caixas, aplicar `sent` com `approved`, a leitura 3 andando e `answered` com `{"unknown":"caiu"}`, e depois, na primeira, a leitura 3 andando e a leitura 4; na segunda, a leitura 2; e, na terceira, a leitura 4. Gravar uma lista JSON com os três últimos resumos da primeira, o último da segunda e o último da terceira, com `F` no lugar da frase que começa com `Não sei se o pedido foi gravado: caiu. Confira`
- expected: `[[2,3,true,false,null,["F"]],[3,3,false,false,null,["F"]],[4,4,false,false,null,[]],[2,2,false,false,null,["F"]],[2,4,true,true,null,["F","A execução mudou."]]]`
- uses: none

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. Nenhum arquivo que já existe em `app/src/` ou em `src/` muda.
- `app/src/page/box.ts` é puro: sem React, sem relógio e sem `window`. Quem conta os 10 s e manda `slow` é a parte 2-4. Os tipos vêm com `import type`: `RunPanel`, de `src/panel.ts`, e `Outcome`, de `app/src/order.ts`. Uma caixa pode ter mais campos do que os citados, se precisar deles para lembrar em que pé está.
- Um evento que não se aplica, como `answered` sem pedido a caminho ou `look` numa caixa que não está travada, devolve a mesma caixa.
- As linhas do motor e o motivo saem como vieram: quem os limpa para a tela é o desenho.
- Os testes ficam em `app/tests/box.test.ts`, com `janela, critério 18`, `19`, `20` ou `21` no nome. Além do que os casos conferem: `nextBox` não muda a caixa nem o evento que recebe; uma leitura depois de `Gravado` com o mesmo `seen` não tira a frase; duas leituras de outro `seen` depois de uma recusa não repetem `A execução mudou.`; o texto inteiro da frase do critério 5; um pedido novo apaga as frases de antes; e os eventos que não se aplicam. Rode-os com `npm --prefix app run check`.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 18 a 21, numa seção da parte 2-3, acerte "O que falta", e escreva ali o que fica para a parte 2-4: o desenho, o relógio de 10 s, parado a cada resposta, e o aviso no alto; pedir a leitura de novo, com `openRun`, quando ninguém sabe a resposta, porque o leitor não repete uma linha igual; e guardar a caixa de uma execução enquanto o pedido dela está a caminho, também com o painel fechado ou com uma mensagem `problem`.
- No critério 20 da spec, acrescente que, se a leitura seguinte traz outra pergunta, vale o critério 21: a pessoa clica em "Ver o que mudou" antes de responder. No diagrama de estados, acrescente as setas de `Recusado` e de `SemResposta` para `Travada`.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- app/src/page/box.ts: arquivo novo, os estados da caixa
- openBox: função nova de `app/src/page/box.ts`
- nextBox: função nova de `app/src/page/box.ts`

## Delivery

- title: feat(app): decide what the panel box says about an order (#247)
- changes: Uma função pura decide os estados da caixa do painel: pronta, a caminho, gravada, recusada, sem resposta e travada porque a execução mudou. Nada a chama ainda. É da parte 2-3 da issue #247. Refs #247.
- check: rode `npm --prefix app run check`: os testes de `app/tests/box.test.ts` passam.
- branch: feature/window-box-states

## Scope

- files: app/src/page/box.ts, app/tests/box.test.ts, docs/criterios-agir-na-janela.md, .specs/features/agir-na-janela/plan.md
- risk: none
