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

A primeira parte da issue #94: o critério 3, o que o 18 pede do leitor e, do 7, a execução que não pode ser lida. A segunda parte traz os critérios 5 e 6, no que toca o leitor.

Resultado da primeira parte, de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Rodaram o typecheck, `tests/board.test.ts` (36 testes), `tests/board-feed.test.ts` (18) e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. A suíte inteira roda no CI. Os oito casos do ticket também passaram na prova do Ovenbird, na execução `fdktdh`.

O leitor rodou com as execuções de verdade de um computador: 33 cartões, e a coluna das três não entregues bate com o `ovenbird status`.

Resultado da segunda parte, de 2026-12-30: na entrega, rodaram no computador o typecheck, `tests/board.test.ts` (50 testes), `tests/board-feed.test.ts` (23) e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. Depois da revisão entrou mais um teste em `tests/board.test.ts`, e os dois arquivos do quadro passaram de novo. Os cinco casos do ticket passaram na prova do Ovenbird, na execução `t0gamf`. Com as execuções de verdade do mesmo computador: 35 cartões, nenhuma entrega antiga e 1 cancelada, que somam as 36 pastas.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 3 | o quadro é uma linha JSON, cada execução cai na coluna do passo atual, e o leitor só lê | passou | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 3:" no nome: por exemplo "quadro, critério 3: sem execução, o leitor escreve uma linha JSON com as listas vazias, e sai com 0" e "quadro, critério 3: a coluna de testes do projeto diz o mesmo que needsBaseline, em execuções vivas no plan não começado" |
| 5 | a entrega fica em `delivered` por 7 dias, ou enquanto não foi avaliada ou tem recusa ou defeito sem caso; o cartão traz o texto da avaliação; cada coluna tem a sua ordem | passou, no que toca o leitor | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 5:" no nome: por exemplo "quadro, critério 5: uma entrega aceita aparece em 7 dias exatos, e sai 1 ms depois, contada em old" e "quadro, critério 5: as oito execuções do caso ordem saem na ordem da tela" |
| 6 | o que ficou fora do quadro é contado em cada projeto, `old` e `cancelled`, também quando é 0; cartões mais contas são as pastas de execução | passou, no que toca o leitor | `board.test.ts` e `board-feed.test.ts`, com "quadro, critério 6:" no nome: por exemplo "quadro, critério 6: cada projeto conta as suas entregas antigas e canceladas; um sem nada fora sai com 0 e 0" |
| 7 | a execução que não pode ser lida fica em `you` e não esconde as outras; sem título, o identificador; sem projeto, `projeto desconhecido` | passou | `board.test.ts` e `board-feed.test.ts`: por exemplo "quadro, critério 7: um events.jsonl ilegível fica em you, com o título e o projeto dela, e as outras aparecem" |
| 18 | o leitor não cria, não muda e não apaga nada em `.local` nem `.config` | passou | `board-feed.test.ts`: "quadro, critério 18: com execuções vivas, sem condutor e um arquivo em .config, nada em .local nem .config muda" e "quadro, critério 18: num mundo sem as pastas do Ovenbird, o leitor não as cria" |

O critério 18 só entra aqui na parte do leitor.

### O que falta no leitor

- O desenho na tela do texto da avaliação e do pé de "Entregue" (o "Fora do quadro: N entregas antigas e N canceladas") é de outra issue.
- Terceira parte: a espera que precisa da pessoa, sem ser uma pergunta.
- Issue #99: acompanhar mudanças, com o leitor aberto enquanto a entrada estiver aberta. Hoje ele escreve uma vez e sai.

## A página do quadro

A primeira de duas partes da issue #95: só a página, com o quadro recebido pronto. A janela ainda não liga o leitor a ela, então mostra "Lendo as execuções…". A segunda parte liga o leitor à janela.

Resultado de 2026-12-30, com Node 24.18.0, na caixa sem internet. Rodaram `npm --prefix app run check` (tipos, build e os testes do aplicativo: 55 testes, 50 passaram, 5 pulados pelo `bwrap`, que não roda aqui, e 0 falharam), `npm run typecheck` e a conferência das sabotagens. Dos 55, 27 são de `app/tests/board-page.test.ts`, e todos passaram.

Não rodaram nesta caixa: `npm --prefix app run check:window`, que abre o Electron (inclui o teste do título em `app/tests/window.ts`, que mudou), e `node --test tests/app-boundary.test.ts tests/a3-claude.test.ts tests/a7-tickets.test.ts`, que o `AGENTS.md` pede e que não estão na lista da caixa. O `app-boundary` precisa rodar fora dela.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 2 | seis colunas, nesta ordem, com desenho, nome e contagem; `counted` falso aparece e não conta; cartão como `article`, sem ar de clicável | passou | `board-page.test.ts`, "critério 2": "as seis colunas na ordem, com os oito cartões do caso seis-colunas" e "o article não tem botão, link, role, tabindex nem title" |
| 8 | sem quadro, "Lendo as execuções…" e nenhuma coluna; sem projeto, "Nenhum projeto ainda" embaixo do logo | passou | `board-page.test.ts`, "critério 8" |
| 9 | desenhos, medidas, barra e menu, e o magenta só em "Sua vez" (cores e medidas, não o visual) | passou no que o HTML e o CSS dizem | `board-page.test.ts`, "critério 9": os desenhos, as medidas e o magenta |
| 10 | as cores da tabela, no claro e no escuro | passou no CSS | `board-page.test.ts`, "critério 10": cada linha da tabela |
| 12 | a grade de seis colunas, 1160 px de largura mínima, a coluna que rola sozinha com nome e contagem fixos | passou no CSS e no HTML | `board-page.test.ts`, "critério 12" e "critério 9: o quadro rola na horizontal" |
| 17 | título e projeto com HTML saem como texto; quebras e controles viram um espaço; não há `dangerouslySetInnerHTML` em `app/src/` | passou | `board-page.test.ts`, "critério 17" |
| 31 | "Sua vez" vazia mostra o ninho e os dois textos; com cartão, ou só com cartão fora da contagem, não mostra; com todos os projetos à vista, a mesma coluna | passou | `board-page.test.ts`, "critério 31" |

### O que não deu para testar

- **`npm --prefix app run check:window`** não rodou na caixa, porque abre o Electron. Isso inclui o teste do título em `app/tests/window.ts`, que agora espera `ovenbird Lendo as execuções…`.
- **O critério 9 inteiro**, que só uma pessoa confere: comparar a janela com `captures/quadro-claro.png` e `captures/quadro-escuro.png`. Os testes conferem o CSS e o HTML, não o que aparece na tela.
- **A troca de tema com a janela aberta (10)** e **a coluna rolando na tela (12)**: só dá para ver na janela. Ficam para quando a segunda parte da #95 ligar o leitor.
