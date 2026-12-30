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

A primeira parte da issue #94: o critério 3, o que o 18 pede do leitor e, do 7, a execução que não pode ser lida. A segunda parte traz os critérios 5 e 6, no que toca o leitor. A terceira parte traz o critério 4 e o resto do 7, menos a linha em que o leitor recomeça, que está em "O leitor que acompanha".

Resultado da primeira parte, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram o typecheck, `tests/board.test.ts` (36 testes), `tests/board-feed.test.ts` (18) e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. A suíte inteira roda no CI. Os oito casos do ticket também passaram na prova do Ovenbird, na execução `fdktdh`.

O leitor rodou com as execuções de verdade de um computador: 33 cartões, e a coluna das três não entregues bate com o `ovenbird status`.

Resultado da segunda parte, de 2026-12-30: na entrega, rodaram no computador o typecheck, `tests/board.test.ts` (50 testes), `tests/board-feed.test.ts` (23) e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. Depois da revisão entrou mais um teste em `tests/board.test.ts`, e os dois arquivos do quadro passaram de novo. Os cinco casos do ticket passaram na prova do Ovenbird, na execução `t0gamf`. Com as execuções de verdade do mesmo computador: 35 cartões, nenhuma entrega antiga e 1 cancelada, que somam as 36 pastas.

Resultado da terceira parte, de 2026-12-30: na entrega, rodaram no computador o typecheck, `tests/board.test.ts` (59 testes), `tests/board-feed.test.ts` (29), `tests/app-boundary.test.ts` e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. Os três casos do ticket passaram na prova do Ovenbird, na execução `ncnka5`. Com as execuções de verdade do mesmo computador, os cartões e a cancelada somam as 38 pastas, e nenhuma delas estava presa: os critérios novos só foram vistos nos testes.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 3 | o quadro é uma linha JSON, cada execução cai na coluna do passo atual, e o leitor só lê | passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 3:" no nome: por exemplo "quadro, critério 3: sem execução, o leitor escreve uma linha JSON com as listas vazias, e sai com 0" e "quadro, critério 3: a coluna de testes do projeto diz o mesmo que needsBaseline, em execuções vivas no plan não começado" |
| 4 | parada, fila presa por `machine.json` inválido e dependência que só a pessoa resolve ficam em `you`; a espera de uma execução que anda segue em `queue` | passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 4:" no nome: por exemplo "quadro, critério 4: uma fila de vaga com machine.json inválido vai a you, e sem o problema segue em queue" e "quadro, critério 4: esperar duas, uma viva e outra cancelada, vai a you" |
| 5 | a entrega fica em `delivered` por 7 dias, ou enquanto não foi avaliada ou tem recusa ou defeito sem caso; o cartão traz o texto da avaliação; cada coluna tem a sua ordem | passou no leitor; o desenho está em "O cartão", abaixo | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 5:" no nome: por exemplo "quadro, critério 5: uma entrega aceita aparece em 7 dias exatos, e sai 1 ms depois, contada em old" e "quadro, critério 5: as oito execuções do caso ordem saem na ordem da tela" |
| 6 | o que ficou fora do quadro é contado em cada projeto, `old` e `cancelled`, também quando é 0; cartões mais contas são as pastas de execução | passou no leitor; o desenho está em "O cartão", abaixo | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 6:" no nome: por exemplo "quadro, critério 6: cada projeto conta as suas entregas antigas e canceladas; um sem nada fora sai com 0 e 0" |
| 7 | a execução que não pode ser lida fica em `you` e não esconde as outras; com condutor vivo, `counted` falso e no fim da coluna; sem título, o identificador; sem projeto, `projeto desconhecido`; estado desconhecido vai a `you` | passou; o recomeço do leitor está em "O leitor que acompanha" | `board.test.ts` e `board-feed.test.ts`: por exemplo "quadro, critério 7: um events.jsonl ilegível fica em you, com o título e o projeto dela, e as outras aparecem" e, da terceira parte, "quadro, critério 7: uma ilegível viva fica em you com counted igual a false, uma sem condutor fica sem a chave, e as duas vão ao fim" |
| 18 | o leitor não cria, não muda e não apaga nada em `.local` nem `.config` | passou | `board-feed.test.ts`: "quadro, critério 18: com execuções vivas, sem condutor e um arquivo em .config, nada em .local nem .config muda" e "quadro, critério 18: num mundo sem as pastas do Ovenbird, o leitor não as cria" |

O critério 18 só entra aqui na parte do leitor.

### O que falta no leitor

- Issue #99: o que falta dela está em "O que falta no leitor que acompanha", no fim.

## A página do quadro

A primeira de duas partes da issue #95: só a página, com o quadro recebido pronto. A segunda parte, abaixo, liga o leitor à janela.

Resultado de 2026-12-30. A entrega é da execução `irazkc`, e os cinco casos do ticket passaram na prova dela. No computador, com Node 24.18.0, rodaram `npm run check` em `app/` (55 testes), `npm run check:window` (24), o typecheck e, na raiz, 50 testes, com os três arquivos fixos do `AGENTS.md`: nenhum pulado. Depois da revisão, `app/tests/board-page.test.ts` ganhou mais um teste e ficou com 28.

A página também foi desenhada no Chromium com um quadro de exemplo, no claro e no escuro, a 1440 × 900 e a 960 × 600. As colunas, as cores e o ninho batem com as telas aprovadas no que esta parte cobre, e uma coluna com 30 cartões rola sozinha, com o nome e a contagem à vista.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 2 | seis colunas, nesta ordem, com desenho, nome e contagem; `counted` falso aparece e não conta; cartão como `article`, sem ar de clicável | passou | `board-page.test.ts`, "critério 2": "as seis colunas na ordem, com os oito cartões do caso seis-colunas" e "o article não tem botão, link, role fora de img, tabindex nem cursor; só o h3 e o motivo têm title, e em Sua vez também o projeto e a pergunta, e o CSS não tem cursor nem :hover fora do cabeçalho" |
| 8 | sem quadro, "Lendo as execuções…" e nenhuma coluna; sem projeto, "Nenhum projeto ainda" embaixo do logo | passou | `board-page.test.ts`, "critério 8" |
| 9 | desenhos, medidas, barra e menu, e o magenta só em "Sua vez" (cores e medidas, não o visual) | passou no que o HTML e o CSS dizem | `board-page.test.ts`, "critério 9": os desenhos, as medidas e o magenta |
| 10 | as cores da tabela, no claro e no escuro | passou no CSS | `board-page.test.ts`, "critério 10": cada linha da tabela |
| 12 | a grade de seis colunas, 1160 px de largura mínima, a coluna que rola sozinha com nome e contagem fixos | passou no CSS e no HTML | `board-page.test.ts`, "critério 12" e "critério 9: o quadro rola na horizontal" |
| 17 | título e projeto com HTML saem como texto; quebras e controles viram um espaço; o que inverte a direção do texto aparece pelo código; não há `dangerouslySetInnerHTML` em `app/src/` | passou | `board-page.test.ts`, "critério 17" e, no rodapé, "critérios 17 e 48" |
| 31 | "Sua vez" vazia mostra o ninho e os dois textos; com cartão, ou só com cartão fora da contagem, não mostra; com todos os projetos à vista, a mesma coluna | passou | `board-page.test.ts`, "critério 31" |

### O que não deu para testar

- **O critério 9 inteiro**, que só uma pessoa confere: comparar a janela com `captures/quadro-claro.png` e `captures/quadro-escuro.png`. Os testes conferem o CSS e o HTML, não o que aparece na tela.
- **A troca de tema com a janela aberta (10)**: está em `O leitor na janela`, abaixo.

## O leitor na janela

A segunda parte da issue #95: a janela abre `src/board-feed.ts` e mostra o quadro. Nesta parte o leitor escrevia uma linha e saía; desde a issue #99 ele fica aberto, e a janela [acompanha](#o-leitor-que-acompanha).

Resultado de 2026-12-30, com Node 24.18.0 e Electron 45.8.2, num Ubuntu 26.04 de mesa. Rodaram `npm run check` em `app/` (64 testes), `npm run check:window` (35), o typecheck e, na raiz, 301 testes, com os três arquivos fixos do `AGENTS.md`: nenhum pulado. A suíte inteira roda no CI.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 1 | a janela mostra as execuções de todos os projetos, cada uma na coluna dela, também quando a página chega depois do quadro | passou | `critério 1`, em `app/tests/window.ts` e em `app/tests/reader.test.ts` |
| 1 | com 60 execuções, de 40 KB de eventos cada, o quadro aparece em até 2 s depois de a janela abrir | passou: 169 a 330 ms em três medidas | janela |
| 1 | se o leitor não abre, sai com erro ou responde outra coisa, a janela diz "Não consegui ler as execuções: <erro>.", e não mostra um quadro vazio | passou; a frase de hoje, que tenta de novo, e a de versões diferentes estão em [O quadro velho](#o-quadro-velho) | `reader.test.ts`, `board-page.test.ts` e janela |
| 8 | enquanto o leitor lê, "Lendo as execuções…"; sem execução, as seis colunas vazias, o ninho e "Nenhum projeto ainda" | passou, com um leitor preso de propósito | janela |
| 10 | o quadro troca de cores com a janela aberta | passou com o tema trocado pelo Electron | janela |
| 16 | o leitor é o Node da pessoa, não herda variável que mude o Node e, vivo, não está ligado à rede; a página não ganha ordem nova | passou | `critério 16`, na janela e em `reader.test.ts` |
| 18 | abrir e fechar não muda nenhum arquivo das execuções | passou | janela |
| 19 | fechar a janela, ou matar o aplicativo com `kill -9`, deixa o condutor vivo e as execuções como estavam | passou, com um `flock` no lugar do condutor | `critério 19`, na janela |

A janela também abriu uma vez com as execuções de verdade desse computador: 38 cartões, os mesmos do leitor. Só mudaram os registros das duas execuções que estavam andando. As colunas, as cores, as letras e as medidas batem com `captures/quadro-escuro.png` e `captures/quadro-claro.png` no que já existe. A comparação achou uma barra de rolagem com fundo cinza no escuro; agora o fundo é transparente, e ficam a alça e a setinha da ponta.

Para saber se os testes protegem o resto, dez mudanças foram feitas numa cópia, uma por vez: abrir o leitor com o Electron, não repetir o quadro para a página que chega depois, em `main.ts` e no preload, não encerrar o leitor, trocar o erro por um quadro vazio, deixar passar as variáveis do Node, aceitar outra versão da linha, deixar a variável da pessoa escolher o Node, mostrar o erro sem limpar e deixar a entrada do leitor aberta. Todas derrubaram algum teste.

### O que não deu para testar

- **A troca de tema pelo sistema**, na tela de uma pessoa: o teste troca o tema dentro do Electron.
- **Matar o aplicativo com o leitor preso no meio de uma leitura.** O leitor termina sozinho assim que lê; terminar em até 2 s, sempre, é o critério 46, da issue #99.

## O cartão

A primeira de seis partes da issue #96, só no leitor: cada cartão traz a frase do que a execução faz agora, ou do que ela espera. A janela mostra a frase desde a quinta parte. Esta parte cobre o critério 23 da spec, no que toca o leitor.

Resultado de 2026-12-30. A entrega é da execução `rqj8xm`, e os sete casos do ticket passaram na prova dela. No computador, com Node 24.18.0, rodaram o typecheck, 133 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56): nenhum pulado. A suíte inteira roda no CI.

A segunda parte, também só no leitor, traz o critério 24: os casos do código de hoje e de cada tentativa provada. A entrega é da execução `v9rp2u`, e os cinco casos do ticket passaram na prova dela. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

A terceira parte, também só no leitor, traz o critério 25: o motivo da última volta, da prova ou da revisão. A entrega é da execução `sb5qsi`, e os quatro casos do ticket passaram na prova dela. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

A quarta parte, a última só no leitor, traz o critério 26: o tempo de trabalho e o gasto. A entrega é da execução `fvfghw`, e os três casos do ticket passaram na prova dela. No computador, o tempo e o gasto de 40 cartões de verdade bateram com o `ovenbird status`. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

A quinta parte é a primeira na tela: traz o desenho dos critérios 22 a 26, e o 27 no título e no motivo. Cada cartão fora de `Sua vez` mostra a frase, os casos, o motivo da volta, o tempo e o custo; `Sua vez` tem outro desenho, que veio na #97. A entrega é da execução `wyiuur`, e os cinco casos do ticket passaram na prova dela. No computador, com o Electron de verdade, um motivo de 583 caracteres ocupou 3 linhas, com reticências, e doze casos quebraram em duas linhas, a segunda embaixo do primeiro desenho. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

A sexta e última parte traz o desenho dos critérios 5 e 6: o texto da avaliação no cartão de `Entregue`, com o desenho de certo quando ele começa por `✓`, e o pé da coluna com o que ficou fora do quadro. A entrega é da execução `eyktyq`. Os dois casos do ticket passaram na prova dela. No computador, com o Electron de verdade e doze entregas de exemplo, a lista rolou e o pé ficou parado embaixo dela, e uma avaliação comprida quebrou em mais linhas. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 5 | a avaliação de cada entrega sai no cartão de `Entregue`, depois dos casos e antes do tempo, na cor de apoio, com o desenho de certo no `✓`; sem `review`, nada aparece | passou, no desenho | `board-page.test.ts`, "critério 5": "o texto da avaliação sai no cartão de Entregue…", "o cartão de ✓ Aceita tem o desenho de certo…", "Falta avaliar, Aceita com ajuste…", "sem review, ou com review vazio…", e "a avaliação tem 5 px entre o desenho e o texto…" |
| 6 | o pé de `Entregue` diz o que ficou fora do quadro, somando `old` e `cancelled` de todos os projetos, também na coluna sem cartão; sem nada fora, não aparece | passou, no desenho | `board-page.test.ts`, "critério 6": "o pé soma as entregas antigas e as canceladas…", "o pé aparece com a coluna vazia e com cartões…", e "o pé tem padding 8px 6px 6px…" |
| 22 | fora de `Sua vez`, o cartão mostra nesta ordem o projeto, o título, a frase, os casos, o motivo, a avaliação e o tempo com o custo; o que não vem não ocupa lugar nem deixa elemento vazio; `Sua vez` tem outro desenho, na tabela dela, abaixo | passou, no desenho | `board-page.test.ts`, "critério 22": "o cartão mostra o projeto, o título, a frase, os casos, o motivo e o pé, nesta ordem, fora de Sua vez", "cada campo sozinho só põe os elementos dele, e campo vazio ou sem caso não deixa elemento", e "um cartão em Sua vez não mostra a frase, os casos, o motivo da volta nem o pé, mesmo com todos os campos", e "critério 22: a avaliação vem depois do motivo da volta e antes do tempo" |
| 23 | a frase do cartão: a do passo, a da fila e a da espera; sem frase em `you` e em `delivered` | passou no leitor; no desenho, passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 23:" no nome: por exemplo "quadro, critério 23: testes do projeto antes de começar, com o próximo passo write_proof, plan ou implement ainda não começado" e "quadro, critério 23: a 1ª e a 2ª tentativa dizem a frase de cada passo, com a prova e o plano refeitos"; no desenho, `board-page.test.ts`, "critério 23: a frase tem 12 px, linha de 17 px, na cor de apoio nos dois temas, e não é cortada" |
| 24 | o cartão traz os casos do código de hoje ou de cada tentativa provada, uma linha por tentativa; sem linha, a chave `rows` não existe, e uma prova que não rodou nenhum caso não faz linha | passou no leitor; no desenho, passou | `board.test.ts`, "quadro, critério 24: antes da primeira tentativa provada há uma linha só, Hoje, na ordem gravada e com os quatro resultados", e `board-feed.test.ts`, "quadro, critério 24: duas tentativas provadas saem como 1ª e 2ª, com a marca de cada caso"; no desenho, `board-page.test.ts`, "critério 24: cada linha de casos é um img com o total de certos, e o singular segue o total", "critério 24: doze casos ficam num só .marks, separado do rótulo, e quebram sem cortar", e "critério 24: a linha tem rótulo de 30 px, 16 px no mínimo, 12 px, cor de apoio, 3 px e sem margem; os desenhos quebram com 3 px" |
| 25 | o cartão traz "Voltou: <motivo>" até a mesma etapa dar outro resultado; some em `you`, em `delivered` e no passo de entrega; a prova e a revisão dão o primeiro caso ou achado, e sem motivo gravado, só "Voltou" | passou no leitor; no desenho, passou | `board.test.ts`, "quadro, critério 25: prova com caso que falhou diz o primeiro, como caseLine", e `board-feed.test.ts`, "quadro, critério 25: ate-aprovar: a prova que volta, a revisão que volta, e a revisão limpa que tira o motivo"; no desenho, `board-page.test.ts`, "critério 25: o motivo tem 12 px, linha de 16 px e a cor de erro, no claro e no escuro" |
| 26 | o cartão traz o tempo de trabalho e o gasto, como o `ovenbird status`; sem etapa, ou em `you`, não tem pé; uma queda deixa o tempo ao menos | passou no leitor; no desenho, passou | `board.test.ts`, "quadro, critério 26: tempo e gasto viram o pé do cartão, com o tempo em minutos", e `board-feed.test.ts`, "quadro, critério 26: uma queda deixa o tempo ao menos, e o gasto segue o registro"; no desenho, `board-page.test.ts`, "critério 26: o pé é um p sem classe, com as medidas de article p, sem corte e sem white-space" |
| 27 | o título e o motivo cortam em 3 linhas com reticências, e o `title` tem o texto inteiro; só no título e no motivo (a pergunta está em `Sua vez`, abaixo) | passou, no desenho | `board-page.test.ts`, "critério 27: o h3 e o motivo levam o texto inteiro no title, curto, longo e com os do caso texto-inteiro", e "critério 27: o h3 e o motivo cortam em 3 linhas com reticências, pelo -webkit-line-clamp" |

### O que não deu para testar

- As frases de fila e de espera com uma execução de verdade: nenhuma estava nessa situação. Só os testes e os casos da prova as cobrem.
- Uma volta pela prova com uma execução de verdade: a da revisão foi vista numa cópia dos eventos da `sb5qsi`, e a da prova só está nos testes e nos casos da prova.
- "ao menos", no tempo ou no gasto, com uma execução de verdade: nenhuma estava nessa situação.
- O cartão lado a lado com `.specs/features/janela-e-quadro/captures/quadro-claro.png` e `quadro-escuro.png`: só uma pessoa compara.
- O texto inteiro ao parar o ponteiro sobre o título ou o motivo.
- O tempo e o custo quebrando numa linha de cartão estreito.
- Um leitor de tela lendo a linha de casos.
- A soma dos cartões com o pé na janela, com execuções de verdade.

## Sua vez

A primeira de cinco partes da issue #97, só no leitor: cada cartão de `you` traz a pergunta e, quando há, o motivo da espera, no campo `wait`. A janela mostra os dois desde a quinta parte. Esta parte cobre as seis primeiras linhas da tabela do critério 29 da spec: aprovação, pergunta, limite de tempo, limite de gasto, limite do plano e crédito pago.

A entrega é da execução `hqzelc`, e os sete casos do ticket passaram na prova dela. No computador, as duas execuções paradas de verdade, por limite de gasto, deram a mesma parada que o `ovenbird status`. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

A segunda parte, também só no leitor, traz a queda e a falha: o cartão de `you` diz o que caiu ou falhou, em que etapa, e o detalhe gravado. A entrega é da execução `xkne62`, e os quatro casos do ticket passaram na prova dela. No computador, uma queda montada em três cópias de uma execução de verdade deu o mesmo que o `ovenbird status`.

A terceira parte, também só no leitor, traz o que prende a execução e o que não se lê: a fila presa por um `machine.json` com erro, a espera presa por outra execução, a execução ilegível e a parada que a janela não conhece. A partir dela, todo cartão de `you` tem a pergunta. A entrega é da execução `zo02da`, e os quatro casos do ticket passaram na prova dela. No computador, entre os 47 cartões de verdade, nenhum dos que estão em `you` ficou sem pergunta, e uma execução ilegível, montada numa cópia, deu o mesmo erro do `ovenbird status`.

A quarta parte, a última só no leitor, traz o critério 30 e a ordem do 28: desde quando e há quanto tempo cada cartão de `you` espera. A entrega é da execução `tenitj`, e os três casos do ticket passaram na prova dela. No computador, as três execuções de verdade em `you` saíram da mais antiga à mais nova, com o mesmo tempo do `ovenbird status`.

A quinta e última parte é a primeira na tela: traz o desenho de `Sua vez` nos critérios 27 a 30 e 32. Cada cartão mostra a espera, com o projeto na mesma linha, o título, a pergunta, o motivo e a linha `No terminal: ovenbird status <execução>`, com o comando num `code`. No leitor, o critério 1 da spec: um `wait` com outro tipo recusa o quadro inteiro. A entrega é da execução `xih27w`, e os cinco casos do ticket passaram na prova dela. No computador, com o Electron de verdade e cartões de exemplo, no claro e no escuro, a pergunta cortou em 6 linhas, o título e o motivo em 3, o projeto em 1, e arrastar o ponteiro selecionou só o comando. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 27 | a pergunta e o motivo cortam com reticências, em 6 e 3 linhas, e o projeto em 1; o `title` tem o texto inteiro de projeto, título, pergunta e motivo | passou, no desenho | `board-page.test.ts`, "critério 27: projeto, título, pergunta e motivo levam o texto inteiro no title, mesmo longo", "critério 27: os textos do caso texto-inteiro chegam inteiros ao title, com entidades trocadas", e "critério 27: a pergunta corta em 6 linhas, o motivo em 3 e o projeto em 1, com -webkit-box, vertical e hidden" |
| 28 | os cartões de `you` saem na ordem que o leitor manda, e a contagem deixa de fora o de `counted` falso | passou | `board-page.test.ts`, "critério 28: os cartões de Sua vez saem na ordem recebida, e a contagem deixa de fora o de counted falso" |
| 29 | o cartão de `you` traz a pergunta e o motivo da espera: aprovação com a contagem dos casos, pergunta do fluxo com o resumo, e limites de tempo, de gasto, do plano e de crédito pago, com a etapa pelo papel ou pela prova; numa queda, o lugar em que caiu; numa falha, a etapa gravada e o detalhe; e a pergunta e o erro numa fila presa, numa espera presa, numa ilegível e numa parada desconhecida | passou no leitor, em todas as linhas da tabela; no desenho, passou | `board.test.ts`, "quadro, critério 29: aprovação diz quantos casos o ticket tem, e sem contagem diz só que está pronto", e `board-feed.test.ts`, "quadro, critério 29: as cinco paradas por limite dizem o que acabou, em que etapa, e o que libera", "quadro, critério 29: as seis quedas do caso caiu dizem a pergunta, e em que etapa cada uma caiu" e "quadro, critério 29: as quatro falhas dizem em que etapa caíram, e o detalhe gravado, ou nada quando o detalhe está vazio"; e "quadro, critério 29, linha 4: as paradas de um mundo só dizem a sua pergunta; todo cartão de você tem espera, e o de código não tem"; no HTML, `board-page.test.ts`, "critério 29: a ordem e o texto do cartão de Sua vez, como o caso ordem", "critério 29: sem why nada no lugar; sem wait só o projeto, o título e a linha do terminal; os mesmos campos num cartão de código não mudam o HTML dele"; no CSS, "critério 29: o título de Sua vez tem 12 px…" |
| 30 | o cartão de `you` traz a hora em que a espera começou, `since`, e o tempo até o quadro, `ago`, numa unidade só, arredondado para baixo; numa queda, vale a última escrita da execução; numa fila presa, a entrada nela; a ilegível não tem nenhum dos dois; a coluna segue a mesma hora | passou no leitor; no desenho, passou | `board.test.ts`, "quadro, critério 30: o tempo de espera vai de agora a dias, com a unidade certa e arredondado para baixo", e `board-feed.test.ts`, "quadro, critério 30, linha 1: numa execução que caiu, since é a data do events.jsonl, e não o último evento" e "quadro, critério 30, linha 1: a ordem de você segue o since, e uma execução que caiu entra depois da falha mais antiga"; no HTML, `board-page.test.ts`, "critério 30: com ago, p.ago começa por um span vazio com aria-hidden e o texto é a espera; sem ago, não há p.ago nem aria-hidden"; no CSS, "critério 30: .you .ago tem o magenta nos dois temas, 6 px de distância e não encolhe; o ponto tem 6 px" |
| 32 | a linha do terminal é o último elemento do cartão, com o comando num `code`; não há botão, link nem campo, e o comando pode ser selecionado | passou, no desenho | `board-page.test.ts`, "critério 32: a linha do terminal é o último elemento do cartão, com o comando num code, e não há botão, link nem campo", e "critério 32: .you code tem a fonte do CSS e a cor do texto nos dois temas; nenhum seletor tem user-select nem pointer-events" |

### O que não deu para testar

- As paradas por tempo, por limite do plano e por créditos pagos com uma execução de verdade: nenhuma estava nessa situação. Só os testes e os casos da prova as cobrem.
- Uma falha com uma execução de verdade: nenhuma estava nessa situação.
- A fila presa por `machine.json` com erro e a espera presa por outra execução, com execuções de verdade.
- O cartão de `Sua vez` lado a lado com `.specs/features/janela-e-quadro/captures/quadro-claro.png` e `quadro-escuro.png`: só uma pessoa compara.
- O texto inteiro ao parar o ponteiro sobre o projeto, o título, a pergunta ou o motivo.
- O comando quebrando em outra linha num cartão estreito.

## Os projetos

A primeira de três partes da issue #98, só no leitor: as execuções de clones do mesmo repositório viram um projeto só, pela origem no git, e dois projetos de mesmo nome ganham `beside`, o texto que os distingue. A entrega é da execução `0wuqgr`, e os três casos do ticket passaram na prova dela. No computador, os 21 projetos do quadro de verdade viraram 6, com todos os clones do Ovenbird num só. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

A segunda parte, na janela, traz o menu lateral, da execução `x51w63`: `Sua vez`, `Quadro` e os projetos que têm cartão, cada um com o seu número, e `beside` entre parênteses no menu e no cartão. Os cinco casos do ticket passaram na prova dela. No computador, a janela foi aberta com 36 projetos de exemplo, no claro e no escuro.

A terceira parte traz o filtro por projeto e o menu que recolhe. Foi feita em sessão, porque a prova pede cliques no Electron.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 33 | o menu mostra `Sua vez`, com a contagem da coluna, `Quadro`, com o total, e os projetos com cartão, em ordem alfabética, cada um com o número e o ponto magenta quando espera a pessoa | passou; o rodapé está em [O rodapé](#o-rodapé) | `board-page.test.ts`, os sete com "critério 33", e os dois do pé com "critério 33" |
| 34 | um projeto escolhido, no menu ou nas abas, deixa só os cartões, as contagens e o pé dele, marcado nos dois lugares e com o nome no cabeçalho; "Todos" e "Quadro" voltam a todos, "Sua vez" também traz a coluna para a vista, e ao abrir é sempre "Todos" | passou, com o mouse e com o teclado | `board-page.test.ts`, "critério 34", e na janela, "critérios 18, 31, 34, 36 e 37" |
| 31 | com um projeto escolhido sem ninguém em "Sua vez", o texto diz "deste projeto" | passou | os mesmos, "critério 31" |
| 36 | o botão recolhe o menu, dá o espaço ao quadro e vira "Mostrar o menu lateral", com o foco nele e o filtro como estava | passou, com cliques de verdade na barra | os mesmos, "critério 36" |
| 37 | o projeto escolhido que fica sem cartão, ou some da lista, continua escolhido, com 0 e as colunas vazias | passou; neste teste, quem manda o quadro novo é o próprio teste | os mesmos, "critério 37" |
| 18 | filtrar e recolher não mudam nenhum arquivo das execuções, nem gravam a escolha | passou | na janela, "critério 18" |
| 38 | no menu só há os botões que funcionam, sem link nem campo, e a página não cita o que ainda não funciona | passou | `board-page.test.ts`, "critério 38: no menu só há botões, sem link nem campo, e a página não cita o que ainda não funciona" |
| 35 | as execuções com a mesma origem são um projeto, com o nome do último pedaço do caminho; a origem vem de `remote.origin.url` sem rede; sem origem, o nome e a pasta do `project.json`; dois projetos de mesmo nome ganham `beside`: o dono, depois o host, a pasta, ou `clone de <pasta>` | passou | `board.test.ts`, "quadro, critério 35, linha 1: as formas de um endereço do GitHub dão a mesma chave e o mesmo nome", "quadro, critério 35, linha 3: donos diferentes dão o dono como texto ao lado, e o host sai quando o dono empata", e `board-feed.test.ts`, "quadro, critério 35, linha 1: quatro clones da mesma origem, em formas diferentes, dão dois projetos, e os três primeiros cartões têm o mesmo project", "quadro, critério 35, linha 2: pasta que não é do git, pasta apagada, git init sem origem, .git/config ilegível e pasta comum dentro de outro repositório ficam com o nome do project.json, e sem beside; um vizinho com origem mantém a dele", e, no desenho, `board-page.test.ts`, "critério 35: o projeto com beside sai como loja (ana) no menu, no cartão e no title de Sua vez, e sem beside, com '' ou com '\n' não tem parênteses" |

### O que não deu para testar

- Origens fora do `github.com` com projetos de verdade: aqui só há origem nele. Os testes e os casos da prova as cobrem.
- O menu com as execuções de verdade, e o corte de um nome comprido nele: os dois só foram vistos no HTML e no CSS.
- O menu, as abas e o cabeçalho lado a lado com as telas aprovadas: só uma pessoa compara.
- Um leitor de tela dizendo qual projeto está marcado.

## O leitor que acompanha

A primeira de quatro partes da issue #99, só no leitor: com `--follow`, ele fica aberto enquanto a entrada estiver aberta, escreve o quadro logo e de novo quando uma execução nasce, muda ou some, e manda um sinal de vida a cada 5 s. A entrega é da execução `75fa40`, e os sete casos do ticket passaram na prova dela. No computador, 30 s com as execuções de verdade deram o primeiro quadro em 0,3 s, outro quadro só quando algo mudou, e o fim em 18 ms. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

A segunda parte, da execução `lbqn33`, só relê o `events.jsonl` que mudou: o leitor aberto guarda na memória o que leu, e compara o inode, o tamanho e a data. Os quatro casos do ticket passaram na prova dela. No computador, em 30 s com as execuções de verdade, o leitor gastou 1,26 s de processador, contra 2,15 s antes, e 164 MB de memória, contra 229 MB.

A terceira parte, da execução `0arufh`, faz o leitor aberto recomeçar quando acha um evento de tipo que não conhece: ele troca de programa no mesmo processo, com `process.execve`, e passa a usar o motor que está no disco. Cada execução só o faz recomeçar uma vez. Os três casos do ticket passaram na prova dela. No computador, com o motor atualizado no disco, uma execução ilegível voltou a aparecer certa em 0,9 s, com o mesmo número de processo.

A quarta parte é a da janela, feita em sessão, porque a prova pede o Electron: o processo principal abre o leitor com `--follow`, lê a saída dele linha a linha e manda cada quadro à página. A entrada do leitor fica aberta enquanto a janela existe, e é por ela que ele termina se o aplicativo morre. Se o leitor termina ou manda uma linha que a janela não entende, ela diz por quê; [tentar de novo](#o-quadro-velho) é da issue #100. Com a janela aberta por 10 min sobre as execuções de verdade, cerca de 60 cartões, os processos dela gastaram 0,3 s de processador e não cresceram; o leitor gastou 28 s, perto de 5% de um núcleo, e a memória dele foi de 117 a 218 MB.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 7 | um evento de tipo que o motor não conhece faz o leitor aberto recomeçar, uma vez por execução, com o motor do disco e a mesma entrada e saída; um registro estragado de outro jeito não faz; sem o Node ou o script no disco, ele segue com o motor que tem | passou | `board-feed.test.ts`, os seis testes entre "quadro, critério 7: só um evento inteiro de tipo desconhecido leva o dado no erro, e o texto não muda" e "quadro, critério 7: aberto diante de um evento desconhecido, o leitor recomeça antes do primeiro quadro" |
| 39 | o leitor escreve outro quadro em até 2 s depois de uma execução nascer, mudar ou ser apagada; sem argumento, escreve uma vez e sai; outro argumento é recusado | passou, no que toca o leitor | `board-feed.test.ts`, os três com "quadro, critério 39" no começo do nome |
| 40 | a execução cujo condutor morre, até com `kill -9`, vai para `you` em até 2 s, sem nenhum evento gravado | passou, no que toca o leitor | "quadro, critério 39: o leitor aberto escreve o quadro logo e a cada mudança em até 2 s (quadro, critério 40 e quadro, critério 41)" |
| 41 | enquanto nada muda, não relê nenhum arquivo de eventos nem escreve outro quadro, e a hora do quadro não conta como mudança; o que muda fora dos eventos aparece em até 2 s; o sinal de vida sai a cada 5 s | passou, no que toca o leitor | `board.test.ts`, os três com "quadro, critério 41", e `board-feed.test.ts`, "quadro, critério 41 e quadro, critério 42: uma linha pela metade não mostra o evento novo, e o sinal de vida só tem v, type e at", "quadro, critério 41: o leitor aberto só relê a execução cujo inode, tamanho ou data mudou, e tenta de novo a que não abriu" e "quadro, critério 41: sem reler os eventos, o leitor aberto mostra em até 2 s o condutor que morre, a fila, o machine.json, a dependência que entra na partida e o tempo que anda" |
| 42 | um evento pela metade não aparece, e entra na leitura seguinte à em que a linha se completa | passou, no que toca o leitor | o mesmo teste de `board-feed.test.ts` do 41 |
| 46 | com a entrada fechada, o leitor termina com 0 em até 2 s; com só a saída fechada, em até 6 s; nos dois, sem erro | passou, no que toca o leitor | `board-feed.test.ts`, os dois com "quadro, critério 46" |
| 39 | na janela, uma execução que nasce, muda de coluna ou some aparece em até 2 s, sem perder o projeto escolhido, a rolagem do quadro, da coluna, do menu e das abas, o foco nem o texto selecionado; uma linha em pedaços, com caractere partido, é lida inteira | passou, em até 1 s | janela, "critérios 13, 39, 40 e 46", e `reader.test.ts`, "critério 39" |
| 40 | na janela, a execução cujo condutor morre com `kill -9` vai para "Sua vez" em até 2 s | passou, em 1 s | janela, o mesmo teste |
| 46 | fechar a janela, ou matar o aplicativo com `kill -9`, encerra o leitor em até 2 s, sem deixar processo nem mexer nas execuções | passou | janela, "critério 46", e `reader.test.ts`, "critério 46" |
| 13 | abrir de novo com a janela aberta não abre outro leitor | passou | janela, "critérios 13, 39, 40 e 46" |

### O que falta no leitor que acompanha

- Reabrir o leitor que terminou, como quando o motor do disco não abre no meio de uma atualização: é da issue #100, [logo abaixo](#o-quadro-velho).

### O que não deu para testar

- A janela e o leitor abertos por horas: foram medidos 10 min.
- Uma seleção ou um foco num cartão que muda de lugar: o elemento é o mesmo, mas o Chromium pode desfazê-los ao movê-lo.

## O quadro velho

A issue #100: a janela diz quando o quadro pode estar velho, e tenta de novo quando o leitor termina. O que ela mostra sai de uma função pura, `app/src/news.ts`, a partir do que chegou do leitor e da hora de cada notícia; `app/src/watch.ts` guarda os relógios e abre outro leitor depois do fim do anterior. Nada em `src/` mudou.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 43 | com mais de 10 s sem notícia, o quadro fica, e no alto aparece "Sem notícias do Ovenbird desde HH:MM. O quadro pode estar velho."; com 10 s exatos, não; a primeira notícia o tira; mudar a hora do computador não o cria nem esconde; ele empurra o quadro, sem cobrir nada nem tirar o foco | passou | `news.test.ts`, `watch.test.ts` e `board-page.test.ts`, "critério 43", e na janela, "critérios 43, 44 e 46" |
| 43 | um leitor preso, vivo e calado, só traz o aviso: não é morto nem trocado | passou, 16 s calado | janela, "critérios 43, 44 e 46" |
| 44 | o leitor que termina traz o aviso na hora, e outro abre 5 s depois de cada fim, até um responder; nunca há dois | passou | `news.test.ts`, "critério 44", `watch.test.ts`, "critérios 44 e 45", e na janela, "critérios 43, 44 e 46": cada leitor anota, ao abrir, se outro ainda vive |
| 44 | sem nenhum quadro, "Não consegui ler as execuções: <erro>. Tentando de novo.", no lugar dele | passou | `news.test.ts`, "critério 44", e na janela, "critério 1: quando o leitor falha" e "critérios 44 e 45" |
| 45 | outra versão do contrato, ou uma linha que a janela não entende, tira o quadro, diz "A janela e o motor são de versões diferentes. Feche, rode npm run build em app/ e abra de novo.", encerra o leitor e não abre outro; morrer no meio de uma linha não conta | passou | `news.test.ts`, "critério 45", `reader.test.ts`, "critério 1", e na janela, "critérios 44 e 45" |
| 46 | fechar a janela cancela a tentativa marcada | passou | `watch.test.ts`, "critérios 44 e 45", e na janela, "critério 46" |

### O que não deu para testar

- O computador que dorme e acorda: o aviso pode aparecer por um instante, até o próximo sinal de vida.
- A leitura do aviso por um leitor de tela de verdade. O teste confere o `role="status"` e que o foco não muda.

## O rodapé

A primeira de três partes da issue #101, só no leitor: o quadro traz o campo `slots`, com as vagas ocupadas e o total de agente e de prova. A janela o mostra desde a terceira parte. A entrega é da execução `7lbntm`, e os quatro casos do ticket passaram na prova dela. No computador, com duas execuções andando, as vagas saíram iguais ao que `ovenbird status` mostrava. Os testes que rodaram na revisão estão em [review.md](../.specs/features/janela-e-quadro/review.md).

A segunda parte, da execução `rh64m9`, traz o campo `today`, com o gasto dos agentes desde a meia-noite da máquina, em todas as execuções, e `at_least` quando falta gasto na conta. A janela também o mostra desde a terceira parte. Os cinco casos do ticket passaram na prova dela. No computador, com as execuções de verdade, o total saiu igual à soma dos registros feita por outro caminho.

A terceira parte, na janela, da execução `3fizyv`, põe o pé no menu: uma linha para cada tipo de vaga, `Agentes: 2 de 3 vagas`, e uma para o gasto de hoje, `US$ 4,25 hoje`, com `ao menos` quando falta conta. Com o `machine.json` inválido, as vagas viram uma linha com o erro, e a mensagem vai no `title`. O leitor da janela recusa o quadro com `slots` ou `today` de outro tipo. Os testes de `app/tests/board-page.test.ts` e `app/tests/reader.test.ts` passaram na caixa: `npm --prefix app run check` rodou 150 testes, com 145 passando, 0 falhando e 5 pulados (os de `install.test.ts`, que pedem o bwrap ou não rodam como administrador). Os testes do Electron, em `app/tests/window.ts`, não rodaram na caixa, porque pedem o Electron instalado e uma tela; o texto esperado de dois deles mudou.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 47 | uma vaga conta quando tem dono vivo, até o total; sem a pasta, 0 de 3 e 0 de 2; um `ovenbird ticket` que usa uma vaga conta; se as vagas não podem ser lidas, `slots` não vem, e o resto do quadro segue | passou no leitor; no desenho, passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 47" no nome; `board-page.test.ts`, "critério 47" e "critérios 47 e 49", com o texto das linhas; `reader.test.ts`, os dois com "critérios 47, 48, 49 e 50" |
| 48 | com `machine.json` inválido, o erro dele vai no lugar das vagas, e os cartões seguem | passou no leitor; no desenho, passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 48" no nome; `board-page.test.ts`, "critérios 48 e 49" e "critérios 17 e 48"; `reader.test.ts`, os dois com "critérios 47, 48, 49 e 50" |
| 49 | o gasto de hoje soma o que foi gravado desde a meia-noite local, também nas canceladas e nas que estão fora do quadro; o preparo do ticket conta no dia em que a execução nasceu; a meia-noite vale também em dias de 23 e de 25 horas | passou no leitor; no desenho, passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 49" no nome; `board-page.test.ts`, "critério 49", "critérios 47 e 49" e "critérios 48 e 49"; `reader.test.ts`, os dois com "critérios 47, 48, 49 e 50" |
| 50 | falta gasto quando uma execução com gasto ou queda de hoje está incompleta, quando uma ilegível foi escrita hoje, ou quando um gasto gravado não é um número de zero para cima; o passo que está rodando não conta | passou no leitor; no desenho, passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 50" no nome; `board-page.test.ts`, "critério 50"; `reader.test.ts`, os dois com "critérios 47, 48, 49 e 50" |

### O que falta no rodapé

- Rodar `npm --prefix app run check:window` fora da caixa, porque o texto esperado de dois testes mudou (o "critério 8" e o do filtro) e eles não rodaram aqui.

### O que não deu para testar

- Um `ovenbird ticket` de verdade ocupando uma vaga: o teste usa uma entrada igual à dele.
- O rodapé lado a lado com as telas aprovadas: só uma pessoa compara.
- O texto que aparece ao parar o ponteiro sobre o gasto e sobre o erro do `machine.json`: só uma pessoa vê.
- A lista de projetos rolando sem cobrir o rodapé, na janela de verdade.
- As vagas e o gasto comparados com o `ovenbird status`, no computador, com as execuções de hoje.
