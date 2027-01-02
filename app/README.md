# A janela do Ovenbird

Um quadro com as execuções de todos os projetos, cada uma na etapa em que está. No menu ou nas abas, um clique num projeto mostra só o que é dele, e o botão no alto, à esquerda, recolhe o menu; nada disso é gravado, e a janela abre sempre com todos. Ele acompanha sozinho: o que muda numa execução aparece em até 2 s, sem perder o projeto escolhido nem a rolagem. No pé do menu ficam as vagas de agente e de prova em uso e o gasto de hoje, estimado a preço de API. Se ela ficar mais de 10 s sem notícia do leitor das execuções, ou se ele parar, um aviso no alto diz desde que horas o quadro pode estar velho, e some sozinho na primeira notícia. Só Linux, em x86_64.

Um clique num cartão, ou Enter com o foco nele, abre o painel da execução sobre o quadro: o resumo do ticket, os passos, a tabela dos casos com o que cada prova viu, o que fica de fora e o ticket inteiro. Um texto cortado em quatro linhas abre com um clique. "Fechar o painel", Esc ou um clique no quadro escurecido voltam ao quadro como ele estava; em "Sua vez", as setas levam à pergunta anterior e à próxima. O painel também acompanha sozinho e avisa quando pode estar velho.

Num ticket que espera aprovação, o painel traz a caixa "Sua vez", com "Aprovar e começar", a escolha do caminho, quando há, e "Ler o ticket de novo", para depois de editar o arquivo. Quem grava é o motor, que recusa se a execução mudou desde o que você leu; a caixa mostra a recusa com as palavras dele. Depois do sim, a execução segue sem a janela.

Numa pergunta, a caixa traz uma linha por resposta que o motor aceita. As teclas de 1 a 9 levam o foco a ela, e Enter ou um clique responde. O que você escreve em "Ou escreva do seu jeito" vai com a resposta escolhida; "Enviar", ou Ctrl+Enter, usa a que a linha debaixo do campo diz. O texto fica até o motor o gravar, também com o painel fechado, mas não com a janela fechada.

Numa parada por tempo ou gasto, o painel mostra quanto já foi usado de cada limite, e o botão diz o que libera, como "Retomar com mais 30 min". Numa queda ou falha, um aviso diz o que houve, e "Retomar deste passo" não abre limite novo. No que a janela não resolve, a caixa mostra o comando do terminal.

Toda execução que espera você tem "Cancelar a execução", que abre uma confirmação: nada é pedido até o botão vermelho, e Esc, "Voltar" ou um clique fora a fecham. Numa nova prova, o botão é "Abandonar a nova prova", e a entrega de antes volta a valer. Uma execução que ainda está rodando se cancela no terminal, com `ovenbird cancel`.

## Abrir

Precisa do Node 24 e do passo de [Isolamento](#isolamento), uma vez. Depois, em `app/`:

```bash
npm ci && npm run build
```

```bash
npm start
```

O terminal fica preso à janela até ela fechar. Com a janela já aberta, um segundo `npm start` a traz para a frente e sai. Os dados do Electron ficam em `~/.config/ovenbird-app`.

## Isolamento

A janela mostra texto de issues e de agentes. O Chromium isola a página do resto do computador, e o Ovenbird não abre sem isso. O Ubuntu, desde o 23.10, só deixa um programa se isolar assim se o administrador der a ele um perfil do AppArmor.

Num terminal comum, na pasta do repositório:

```bash
sudo bash app/instalar-electron.sh
```

O script baixa o Electron, confere a soma dele, põe em `/opt/ovenbird-electron/<versão>` e instala o perfil [ovenbird-electron](apparmor/ovenbird-electron), que vale só para esse programa. Serve para todos os clones. Rode de novo quando a versão do Electron mudar no `package.json`.

A pasta é do administrador para que nenhum agente troque o programa que tem a permissão.

Para desfazer:

```bash
sudo bash app/instalar-electron.sh desfazer
```

Se a mensagem continuar depois de instalar, confira se o perfil está ativo. Este comando precisa escrever `ovenbird-electron (unconfined)`:

```bash
sudo grep ovenbird-electron /sys/kernel/security/apparmor/profiles
```

Um terminal aberto de dentro de um programa que já tem essa permissão, como o aplicativo do Claude, passa mesmo sem o perfil. Teste num terminal comum.

## Quando o quadro não aparece

"Não consegui ler as execuções: <erro>. Tentando de novo." quer dizer que o leitor do quadro falhou, e que a janela abre outro a cada 5 s. "A janela e o motor são de versões diferentes." quer dizer que o repositório mudou depois do último `npm run build`: feche, rode-o em `app/` e abra de novo. A janela o abre com o mesmo Node do `npm start`. Para ver o erro inteiro, rode na raiz do repositório:

```bash
node src/board-feed.ts < /dev/null
```

No painel, a mesma falha diz "Não consegui ler a execução: <erro>. Tentando de novo.", e o leitor dele é `node src/run-feed.ts <execução>`.

## Mudar o aplicativo

`npm run check` confere os tipos, compila e roda os testes que não abrem janela.

`npm run check:window` abre o Electron de verdade numa tela virtual, e precisa do `xvfb-run`, do `openbox` e do `xdotool`, que clica nos botões. Usa o Electron de `/opt`. Sem ele, dá para usar o que o npm baixa, mas aí o perfil não é provado, e dois testes são pulados:

```bash
npx install-electron && OVENBIRD_APP_ELECTRON=node_modules/electron/dist npm run check:window
```

A variável só vale para os testes. O `npm start` abre sempre o de `/opt`, e nenhuma opção nem variável chega ao Electron para desligar o isolamento.

`npm run photo` monta o aplicativo e tira de novo as fotos da janela que o README mostra e as grava em `docs/imagens/`, com execuções de exemplo numa pasta temporária. Rode-o quando a janela mudar. Precisa do mesmo Electron e do `xvfb-run`, e aceita a mesma variável.

| Arquivo | Papel |
| --- | --- |
| `start.mjs` | confere o Node e chama `src/start.ts` |
| `src/start.ts` | abre o Electron e diz por que a janela não abriu |
| `src/main.ts` | roda no Electron: cria a janela, abre o leitor do quadro e o da execução que a página pede, entrega ao motor a resposta da pessoa, e fecha tudo o que a página não usa |
| `src/reader.ts` | abre o leitor do quadro e o do painel, `src/board-feed.ts` e `src/run-feed.ts` do motor, com o Node da pessoa, deixa-os abertos e confere cada linha deles |
| `src/order.ts` | abre o programa do pedido, `src/run-order.ts` do motor, solto da janela e com o ambiente da pessoa, e diz se ele aceitou, recusou ou não respondeu; `orderFrom` confere se o pedido da página cabe no que o painel ofereceu |
| `src/news.ts` | do que chegou do leitor e da hora, o que a janela mostra: o quadro ou a execução, o aviso de que pode estar velho ou o erro |
| `src/watch.ts` | mede o silêncio do leitor e abre outro quando ele termina |
| `src/preload.ts`, `src/controls.ts` | o que passa entre a página e a janela: os botões da barra, o pedido de abrir uma execução, a resposta da pessoa, e o quadro e a execução, só de ida |
| `src/package.ts` | que endereço é do pacote, e que arquivo sai dele |
| `src/page/` | a página |
| `src/page/desk.ts` | de cada execução, o que a caixa "Sua vez" mostra: pedido a caminho, recusa, sem resposta ou uma leitura que mudou por fora, e o texto que a pessoa ainda não mandou |
| `src/page/stop-box.tsx` | a caixa da aprovação e a da pergunta |
| `instalar-electron.sh` | o passo do administrador |
