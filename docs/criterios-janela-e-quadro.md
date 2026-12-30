# Os critérios da fatia Janela e quadro

Estão aqui os critérios da issue #93, conforme a [spec](../.specs/features/janela-e-quadro/plan.md). A primeira parte trouxe 14, 15, 16, 20, 21 e o tamanho inicial do 12; a segunda, 11, 13 e o resto do 12, menos a coluna que rola sozinha, que está em `A página do quadro`, abaixo, da issue #95.

Resultado de 2026-12-30, com Node 24.18.0 e Electron 45.8.2, num Ubuntu 26.04 de mesa. Rodaram `npm run check` e `npm run check:window` em `app/`, e, na raiz, `npm run typecheck`, os testes ligados e os três arquivos fixos do `AGENTS.md`. A suíte inteira roda no CI: a `main` tinha 1.632 testes na rodada 52755555248, e devem ser 1.635.

"Janela" quer dizer o Electron de verdade numa tela virtual, em `app/tests/window.ts`. Os testes da barra usam também um gerenciador de janelas, o `openbox`, e o `xdotool`, que mexe o mouse.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 11 | Minimizar, Maximizar, Restaurar e Fechar funcionam, e arrastar a barra move a janela | passou, com cliques de verdade; comparados com as telas aprovadas, os botões têm a mesma forma, cor e lugar | `critério 11`, na janela |
| 12 | não fica menor que 960 × 600; o quadro para em 1160 px e rola, com a barra e o menu parados | passou | `critério 12`, na janela |
| 13 | a segunda abertura escreve "O Ovenbird já está aberto.", sai com 0 e traz a janela de volta | passou, com a janela minimizada antes | `critério 13`, na janela e em `app/tests/start.test.ts` |
| 16 | a página só ganha as três ordens dos botões, e outra página não manda na janela | passou | janela, e `critério 11` em `app/tests/package.test.ts` |
| 12 | abre com 1440 × 900, ou o tamanho da tela se ela for menor | passou; no X11, uma janela do tamanho exato da tela perde 1 pixel em cada lado, por conta do Chromium | `critério 12`, em `app/tests/package.test.ts` e na janela |
| 14 | um Node mais velho que o 24 é recusado, com a versão dele | passou com a versão trocada no teste; a tarefa `janela` do CI repete com um Node 22 de verdade | `critério 14`, em `app/tests/start.test.ts` |
| 15 | sem isolamento, não abre, e diz onde está o conserto | passou com o Electron de verdade, sem perfil e sem a permissão: ele se recusou a abrir, e a mensagem saiu. Que o perfil resolve, está provado nos dois: no Ubuntu 24.04, pela tarefa `janela`, na [rodada 52759798076](https://github.com/mrpaiva/ovenbird/actions/runs/52759798076); no 26.04, em 2026-12-30, o dono do projeto rodou o script, e a janela abriu num terminal comum, já com o ícone | `critério 15`, em `app/tests/` |
| 15 | outro erro aparece com a última linha; nada desliga o isolamento | passou | `start.test.ts` e `files.test.ts`, em `app/tests/` |
| 15 | o script do administrador instala, repete, recusa um arquivo com outra soma e desfaz | passou com `/opt` e `/etc/apparmor.d` de mentira; a tarefa `janela` do CI roda o script de verdade | `app/tests/install.test.ts` |
| 16 | a página não tem Node, está isolada, e recusa navegação, janela, permissão, download e todo pedido de fora | passou | janela, e `app/tests/package.test.ts` |
| 16 | com a janela aberta, nenhum processo escuta numa porta nem está ligado à rede | passou, depois do conserto abaixo | janela |
| 20 | fontes e logo vêm no pacote, e `LICENCAS.md` cita cada licença | passou; os ícones do Lucide entram com o quadro, porque os botões da barra são desenhos das telas | `critério 20`, em `app/tests/files.test.ts` e na janela |
| 21 | o motor continua sem dependência em execução e sem build, e não se mistura com `app/` | passou | `tests/app-boundary.test.ts` |

Também passou a door 4: na pasta de configuração, o Electron só grava em `ovenbird-app`.

## O defeito que os testes acharam

Ao abrir, a janela se ligava ao Google e baixava um dicionário do corretor ortográfico, mesmo com o corretor desligado nela. O download parte da sessão do Electron, e a recusa de pedidos do aplicativo não o vê. O corretor agora é desligado na sessão, e dois testes falham se algo voltar a usar a rede: um lê o registro de rede do Chromium, e o outro, as conexões dos processos.

Para saber se os testes protegem o resto, oito mudanças foram feitas em cópias de `app/src/main.ts`, uma por vez: religar o corretor, tirar a recusa de pedidos, de permissões, de download e de navegação, deixar abrir janela, dar o Node à página e tirar a pasta de dados própria. Todas derrubaram algum teste. Na segunda parte foram mais oito, também todas pegas: aceitar ordem de outra página, tirar o tamanho mínimo, a trava da segunda abertura, a volta da janela, o arrasto, a largura mínima do quadro e o aviso de maximizada, e trocar Minimizar por Fechar.

## O que não deu para testar

- **A janela na tela de uma pessoa,** em Wayland: as cores e as letras; minimizar, maximizar, arrastar e mudar o tamanho pelas bordas (11, 12); e a janela vir para a frente na segunda abertura (13), que o sistema pode trocar por um aviso. Os testes usam uma tela virtual, em X11.

## Leitor do quadro

A primeira parte da issue #94: o critério 3, o que o 18 pede do leitor e, do 7, a execução que não pode ser lida. A segunda parte traz os critérios 5 e 6, no que toca o leitor. A terceira parte traz o critério 4 e o resto do 7, menos a linha em que o leitor recomeça, que é da issue #99.

Resultado da primeira parte, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram o typecheck, `tests/board.test.ts` (36 testes), `tests/board-feed.test.ts` (18) e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. A suíte inteira roda no CI. Os oito casos do ticket também passaram na prova do Ovenbird, na execução `fdktdh`.

O leitor rodou com as execuções de verdade de um computador: 33 cartões, e a coluna das três não entregues bate com o `ovenbird status`.

Resultado da segunda parte, de 2026-12-30: na entrega, rodaram no computador o typecheck, `tests/board.test.ts` (50 testes), `tests/board-feed.test.ts` (23) e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. Depois da revisão entrou mais um teste em `tests/board.test.ts`, e os dois arquivos do quadro passaram de novo. Os cinco casos do ticket passaram na prova do Ovenbird, na execução `t0gamf`. Com as execuções de verdade do mesmo computador: 35 cartões, nenhuma entrega antiga e 1 cancelada, que somam as 36 pastas.

Resultado da terceira parte, de 2026-12-30: na entrega, rodaram no computador o typecheck, `tests/board.test.ts` (59 testes), `tests/board-feed.test.ts` (29), `tests/app-boundary.test.ts` e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. Os três casos do ticket passaram na prova do Ovenbird, na execução `ncnka5`. Com as execuções de verdade do mesmo computador, os cartões e a cancelada somam as 38 pastas, e nenhuma delas estava presa: os critérios novos só foram vistos nos testes.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 3 | o quadro é uma linha JSON, cada execução cai na coluna do passo atual, e o leitor só lê | passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 3:" no nome: por exemplo "quadro, critério 3: sem execução, o leitor escreve uma linha JSON com as listas vazias, e sai com 0" e "quadro, critério 3: a coluna de testes do projeto diz o mesmo que needsBaseline, em execuções vivas no plan não começado" |
| 4 | parada, fila presa por `machine.json` inválido e dependência que só a pessoa resolve ficam em `you`; a espera de uma execução que anda segue em `queue` | passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 4:" no nome: por exemplo "quadro, critério 4: uma fila de vaga com machine.json inválido vai a you, e sem o problema segue em queue" e "quadro, critério 4: esperar duas, uma viva e outra cancelada, vai a you" |
| 5 | a entrega fica em `delivered` por 7 dias, ou enquanto não foi avaliada ou tem recusa ou defeito sem caso; o cartão traz o texto da avaliação; cada coluna tem a sua ordem | passou, no que toca o leitor | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 5:" no nome: por exemplo "quadro, critério 5: uma entrega aceita aparece em 7 dias exatos, e sai 1 ms depois, contada em old" e "quadro, critério 5: as oito execuções do caso ordem saem na ordem da tela" |
| 6 | o que ficou fora do quadro é contado em cada projeto, `old` e `cancelled`, também quando é 0; cartões mais contas são as pastas de execução | passou, no que toca o leitor | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 6:" no nome: por exemplo "quadro, critério 6: cada projeto conta as suas entregas antigas e canceladas; um sem nada fora sai com 0 e 0" |
| 7 | a execução que não pode ser lida fica em `you` e não esconde as outras; com condutor vivo, `counted` falso e no fim da coluna; sem título, o identificador; sem projeto, `projeto desconhecido`; estado desconhecido vai a `you`; falta a linha em que o leitor recomeça, na #99 | passou, menos a linha da #99 | `board.test.ts` e `board-feed.test.ts`: por exemplo "quadro, critério 7: um events.jsonl ilegível fica em you, com o título e o projeto dela, e as outras aparecem" e, da terceira parte, "quadro, critério 7: uma ilegível viva fica em you com counted igual a false, uma sem condutor fica sem a chave, e as duas vão ao fim" |
| 18 | o leitor não cria, não muda e não apaga nada em `.local` nem `.config` | passou | `board-feed.test.ts`: "quadro, critério 18: com execuções vivas, sem condutor e um arquivo em .config, nada em .local nem .config muda" e "quadro, critério 18: num mundo sem as pastas do Ovenbird, o leitor não as cria" |

O critério 18 só entra aqui na parte do leitor.

### O que falta no leitor

- O desenho na tela do texto da avaliação e do pé de "Entregue" (o "Fora do quadro: N entregas antigas e N canceladas") é de outra issue.
- Issue #99: o que falta dela está em `O leitor que acompanha`, abaixo. Também a linha do critério 7: diante de um evento desconhecido, o leitor recomeça uma vez, com o motor que está no disco.

## A página do quadro

A primeira de duas partes da issue #95: só a página, com o quadro recebido pronto. A janela ainda não liga o leitor a ela, então mostra "Lendo as execuções…". A segunda parte liga o leitor à janela.

Resultado de 2026-12-30. A entrega é da execução `irazkc`, e os cinco casos do ticket passaram na prova dela. No computador, com Node 24.18.0, rodaram `npm run check` em `app/` (55 testes), `npm run check:window` (24), o typecheck e, na raiz, 50 testes, com os três arquivos fixos do `AGENTS.md`: nenhum pulado. Depois da revisão, `app/tests/board-page.test.ts` ganhou mais um teste e ficou com 28.

A página também foi desenhada no Chromium com um quadro de exemplo, no claro e no escuro, a 1440 × 900 e a 960 × 600. As colunas, as cores e o ninho batem com as telas aprovadas no que esta parte cobre, e uma coluna com 30 cartões rola sozinha, com o nome e a contagem à vista.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 2 | seis colunas, nesta ordem, com desenho, nome e contagem; `counted` falso aparece e não conta; cartão como `article`, sem ar de clicável | passou | `board-page.test.ts`, "critério 2": "as seis colunas na ordem, com os oito cartões do caso seis-colunas" e "o article não tem botão, link, role, tabindex nem title" |
| 8 | sem quadro, "Lendo as execuções…" e nenhuma coluna; sem projeto, "Nenhum projeto ainda" embaixo do logo | passou | `board-page.test.ts`, "critério 8" |
| 9 | desenhos, medidas, barra e menu, e o magenta só em "Sua vez" (cores e medidas, não o visual) | passou no que o HTML e o CSS dizem | `board-page.test.ts`, "critério 9": os desenhos, as medidas e o magenta |
| 10 | as cores da tabela, no claro e no escuro | passou no CSS | `board-page.test.ts`, "critério 10": cada linha da tabela |
| 12 | a grade de seis colunas, 1160 px de largura mínima, a coluna que rola sozinha com nome e contagem fixos | passou no CSS e no HTML | `board-page.test.ts`, "critério 12" e "critério 9: o quadro rola na horizontal" |
| 17 | título e projeto com HTML saem como texto; quebras e controles viram um espaço; o que inverte a direção do texto aparece pelo código; não há `dangerouslySetInnerHTML` em `app/src/` | passou | `board-page.test.ts`, "critério 17" |
| 31 | "Sua vez" vazia mostra o ninho e os dois textos; com cartão, ou só com cartão fora da contagem, não mostra; com todos os projetos à vista, a mesma coluna | passou | `board-page.test.ts`, "critério 31" |

### O que não deu para testar

- **O critério 9 inteiro**, que só uma pessoa confere: comparar a janela com `captures/quadro-claro.png` e `captures/quadro-escuro.png`. Os testes conferem o CSS e o HTML, não o que aparece na tela.
- **A troca de tema com a janela aberta (10)**: só dá para ver na janela. Fica para quando a segunda parte da #95 ligar o leitor.

## O cartão

A primeira de cinco partes da issue #96, só no leitor: cada cartão traz a frase do que a execução faz agora, ou do que ela espera. A janela ainda não mostra a frase. Esta parte cobre o critério 23 da spec, no que toca o leitor.

A segunda parte da #96 traz o critério 24, também só no leitor: o cartão traz os casos do código de hoje e de cada tentativa provada. A janela ainda não mostra os casos.

A terceira parte da #96 traz o critério 25, também só no leitor: o cartão traz o motivo da última volta, da prova ou da revisão. A janela ainda não mostra o motivo.

A quarta parte da #96 traz o critério 26, também só no leitor: o cartão traz o tempo de trabalho e o gasto, como o `ovenbird status`. A janela ainda não mostra o tempo nem o gasto.

Resultado, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; `tests/board.test.ts`, só os testes com "critério 23" no nome (17, todos passaram); `tests/board-feed.test.ts`, só os com "critério 23" no nome (8, todos passaram); e os sete casos da prova do Ovenbird, que deram exatamente o esperado. Não rodaram: os demais testes de `tests/board.test.ts` e `tests/board-feed.test.ts`, `tests/deadlines.test.ts`, `tests/app-boundary.test.ts`, `tests/a3-claude.test.ts`, `tests/a7-tickets.test.ts` e `npm --prefix app run check`. A caixa não tem `app/node_modules` e não tem internet. Esses rodam no computador de quem entrega, e a suíte inteira roda no CI.

Resultado da segunda parte, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; `tests/board.test.ts` (89 testes, todos passaram); `tests/board-feed.test.ts` (43, todos passaram); `tests/deadlines.test.ts` (4) e `tests/app-boundary.test.ts` (3). Destes, 19 são do critério 24, e passaram: os de `board.test.ts` e os de `board-feed.test.ts` com "critério 24" no nome. Também rodaram os cinco casos da prova do Ovenbird, que deram exatamente o esperado, e a checagem de sabotagens em dia. Não rodaram: `tests/a3-claude.test.ts`, `tests/a7-tickets.test.ts` e `npm --prefix app run check`. A caixa não tem `app/node_modules` nem internet, e os dois primeiros usam o Claude Code instalado. A conferência com `ovenbird status` numa execução de verdade também não foi feita aqui. A suíte inteira roda no CI.

Resultado da terceira parte, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; `tests/board.test.ts` (111 testes, todos passaram) e `tests/board-feed.test.ts` (51, todos passaram); e os itens `testes` e `sabotagens` da caixa, com `tests/deadlines.test.ts` entre os arquivos de `testes`: 76 casos, sem falha, e as 124 sabotagens conferidas. Os quatro casos do ticket (`pela-prova`, `pela-revisao`, `ate-aprovar` e `parada-nao-mostra`) deram exatamente o esperado. Não rodaram: `tests/app-boundary.test.ts`, `tests/p8-review.test.ts` e `tests/p10-review.test.ts`, que não estão na lista da caixa (`findings.ts` só ganhou `export` em `seenText`); `npm --prefix app run check`, porque a caixa não tem `app/node_modules` nem internet; `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, que usam o Claude Code instalado; a suíte inteira; e a conferência com `ovenbird status`, porque a caixa não tem execuções reais.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 23 | a frase do cartão: a do passo, a da fila e a da espera; sem frase em `you` e em `delivered` | passou, no que toca o leitor | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 23:" no nome: por exemplo "quadro, critério 23: testes do projeto antes de começar, com o próximo passo write_proof, plan ou implement ainda não começado" e "quadro, critério 23: a 1ª e a 2ª tentativa dizem a frase de cada passo, com a prova e o plano refeitos" |
| 24 | o cartão traz os casos do código de hoje ou de cada tentativa provada, uma linha por tentativa; sem linha, a chave `rows` não existe, e uma prova que não rodou nenhum caso não faz linha | passou, no que toca o leitor | `board.test.ts`, "quadro, critério 24: antes da primeira tentativa provada há uma linha só, Hoje, na ordem gravada e com os quatro resultados", e `board-feed.test.ts`, "quadro, critério 24: duas tentativas provadas saem como 1ª e 2ª, com a marca de cada caso" |
| 25 | o cartão traz "Voltou: <motivo>" até a mesma etapa dar outro resultado; some em `you`, em `delivered` e no passo de entrega; a prova e a revisão dão o primeiro caso ou achado, e sem motivo gravado, só "Voltou" | passou, no que toca o leitor | `board.test.ts`, "quadro, critério 25: prova com caso que falhou diz o primeiro, como caseLine", e `board-feed.test.ts`, "quadro, critério 25: ate-aprovar: a prova que volta, a revisão que volta, e a revisão limpa que tira o motivo" |
| 26 | o cartão traz o tempo de trabalho e o gasto, como o `ovenbird status`; sem etapa, ou em `you`, não tem pé; uma queda deixa o tempo ao menos | passou, no que toca o leitor | `board.test.ts`, "quadro, critério 26: tempo e gasto viram o pé do cartão, com o tempo em minutos", e `board-feed.test.ts`, "quadro, critério 26: uma queda deixa o tempo ao menos, e o gasto segue o registro" |

Resultado da quarta parte, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; `tests/board.test.ts` e `tests/board-feed.test.ts` juntos, 178 testes, todos passaram, entre eles os 16 com "quadro, critério 26" no nome; os itens `testes` da caixa, que incluem `tests/deadlines.test.ts`, com 76 casos e nenhuma falha; o item `sabotagens`, sem nada desatualizado; e os três programas da prova do Ovenbird, que deram exatamente o esperado. Não rodaram: `tests/app-boundary.test.ts` e `tests/c1-times.test.ts`, que não estão na lista da caixa; `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, que usam o Claude Code instalado; `npm --prefix app run check`, porque a caixa não tem `app/node_modules` nem internet; e `tests/dependency.test.ts`, `tests/one-slot.test.ts` e `tests/reprove.test.ts`, que importam `src/times.ts` e também não estão na lista. A conferência com `ovenbird status` numa execução de verdade não foi feita, porque a caixa não tem execuções reais; o teste de comparação com o `status` roda a mesma conta nos dois.

### O que falta no cartão

- O desenho dos casos (24): a linha de quadradinhos por prova.
- O desenho na tela (22 e 27): a janela ainda não mostra a frase, os casos, o motivo da volta, nem o tempo e o gasto.

## Sua vez

A primeira de cinco partes da issue #97, só no leitor: cada cartão de `you` traz a pergunta e, quando há, o motivo da espera, no campo `wait`. A janela ainda não mostra a pergunta nem o motivo. Esta parte cobre as seis primeiras linhas da tabela do critério 29 da spec: aprovação, pergunta, limite de tempo, limite de gasto, limite do plano e crédito pago.

A segunda de cinco partes da #97, também só no leitor, traz a queda e a falha: o cartão de `you` diz o que caiu ou falhou, em que etapa, e o detalhe gravado. A janela ainda não mostra esses textos.

A terceira de cinco partes da #97, também só no leitor, traz o que prende a execução e por que ela não se lê: a fila presa por `machine.json` com erro, a espera presa por outra execução, a execução que não pode ser lida (com condutor vivo ou não) e uma parada que a janela não conhece, com o motivo gravado. A janela ainda não mostra esses textos.

A quarta de cinco partes da #97, também só no leitor, traz o critério 30 e a ordem do 28 numa execução que caiu: cada cartão de `you` traz `since`, a hora em que a espera começou, e `ago`, o tempo dela até o quadro. A coluna segue essa mesma hora, e numa execução que caiu ela é a última escrita da pasta. A janela ainda não mostra o tempo.

Resultado, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; `tests/board.test.ts` (127 testes, todos passaram) e `tests/board-feed.test.ts` (67, todos passaram), entre eles 9 e 7 com "quadro, critério 29" no nome; os itens `testes` e `sabotagens` da caixa, com 76 casos e nenhuma falha, e nada desatualizado; e os sete casos da prova do Ovenbird, que deram exatamente o esperado. Não rodaram: `tests/app-boundary.test.ts`, que não está na lista da caixa; `npm --prefix app run check`, porque a caixa não tem `app/node_modules` nem internet, e o contrato do quadro ganhou um campo opcional; e `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, que usam o Claude Code instalado. A conferência com `ovenbird status` numa execução de verdade também não foi feita, porque a caixa não tem execuções reais.

Resultado da segunda parte, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; `tests/board.test.ts` (143 testes, todos passaram) e `tests/board-feed.test.ts` (75, todos passaram), entre eles 40 com "quadro, critério 29" no nome, contando os dois arquivos; os itens `testes` da caixa, com `tests/deadlines.test.ts` entre eles, que deram 76 casos e nenhuma falha; o item `sabotagens`, sem nada desatualizado; e os quatro casos da prova do Ovenbird (`caiu`, `pergunta-da-queda`, `falhou` e `testes-do-projeto`), que deram exatamente o esperado. Não rodaram: `tests/app-boundary.test.ts`, `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, que não estão na lista da caixa, e os dois últimos usam o Claude Code instalado; `npm --prefix app run check`, porque a caixa não tem `app/node_modules` nem internet. A conferência com `ovenbird status` numa execução de verdade também não foi feita, porque a caixa não tem execuções reais.

Resultado da terceira parte, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; `tests/board.test.ts` e `tests/board-feed.test.ts` juntos, 240 testes, todos passaram; `tests/deadlines.test.ts` e `tests/app-boundary.test.ts`, 7 testes, todos passaram; os itens `testes` da caixa, com `tests/deadlines.test.ts` entre eles, com 76 casos e nenhuma falha; o item `sabotagens`, sem nada desatualizado; os quatro casos da prova do Ovenbird (`fila-presa`, `espera-presa`, `ilegivel` e `motivo-novo`), que deram exatamente o esperado; e `node src/board-feed.ts < /dev/null`, que saiu com 0. A caixa não tem execuções, então esse quadro saiu vazio, e a conferência de cada cartão de `you` com `wait` ficou nos testes do leitor. Não rodaram: `npm --prefix app run check`, porque a caixa não tem `app/node_modules` nem internet, e o tipo do cartão não mudou; `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, que usam o Claude Code instalado; a suíte inteira, que roda no CI; e a conferência com `ovenbird status` numa execução de verdade, porque a caixa não tem execuções reais.

Resultado da quarta parte, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; `tests/board.test.ts` (170 testes, todos passaram) e `tests/board-feed.test.ts` (86, todos passaram), entre eles 10 e 6 com "quadro, critério 30" no nome; `tests/deadlines.test.ts` e `tests/app-boundary.test.ts`, 7 testes, todos passaram; os itens `testes` da caixa, com `tests/deadlines.test.ts` entre eles, com 76 casos e nenhuma falha; o item `sabotagens`, sem nada desatualizado; e os três casos da prova do Ovenbird (`ha-quanto-tempo`, `desde-quando` e `caiu-e-ordem`), que deram exatamente o esperado. Não rodaram: `npm --prefix app run check`, porque a caixa não tem `app/node_modules` nem internet, e o contrato do quadro ganhou dois campos opcionais; `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, que usam o Claude Code instalado, e a caixa não os roda; e a conferência com `ovenbird status` numa execução de verdade, porque a caixa não tem execuções reais.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 29 | o cartão de `you` traz a pergunta e o motivo da espera: aprovação com a contagem dos casos, pergunta do fluxo com o resumo, limites de tempo, de gasto, do plano e de crédito pago, com a etapa pelo papel ou pela prova; numa queda, a pergunta e o lugar em que caiu; numa falha, a etapa gravada e o detalhe; numa fila presa por `machine.json` com erro, a pergunta e o erro; numa espera presa, a pergunta e o primeiro texto; numa execução que não pode ser lida, a pergunta e o erro, e com condutor vivo, outra pergunta; numa parada que a janela não conhece, a pergunta e o motivo gravado | passou, no que toca o leitor, em todas as linhas da tabela | `board.test.ts`, "quadro, critério 29: queda com o passo começado diz no meio, com a etapa", "quadro, critério 29: os testes do projeto que já falham e os que não rodam dizem a sua frase, com ou sem etapa", "quadro, critério 29, linha 1: fila presa por machine.json inválido diz a pergunta e o erro, em vaga de agente e de prova", e `board-feed.test.ts`, "quadro, critério 29: as quatro falhas dizem em que etapa caíram, e o detalhe gravado, ou nada quando o detalhe está vazio", "quadro, critério 29, linha 3: execução ilegível diz a pergunta e o erro da leitura, e a que tem condutor vivo troca a pergunta", e "quadro, critério 29: as seis quedas do caso caiu dizem a pergunta, e em que etapa cada uma caiu" |
| 30 | o cartão de `you` traz `since`, a hora em que a espera começou, e `ago`, o tempo até o quadro, com uma unidade só e arredondado para baixo; a execução que caiu vale a última escrita da pasta; uma fila presa vale a entrada nela; uma execução ilegível, ou uma hora que não é data, não tem nenhum dos dois; a coluna segue a mesma hora | passou, no que toca o leitor | `board.test.ts`, "quadro, critério 30: o tempo de espera vai de agora a meses, com a unidade certa e arredondado para baixo", e `board-feed.test.ts`, "quadro, critério 30, linha 1: numa execução que caiu, since é a data do events.jsonl, e não o último evento" |

### O que falta em "Sua vez"

- O desenho na tela: a janela ainda não mostra a pergunta nem o motivo.
- O tempo de espera: a janela ainda não mostra desde quando nem há quanto tempo cada cartão espera.

## Os projetos

A primeira de três partes da issue #98, só no leitor: as execuções de clones do mesmo repositório viram um projeto só, pela origem no git, e dois projetos de mesmo nome ganham `beside`, o texto que os distingue. A janela ainda não mostra `beside`, nem o menu e o filtro.

Resultado, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; `tests/board.test.ts` (188 testes) e `tests/board-feed.test.ts` (92), todos passaram, entre eles 18 e 6 com "quadro, critério 35" no nome; `tests/deadlines.test.ts` e `tests/app-boundary.test.ts`, que passaram no mesmo comando; os itens `testes` da caixa, com `tests/deadlines.test.ts` entre eles, com 76 casos e nenhuma falha; o item `sabotagens`, sem nada desatualizado; e os três casos da prova do Ovenbird (`mesma-origem`, `sem-origem` e `mesmo-nome`), que deram exatamente o esperado. Não rodaram: `tests/d7-publish.test.ts`, que falhou nos nove testes por um limite da caixa: o `bwrap` não pode criar o namespace dele, e o teste nem chega ao código; `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, em que 8 testes foram pulados porque o Claude Code não está instalado, e 4 falharam pelo mesmo `bwrap`; o quinto, o A38 de `status`, não passa pelo quadro, e não consegui conferir se ele já falhava antes desta mudança; `npm --prefix app run check`, porque a caixa não tem `app/node_modules` nem internet, e o contrato do quadro ganhou o campo opcional `beside`. A conferência com `ovenbird status` numa execução de verdade também não foi feita.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 35 | as execuções com a mesma origem são um projeto, com o nome do último pedaço do caminho; a origem vem de `remote.origin.url` sem rede; sem origem, o nome e a pasta do `project.json`; dois projetos de mesmo nome ganham `beside`: o dono, depois o host, a pasta, ou `clone de <pasta>` | passou, no que toca o leitor | `board.test.ts`, "quadro, critério 35, linha 1: as formas de um endereço do GitHub dão a mesma chave e o mesmo nome", "quadro, critério 35, linha 3: donos diferentes dão o dono como texto ao lado, e o host sai quando o dono empata", e `board-feed.test.ts`, "quadro, critério 35, linha 1: quatro clones da mesma origem, em formas diferentes, dão dois projetos, e os três primeiros cartões têm o mesmo project", "quadro, critério 35, linha 2: pasta que não é do git, pasta apagada, git init sem origem, .git/config ilegível e pasta comum dentro de outro repositório ficam com o nome do project.json, e sem beside; um vizinho com origem mantém a dele" |

### O que falta nos projetos

- O desenho na tela: a janela já mostra o nome novo no cartão, porque a página acha o nome pela chave, mas ainda não mostra `beside`, nem o menu e o filtro.

## O leitor que acompanha

A primeira parte da issue #99, só no leitor: `src/board-feed.ts` ganha `--follow`. Com ele, o leitor fica aberto enquanto a entrada estiver aberta, escreve o quadro logo e de novo quando uma execução nasce, muda ou some, e escreve um sinal de vida, `{"v":1,"type":"alive","at":"<ISO>"}`, a cada 5 s. Sem argumento, nada muda. A janela ainda não usa esse modo.

Segunda parte da #99: o leitor aberto só relê o `events.jsonl` de uma execução quando o inode, o tamanho ou a data em nanossegundos dele mudam; o que fica na memória do leitor é o que ele leu, e nada vai para o disco. Quem espera outra execução muda a data do próprio arquivo e continua a ser relido. O `machine.json`, a trava, a dependência da branch de partida e os textos de tempo seguem a cada segundo, sem reler os eventos. Rodou, nesta caixa, o typecheck, sem erro; os dois testes novos, com "critério 41" no nome, passaram em 4,2 s e 8,6 s, e o segundo viu a virada do tempo entre 7 s e 9,5 s; o `board-feed.test.ts` foi rodado só com o filtro "quadro, critério 41", que também pegou os testes dos critérios 39 e 42, que passaram; e os quatro casos da prova (`so-a-que-mudou`, `mudou-rele`, `morre-sem-reler` e `o-tempo-anda`) deram exatamente o esperado. O item `testes` da caixa, com 76 casos e nenhuma falha, e o `sabotagens`, sem nada desatualizado, também passaram. Desligando a leitura guardada, o primeiro teste novo falha. Não rodaram: o resto de `tests/board.test.ts`, `tests/dependency.test.ts`, `tests/tempos.test.ts` e `tests/app-boundary.test.ts`, que não estão na lista da caixa e não foram escritos por esta parte; e `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, que usam o Claude Code instalado.

Resultado, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram: o typecheck, sem erro; os nove testes novos, com "critério 39", "critério 40", "critério 41", "critério 42" ou "critério 46" no nome, seis em `board-feed.test.ts` e três em `board.test.ts`, todos passaram, em cerca de 17 s; o item `testes` da caixa, com `tests/deadlines.test.ts` entre eles, com 76 casos e nenhuma falha; o item `sabotagens`, sem nada desatualizado; e os sete casos da prova do Ovenbird (`nasce-e-some`, `condutor-morre`, `parado`, `pela-metade`, `a-entrada-fecha`, `a-saida-fecha` e `uma-vez`), que deram exatamente o esperado. Não rodaram: os demais testes de `tests/board.test.ts` e `tests/board-feed.test.ts`, que não são desta parte, e `tests/app-boundary.test.ts` e `tests/tempos.test.ts`, que não estão na lista da caixa; `npm --prefix app run check`, porque a caixa não tem `app/node_modules` nem internet, e o contrato do quadro não mudou; `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, que usam o Claude Code instalado. O leitor aberto com uma execução de verdade, e a conferência com `ovenbird status`, também não foram feitos, porque a caixa não tem execuções reais.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 39 | o leitor aberto escreve o quadro logo, e de novo em até 2 s depois de uma execução nascer, mudar ou ser apagada; sem argumento, escreve uma linha e sai com 0; com outro argumento, sai com 1 e diz o primeiro que não é `--follow` | passou, no que toca o leitor | `board-feed.test.ts`: "quadro, critério 39: o leitor aberto escreve o quadro logo e a cada mudança em até 2 s (quadro, critério 40 e quadro, critério 41)", "quadro, critério 39: sem argumento, o leitor escreve uma linha e sai com 0 sem esperar a entrada; outro argumento sai com 1 e diz o primeiro que não é --follow" e "quadro, critério 39: uma pasta que some depois da lista não vira cartão ilegível, e o projeto dela não aparece"; prova `nasce-e-some` e `uma-vez` |
| 40 | a execução cujo condutor morre, até com `kill -9`, vai para `you` em até 2 s, sem nenhum evento gravado | passou | "quadro, critério 39: o leitor aberto escreve o quadro logo e a cada mudança em até 2 s (quadro, critério 40 e quadro, critério 41)", no passo em que o condutor é morto; prova `condutor-morre` |
| 41 | o leitor só relê o `events.jsonl` cujo inode, tamanho ou data mudou, e tenta de novo o que não abriu; o que muda fora dele aparece em até 2 s; quem espera outra execução é relido. O quadro não sai enquanto nada muda, uma diferença só no `at` não conta, e a cada 5 s sai o sinal de vida | passou | `board.test.ts`: "quadro, critério 41: dois quadros que só diferem na hora de fora são iguais", "quadro, critério 41: uma coluna, a contagem de um projeto, a ordem dos cartões ou só o since mudam o quadro" e "quadro, critério 41: uma chave com undefined é igual à chave ausente"; `board-feed.test.ts`: "quadro, critério 41 e quadro, critério 42: uma linha pela metade não mostra o evento novo, e o sinal de vida só tem v, type e at", "quadro, critério 41: o leitor aberto só relê a execução cujo inode, tamanho ou data mudou, e tenta de novo a que não abriu" e "quadro, critério 41: sem reler os eventos, o leitor aberto mostra em até 2 s o condutor que morre, a fila, o machine.json, a dependência que entra na partida e o tempo que anda"; provas `parado`, `so-a-que-mudou`, `mudou-rele`, `morre-sem-reler` e `o-tempo-anda` |
| 42 | um evento pela metade não aparece: o quadro mostra a execução como estava, e o evento entra na leitura seguinte à em que a linha se completa | passou | "quadro, critério 41 e quadro, critério 42: uma linha pela metade não mostra o evento novo, e o sinal de vida só tem v, type e at"; prova `pela-metade` |
| 46 | com a entrada fechada, o leitor termina com 0 em até 2 s, sem erro; com a saída fechada, termina com 0 em até 6 s, sem erro, e a origem do git é lida uma vez só | passou | "quadro, critério 46: com a entrada fechada, o leitor aberto termina com 0 em até 2 s, sem escrever erro" e "quadro, critério 46: com a saída fechada, o leitor termina com 0 em até 6 s, sem escrever erro, e lê a origem do git uma vez só"; prova `a-entrada-fecha` e `a-saida-fecha` |

### O que falta no leitor que acompanha

- A janela usar este modo, com o filtro e a rolagem do 39, e o fechar da janela do 46.
- O leitor recomeçar com o motor do disco diante de um evento que não conhece (critério 7 da spec).
