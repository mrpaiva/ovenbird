# Os critérios da fatia Agir na janela

O que já está provado da [spec da fatia](../.specs/features/agir-na-janela/plan.md). Os testes têm `janela, critério N` no nome, e o N é o da spec.

## Parte 1-1: ler uma execução

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). O leitor do painel, `src/run-feed.ts`, já escreve o cabeçalho de uma execução e os passos dela numa linha JSON, com o que `src/panel.ts` decide; a leitura que ele usa é a que o quadro divide, em `src/seen.ts`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 5 | provado: o título, o resumo do ticket, a tentativa, o tempo e o gasto saem no cabeçalho; os passos saem com o estado e o tempo de cada um, a pergunta atual e a última volta com o motivo; o desenho está na parte 1-4, abaixo, e a janela o mostra só na parte 1-5 | em parte | `tests/panel.test.ts`, `tests/run-feed.test.ts` e `tests/seen.test.ts`, `janela, critério 5` |
| 9 | provado: as duas mensagens, a de que a execução não existe e a de que não consigo ler, com o erro do motor; a página já as desenha (parte 1-4); falta a janela mostrá-las, na parte 1-5 | em parte | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 9` |
| 11 | provado: o leitor não grava nada e não alcança `src/control.ts`, `src/launch.ts` nem `src/cli.ts`; falta conferir com o painel aberto na janela | em parte | `tests/run-feed.test.ts`, `janela, critério 11` |

## Parte 1-2, primeira metade: o ticket

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). O leitor já escreve o que o ticket diz: os casos, o que fica de fora, os limites que valem, de onde ele veio, o texto inteiro e os avisos.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 6 | provado: os casos saem na ordem do ticket, com o identificador, a ação e o que tem que dar; o "Hoje" e as tentativas estão na segunda metade desta parte; o desenho está na parte 1-4, abaixo, e a janela o mostra só na parte 1-5 | em parte | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 6` |
| 7 | provado: saem o que fica de fora, os limites já liberados, o arquivo de origem, o texto inteiro e os dois avisos; o desenho está na parte 1-4, abaixo, e a janela o mostra só na parte 1-5 | em parte | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 7` |

## Parte 1-2, segunda metade: as provas

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `proofTable`, em `src/panel.ts`, dá a tabela das provas: a coluna `Hoje`, com o que a prova mostrou no código de partida, e até 3 tentativas provadas, com o número de cada uma. Cada caso sai com ✓, ✕ ou –, e com o que se viu. Um texto com mais de 2.000 letras sai cortado. Uma prova refeita na mesma versão do ticket continua com o que se viu na época, com o `expected` da prova atual. Um resultado com outra forma tira só a coluna dele. O desenho da tabela é da parte 1-4.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 6 | provado: `Hoje` e até 3 tentativas, com o sinal e o que se viu em cada caso, os textos cortados, a prova refeita e o resultado de outra forma; o desenho está na parte 1-4, abaixo, e a janela o mostra só na parte 1-5 | em parte | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 6` |

## Parte 1-3: acompanhar uma execução

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `src/run-feed.ts <execução> --follow` acompanha uma execução com o laço de `src/follow.ts`, o mesmo do quadro.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 8 | provado: com `--follow`, a linha sai logo e outra em até 2 s depois de cada mudança da execução; a mudança de outra execução, que não aparece no painel, não escreve nada; o sinal de vida sai a cada 5 s, e o leitor sai com 0 quando a entrada fecha. Um programa de fora acompanha as execuções com `followRuns`, e importar o arquivo não escreve nada. O aviso de painel velho e a rolagem são das partes 1-4 e 1-5 | em parte | `tests/follow.test.ts`, `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 8` |
| 9 | provado: com o leitor aberto, a execução que some ou não pode ser lida dá a mensagem uma vez, e a linha volta quando ela volta; falta a janela mostrá-la, na parte 1-5 | em parte | `tests/panel.test.ts` e `tests/run-feed.test.ts`, `janela, critério 9` |

## Parte 1-4, primeiro ticket: o resumo e os passos

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `RunView`, de `app/src/page/run-page.tsx`, desenha a mensagem `run` ou `problem` do painel: o projeto, o título, o resumo, as etiquetas, os passos e a última volta. Nada o abre ainda: ele só aparece na janela na parte 1-5.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 5 | o painel sai na ordem do ticket, cada passo com os atributos, a seta da última volta e a linha do terminal; o que não veio não deixa elemento; as medidas e as cores estão no CSS; falta a janela mostrá-lo | em parte | `app/tests/run-page.test.ts`, `janela, critério 5` |
| 9 | sem execução, a página mostra só `Lendo a execução…`; uma mensagem de problema sai só como texto, num `p`, com o motivo num segundo `p` quando há | em parte | `app/tests/run-page.test.ts`, `janela, critério 9` |
| 10 | todo texto da mensagem sai como texto, limpo, sem botão, link nem campo; o título, o resumo e o motivo estão inteiros no `title` | em parte | `app/tests/run-page.test.ts`, `janela, critério 10` |

## Parte 1-4, segundo ticket: a conferência da linha

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `understandRun`, de `app/src/reader.ts`, confere a linha do leitor do painel antes do desenho: a execução, o `problem` ou o sinal de vida. Uma linha com outra forma é recusada, e nada a chama ainda: quem a liga é a parte 1-5.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 5 | a linha confere o cabeçalho e cada passo (tipo, estado, tempo, volta e posição), e recusa a linha inteira quando um campo tem outra forma; falta a janela usá-la | em parte | `app/tests/reader.test.ts`, `janela, critério 5` |
| 6 | a linha confere os casos e a forma de `proof`; falta a janela usá-la | em parte | `app/tests/reader.test.ts`, `janela, critério 6` |
| 7 | a linha confere o resto do ticket, com cada campo sozinho ou todos ausentes; falta a janela usá-la | em parte | `app/tests/reader.test.ts`, `janela, critério 7` |
| 9 | a linha confere `problem` e `alive`, e recusa a que não se entende; falta a janela usá-la | em parte | `app/tests/reader.test.ts`, `janela, critério 9` |

## Parte 1-4, terceiro ticket: o ticket e as provas

Da [issue 246](https://github.com/mrpaiva/ovenbird/issues/246). `RunView`, de `app/src/page/run-page.tsx`, desenha a tabela dos casos com o que cada prova viu, e embaixo dela o que fica de fora, os limites, a origem, os avisos e o ticket inteiro. Nada o abre ainda: o desenho só aparece na janela na parte 1-5, e o clique que abre um texto cortado também é dela.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 6 | provado: a tabela tem as colunas, uma linha por item de `proof.rows`, com o sinal e o nome de cada um, e sem prova ela tem só `Caso` e `Tem que dar`; um id sem caso sai sem ação; um `expected` que falta deixa a célula vazia; sem linha não há tabela; falta a janela mostrá-la, na parte 1-5 | em parte | `app/tests/run-page.test.ts`, `janela, critério 6` |
| 7 | provado: o que fica de fora mantém as quebras, os limites e a origem saem numa linha, cada aviso é um parágrafo, e o ticket inteiro abre fechado, num `pre`, com os recuos como vieram; falta a janela mostrá-lo, na parte 1-5 | em parte | `app/tests/run-page.test.ts`, `janela, critério 7` |
| 10 | todo texto do ticket e da prova sai como texto, sem botão, link nem campo; a ação, `Tem que dar` e o texto de cada célula estão inteiros no `title`; falta ver o corte de 4 linhas no Electron, na parte 1-5 | em parte | `app/tests/run-page.test.ts`, `janela, critério 10` |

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

## O que falta

- A parte 1-4 está pronta. A parte 1-5 liga a conferência da linha e o desenho, e faz o clique que abre um texto cortado.
- Na parte 1-5, no Electron, no claro e no escuro: as larguras da tabela com e sem prova, os cortes em 4 linhas, as cores de `✓`, `✕` e `–`, os três textos lado a lado e quebrando de linha, e o ticket inteiro aberto, com recuos e rolagem.
- A revisão da parte 1-4 viu o desenho no Chromium, no claro e no escuro, com um motivo de 3 linhas, e ele é o das telas. Na parte 1-5, falta ver no Electron, no claro e no escuro: a seta da volta inteira, também com um motivo de 3 linhas, as cores, os três desenhos dos passos, os cortes com reticências e a rolagem de cada coluna.
- Na segunda metade da parte 2-3: conferir o que a página pede e os estados da caixa, critérios 17 a 21 da spec.
- O clique na caixa e o que a janela mostra com a recusa ou a falta de resposta são da parte 2-4.
- A parte 2-3 prova o ambiente com o Node. Falta ver o que chega ao programa dentro do Electron de verdade, na parte 2-4.
- Retomar e cancelar entram em outras partes: hoje o programa recusa `resume` e `cancel` em `verb`.
