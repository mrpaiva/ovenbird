# Os critérios da fatia Janela e quadro

Estão aqui os critérios da issue #93, conforme a [spec](../.specs/features/janela-e-quadro/plan.md). A primeira parte trouxe 14, 15, 16, 20, 21 e o tamanho inicial do 12; a segunda, 11, 13 e o resto do 12, menos a coluna que rola sozinha, que vem com as colunas, na issue #95.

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
| 15 | sem isolamento, não abre, e diz onde está o conserto | passou com o Electron de verdade, sem perfil e sem a permissão: ele se recusou a abrir, e a mensagem saiu. Que o perfil resolve, está provado no Ubuntu 24.04; o 26.04 está em [O que não deu para testar](#o-que-não-deu-para-testar) | `critério 15`, em `app/tests/` |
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

- **O perfil do AppArmor no Ubuntu 26.04 (15).** No 24.04 ele funciona: em 2026-12-30, na [rodada 52759798076](https://github.com/mrpaiva/ovenbird/actions/runs/52759798076), a tarefa `janela` rodou o script de verdade, o Electron de `/opt` abriu com o nome do perfil, e uma cópia dele, sem perfil, não abriu. No 26.04, falta o dono do projeto rodar o script de [app/README.md](../app/README.md#isolamento) e o `npm start`, num terminal comum. Numa sessão do aplicativo do Claude, o Electron abre isolado mesmo sem o perfil, e isso não prova nada.
- **A janela na tela de uma pessoa,** em Wayland: as cores e as letras; minimizar, maximizar, arrastar e mudar o tamanho pelas bordas (11, 12); e a janela vir para a frente na segunda abertura (13), que o sistema pode trocar por um aviso. Os testes usam uma tela virtual, em X11.
