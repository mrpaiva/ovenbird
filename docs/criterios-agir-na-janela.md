# Os critérios da fatia Agir na janela

O que já está provado da [spec da fatia](../.specs/features/agir-na-janela/plan.md). Os testes têm `janela, critério N` no nome, e o N é o da spec.

## Parte 1-1: ler uma execução

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). O leitor do painel, `src/run-feed.ts`, já escreve o cabeçalho de uma execução e os passos dela numa linha JSON, com o que `src/panel.ts` decide; a leitura que ele usa é a que o quadro divide, em `src/seen.ts`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 5 | provado: o título, o resumo do ticket, a tentativa, o tempo e o gasto saem no cabeçalho; os passos saem com o estado e o tempo de cada um, a pergunta atual e a última volta com o motivo; o desenho está na parte 1-4, e a janela, na 1-5, abaixo | passou | `tests/panel.test.ts`, `tests/run-feed.test.ts` e `tests/seen.test.ts`, `janela, critério 5` |
| 9 | provado: as duas mensagens, a de que a execução não existe e a de que não consigo ler, com o erro do motor; a página as desenha na parte 1-4, e a janela as mostra na 1-5 | passou | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 9` |
| 11 | provado: o leitor não grava nada e não alcança `src/control.ts`, `src/launch.ts` nem `src/cli.ts`; com o painel aberto na janela, está na parte 1-5 | passou | `tests/run-feed.test.ts`, `janela, critério 11` |

## Parte 1-2, primeira metade: o ticket

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). O leitor já escreve o que o ticket diz: os casos, o que fica de fora, os limites que valem, de onde ele veio, o texto inteiro e os avisos.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 6 | provado: os casos saem na ordem do ticket, com o identificador, a ação e o que tem que dar; o "Hoje" e as tentativas estão na segunda metade desta parte; o desenho está na parte 1-4, e a janela, na 1-5, abaixo | passou | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 6` |
| 7 | provado: saem o que fica de fora, os limites já liberados, o arquivo de origem, o texto inteiro e os dois avisos; o desenho está na parte 1-4, e a janela, na 1-5, abaixo | passou | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 7` |

## Parte 1-2, segunda metade: as provas

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `proofTable`, em `src/panel.ts`, dá a tabela das provas: a coluna `Hoje`, com o que a prova mostrou no código de partida, e até 3 tentativas provadas, com o número de cada uma. Cada caso sai com ✓, ✕ ou –, e com o que se viu. Um texto com mais de 2.000 letras sai cortado. Uma prova refeita na mesma versão do ticket continua com o que se viu na época, com o `expected` da prova atual. Um resultado com outra forma tira só a coluna dele. O desenho da tabela é da parte 1-4.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 6 | provado: `Hoje` e até 3 tentativas, com o sinal e o que se viu em cada caso, os textos cortados, a prova refeita e o resultado de outra forma; o desenho está na parte 1-4, e a janela, na 1-5, abaixo | passou | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 6` |

## Parte 1-3: acompanhar uma execução

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `src/run-feed.ts <execução> --follow` acompanha uma execução com o laço de `src/follow.ts`, o mesmo do quadro.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 8 | provado: com `--follow`, a linha sai logo e outra em até 2 s depois de cada mudança da execução; a mudança de outra execução, que não aparece no painel, não escreve nada; o sinal de vida sai a cada 5 s, e o leitor sai com 0 quando a entrada fecha. Um programa de fora acompanha as execuções com `followRuns`, e importar o arquivo não escreve nada. O aviso de painel velho e a rolagem são da parte 1-5 | passou | `tests/follow.test.ts`, `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 8` |
| 9 | provado: com o leitor aberto, a execução que some ou não pode ser lida dá a mensagem uma vez, e a linha volta quando ela volta; a janela a mostra na parte 1-5 | passou | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 9` |

## Parte 1-4, primeiro ticket: o resumo e os passos

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `RunView`, de `app/src/page/run-page.tsx`, desenha a mensagem `run` ou `problem` do painel: o projeto, o título, o resumo, as etiquetas, os passos e a última volta. Quem o abre é a parte 1-5.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 5 | o painel sai na ordem do ticket, cada passo com os atributos, a seta da última volta e a linha do terminal; o que não veio não deixa elemento; as medidas e as cores estão no CSS; a janela o mostra na parte 1-5 | passou | `app/tests/run-page.test.ts`, `janela, critério 5` |
| 9 | sem execução, a página mostra só `Lendo a execução…`; uma mensagem de problema sai só como texto, num `p`, com o motivo num segundo `p` quando há | passou | `app/tests/run-page.test.ts`, `janela, critério 9` |
| 10 | todo texto da mensagem sai como texto, limpo, sem botão, link nem campo; o título, o resumo e o motivo estão inteiros no `title` | passou | `app/tests/run-page.test.ts`, `janela, critério 10` |

## Parte 1-4, segundo ticket: a conferência da linha

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `understandRun`, de `app/src/reader.ts`, confere a linha do leitor do painel antes do desenho: a execução, o `problem` ou o sinal de vida. Uma linha com outra forma é recusada. Quem a liga é a parte 1-5.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 5 | a linha confere o cabeçalho e cada passo (tipo, estado, tempo, volta e posição), e recusa a linha inteira quando um campo tem outra forma; a janela a usa na parte 1-5 | passou | `app/tests/reader.test.ts`, `janela, critério 5` |
| 6 | a linha confere os casos e a forma de `proof`; a janela a usa na parte 1-5 | passou | `app/tests/reader.test.ts`, `janela, critério 6` |
| 7 | a linha confere o resto do ticket, com cada campo sozinho ou todos ausentes; a janela a usa na parte 1-5 | passou | `app/tests/reader.test.ts`, `janela, critério 7` |
| 9 | a linha confere `problem` e `alive`, e recusa a que não se entende; a janela a usa na parte 1-5 | passou | `app/tests/reader.test.ts`, `janela, critério 9` |

## Parte 1-4, terceiro ticket: o ticket e as provas

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `RunView`, de `app/src/page/run-page.tsx`, desenha a tabela dos casos com o que cada prova viu, e embaixo dela o que fica de fora, os limites, a origem, os avisos e o ticket inteiro. Quem o abre é a parte 1-5, que também faz o clique que abre um texto cortado.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 6 | provado: a tabela tem as colunas, uma linha por item de `proof.rows`, com o sinal e o nome de cada um, e sem prova ela tem só `Caso` e `Tem que dar`; um id sem caso sai sem ação; um `expected` que falta deixa a célula vazia; sem linha não há tabela; a janela a mostra na parte 1-5 | passou | `app/tests/run-page.test.ts`, `janela, critério 6` |
| 7 | provado: o que fica de fora mantém as quebras, os limites e a origem saem numa linha, cada aviso é um parágrafo, e o ticket inteiro abre fechado, num `pre`, com os recuos como vieram; a janela o mostra na parte 1-5 | passou | `app/tests/run-page.test.ts`, `janela, critério 7` |
| 10 | todo texto do ticket e da prova sai como texto, sem botão, link nem campo; a ação, `Tem que dar` e o texto de cada célula estão inteiros no `title`; o corte de 4 linhas no Electron está na parte 1-5 | passou | `app/tests/run-page.test.ts`, `janela, critério 10` |

## Parte 1-5: o painel na janela

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). Um clique no cartão abre o painel da execução sobre o quadro, com o que as partes de 1-1 a 1-4 fizeram. Os testes que abrem o Electron são os de `app/tests/window.ts`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | o clique e o Enter abrem o painel em até 1 s; antes da leitura, `Lendo a execução…`; o título vai para a barra e volta a "Ovenbird"; o processo principal recusa uma execução que o quadro não mostrou | passou | `app/tests/window.ts` e `app/tests/run-panel.test.ts`, `janela, critério 1` |
| 2 | cada cartão de "Sua vez" termina em "Ler e aprovar", "Ler e responder" ou "Ver a parada", sem a linha do terminal | passou | `tests/board.test.ts`, `app/tests/board-page.test.ts` e `app/tests/reader.test.ts`, `janela, critério 2` |
| 3 | "Fechar o painel", Esc e o clique no quadro escurecido fecham; o filtro, a rolagem e o foco ficam como estavam | passou | `app/tests/window.ts`, `janela, critérios 1, 3, 4, 8, 11 e 12` |
| 4 | "Sua vez, N de N" e as setas seguem a ordem da coluna e o filtro; nas pontas, a seta fica desligada; pelo teclado, o foco fica na seta usada, ou volta ao painel se ela se desliga; fora de "Sua vez", o nome da coluna | passou | `app/tests/run-panel.test.ts` e `app/tests/window.ts`, `janela, critério 4` |
| 5, 6, 7 e 10 | a janela mostra o resumo, os passos, a tabela, os textos do ticket e o ticket inteiro; o clique num texto cortado o abre inteiro e não pede nada | passou; visto no Electron em 1440 × 900, no claro e no escuro, igual às telas aprovadas | `app/tests/window.ts`, com as partes 1-1 a 1-4 |
| 8 | uma mudança aparece em até 2 s, sem perder a rolagem; com o leitor calado por mais de 10 s, o aviso com a hora, que some na primeira notícia | passou | `app/tests/window.ts` e `app/tests/news.test.ts`, `janela, critério 8` |
| 9 | o painel mostra as duas mensagens de problema e a do leitor que não abre, e continua a poder fechar | passou | `app/tests/run-panel.test.ts`, `janela, critérios 1 e 9` |
| 11 | abrir, ler e fechar o painel não muda nenhum arquivo das execuções nem da configuração | passou | `app/tests/window.ts`, `janela, critérios 1, 3, 4, 8, 11 e 12` |
| 12 | em 960 × 600, o painel cabe na janela, e cada coluna rola sozinha; com "Hoje" e 3 tentativas, cada célula tem lugar para uma palavra, e a tabela rola para o lado; a caixa de "Sua vez" chega na parte 2-4 | passou, no que já existe | `app/tests/window.ts`, `janela, critérios 1, 3, 4, 8, 11 e 12` |

## Parte 2-1: a caixa de uma aprovação

Da [issue 247](https://github.com/mrpaiva/ovenbird/issues/247), só no leitor: `src/panel.ts` e `src/run-feed.ts` dizem, numa espera de aprovação, a pergunta, as respostas que o motor aceita, o caminho que ele sugere e o que impede a aprovação. O desenho e o clique são da parte 2-4.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 13 | provado: o leitor põe na caixa a pergunta (`Aprova este caso?`, `Aprova estes N casos?` ou `Aprova este ticket?`), com `since` e `ago` como no cartão; falta o desenho da caixa, que é da parte 2-4 | em parte | `tests/panel.test.ts`, `janela, critério 13`; `tests/run-feed.test.ts`, `janela, critério 13` |
| 14 | provado: as respostas que o motor aceita (`Curto`, `Completo`, `Aprovar e começar`, `Ler o ticket de novo`), a linha do caminho sugerido com o porquê, o curto trancado por risco ou por falta de `## Scope`, e a sugestão guardada até a base ou o ticket mudarem; falta o bloco "Caminho" na janela, com o clique, que é da parte 2-4 | em parte | `tests/panel.test.ts`, `janela, critério 14`; `tests/run-feed.test.ts`, `janela, critério 14` |
| 25 | provado: a frase "Para mudar o ticket, edite <caminho> e clique aqui." com o caminho do arquivo, e os erros do motor, da cópia ou do arquivo de origem mudado, no lugar dos caminhos e da aprovação; falta o botão "Ler o ticket de novo" e o pedido da versão nova ao motor, que são da parte 2-4 | em parte | `tests/panel.test.ts`, `janela, critério 25`; `tests/run-feed.test.ts`, `janela, critério 25` |

## Parte 2-2: o programa do pedido

Da [issue 247](https://github.com/mrpaiva/ovenbird/issues/247), só no motor: `src/run-order.ts` recebe pela entrada a resposta a uma execução.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 15 | o programa grava a resposta com `ovenbird answer` (sem o texto na linha de comando), escreve `{"v":1,"done":true}` e sai com 0; a execução segue sozinha; uma aprovação grava o mesmo evento que `ovenbird answer` | passou | `tests/run-order.test.ts`, `janela, critério 15` |
| 16 | um `seen` velho, uma opção ou execução que não existe são recusados com as frases do motor, com saída 1 e nada gravado; dois pedidos iguais gravam uma só resposta | passou | `janela, critério 16` |
| 17 | uma entrada que não é um JSON inteiro, de outra versão, com campo que falta, sobra ou tem a forma errada, é recusada; um texto de 10.001 caracteres também; 10.000 passam | passou | `janela, critério 17` |
| 23 | com a saída fechada por quem pediu, o programa grava do mesmo jeito e sai com 0; uma recusa não grava nada; um erro que não é recusa vai para o erro, com saída 1 | passou | `janela, critério 23` |

## Parte 2-3, primeira metade: abrir o programa do pedido

`app/src/order.ts` abre o programa do pedido solto da janela, com o ambiente da pessoa, e diz o que ele respondeu. Nada na janela o usa ainda.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 18 | o programa recebe o pedido numa linha, sem argumento; uma recusa volta com as linhas como vieram; o resultado sai só no fim, e uma saída maior que 64 KB ou fora das duas formas é ilegível | passou | `app/tests/order.test.ts`, `janela, critério 18` e `janela, critérios 18 e 20` |
| 20 | um programa que termina sem resposta dá o motivo, pela regra do leitor; uma resposta que não é uma das duas formas vira "a resposta do motor não pôde ser lida"; a promessa nunca é recusada | passou | `app/tests/order.test.ts`, `janela, critério 20` |
| 23 | quem chamou morre por `SIGKILL` no grupo, e o programa do pedido, já mandado, termina sozinho | passou | `app/tests/order.test.ts`, `janela, critério 23` |
| 24 | o programa recebe o ambiente sem o que o `npm` e o Electron acrescentaram | passou | `app/tests/order.test.ts`, `janela, critério 24` |

## Parte 2-3, segunda metade: conferir o pedido

Da [issue 247](https://github.com/mrpaiva/ovenbird/issues/247): `understandRun`, de `app/src/reader.ts`, confere o que a caixa oferece, e `orderFrom`, de `app/src/order.ts`, só devolve um pedido que cabe na última mensagem entregue à página. A janela já usa `understandRun` em cada linha do painel; nada chama `orderFrom` ainda.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 17 | provado na forma do pedido: a execução, o número, o verbo, a resposta oferecida, o texto de até 10.000 caracteres, nenhuma chave a mais, e a forma de `heading`, `intro` e `stop`; falta ligar a conferência e recusar o pedido de outra página ou quadro, na parte 2-4 | em parte | `app/tests/reader.test.ts` e `app/tests/order.test.ts`, `janela, critério 17` |

## Parte 2-3, segunda metade: os estados da caixa

`openBox` e `nextBox`, de `app/src/page/box.ts`, decidem o que a caixa mostra e quando ela para de aceitar cliques. Nada na janela as chama ainda.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 18 | a função dá a caixa da recusa, com as linhas como vieram e os botões de volta quando a execução não mudou; o desenho e o texto da pessoa são da parte 2-4 | em parte | `app/tests/box.test.ts`, `janela, critério 18` |
| 19 | a função desliga os botões com o pedido a caminho, não aceita outro, põe a frase de espera só depois de `slow` e a de "Gravado" até a leitura de outro `seen`; o "Enviando…" e o relógio de 10 s são da parte 2-4 | em parte | `app/tests/box.test.ts`, `janela, critério 19` |
| 20 | a função mostra a frase de falta de resposta e só libera os botões numa leitura que venha depois; o aviso no alto da janela é da parte 2-4 | em parte | `app/tests/box.test.ts`, `janela, critério 20` |
| 21 | a função trava a caixa com "A execução mudou." e "Ver o que mudou", e só esse clique traz a caixa nova; a confirmação de cancelar e o texto não enviado são da parte 2-4 | em parte | `app/tests/box.test.ts`, `janela, critério 21` |

## Parte 4-1, primeira metade: o programa do pedido retoma

Da [issue 249](https://github.com/mrpaiva/ovenbird/issues/249), só no motor: `src/run-order.ts` também recebe `resume` e chama `resumeRun`. O botão e o que o painel diz de uma parada são de outras partes.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 16 | um `seen` velho e uma execução que não dá para retomar são recusados com as frases do motor, com saída 1 e nada gravado | passou | `tests/run-order.test.ts`, `janela, critério 16` |
| 17 | `resume` com `option` ou `text`, de qualquer valor, é recusado com o nome do primeiro dos dois; um verbo que não existe é recusado em `verb` | passou | `tests/run-order.test.ts`, `janela, critério 17` |
| 34 | uma execução que caiu é retomada uma vez, com o mesmo evento de `ovenbird resume`, também com dois pedidos ao mesmo tempo e com a saída fechada, e segue sozinha; o botão está na parte 4-2, abaixo | passou | `tests/run-order.test.ts`, `janela, critério 34` |

## Parte 4-1, segunda metade: a caixa de uma parada por limite

Da [issue 249](https://github.com/mrpaiva/ovenbird/issues/249), só no leitor: `src/panel.ts` e `src/run-feed.ts` dizem, numa execução parada num limite, qual limite acabou, quanto já foi usado e o que retomar libera. O desenho e o botão são da parte 4-2.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 31 | provado: o leitor põe a caixa de uma parada por tempo ou gasto, com o título, a frase, a pergunta, a espera, o botão com o limite de `runtime.json` e o gasto (`usage`, que conta o trabalho dos agentes); o desenho e o botão estão na parte 4-2, abaixo | passou | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 31` |
| 32 | provado: o leitor põe, no plano, na cota gratuita e no crédito pago, a pergunta, o botão que tenta de novo e a hora da volta quando o cartão a tem; o desenho e o botão estão na parte 4-2, abaixo | passou | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 32` |

## Parte 4-1, última parte: a queda, a falha e o que só o terminal resolve

Da [issue 249](https://github.com/mrpaiva/ovenbird/issues/249), só no leitor: `src/panel.ts` e `src/run-feed.ts` dizem, numa execução que caiu ou falhou, quando e onde ela parou e o que retomar faz; no que a janela não resolve, a pergunta e o comando do terminal; e numa nova prova abandonada pela metade, a pergunta, sem comando. Os textos de abandonar a nova prova estão na parte 5-1. O desenho e o botão são da parte 4-2; o botão que abandona a nova prova é da parte 5-2.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 33 | provado: o leitor põe a hora da queda na frase (no mesmo dia ou em outro), a pergunta e o lugar do cartão; nas falhas, a frase do quadro e `Retomo?`; e o botão `Retomar deste passo`, com a linha que diz que retomar não abre limite novo; o desenho e o botão estão na parte 4-2, abaixo | passou | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 33` |
| 35 | provado: no que a janela não resolve, a pergunta e o motivo; com o condutor vivo (espera de outra execução presa e fila presa por `machine.json`), também `Para cancelar`; numa parada que o quadro não conhece, sem ele; na nova prova abandonada pela metade, a pergunta, sem comando, e a caixa vale antes de uma parada por limite; o cancelar dessa caixa é o critério 38, na parte 5-1; o desenho está na parte 4-2, e o botão que a abandona, na parte 5-2, abaixo | passou | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 35` |

## Parte 3-1: a caixa de uma pergunta

Da [issue 248](https://github.com/mrpaiva/ovenbird/issues/248), só no leitor: `src/panel.ts` e `src/run-feed.ts` dizem, numa pergunta de passo de pessoa, o que foi perguntado, por que o agente parou, o que ele tentou, as respostas que o motor aceita e para qual delas vai o texto livre. O desenho, as teclas, o clique e a conferência dos campos novos na janela são da parte 3-2.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 26 | provado: a caixa de uma pergunta traz `heading` "Decidir o que apareceu", `act` `answer`, a pergunta, a espera, `why` (o resumo do último trabalho, como no cartão), `reason` e `tried` (só do último passo que chamou a pessoa, e se ele parou), e `intro` com "N de N casos passaram na Nª tentativa." da última tentativa com casos, no singular com um caso só; falta o desenho da caixa, que é da parte 3-2 | em parte | `tests/panel.test.ts`, `janela, critério 26`; `tests/run-feed.test.ts`, `janela, critério 26` |
| 27 | provado: uma opção por resposta que o motor aceita, com título e apoio da tabela, na ordem do fluxo, sem a que leva a `cancelled`; dois títulos iguais ganham o nome da resposta no apoio, e `Seguir para <etapa>` não repete o nome. `Provar de novo` também aparece quando a mudança ainda não foi provada, com o texto fixo da spec, porque a linha não depende de prova feita; falta o desenho e as teclas, que são da parte 3-2 | em parte | `tests/panel.test.ts`, `janela, critério 27`; `tests/run-feed.test.ts`, `janela, critério 27` |
| 29 | provado: `textGoesTo` é a primeira resposta, na ordem do fluxo, que leva a quem planeja ou a quem escreve a prova, sem `accept` nem `as_is` nos passos das suas linhas; falta o campo "Ou escreva do seu jeito" e o envio, que são da parte 3-2 | em parte | `tests/panel.test.ts`, `janela, critério 29`; `tests/run-feed.test.ts`, `janela, critério 29` |

## Parte 5-1, primeira metade: o programa do pedido cancela

Da [issue 250](https://github.com/mrpaiva/ovenbird/issues/250), só no motor: `src/run-order.ts` também recebe `cancel` e chama `cancelRun` com `seen`, que só encerra a execução parada no evento que a pessoa viu e sem condutor vivo. Os textos da confirmação e a janela são de outras partes.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 16 | um `seen` velho e uma execução que já terminou são recusados com as frases do motor, com saída 1 e nada gravado | passou | `tests/run-order.test.ts`, `janela, critério 16` |
| 17 | `cancel` com `option` ou `text`, de qualquer valor, é recusado com o nome do primeiro dos dois | passou | `tests/run-order.test.ts`, `janela, critério 17` |
| 39 | encerra como `ovenbird cancel`, com `kept` e `died_at`; recusa um condutor vivo e uma mudança antes da trava, sem deixar o arquivo `cancel`; vale com a saída fechada; a recusa na janela está na parte 5-2, abaixo | passou | `tests/run-order.test.ts`, `janela, critério 39`; `tests/control.test.ts`, `janela, critério 39`; `tests/reprove.test.ts`, `janela, critério 39` |

## Parte 5-1, segunda metade: os textos da confirmação

Da [issue 250](https://github.com/mrpaiva/ovenbird/issues/250), só no leitor: `src/panel.ts` e `src/board.ts` (a etiqueta do gasto) põem em `stop.cancel` os textos da confirmação de cancelar, e os de abandonar uma nova prova, com a branch da entrega que volta a valer. O desenho, o foco e o clique são da parte 5-2.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 36 | provado: título, frase, itens e botão da confirmação numa aprovação, numa pergunta, num limite, numa queda e numa falha; o gasto é o da etiqueta, com `ao menos`; sem o item do gasto quando não há etiqueta; sem o da branch quando já há uma; nada no que só o terminal resolve; o desenho, o foco e o clique estão na parte 5-2, abaixo | passou | `tests/panel.test.ts`, `janela, critério 36`; `tests/run-feed.test.ts`, `janela, critério 36` |
| 38 | provado: os textos de abandonar a nova prova, com a branch da entrega que volta a valer, também quando a nova prova criou outra branch, e na abandonada pela metade, sem o comando do terminal; o botão está na parte 5-2, abaixo | passou | `tests/panel.test.ts`, `janela, critério 38`; `tests/run-feed.test.ts`, `janela, critério 38` |

## Parte 2-4: aprovar pela janela

Da [issue 247](https://github.com/mrpaiva/ovenbird/issues/247). O painel de uma aprovação ganha a caixa "Sua vez", e o clique chega ao motor. Os testes que abrem o Electron são os de `app/tests/window.ts`; os dos critérios 15, 16 e 21 a 25 usam o condutor de verdade, com um agente de mentira.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 12 | em 960 × 600, a caixa com os dois caminhos fica no fim da coluna, e não por cima dos casos | passou | `app/tests/window.ts`, `janela, critérios 17 a 21` |
| 13 | a caixa com a pergunta, "Aprovar e começar", os erros e "Ler o ticket de novo" | passou; visto no Electron em 1440 × 900, no claro, e em 960 × 600, no escuro, igual às telas aprovadas | `app/tests/stop-box.test.ts`, `janela, critério 13` |
| 14 | o bloco "Caminho", com o sugerido marcado; trancado, o curto aparece desligado, com o motivo | passou | `app/tests/stop-box.test.ts`, `janela, critério 14` |
| 15 | o clique grava a aprovação do caminho marcado, e o passo seguinte aparece em menos de 1 s | passou | `app/tests/window.ts`, `janela, critérios 15, 16 e 21 a 25` |
| 16 | a execução que mudou entre a tela e o clique: nada é gravado, e a recusa do motor aparece | passou | `app/tests/window.ts`, `janela, critérios 15, 16 e 21 a 25` |
| 17 a 20 | um pedido que não cabe no que foi mostrado, ou que vem de outra página, é recusado; a recusa, "Enviando…", o segundo clique, os 10 s sem resposta, o programa que termina calado e a resposta que chega com o painel fechado ou em outra execução | passou | `app/tests/window.ts`, `janela, critérios 17 a 21`; `app/tests/desk.test.ts` |
| 21 | o que mudou por fora trava a caixa antiga, e "Ver o que mudou" mostra a nova | passou | `app/tests/window.ts`, `app/tests/desk.test.ts` e `app/tests/stop-box.test.ts`, `janela, critério 21` |
| 22 e 24 | fechar, Ctrl+C e `kill -9` na janela não param a execução, e nada que o Electron tinha aberto chega ao condutor | passou | `app/tests/window.ts`; `tests/run-order.test.ts`, `janela, critério 24` |
| 23 | o pedido termina sozinho se a janela morre no meio, e não deixa trava | passou | `app/tests/window.ts`, `janela, critérios 15, 16 e 21 a 25` |
| 25 | "Ler o ticket de novo" traz a versão nova, ou os erros dela | passou | `app/tests/window.ts`, `janela, critérios 15, 16 e 21 a 25` |

## Parte 3-2: responder pela janela

Da [issue 248](https://github.com/mrpaiva/ovenbird/issues/248). O painel de uma pergunta ganha a caixa com as respostas do motor e o campo do texto livre. Os testes que abrem o Electron usam o condutor de verdade, com um agente de mentira.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 21 | o texto escrito para uma pergunta não passa para o campo da seguinte: fica acima dele, em "Você tinha escrito:", também numa aprovação; toda caixa nova começa desligada por meio segundo, e um clique duplo em "Ver o que mudou" não responde | passou | `app/tests/desk.test.ts` e `app/tests/stop-box.test.ts`, `janela, critério 21`; `app/tests/window.ts`, `janela, critérios 17 a 21` |
| 26 | embaixo do título, os casos que passaram; depois, o resumo do último passo, o motivo e "Já tentei:" | passou; visto no Electron em 1440 × 900, no escuro, igual à tela aprovada, menos o que a spec lista | `app/tests/stop-box.test.ts` e `app/tests/window.ts`, `janela, critério 26` |
| 27 | uma linha por resposta do motor, na ordem dele, com o título, o apoio e a tecla | passou | `app/tests/stop-box.test.ts`, `janela, critério 27` |
| 28 | o clique grava a resposta com o texto do campo, e o passo seguinte aparece em cerca de 0,5 s; as teclas de 1 a 9 só levam o foco, e no campo são texto | passou | `app/tests/window.ts`, `janela, critérios 26 a 30` |
| 29 | "Enviar" e Ctrl+Enter gravam o texto com a resposta que o motor indica; Enter quebra a linha; sem texto, "Enviar" fica desligado; sem resposta para o texto, não há campo | passou | `app/tests/window.ts` e `app/tests/stop-box.test.ts`, `janela, critério 29` |
| 30 | a recusa do motor aparece na caixa, e o texto fica, também com o painel fechado | passou | `app/tests/window.ts`, `app/tests/stop-box.test.ts` e `app/tests/desk.test.ts`, `janela, critério 30` |

## Parte 4-2: retomar pela janela

Da [issue 249](https://github.com/mrpaiva/ovenbird/issues/249). O painel de uma parada ganha o desenho e o botão de retomar, e o que só o terminal resolve ganha os comandos. Os testes que abrem o Electron usam o condutor de verdade, com um agente de mentira.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 31 | a frase, o tempo e o gasto contra o que foi liberado, com as barras, e o botão que diz o que libera; "ao menos" com gasto perdido; sem limite, sem o "de" e sem barra | passou; visto no Electron em 1440 × 900, no escuro, igual à tela aprovada, menos o que a spec lista | `app/tests/stop-box.test.ts` e `app/tests/window.ts`, `janela, critério 31` |
| 32 | a pergunta do quadro, a hora da volta, "Retomar" e a linha dele | passou | `app/tests/stop-box.test.ts`, `janela, critério 32` |
| 33 | o aviso com a hora da queda, ou com a frase da falha, e o porquê embaixo; a caixa com "Retomar deste passo" | passou | `app/tests/stop-box.test.ts` e `app/tests/window.ts`, `janela, critério 33` |
| 34 | um clique retoma uma vez, também com dois cliques seguidos: no limite de tempo, só ele soma; numa queda, nenhum; o passo volta a andar na tela em cerca de 0,2 s | passou | `app/tests/window.ts` e `app/tests/order.test.ts`, `janela, critério 34` |
| 35 | a pergunta, o motivo, `ovenbird status` e, quando há, o comando que cancela ou termina, sem botão de pedido, menos o que abandona a nova prova, da parte 5-2; um pedido de retomar feito por fora é recusado | passou | `app/tests/stop-box.test.ts` e `app/tests/window.ts`, `janela, critério 35` |

## Parte 5-2: cancelar pela janela

Da [issue 250](https://github.com/mrpaiva/ovenbird/issues/250). Toda caixa que a pessoa pode cancelar ganha o botão, que abre a confirmação. Os testes que abrem o Electron usam o condutor de verdade, com um agente de mentira.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 36 | o botão aparece na aprovação, na pergunta, no limite, na queda e na falha, e abre a confirmação com os textos do motor, o foco em "Voltar" e nada pedido | passou; visto no Electron em 1440 × 900, no claro e no escuro, igual à tela aprovada, menos o que a spec lista | `app/tests/stop-box.test.ts` e `app/tests/window.ts`, `janela, critério 36` |
| 37 | "Voltar", Esc e um clique fora fecham só a confirmação; o segundo clique de um clique duplo que a fecha não cai no que está embaixo; confirmado, a execução termina cancelada, o painel fecha e o cartão sai do quadro | passou | `app/tests/window.ts` e `app/tests/desk.test.ts`, `janela, critério 37` |
| 38 | numa nova prova, os textos e o botão são os de abandonar, também na que parou pela metade | passou | `app/tests/stop-box.test.ts` e `app/tests/window.ts`, `janela, critério 38` |
| 39 | se a execução mudou, a recusa do motor aparece na caixa, e nada é cancelado; se muda com a confirmação aberta, ela fecha | passou | `app/tests/window.ts`, `janela, critério 39` |
| 40 | violeta nos botões de ação, vermelho só no que cancela e nos avisos de erro, magenta só em "Sua vez" | passou | `app/tests/stop-box.test.ts` e `app/tests/board-page.test.ts`, `janela, critério 40` |

## O que falta

- O desenho da aprovação, o da pergunta, o da parada e o da confirmação foram vistos numa tela virtual, e ainda não na tela da pessoa.
