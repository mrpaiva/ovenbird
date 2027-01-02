# Revisão da fatia Agir na janela

Quem revisou não construiu.

## Parte 2-2: o programa que recebe a resposta

Revisado: `2ac4bf4`, da execução `xnwn8w`, sobre `280a693`, em 2027-01-01. Os critérios valem aqui só no que toca `src/run-order.ts`; o lado do aplicativo é da parte 2-3.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 15 | passa | O texto `--seen 9` chega inteiro ao evento, e uma aprovação grava o mesmo evento que `ovenbird answer` |
| 16 | passa | Um número velho, uma resposta e uma execução que não existem são recusados com as frases do motor, e dois pedidos iguais gravam um só |
| 17 | passa | JSON cortado, outra versão, cada campo errado ou a mais, um byte que não é UTF-8 e 10.001 caracteres são recusados; 10.000 passam |
| 23 | passa | Com a saída fechada antes do pedido, a resposta é gravada, e o programa sai com 0 |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado. Oito quebras de propósito: os testes pegaram sete.

### Achados

- **Aceito.** A oitava quebra, tirar `askedAt`, não derruba teste. O número do último evento, que o pedido sempre traz, já recusa o que a hora recusaria.
- **Aceito.** Um campo a mais com o nome vazio é recusado, mas a frase sai sem nome. A janela nunca manda um.

## Parte 2-3, primeira metade: abrir o programa do pedido

Revisado: `955a699`, da execução `i43432`, sobre `bf69f89`, em 2027-01-01. Nada na janela usa `app/src/order.ts` ainda.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 18 | passa | O pedido chega inteiro numa linha, sem argumento, e a recusa volta com as linhas do motor |
| 20 | passa | Sem resposta, com erro, com uma forma que não é das duas ou sem o programa, volta o motivo, e a promessa nunca é recusada |
| 23 | passa | Com quem chamou morto por `SIGKILL` no grupo inteiro, o programa vai até o fim |
| 24 | passa | O ambiente chega sem o que o `npm` e o Electron acrescentaram; a spec passou a citar o que faltava. Dentro do Electron, só na parte 2-4 |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado. Oito quebras de propósito: os testes pegaram sete.

### Achados

- **Corrigido.** A abertura de `docs/criterios-agir-na-janela.md` ainda dizia que a página era só da parte 2-2, e uma falta aparecia duas vezes.
- **Aceito.** A oitava quebra, responder quando o programa termina sem esperar a saída fechar, não derruba teste. A diferença só aparece se a última parte da saída chega depois do fim, o que o `close` já espera.
- **Para a segunda metade.** Um campo `v` que viesse no pedido trocaria o 1 de `sendOrder`, e o motor o recusaria. O tipo não o aceita, e a conferência do que a página pede precisa montar o pedido campo a campo.

## Parte 1-1, primeiro ticket: a leitura de uma execução

Revisado: `345a697`, da execução `ln9yms`, sobre `8a984e8`, em 2027-01-01. Só move código: `look` e `workOf` saem de `src/board-feed.ts` para `src/seen.ts`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 5 | passa, no que toca a leitura | Um programa de fora lê o título, o estado, o tempo e o gasto de uma execução. O leitor do painel é do ticket seguinte |
| 11 | passa, no que toca a leitura | Importar `src/seen.ts` não escreve nada |

Linha a linha, o que saiu de um arquivo está no outro: só mudaram os imports, os dois `export` e o comentário do topo. Os três casos do ticket foram refeitos por outro script, com o mesmo resultado, e o quadro sai igual.

### Achados

- **Corrigido.** Um teste antigo do quadro, "sem execve, sem o Node ou sem o script no disco", falhou uma vez no computador. Ele contava o programa novo como aberto antes de ele ler o arquivo, e então tirava o arquivo do lugar. Com meio segundo de atraso na abertura, falha sempre; agora o teste espera o quadro do programa novo, e passa com o mesmo atraso. O leitor não tinha defeito.
- **Corrigido.** As linhas da tabela de critérios foram para uma seção da parte 1-1.

## Parte 1-3, primeiro ticket: o laço do leitor aberto

Revisado: `e648ca2`, da execução `75t276`, sobre `8214ad9`, em 2027-01-01. Só move código: o laço de `src/board-feed.ts` vira `followRuns`, em `src/follow.ts`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 8 | passa, no que toca o laço | Um programa de fora vê uma execução nova e sai com 0 quando a entrada fecha; o quadro segue com o mesmo prazo, sinal de vida e recomeço |

Linha a linha, só mudaram o nome, o que a função recebe e o comentário dela. Os dois casos do ticket foram refeitos por outro script, com o mesmo resultado. Cinco quebras de propósito, e os testes pegaram as cinco.

### Achados

- **Corrigido.** O comentário de `followRuns` ainda falava de `--follow`, que é do programa do quadro, e o do teste falava de um arquivo que não existe acima dele.

## Parte 1-1, segundo ticket: o cabeçalho do painel

Revisado: `1bfd228`, da execução `rg2f7d`, sobre `c701959`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 5 | passa, no que toca o cabeçalho | O título, o resumo, a tentativa, o tempo e o gasto saem como o ticket pede. O tempo e o gasto vêm da mesma conta do pé do cartão, e o quadro sai igual |
| 9 | passa, no que toca o leitor | As duas mensagens têm o texto da spec, e o erro do motor vem em `why`, numa linha só |
| 11 | passa, no que toca o leitor | Nada muda em `.local`, e nenhum import alcança `src/control.ts`, `src/launch.ts` ou `src/cli.ts` |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado.

Oito quebras feitas nesta revisão, com `npm run mutante`. Os testes pegaram o gasto sem ler, a versão do ticket errada, o leitor que grava e o número do último evento trocado. As outras quatro estão nos achados.

### Achados

- **Corrigido.** A tabela de critérios dava o desenho ao ticket seguinte. Ele é da parte 1-4.
- **Fica como está.** Mostrar o texto de uma cópia alterada não muda nada, porque `readCopy` nem o devolve.
- **Fica como está.** Nenhum teste cobre a pasta que some no meio da leitura nem um erro inesperado ao ler. Os dois dependem de uma corrida no disco.
- **Para o próximo ticket.** Nada no cabeçalho depende das outras execuções nem de `machine.json`. Os passos e a parada dependem, e o teste vem com eles.
- **Para a parte 1-4.** O resumo sai como foi escrito: as crases e um comentário HTML do ticket aparecem como texto.

## Parte 1-1, terceiro ticket: os passos

Revisado: `473c22b`, da execução `bmly1q`, sobre `fceeaaa`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 5 | passa, no que toca o leitor | Os passos, o estado e o tempo de cada um, a pergunta atual e a última volta saem como o ticket pede. O motivo da volta vem da mesma conta do cartão, e o quadro sai igual. O desenho é da parte 1-4 |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado.

Doze quebras feitas nesta revisão, com `npm run mutante`. Os testes pegaram nove. As outras três estão nos achados.

### Achados

- **Corrigido.** Nenhum teste caía se um evento gravado entre as duas leituras do disco entrasse nos passos. Agora um teste confere isso.
- **Corrigido.** A spec deixou de dizer que `waitOf` será exportada, e se contradizia sobre quem chama as funções. `docs/arquivos.md` não citava os passos.
- **Fica como está.** Contar a versão só pela resposta que trouxe o ticket, e não também pela aprovação, não muda nada: nenhum passo roda entre as duas. E um erro ao ler só os eventos depende de uma corrida no disco.
- **Fica como está.** A volta é a que o fluxo escreve para o resultado. Uma saída do caminho curto por risco, que o motor desvia por conta própria, não aparece como volta.
- **Para a parte 1-4.** O motivo de uma volta pode ser longo, com duas listas inteiras. O desenho precisa cortá-lo.

## Parte 1-2, primeiro ticket: o que o ticket diz

Revisado: `f5ecbf3`, da execução `myf2n2`, sobre `0ce1f55`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 6 | passa, no que toca o leitor | Os casos saem na ordem do ticket, só com o identificador, a ação e o que tem que dar. O resultado das provas é do próximo ticket, e o desenho é da parte 1-4 |
| 7 | passa, no que toca o leitor | O que fica de fora, os limites com o que já foi liberado, a origem, o texto inteiro e os dois avisos saem como o ticket pede. Com a cópia alterada, só os campos que não dependem do texto saem |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado.

Doze quebras feitas nesta revisão, com `npm run mutante`. Os testes pegaram as doze, uma delas com o teste novo abaixo.

### Achados

- **Corrigido.** Nenhum teste caía se um título de nível 1 chamado "Fora do escopo" fosse lido como a seção. Agora um teste confere isso.
- **Fica como está.** Os minutos saem com até quatro casas: um limite de 0,00001 minuto apareceria como `0 min`. Nenhum limite de verdade é tão pequeno.

## Parte 1-4, primeiro ticket: o resumo e os passos na página

Revisado: `6caecdf`, da execução `2u92oy`, sobre `0ce1f55`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 5 | passa, no que toca o desenho | O resumo, as etiquetas, os passos e a última volta foram vistos no Chromium, com a página compilada, no claro e no escuro, e comparados com a tela aprovada |
| 9 | passa, no que toca o desenho | As duas mensagens e a espera saem como texto, sem botão |
| 10 | passa, no que aparece aqui | HTML em qualquer campo da mensagem sai como texto |

Sete quebras feitas nesta revisão, com `npm run mutante`. Os testes pegaram as sete. Os testes que abrem o Electron não mudam: nada abre este desenho ainda.

### Achados

- **Corrigido.** Nenhum teste conferia a cor do projeto nem a do nome do passo. Um teste dizia três textos e conferia quatro.
- **Fica como está.** O traço horizontal da seta fica a menos de 1 px do centro do círculo, e não se vê.
- **Para a parte 1-5.** `RunView` espera a leitura com `undefined`, e não com `null`.

## Parte 1-2, segundo ticket: a tabela das provas

Revisado: `7ab8c5e`, da execução `m5uib8`, sobre `a507b9c`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 6 | passa, no que toca o leitor | `Hoje` e as 3 últimas tentativas provadas saem com o número e a marca certos, e o que se viu. Uma versão do ticket ainda não aprovada não mostra a prova da anterior. O desenho é da parte 1-4 |

Os dois casos do ticket foram refeitos por outro script, com o mesmo resultado. As linhas de 25 execuções de verdade foram entendidas pela conferência da parte 1-4.

Doze quebras feitas nesta revisão, com `npm run mutante`. Os testes pegaram onze, uma delas com o teste novo abaixo. A outra está nos achados.

### Achados

- **Corrigido.** Com a cópia do ticket alterada, as linhas são as da prova, e só a função tinha teste. Agora um teste confere isso pelo programa.
- **Fica como está.** Nenhum teste cai se `panel` deixa de perguntar se o fluxo prova: um fluxo sem prova não grava resultado nenhum, e a tabela não vem do mesmo jeito.
- **Para a parte 1-4.** Antes da primeira prova, "Tem que dar" vem do ticket como foi escrito, com as quebras de linha e sem corte. Quem o põe numa linha só é a página.

## Parte 1-4, segundo ticket: a conferência da linha

Revisado: `d646030`, da execução `2r1jps`, sobre `a507b9c`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 5, 6 e 7 | passa, no que toca a linha | Cada campo da execução, dos passos, do ticket e da prova é conferido, e um só item com outra forma recusa a linha. A linha de verdade do leitor é entendida |
| 9 | passa, no que toca a linha | `problem` e `alive` são entendidos, e uma linha estranha não volta nada |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado.

Oito quebras feitas nesta revisão, com `npm run mutante`. Os testes pegaram as oito, três delas com os valores novos abaixo.

### Achados

- **Corrigido.** Nenhum teste dava um tipo, um estado ou uma marca dentro de uma lista, como `["agent"]`, que o JavaScript lê como o nome. Agora três valores conferem isso. `app/README.md` não dizia que `src/reader.ts` também confere a linha do painel.
- **Para a parte 1-5.** As marcas da prova estão escritas à mão em `reader.ts`, porque o tipo delas ainda não existia. Com a parte 1-2 inteira na `main`, elas podem usar o tipo do motor.

## Parte 1-4, terceiro ticket: o ticket e as provas

Revisado: `46f11c3`, da execução `pip2ha`, sobre `04473fd`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 6 | passa, no que toca o desenho | A tabela com e sem prova, no Chromium, no claro e no escuro, contra `Aprovar.dc.html` e `Pergunta.dc.html`: larguras, cores, sinais e o corte em 4 linhas |
| 7 | passa, no que toca o desenho | Os três textos lado a lado, os avisos e o ticket inteiro, que começa fechado e guarda os recuos |
| 10 | passa, no que aparece aqui | HTML em qualquer texto do ticket ou da prova sai como texto |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado.

Nove quebras feitas nesta revisão, com `npm run mutante`. Os testes pegaram as nove, uma delas com o valor novo abaixo.

### Achados

- **Corrigido.** Nenhum teste caía se um "Tem que dar" que a prova não traz viesse do ticket. Agora um valor confere isso. Um comentário citava uma pasta que não fica no repositório.

## Parte 1-3, segundo ticket: o leitor do painel acompanha

Revisado: `9885a43`, da execução `5tocpy`, sobre `04473fd`, em 2027-01-01, com a `main` em `961472e` juntada.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 8 | passa, no que toca o leitor | A mudança desta execução sai em até 2 s, a de outra não escreve nada, o sinal de vida sai a cada 5 s, e fechar a entrada encerra com 0 |
| 9 | passa, no que toca o leitor | A execução que some dá a mensagem uma vez, e a linha volta quando ela volta |

Os três casos do ticket foram refeitos por outro script, com o mesmo resultado.

Nove quebras feitas nesta revisão, com `npm run mutante`. Os testes pegaram seis. Uma das outras dava o mesmo resultado nos testes, e as outras duas estão nos achados.

### Achados

- **Corrigido.** `docs/arquivos.md` não dizia que o leitor recomeça diante de um evento que não conhece.
- **Fica como está.** Nenhum teste cai sem a última conferência da pasta, nem sem o motivo de um erro no meio da leitura: as duas só contam se algo muda no disco durante a leitura, e já eram assim antes deste ticket.
- **Fica como está.** Se a pasta das execuções perde a permissão de leitura com o leitor aberto, ele termina com erro, e não com a mensagem do critério 9. O laço é o do quadro. Quem cobre isso é a janela, que mostra o erro e abre outro leitor a cada 5 s.
- **Para a parte 1-5.** Uma linha igual pode sair duas vezes quando o leitor recomeça. A janela deve aceitar.

## Parte 1-5: o painel na janela

Revisado duas vezes, por um agente que não construiu a parte, em 2027-01-01: antes das correções abaixo e, com elas, em `b19418b`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 1 a 4 | passa | No Electron de verdade, com o mouse e o teclado: abrir em 240 ms, as três formas de fechar, as vizinhas, o filtro, a rolagem e o foco. Vinte pedidos seguidos deixam um leitor aberto; fechar, recarregar e encerrar a janela deixam nenhum |
| 5 a 7 | passa | A tabela se lê em 960 × 600 com até quatro colunas de prova, e uma leitura nova mantém as rolagens e o texto aberto |
| 8 e 9 | passa | Uma mudança aparece em cerca de 530 ms, com o leitor de verdade; o aviso, o problema e o erro do leitor |
| 10 | passa | HTML e caracteres que invertem o texto saem como texto em todo lugar do painel |
| 11 | passa | Nenhum arquivo muda. Um pedido de outra página, de um subquadro, com outro tipo ou de uma execução que o quadro não mostrou é recusado, sem abrir leitor |
| 12 | passa, no que já existe | Em 960 × 600, nada vaza, e cada coluna rola |

Dez quebras na segunda revisão, uma de cada vez, com o Electron de verdade. Os testes pegaram as dez.

### Achados

- **Corrigido.** O foco do teclado se perdia ao trocar de execução e quando a leitura chegava: o cabeçalho era refeito.
- **Corrigido.** Em 960 × 600, com "Hoje" e duas tentativas ou mais, a tabela cortava as palavras no meio.
- **Corrigido.** Um clique num cartão com texto selecionado não abria o painel.
- **Corrigido.** Uma notícia atrasada, de outra execução, tirava a atual do lugar até a leitura seguinte. Apareceu num teste pedido pela revisão.
- **Fica como está.** O foco vai para a página, e não para um lugar certo, em dois casos raros: fechar o painel de um cartão que já saiu do quadro, e a execução dar problema com o foco em "Ler o ticket inteiro". Esc e Tab continuam a funcionar.
- **Fica como está.** Nenhum teste pede a abertura por um subquadro ou com um valor que não é texto. A revisão provou que os dois são recusados.

## Parte 2-1: a caixa de uma aprovação

Revisado: `eca31c7`, da execução `6vm92p`, sobre `70c6384`, em 2027-01-01, e depois a junção com a `main` (`db2c3c1`). Os critérios valem aqui só no que toca o leitor; o desenho e o clique são da parte 2-4.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 13 | passa | A pergunta conta os casos, e sem casos ou sem a cópia fala do ticket; a caixa some com o ticket aprovado, em outra pergunta, num limite e à espera de outra execução |
| 14 | passa | O curto, o completo e o trancado por risco, com os motivos do motor; sem a pasta do repositório, sai só o caminho; a sugestão guardada não é lida de novo, e um erro não fica guardado |
| 25 | passa | `Ler o ticket de novo` traz o caminho do arquivo, e vem com qualquer nome de resposta; os erros do motor, a cópia alterada e o arquivo mudado tiram as respostas de aprovar |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado. Quinze quebras de propósito: os testes pegaram catorze.

### Achados

- **Corrigido.** O comentário do texto dos dois caminhos descrevia outro campo, e o nome de um teste dizia `trança`.
- **Corrigido na junção.** A parte 1-5 mexeu na linha de baixo em `src/board.ts`: ficaram as duas mudanças.
- **Aceito.** A décima quinta quebra, uma lista de erros vazia contar como erro, não derruba teste. O motor só grava a lista quando há erro.
- **Para a parte 2-4.** Um arquivo de ticket que existe e não pode ser lido deixa a caixa oferecer a aprovação. O motor a recusa, e a janela mostra a recusa.

## Parte 4-1, primeira metade: o programa do pedido retoma

Revisado: `ed2efd6`, da execução `bt07tl`, sobre `70c6384`, em 2027-01-01, e depois junto com a parte 2-1. Os critérios valem aqui só no que toca `src/run-order.ts`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 16 | passa | Um número velho e uma execução que não dá para retomar são recusados com as frases do motor, e nada é gravado |
| 17 | passa | `option` ou `text` num pedido de retomar, também `null` ou vazio, são recusados pelo nome; `cancel` continua recusado |
| 34 | passa | O evento é o mesmo de `ovenbird resume`, dois pedidos iguais gravam um só, e a saída fechada não desfaz a retomada |

Os três casos do ticket foram refeitos por outro script, com o mesmo resultado. Oito quebras de propósito: os testes pegaram sete.

### Achados

- **Aceito.** A oitava quebra, tirar `askedAt`, não derruba teste, como na parte 2-2: o número do último evento já recusa o que a hora recusaria.
- **Aceito.** Os testes retomam pelo programa só uma execução que caiu. A que falhou e a que parou num limite passam pela mesma `resumeRun`, e os testes dela já as cobrem.

## Parte 2-3: os estados da caixa

Revisado: `5279fc2`, da execução `64hug5`, sobre `db2c3c1`, em 2027-01-01, e depois junto com a parte 2-1 e a primeira metade da 4-1. Nada na janela usa `app/src/page/box.ts` ainda.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 18 | passa | A recusa mostra as linhas como vieram; os botões só voltam se a execução não mudou |
| 19 | passa | Com um pedido a caminho, outro não entra; depois de "Gravado", só uma leitura de outro número abre a caixa |
| 20 | passa | Sem resposta, a caixa espera uma leitura que venha depois, também se outra já tinha chegado |
| 21 | passa | Travada, só "Ver o que mudou" a abre, também se a execução volta ao número de antes |

Os cinco casos do ticket foram refeitos por outro script, com o mesmo resultado. Doze quebras de propósito: os testes pegaram onze, e o teste que faltava entrou.

### Achados

- **Corrigido.** Nenhum teste via a frase de falta de resposta sumir quando a execução anda e para em outra pergunta.
- **Corrigido na junção.** A conferência de "espera a pessoa" passou a olhar o valor de `stop`, e não se o campo existe: o tipo dele chegou com a parte 2-1.
- **Corrigido.** O documento de critérios dizia `passou` onde o desenho ainda falta: agora diz `em parte`.

## Parte 2-3: a conferência do pedido

Revisado: `c0552d4`, da execução `2ddg97`, sobre `3764828`, em 2027-01-01, e depois junto com os estados da caixa e a primeira metade da 4-1. Nada na janela chama `orderFrom` ainda.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 17 | passa na forma do pedido | Os quinze pedidos errados do ticket são recusados; o que cabe sai num objeto novo. Falta ligar a conferência e recusar outra página ou quadro, na parte 2-4 |

Os três casos do ticket foram refeitos por outro script, com o mesmo resultado. Dezessete quebras de propósito: os testes pegaram dezesseis.

### Achados

- **Corrigido.** O nome de um caso, `caixa de terminar`, confundia: agora é `caixa que só o terminal resolve`.
- **Aceito.** A quebra que não derruba teste devolve `option` do pedido, e não do item: os dois já foram comparados, e são o mesmo texto.
- **Aceito.** `orderFrom` não trata um campo herdado nem um que lança erro ao ser lido: o Electron entrega à janela uma cópia simples do que a página mandou.
- **Para a parte 2-4.** Num computador ocupado, o teste da janela que abre o painel contou uma vez um leitor a mais, porque não espera o anterior terminar. Ele passou nas outras cinco vezes, com e sem esta mudança.

## Parte 3-1: a caixa de uma pergunta

Revisado: `97305a5`, da execução `t287b7`, sobre `3764828`, em 2027-01-01, e depois junto com as partes 2-3 e a primeira metade da 4-1. Só o leitor mudou: a janela ainda não desenha esta caixa.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 26 | passa no leitor | A pergunta, o resumo, o motivo, o que foi tentado e quantos casos passaram, pelo que a prova gravou |
| 27 | passa no leitor | Cada linha da tabela, na ordem dela; a resposta que cancela não vem; títulos iguais ganham o nome da resposta |
| 29 | passa no leitor | O texto livre vai à primeira resposta que leva a quem planeja ou a quem escreve a prova, e nunca a `accept` ou `as_is` nos passos deles |

Os cinco casos do ticket foram refeitos por outro script, com o mesmo resultado. Quinze quebras de propósito: os testes pegaram quatorze.

### Achados

- **Aceito.** A quebra que não derruba teste tira a conferência de que o fluxo tem prova: sem passo de prova, nenhuma tentativa guarda casos, e o resultado é o mesmo.
- **Aceito.** Com a última prova fora da forma e uma anterior certa, a contagem é a da anterior, com o número dela. É a mesma regra da tabela das provas, e nenhum teste a fixa.
- **Para a parte 3-2.** O resumo de uma revisão pode ser bem longo: o desenho precisa prever isso.
- **Para a parte 3-2.** O comentário do alto de `src/run-feed.ts` ainda cita só a aprovação, um teste do critério 26 diz no nome que o `intro` sai e confere que ele falta, e sobrou um `e` na linha de `src/panel.ts` em `docs/arquivos.md`.

## Parte 5-1, primeira metade: o programa do pedido cancela

Revisado: `d4453c3`, da execução `okro16`, sobre `1ef231d`, em 2027-01-01, e depois junto com as partes 2-3 e 3-1. A janela ainda não cancela nada.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 16 | passa | Um número velho e uma execução que já terminou são recusados, e nada é gravado |
| 17 | passa | `cancel` com `option` ou `text` é recusado com o nome do primeiro, também com `null` |
| 39 | passa no programa | Encerra como `ovenbird cancel`; com um condutor vivo, recusa sem evento e sem o arquivo `cancel` |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado, e `ovenbird cancel` não mudou. Nove quebras de propósito: os testes pegaram todas.

### Achados

- **Aceito.** Se a execução muda enquanto o programa espera a trava, e a trava continua presa, a recusa é "já tem um condutor ou passo vivo", e não "mudou agora há pouco". Nada é gravado, e a resposta e a retomada fazem o mesmo.
- **Para a parte 5-2.** Um comentário de `src/run-order.ts` diz que `cancelRun` solta o condutor, mas ele não abre nenhum.

## Parte 2-4: aprovar pela janela

Revisado por um agente que não construiu a parte, em 2027-01-01, antes das correções abaixo, e de novo só as correções, em `2a35a85`. O Electron era o de verdade; os critérios 15, 16 e 21 a 25 usaram também o condutor de verdade, com um agente de mentira.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 12 a 14 | passa, com as correções | As telas aprovadas, o sugerido marcado, o curto trancado e a janela mínima |
| 15 e 16 | passa | O passo seguinte em 664 a 737 ms. Com a versão trocada entre a tela e o clique, o motor recusa, e nada é gravado. Falta ver `approved_short` gravado pela janela: o programa do pedido o grava, no teste dele |
| 17 a 19 | passa | Dez pedidos que não cabem, outra página, dois cliques, 10 s de espera e pedidos em dois painéis |
| 20 e 21 | passa, com as correções | A falta de resposta e a execução que mudou por fora |
| 22 a 24 | passa | Fechar, Ctrl+C e `kill -9`, com o mesmo condutor até a entrega; a janela morta no meio de um pedido grava uma aprovação só |
| 25 | passa | Sem mudança no arquivo, a recusa; com mudança, a versão 2 |

Treze quebras de propósito: os testes pegaram dez. Uma não muda nada, uma ganhou teste, e a outra é uma segunda barreira: um subquadro não alcança o pedido.

### Achados

- **Corrigido, no motor.** O Electron deixa canais internos abertos para os programas que abre, e eles chegavam ao condutor e ao agente, dentro da caixa. Os processos da janela morta não terminavam enquanto a execução durasse. O programa do pedido agora os fecha antes de tudo.
- **Corrigido.** Em 960 × 600, com os dois caminhos, a caixa presa embaixo cobria os casos que a pessoa aprova. Uma lista longa de erros ou de recusas fazia o mesmo.
- **Corrigido.** Um erro do ticket que ia e voltava deixava marcado o caminho que não era o sugerido.
- **Corrigido.** Com a leitura em erro, "Não sei se o pedido foi gravado" sumia.
- **Corrigido.** "Fechar o aviso", pelo teclado, perdia o foco.
- **Fica como está.** Numa janela baixa, com os dois caminhos, a caixa fica no fim da coluna, e "A execução mudou." pode aparecer fora da vista de quem lê o alto. Os botões travam do mesmo jeito.
- **Fica como está.** O leitor também recebe os canais do Electron, mas termina com a janela.
- **Fica como está.** O aviso no alto diz "Confira abaixo como a execução ficou." também com o painel fechado. O texto é o da spec, e o título do ticket vem junto.

## Parte 4-1, segunda metade: a caixa de uma parada por limite

Revisado: `62eb2b7`, da execução `xbjgmo`, sobre `2cf2036`, em 2027-01-01, e depois junto com a primeira metade da 5-1. Só o leitor mudou: a janela ainda não desenha esta caixa.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 31 | passa no leitor | Tempo e gasto trazem a frase, o que já foi usado contra o que já foi liberado, e o que retomar soma, pelo `runtime.json` da execução |
| 32 | passa no leitor | O plano, a cota gratuita e o crédito pago trazem a pergunta do quadro, a hora da volta, quando há, e "Retomar", sem número |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado. Dezessete quebras de propósito: os testes pegaram onze.

### Achados

- **Para a parte 4-2.** Nenhum teste vê o programa do papel mudar com o caminho: no curto, com o opencode só nele, a frase da mesma conversa não vale.
- **Aceito.** Das outras cinco quebras, quatro não mudam o que a pessoa vê: um limite gravado só existe com a execução parada, a conversa só existe num passo que começou, a resposta guardada é só de quem planeja, e a falta de limites vira "Retomar", sem número, dos dois jeitos. A quinta contaria um gasto gravado depois da leitura do estado, e a linha seguinte do leitor o acertaria.
- **Para a 4-1, no ticket das quedas.** Uma nova prova abandonada pela metade e parada num limite ainda recebe "Retomar", que o motor recusaria.
- **Para a parte 4-2.** O gasto pode passar um pouco do limite, como 20,08 de 20: o desenho precisa prever isso.

## Parte 4-1, última parte: a queda, a falha e o que só o terminal resolve

Revisado: `3505eb8`, da execução `mo25yu`, sobre `4a7215b`, em 2027-01-01. Só o leitor mudou: a janela ainda não desenha estas caixas.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 33 | passa no leitor | Uma queda e uma falha de agente, no disco: a hora com o dia, o lugar, o motivo do motor e o botão com a linha dele |
| 35 | passa no leitor | Um motivo que o quadro não conhece fica sem botão nem comando. A nova prova abandonada pela metade vale antes de um limite, de uma queda e de uma aprovação |

Os três casos do ticket foram refeitos por outro script, com o mesmo resultado. Doze quebras de propósito: os testes pegaram dez.

### Achados

- **Aceito.** Das outras duas quebras, uma não muda nada: um passo que já é um fim não está no fluxo, e sai sem título do mesmo jeito. A outra só aparece se a conta da caixa de um limite der erro: em vez de nenhuma caixa, viria a do terminal.
- **Corrigido, no documento.** A tabela dizia que `Para cancelar` vale também numa parada desconhecida. O código e a spec só o mostram com o condutor vivo.
- **Não visto.** Nenhuma execução de verdade estava caída ou com falha nesta hora: as caixas foram conferidas em execuções montadas.

## Parte 3-2: responder pela janela

Revisado por um agente que não construiu a parte, em 2027-01-01, antes das correções abaixo, com o Electron e o condutor de verdade e um agente de mentira.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 18 a 20 | passa | A recusa na caixa, com o texto no lugar; a falta de resposta, só em teste de unidade e por leitura |
| 21 | passa, com as correções | A caixa travada e o texto de antes |
| 26 e 27 | passa | O resumo, o motivo, "Já tentei:", a ordem das respostas e as teclas até a nona. Texto de agente com HTML sai como texto |
| 28 a 30 | passa | O clique leva o texto; a tecla só leva o foco; Enter quebra a linha; Ctrl+Enter envia; "Mudar o ticket" com texto é recusado |

Treze quebras de propósito: os testes pegaram dez. As outras três ganharam teste: "Enviar" com a primeira resposta em vez da do texto, a caixa presa numa janela baixa e um texto só de espaços.

### Achados

- **Corrigido, grave.** O segundo clique de um clique duplo em "Ver o que mudou" caía num botão da caixa nova. Ele respondeu a uma pergunta que ninguém leu e, numa janela baixa, aprovou a versão nova de um ticket. A aprovação da parte 2-4 tinha o mesmo defeito. Toda caixa nova agora começa desligada por meio segundo.
- **Corrigido, no teste.** O teste com o motor de verdade falhava quando o agente de mentira respondia rápido demais.
- **Corrigido.** O texto escrito para uma pergunta sumia se ela virasse aprovação.
- **Corrigido.** Depois de uma recusa, o foco ia para o painel, e digitar "1" e um espaço respondia. Ele volta ao campo, se há texto nele.
- **Corrigido.** Colar mais de 10.000 caracteres cortava o texto sem aviso.
- **Corrigido.** Uma pergunta sem nenhuma resposta ficava sem botão e sem a linha do terminal.
- **Fica como está.** Ao fechar e reabrir o painel durante um "Enviar", "Enviando…" aparece na resposta que ele usou, e não no botão.

## Parte 5-1, segunda metade: os textos da confirmação

Revisado: `43aedc5`, da execução `i6cu8b`, sobre `90aaa7e`, em 2027-01-01. Só o leitor mudou: a janela ainda não mostra a confirmação.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 35 | passa no leitor | A nova prova abandonada pela metade perde o comando do terminal e ganha os textos de abandonar |
| 36 | passa no leitor | O título, a frase, os itens e o botão; sem gasto gravado, sem o item dele; sem "Nenhuma branch é criada." quando já há uma |
| 38 | passa no leitor | A branch é a da última entrega, também numa entrega reaberta duas vezes |

Os três casos do ticket foram refeitos por outro script, com o mesmo resultado. Onze quebras de propósito: os testes pegaram nove.

### Achados

- **Corrigido, no comentário.** `abandonedBox` ainda dizia que o comando do terminal termina a nova prova. Agora é o `cancel` dela.
- **Aceito.** As outras duas quebras tiram a proteção contra um erro ao montar os textos, e uma nova prova sem entrega anterior, que o motor não grava.
- **Até a parte 5-2.** A caixa da nova prova abandonada pela metade mostra só `ovenbird status`, que diz como seguir: o botão que a termina vem com a confirmação.
- **Não visto.** Nenhuma execução de verdade era uma nova prova nesta hora: esses textos foram conferidos em execuções montadas.

## Parte 4-2: retomar pela janela

Revisado por um agente que não construiu a parte, em 2027-01-01, antes das correções abaixo, com o Electron e o condutor de verdade e um agente de mentira.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 16 a 19 | passa | Um número velho, uma resposta ou um texto no pedido de retomar são recusados sem abrir programa. Um clique duplo grava um só `resumed` |
| 21 | passa | Retomada por outro terminal, a caixa trava, e só um clique traz a nova; o texto de antes continua à vista |
| 31 a 33 | passa | A frase, as barras, o botão e o aviso, no claro e no escuro. O critério 32 foi visto só no desenho e nas mensagens do motor |
| 34 | passa | No limite de tempo, só o tempo somou; numa queda de verdade, com `kill -9`, nenhum |
| 35 | passa no que cabe a esta parte | Sem botão, e um pedido feito por fora é recusado. O botão da nova prova é da parte 5 |

As 330 mensagens que os testes do leitor montam foram aceitas pela janela. Treze quebras de propósito: os testes pegaram onze. As outras duas ganharam teste: a caixa de retomar que nascia ligada, e o sim de retomar que apagava o texto de antes.

### Achados

- **Corrigido.** Numa janela baixa, a caixa com um texto de antes, de várias linhas, cobria quase todo o painel. Ela fica no fim da coluna, como as outras caixas altas.
- **Corrigido.** Um motivo comprido encostava na linha de baixo.
- **Aceito.** Uma parada por tempo ou gasto sem nenhum gasto gravado sairia com o aviso vermelho. O motor só para por limite depois de gravar um gasto, e nem uma queda na primeira chamada o provocou.
- **Aceito.** Na queda, o aviso diz a hora e, embaixo, o lugar, e as duas frases começam iguais. São os textos da spec.

## Parte 5-2: cancelar pela janela

Revisado por um agente que não construiu a parte, em 2027-01-01, antes das correções abaixo, com o Electron e o condutor de verdade e um agente de mentira.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 36 | passa | O botão em cada parada que se pode cancelar, e a confirmação com os textos do motor |
| 37 | passa, com as correções | Cancelar na aprovação, na pergunta, no limite de tempo e depois de uma queda, com o motor de verdade |
| 38 | passa | Uma nova prova abandonada depois de uma queda e pela metade: a entrega volta a valer |
| 39 | passa | A recusa quando outro terminal já tinha retomado a execução |
| 40 | passa | As cores e as fotos |

Quatorze quebras de propósito: os testes pegaram treze. A outra, a caixa do terminal nascer ligada, não muda nada: ela não tem botão.

### Achados

- **Corrigido, grave.** Num fluxo com uma resposta chamada `cancel` que leva a outro passo, clicar nela cancelava a execução sem confirmação. O cancelar deixou de ser marcado por um texto.
- **Corrigido, grave.** O segundo clique de um clique duplo que fecha a confirmação caía no que estava embaixo: aprovava, retomava ou fechava o painel. A confirmação some na hora, mas segura os cliques por meio segundo.
- **Corrigido.** Apertar dentro da confirmação e soltar fora a fechava.
- **Corrigido.** Esc segurado fechava a confirmação e o painel.
- **Corrigido.** O foco se perdia na página depois do pedido, ou se a leitura falhasse com a confirmação aberta.
- **Corrigido.** Um título muito longo deixava os botões fora de uma janela baixa: agora a confirmação rola.
- **Corrigido, em parte.** A barra da janela escurecia. Ela fica clara, como na tela aprovada, mas com a confirmação aberta um clique nela só fecha a confirmação.
- **Fica como está.** Depois de cancelar, o foco se perde na página quando o cartão some ou muda de coluna, como já acontece com todo cartão.

A segunda revisão conferiu as correções com o mouse e o teclado do Chromium e não achou defeito grave. Quatro das quatorze quebras novas passavam pelos testes e mudavam algo. Três ganharam teste: soltar o botão fora, o vermelho ligado enquanto a confirmação some e os botões fora de uma janela baixa. Ficam como estão, sem pedir nada ao motor:

- o foco quando a leitura falha com a confirmação aberta, corrigido e conferido à mão, sem teste;
- o segundo clique no vermelho, 400 ms depois do primeiro, cai no quadro, porque o painel já fechou;
- apertar fora e soltar dentro fecha a confirmação;
- três Esc seguidos fecham a confirmação e o painel.
