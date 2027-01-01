# Janela e quadro: as execuções de todos os projetos numa tela que só lê

**Approved**: 2026-12-29 - user: "Aprovar e publicar", em resposta a "Aprovar a spec da janela e quadro e publicá-la no GitHub?"
**Settled mid-build:** 2026-12-30 - "As telas já devem ser desenvolvidas em paralelo quando a issue permitir. Outra coisa importante quero agora uma  PR por parte da issue se ela for dividida." A issue A sai em dois PRs: o primeiro traz 14, 15, 16, 20, 21 e o tamanho inicial do 12; o segundo, 11, 13 e o resto do 12
**Review:** pendente
**Fix pass:** pendente
**Break the plan:** round 1 - critical: 0, high: 6, todos aceitos - a caixa da prova não deixa o Chromium isolar as páginas, e a #77 não abriria esta janela (Q9); um leitor antigo mostraria como parada uma execução viva de um motor mais novo, e agora ele recomeça e a separa das paradas (7, 28, 50); com `machine.json` inválido, quem está na fila só anda com a pessoa, e vai para "Sua vez" (4, 29, 48); em Wayland, a janela pode não vir para a frente, e o comando agora diz que ela já está aberta (13); o perfil do AppArmor vale para um caminho, e cada clone teria o seu Electron, então ele fica numa pasta fixa (15, Q2); cada clone virava um projeto no filtro, e agora o que junta é o repositório de origem (33, 35, Q10)

Escrita sobre a `main` em `fed67ab`. É a fatia 1 das nove do plano da interface. Vem depois das ondas 2 e 3 da fatia Paralelo e da issue #76 (monólito modular), menos as issues A e B, que só criam arquivos novos e andam antes da #76. A prova de tela (#77) vem logo depois e usa esta janela. O que depende de código que ainda não existe está marcado com a issue.

## Problem

Hoje só se sabe o que o Ovenbird está fazendo digitando `ovenbird status`, uma execução de cada vez ou numa lista de texto. Com várias execuções em projetos diferentes, a pessoa precisa lembrar de perguntar, e uma pergunta parada só aparece para quem viu a notificação ou rodou `ovenbird pending`. A fonte não traz medida desse custo.

Outra coisa falta por baixo: nenhum programa consegue acompanhar o motor sem ler texto de terminal. O `status --json` é uma foto, e não avisa quando algo muda.

Quando isto ficar pronto, a pessoa abre um aplicativo e vê, sem digitar nada, em que etapa está cada execução de todos os projetos, qual espera por ela, há quanto tempo e por quê. Para responder, ela ainda usa o terminal: esta fatia só lê.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| A janela responder, aprovar, retomar, gastar ou gravar numa execução | o leitor só importa funções de leitura; da entrada, ele só percebe o fim; a janela não tem canal de ordens para o motor | 18, 32 |
| Uma execução sumir em silêncio | a função que escolhe a coluna cobre todos os estados, com um destino para o desconhecido; o que fica fora do quadro é contado no pé de "Entregue" | 5, 6, 7 |
| Texto de issue, ticket ou agente rodar como código, abrir página ou alcançar arquivos | React escreve texto, nunca HTML; a página não tem Node, não navega, não abre janela e só carrega o que veio no pacote | 16, 17 |
| Abrir porta ou usar a rede | o motor fala pela saída padrão de um processo filho; a sessão do Electron recusa todo pedido que não seja dos arquivos do pacote, e tem o corretor ortográfico desligado | 16 |
| Fechar ou derrubar a janela parar uma execução | o leitor não é pai de condutor nenhum, e não pega trava | 19, 46 |
| Rodar sem o isolamento do Chromium no computador da pessoa | nenhum caminho do código de `app/` passa `--no-sandbox`; sem isolamento, a janela não abre e diz o que fazer. A exceção é a caixa da prova, que já isola, e quem a abre é a #77 (Q9) | 15 |
| Um quadro velho parecer atual, ou uma execução viva parecer parada | o leitor dá sinal de vida a cada 5 s, e sem notícia por mais de 10 s a janela avisa; diante de um evento que não conhece, o leitor recomeça com o motor que está no disco | 7, 43, 44 |
| O aplicativo gravar na pasta de configuração ou de estado do motor | a pasta do Electron é trocada antes de qualquer outra coisa, para um nome só dela | 18 |
| O motor ganhar dependência em execução ou etapa de build | o aplicativo tem `package.json` próprio, e um teste vigia os imports nos dois sentidos | 21 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| O Electron guarda os dados em `~/.config/<nome do app>`, junto com o cache do Chromium, e o caminho pode ser trocado antes de abrir. Com o nome "ovenbird", cairia na pasta de configuração do motor | doc | [app](https://github.com/electron/electron/blob/main/docs/api/app.md), lida em 2026-12-29 |
| A página fica isolada por padrão desde o Electron 20, e perde o isolamento se receber acesso ao Node | doc | [sandbox](https://github.com/electron/electron/blob/main/docs/tutorial/sandbox.md), lida em 2026-12-29 |
| Páginas locais devem vir de um protocolo próprio, e não de `file://`, que alcança todos os arquivos da máquina | doc | [segurança](https://github.com/electron/electron/blob/main/docs/tutorial/security.md), item 18, lida em 2026-12-29 |
| No Linux, o corretor ortográfico baixa dicionários da internet, a não ser que seja desligado | doc | [corretor](https://github.com/electron/electron/blob/main/docs/tutorial/spellchecker.md), lida em 2026-12-29 |
| Desligá-lo só na janela, com `spellcheck: false`, não impede o download: ele parte da sessão, e a recusa de pedidos do aplicativo não o vê | sandbox | 2026-12-30: o registro de rede do Electron 45.8.2 mostrou `redirector.gvt1.com/edgedl/chrome/dict/pt-br-3-0.bdic` ao abrir. Com `setSpellCheckerEnabled(false)` na sessão, nenhum endereço |
| No X11, uma janela do tamanho exato da tela abre com 1 pixel a menos em cada lado | sandbox | 2026-12-30: 1279 × 719 numa tela virtual de 1280 × 720 |
| A janela sem a barra do sistema aceita botões próprios; em Wayland, o programa não escolhe a posição da janela, e "minimizada" não é um estado que dê para conferir | doc | [BrowserWindow](https://github.com/electron/electron/blob/main/docs/api/browser-window.md), lida em 2026-12-29 |
| Em Wayland, um programa não consegue sempre se pôr na frente: o sistema pode só avisar | doc | a mesma página, em `win.focus`, lida em 2026-12-29 |
| `ELECTRON_OVERRIDE_DIST_PATH` faz o pacote `electron` usar um programa guardado noutra pasta | doc | código do pacote 45.8.2, `index.js`, linhas 30 e 31, lido em 2026-12-29 |
| Dentro de uma caixa do `bwrap`, o Chromium não consegue se isolar, e o Electron não abre | sandbox | 2026-12-29, nesta máquina: o Electron 45.8.2 terminou com o erro do isolamento dentro de um `bwrap --unshare-all`, e `unshare -Ur` foi negado ali. Não foi a caixa exata do Ovenbird, que tem mais opções. `src/sandbox.ts` já registra que um `bwrap` dentro de outro falha |
| O tema claro ou escuro do sistema chega à página por `prefers-color-scheme` | doc | [modo escuro](https://github.com/electron/electron/blob/main/docs/tutorial/dark-mode.md), lida em 2026-12-29 |
| O pacote `electron` 45.8.2 não baixa o programa na instalação, e sim no primeiro uso ou com o comando `install-electron` | doc | registro do npm, consultado em 2026-12-29: sem `postinstall`, e com esse comando no pacote |
| Desde o Ubuntu 23.10, um Chromium baixado precisa de um perfil do AppArmor, ou do auxiliar com permissão especial, para isolar as páginas | doc | [Chromium](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md), lida em 2026-12-29. No Ubuntu 26.04 do dono do projeto, a restrição está ligada |
| Sem perfil do AppArmor, o Electron 45.8.2 se recusa a abrir num terminal comum do Ubuntu 26.04 | sandbox | 2026-12-29, com a etiqueta `unconfined`, a dos terminais: `FATAL:sandbox/linux/suid/client/setuid_sandbox_host.cc:172] The SUID sandbox helper binary was found, but is not configured correctly. Rather than run without sandboxing I'm aborting now.`, saída 133 (SIGTRAP), antes de rodar qualquer código do aplicativo |
| Com permissão para criar o isolamento (`userns`), ele abre isolado, em Wayland, sem opção nenhuma | sandbox | 2026-12-29, com a etiqueta `claude-desktop`, cujo perfil dá essa permissão: a página ficou em namespaces próprios de usuário, processos e rede, com `Seccomp: 2`, `NoNewPrivs: 1` e nenhuma capacidade; `typeof require` e `typeof process` deram `undefined` |
| Um programa aberto de dentro do aplicativo do Claude herda essa permissão, e um terminal comum não | sandbox | 2026-12-29: `unshare -Ur true` saiu com 0 num e com 1 no outro. Por isso, um teste do isolamento feito numa sessão do aplicativo passa mesmo sem o perfil |
| O perfil próprio do Ovenbird, para `/opt/ovenbird-electron/45.8.2/electron`, deixa o Electron abrir isolado num terminal comum | assumed | Q11: a primeira prova é a tarefa `janela` do CI, em Ubuntu 24.04; no 26.04, a do dono do projeto. Aqui só a sintaxe foi conferida, com `apparmor_parser --skip-kernel-load`. Tem a mesma forma dos perfis do Chrome e do VS Code que vêm no Ubuntu. Instalá-lo pede a senha de administrador |
| Um processo do Node 24, filho do Electron, enxerga em `/proc/locks` a trava de outro processo | sandbox | 2026-12-29, com um `flock` vivo e o `isLocked` de `src/lock.ts`: `true` com a trava presa, `false` num arquivo sem trava e `false` depois de solta. Visto como filho da janela isolada, com a etiqueta do Claude, e num terminal comum com `ELECTRON_RUN_AS_NODE=1`, que não abre o Chromium |
| O Node 24 não executa arquivos `.tsx` | doc | [TypeScript no Node](https://nodejs.org/api/typescript.html), lida em 2026-12-29. Por isso a janela precisa de build, e o motor não |

## Shape

Reaproveita `listRuns`, `viewRun`, `computeState`, `measureTimes`, `reviewState`, `caseLine` e as regras de `pending`; não grava estado novo. As regras que decidem o que a pessoa vê (coluna, ordem, textos, contas) ficam numa função pura do motor, `board`, com teste em `tests/`. No aplicativo ficam só o filtro, os avisos de quadro velho e o desenho, com testes em `app/tests/`.

1. `start` (door 2) - roda no Node 24 da pessoa, confere a versão e abre o Electron, dizendo a ele qual é esse Node
2. `main` (door 2) - cria a janela isolada e abre o leitor com aquele Node, e não com o do Electron
3. `board-feed` (new) - a cada 1 s vê o que mudou e relê só isso, por `store` (exists) e `lock` (exists)
4. `board` (new) - decide coluna, ordem, textos e contas, sem ler disco nem relógio
5. `board-feed` (new) escreve uma linha JSON na saída padrão (door 1), só quando o quadro muda, e um sinal de vida
6. `main` (door 2) confere a versão da linha e a entrega à página por um canal de mão única
7. `page` (door 2) - filtra por projeto e desenha

```mermaid
flowchart TD
    A["1. start (door 2): Node 24 da pessoa"] --> B["2. main (door 2): Electron"]
    B -->|abre com o Node da pessoa| C["3. board-feed (new): a cada 1 s"]
    C -->|só leitura| D["store (exists) e lock (exists): execuções no disco"]
    D --> E["4. board (new): coluna, ordem, textos, contas"]
    E -->|5. linha JSON, door 1| F["6. main (door 2): confere a versão"]
    F -->|mão única| G["7. page (door 2): filtro e desenho"]
```

Os nomes `board` e `board-feed` são do motor, em `src/board.ts` e `src/board-feed.ts`, até a #76 definir a pasta deles. O leitor é um processo à parte porque `src/launch.ts` abre o condutor com `process.execPath`: dentro do Electron, esse programa seria o Electron. Esta fatia não abre condutor, mas a fatia 4 vai abrir pelo mesmo caminho.

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | nada muda de sentido. "Sua vez" é menor que o `pending`: só o que está parado, sem casos em aberto nem avaliações |
| stored data | nada a migrar, e nada novo gravado |
| readers | o aplicativo passa a ler as execuções; `status`, `pending` e `stats` continuam iguais |
| shared code | none - nothing existing changes. `board` chama as funções que existem; se uma delas precisar ser exportada, o comportamento não muda |
| regras do repositório | o `AGENTS.md` muda (door 3), e o CI ganha uma tarefa para `app/` |

```mermaid
erDiagram
    PROJETO ||--o{ EXECUCAO : "tem"
    EXECUCAO ||--|{ EVENTO : "é calculada de"
    EXECUCAO ||--o{ TENTATIVA : "faz"
    TENTATIVA ||--o{ CASO : "prova"
    EXECUCAO ||--o| CARTAO : "aparece como"
```

New: nothing - read only. O cartão é calculado a cada leitura.

Uma execução anda assim entre as colunas:

```mermaid
stateDiagram-v2
    [*] --> SuaVez : ticket pronto para aprovar
    SuaVez --> NaFila : respondida, sem vaga ou à espera de outra
    SuaVez --> Prova : respondida, com vaga
    NaFila --> Prova : vaga de prova ou testador
    NaFila --> Codigo : vaga de agente
    NaFila --> Conferencia : vaga de prova ou revisor
    Prova --> Codigo : o defeito apareceu no código de hoje
    Codigo --> Conferencia : tentativa pronta
    Conferencia --> Codigo : voltou
    Conferencia --> Entregue : branch criada
    Prova --> SuaVez : pergunta, limite, falha ou queda
    Codigo --> SuaVez : pergunta, limite, falha ou queda
    Conferencia --> SuaVez : pergunta, limite, falha ou queda
    NaFila --> SuaVez : a espera precisa da pessoa, ou queda
    SuaVez --> Codigo : respondida, com vaga
    SuaVez --> Conferencia : respondida, com vaga
    SuaVez --> [*] : cancelada, só contada no pé
    Entregue --> NaFila : reprove (#44)
    Entregue --> [*] : avaliada há mais de 7 dias, só contada no pé
```

## Surface

None - nothing consumed outside. Não há rota nem comando novo do `ovenbird`. O aplicativo abre com `npm start`, em `app/`. O contrato entre o motor e a janela é a door 1.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. O contrato do quadro, uma linha JSON por mensagem | `{"v":1,"type":"board","at":"<ISO>","cards":[{"run","project","counted","title","column","review","line","rows":[{"label","cases":[{"id","mark"}]}],"back","foot","wait":{"since","ago","question","why"}}],"projects":[{"key","name","beside","cancelled","old"}],"slots":{"agent":{"busy","total"},"proof":{"busy","total"}},"today":{"usd","at_least"}}`; `{"v":1,"type":"alive","at":"<ISO>"}`; `{"v":1,"type":"problem","text":"<frase>"}`. `column` é `queue`, `proof`, `code`, `check`, `you` ou `delivered`; `mark` é `passed`, `failed` ou `unknown`. `cards` já vem na ordem da tela. `project` é a `key` do projeto; `counted` é falso só no caso do critério 7. `review` é o texto da avaliação, só em `delivered`; não vem numa entrega de exemplo sem avaliação. Com `machine.json` inválido, `slots` é `{"problem":"<mensagem do motor>"}`; se as vagas não podem ser lidas por outro motivo, `slots` não vem. Campo que não se aplica não vem | servidor local em HTTP: abre uma porta que qualquer programa da máquina alcança. Ler os arquivos dentro do Electron: roda o motor noutro Node, e a fatia 4 abriria o condutor com o programa errado |
| 2. O aplicativo em `app/`, com `package.json`, lockfile, `tsconfig.json` e build próprios | dependências: `electron`, `react`, `react-dom`, `esbuild`, `@types/react`, `@types/react-dom`, `@fontsource-variable/inter`, `@fontsource-variable/space-grotesk`, `@fontsource-variable/jetbrains-mono` (6.0.1), e, só para conferir os tipos, `typescript` e `@types/node`, com versão exata. `app/` importa do motor só com `import type`; o motor não importa de `app/` | workspace do npm na raiz: `npm ci` do motor passaria a instalar o Electron. Outro repositório: o contrato e a janela mudariam em PRs separados |
| 3. A regra nova do `AGENTS.md` | "**O motor e o aplicativo têm regras diferentes.** 'Sem build' e 'nenhuma dependência em execução' valem para o motor, em `src/`. O aplicativo, em `app/`, tem dependências e build próprios, importa do motor só tipos, e fala com ele por outro processo. O motivo: `src/launch.ts` abre o condutor com `process.execPath`, que dentro do Electron é o Electron." O comando de "Antes de entregar" ganha: "Se mexeu em `app/`, ou no contrato do quadro: `npm --prefix app run check`" | afrouxar a regra para o repositório todo: o motor perderia o que o faz rodar com um `git clone` |
| 4. A pasta de dados do aplicativo | `~/.config/ovenbird-app` | o nome padrão do Electron, "ovenbird": misturaria o cache do Chromium com a configuração do motor |

- Nothing else in this change is hard to reverse

## Criteria

Os textos entre aspas são os da tela, letra por letra. `N` é um número, e `<…>` é o que muda.

### S1: A janela abre e mostra cada execução na coluna certa (P1)

A pessoa abre o aplicativo e vê todas as execuções reais, cada uma na etapa em que está, no tema do computador.

**Acceptance Criteria**

1. WHEN a pessoa roda `npm start` em `app/`, já instalado e compilado, THEN the system SHALL abrir uma janela com o título "Ovenbird" e o quadro com as execuções de `~/.local/state/ovenbird/runs`, de todos os projetos
   - com 60 execuções gravadas, o quadro aparece em até 2 s depois de a janela abrir
2. The system SHALL mostrar seis colunas, nesta ordem, cada uma com ícone e contagem: "Na fila", "Prova", "Código", "Conferência", "Sua vez", "Entregue"
   - a contagem é a dos cartões da coluna, menos o caso do critério 7; coluna vazia mostra 0 e continua no lugar
3. WHILE uma execução está rodando the system SHALL escolher a coluna pelo tipo e pelo papel do passo atual, e nunca pelo nome dele

   | O que roda agora | Coluna |
   | --- | --- |
   | espera vaga (#39) com `machine.json` válido, ou espera outra execução sem precisar da pessoa (#46) | Na fila |
   | testes do projeto no código de partida; testador; prova no código antigo | Prova |
   | planejador; implementador | Código |
   | prova no código novo; revisor; entrega | Conferência |
   | script, num fluxo com implementador que ainda não começou nesta versão do ticket | Prova |
   | qualquer outro script | Conferência |
   | nada ainda: o próximo passo é de pessoa, ou o fim | a do último passo que não é de pessoa; sem nenhum, Na fila |

   - os testes do projeto estão rodando quando o próximo passo é de agente ou de prova, ainda não começou, e falta o resultado deles desde a última aprovação ou base nova, ou a evidência desse resultado sumiu; a coluna é Prova, seja qual for esse passo
   - um passo de implementador chamado `revisar` → Código; o fluxo de exemplo só com scripts → Conferência
4. IF uma execução está parada (pergunta, aprovação, limite, falha, condutor morto, fila presa por um `machine.json` inválido, ou espera de outra execução que só acaba com a pessoa) THEN the system SHALL mostrá-la em "Sua vez"
5. WHEN uma execução foi entregue THEN the system SHALL mostrá-la em "Entregue" enquanto não foi avaliada ou tem recusa ou defeito sem caso; depois disso, por 7 dias contados da entrega
   - a mais recente em cima; depois dos casos e antes do tempo: "Falta avaliar", "✓ Aceita", "Aceita com ajuste", "Aceita, com defeito depois" ou "Recusada", sem magenta
   - entregue há 6 dias e 23 h e aceita → aparece; há 7 dias e 1 h e aceita → não aparece; há 30 dias sem avaliação → aparece
   - entrega de exemplo sem avaliação segue a regra dos 7 dias e não traz "Falta avaliar"
   - nas outras colunas: em "Sua vez", a que espera há mais tempo em cima, com as ilegíveis no fim; em "Na fila", "Prova", "Código" e "Conferência", a criada primeiro em cima; empate, em qualquer coluna, pelo identificador da execução
6. The system SHALL contar no pé de "Entregue" o que ficou fora do quadro: "Fora do quadro: N entregas antigas e N canceladas"
   - 1 e 1 → "Fora do quadro: 1 entrega antiga e 1 cancelada"; só uma das partes → só ela; nenhuma → sem a linha
   - cartões mais os contados no pé é sempre igual ao número de pastas de execução
7. IF uma execução não pode ser lida, ou está num estado que `board` não conhece, THEN the system SHALL mostrá-la em "Sua vez", no fim da coluna, sem apagar as outras
   - antes disso, se o que impede a leitura é um evento desconhecido, o leitor recomeça uma vez, com o motor que está no disco
   - continua ilegível, mas com o condutor vivo → fica no fim da coluna, sem ponto magenta e fora da contagem, porque não está parada
   - sem dar para ler o projeto → "projeto desconhecido"; sem título → o identificador da execução
8. WHILE o primeiro quadro não chega the system SHALL mostrar "Lendo as execuções…"; IF não há execução nenhuma THEN the system SHALL mostrar as seis colunas vazias, o ninho em "Sua vez" e "Nenhum projeto ainda" no menu
9. WHEN a janela abre em 1440 × 900 com as execuções das telas aprovadas THEN the system SHALL mostrar o "Quadro" como nelas, no claro e no escuro, menos o que `## Differences from the source` listar: `captures/quadro-escuro.png` no escuro, `captures/quadro-claro.png` no claro
   - barra da janela com 40 px, menu com 244 px, Inter em 13 e 12 px, Space Grotesk só em "ovenbird", JetBrains Mono só no comando do critério 32, o logo no topo do menu
   - magenta só no ponto, na contagem e no tempo de espera de "Sua vez" ("há 17 min") e nos pontos dos projetos que esperam a pessoa
10. WHILE o computador está no tema claro the system SHALL usar o claro, e no escuro, o escuro; a troca vale com a janela aberta, sem reiniciar
11. WHEN a pessoa clica em "Minimizar", "Maximizar" ou "Fechar", na barra THEN the system SHALL minimizar, maximizar ou fechar; maximizada, o botão vira "Restaurar"; arrastar a barra move a janela
    - a página só pode dar essas três ordens, e o processo principal confere que vieram dela; desde a fatia [agir-na-janela](../agir-na-janela/plan.md), ela também pede para abrir uma execução que o quadro mostrou
    - os desenhos dos botões são os das telas, e não ícones do Lucide, que têm outra forma; o de "Restaurar", que as telas não trazem, segue o mesmo traço
12. The system SHALL abrir com 1440 × 900, ou o tamanho da tela se ela for menor, e não ficar menor que 960 × 600
    - o quadro nunca fica mais estreito que 1160 px: abaixo disso ele rola na horizontal, e o menu e a barra ficam parados
    - coluna mais alta que a janela rola sozinha, com o nome e a contagem à vista
13. IF o aplicativo já está aberto THEN `npm start` SHALL pedir ao sistema que traga a janela para a frente, escrever "O Ovenbird já está aberto." e sair com 0, sem abrir outra nem outro leitor
    - em Wayland, o sistema pode só avisar que a janela pede atenção; por isso o texto no terminal
14. IF o Node que roda `npm start` é mais velho que o 24 THEN the system SHALL sair com 1, sem abrir janela, com "O Ovenbird precisa do Node 24 ou mais novo. Este é o <versão>."
15. IF o sistema não deixa o Chromium isolar as páginas THEN the system SHALL sair com 1 e dizer "O Linux não deixou isolar a janela, e o Ovenbird não abre sem isso. O conserto está em app/README.md, em Isolamento."
    - o Electron roda de `/opt/ovenbird-electron/<versão>`, que só o administrador muda, e o perfil do AppArmor vale para ela; assim um perfil só serve a todos os clones, e nenhum agente escreve ali (Q2). `<versão>` é a do `package.json` de `app/`
    - sem isolamento, o Chromium termina sozinho, com SIGTRAP, antes de qualquer código da janela: quem escreve a mensagem é `start`, ao ver o Electron morrer com o erro de `sandbox`; se a pasta da versão não existe, a mensagem é a mesma, sem abrir o Electron
    - o Electron morre antes de abrir por outro motivo → sai com 1 e "A janela não abriu: <última linha do erro>"; sem erro nenhum escrito, "A janela não abriu: o Electron terminou com <sinal ou código>, sem dizer por quê"
    - `app/` ainda não compilado → sai com 1 e "A janela não abriu: falta compilar. Rode npm run build em app/."
    - nenhuma opção do `npm start` chega ao Electron, nem as variáveis do ambiente que poderiam desligar o isolamento
    - o teste à mão é feito num terminal comum, e não numa sessão do aplicativo do Claude, que passaria sem o perfil
    - um teste falha se `no-sandbox` ou `disable-setuid-sandbox` aparecer no código de `app/` ou no CI
16. The system SHALL abrir a página sem acesso ao Node, isolada, e recusar navegação, janela nova, permissão, download e todo pedido que não seja dos arquivos do pacote
    - na página: `typeof require` e `typeof process` são `undefined`; `fetch` de um endereço da internet e de um arquivo da máquina falham; `window.open` devolve `null`
    - com a janela aberta, nenhum processo do aplicativo escuta numa porta nem está ligado à rede
17. IF o título, a pergunta ou o motivo traz HTML THEN the system SHALL mostrá-lo como texto
    - título `<img src=x onerror=alert(1)>` → aparecem esses caracteres, e nenhum elemento novo; quebras de linha e caracteres de controle viram espaço; o que inverte a direção do texto aparece pelo código, como `<U+202E>`
18. The system SHALL não criar, mudar nem apagar arquivo em `~/.local/state/ovenbird` nem em `~/.config/ovenbird`
    - as duas pastas têm os mesmos arquivos, conteúdos e datas antes e depois de abrir, filtrar e fechar; sem elas, continuam sem existir; o Electron grava em `~/.config/ovenbird-app`
19. WHEN a pessoa fecha a janela, ou o aplicativo morre com `kill -9`, THEN the system SHALL deixar as execuções em andamento como estavam, com o condutor vivo
20. The system SHALL trazer no pacote as fontes, os ícones e as imagens, com `app/LICENCAS.md` citando Inter, Space Grotesk e JetBrains Mono (OFL-1.1), Lucide (ISC), React e Electron (MIT)
21. The system SHALL manter o motor sem dependência em execução e sem build: um teste falha se `src/` importa de `app/`, se `app/` importa valor de `src/`, ou se o `package.json` da raiz ganha `dependencies`

### S2: O cartão conta o que está acontecendo (P1)

A pessoa entende a etapa, as tentativas e o motivo de uma volta sem abrir nada.

**Acceptance Criteria**

22. The system SHALL mostrar em cada cartão fora de "Sua vez", nesta ordem: projeto, título do ticket, uma frase, os casos, o motivo da volta, a avaliação, tempo e custo
    - o que não existe ainda não ocupa lugar; clicar no cartão não faz nada, e ele não parece clicável. Trocado pelo critério 1 da fatia [agir-na-janela](../agir-na-janela/plan.md): o clique abre o painel
23. WHILE uma execução está rodando the system SHALL mostrar a frase da etapa

    | Situação | Frase |
    | --- | --- |
    | espera vaga (#39) | "Espera vaga de agente, Nª na fila." ou "Espera vaga de prova, Nª na fila." |
    | espera vaga, sem dar para saber a posição | "Espera vaga de agente." ou "Espera vaga de prova." |
    | espera outra execução (#46) | "Espera a execução <título da outra>." |
    | espera outra execução, sem título | "Espera a execução <identificador da outra>." |
    | espera por mais de uma execução | "Espera a execução <título da primeira que falta> e mais N." |
    | nenhuma execução falta mais, ou a que falta não tem execução | "Espera outra execução." |
    | testes do projeto no código de partida | "Rodando os testes do projeto antes de começar." |
    | os mesmos testes, numa base nova, antes de provar outra vez | "Rodando os testes do projeto na base nova." |
    | testador, primeira prova desta versão | "Escrevendo a prova. Ainda não existe código novo." |
    | testador, com uma prova ou uma tentativa nesta versão | "Escrevendo a prova de novo." |
    | prova no código antigo | "Rodando a prova no código de hoje." |
    | prova no código novo, sem tentativa | "Rodando a prova na mudança." |
    | planejador, sem tentativa ainda | "Planejando a mudança." |
    | planejador, depois da tentativa N | "Refazendo o plano para a <N+1>ª tentativa." |
    | implementador | "Escrevendo a Nª tentativa." |
    | prova no código novo | "Rodando a prova na Nª tentativa." |
    | revisor, sem tentativa | "O revisor relê a mudança." |
    | revisor | "O revisor relê a Nª tentativa." |
    | entrega | "Criando a branch da entrega." |
    | script | "Rodando o passo <nome do passo>." |
    | nada ainda | "Começando." |

    - os testes do projeto rodam e o próximo passo é o testador, o planejador ou o implementador → a frase é a dos testes, e nunca a do passo
    - em "Entregue" não há frase
24. The system SHALL mostrar uma linha de quadradinhos por prova, com um por caso, na ordem do ticket: ✓ passou, ✕ falhou, – não deu para testar
    - antes da primeira tentativa provada, uma linha "Hoje", com o código antigo; depois, uma linha por tentativa provada, "1ª", "2ª"…, sem "Hoje"
    - tentativa que caiu antes da prova não tem linha, e a seguinte mantém o número dela
    - uma prova que não rodou nenhum caso não faz linha: a tentativa seguinte mantém o número dela, e "Hoje" continua até a primeira tentativa que tiver linha
    - 12 casos quebram em mais de uma linha, sem cortar; para leitor de tela: "1ª: 2 de 3 casos certos"
    - aprovar outra versão do ticket recomeça as linhas
25. WHEN uma tentativa volta THEN the system SHALL mostrar "Voltou: <motivo>", até a mesma etapa dar outro resultado; não aparece com a execução parada, terminada ou no passo de entrega, em que a pessoa já aceitou o que há
    - pela prova: o primeiro caso que falhou, como no `status`: "Voltou: C2: esperado 4,5, veio 4,1"; sem caso, a primeira linha do primeiro teste do projeto que falhou, como no `status`; se nada mudou no código, "Voltou: nada mudou em relação ao código antigo"
    - pela revisão: o primeiro defeito confirmado, com esperado e observado: "Voltou: esperado 4,5, veio 4,1"; sem defeito, a primeira linha não vazia do resumo
    - sem motivo gravado, o texto é só "Voltou"
    - só `failed`, na prova do código novo, e `defect`, na revisão, são uma volta; qualquer outro resultado da mesma etapa tira o motivo dela; um implementador que devolve o trabalho ao planejador não conta como volta
    - aprovar outra versão do ticket apaga as duas
    - com uma volta da prova depois de uma da revisão, vale a da prova; a da revisão volta a valer quando a prova aprova
26. The system SHALL mostrar no fim do cartão o tempo de trabalho e o gasto que `ovenbird status <execução>` mostra: "6 min · US$ 0,22"
    - minutos para baixo: 59 s → "menos de 1 min"; 119 s → "1 min"; 3.720 s → "1 h 2 min"; 7.200 s → "2 h"
    - gasto incompleto → "6 min · ao menos US$ 0,22"; nenhum gasto gravado ainda → só o tempo
    - uma queda deixou o tempo de uma etapa incompleto → "ao menos 6 min · US$ 0,22"; com menos de 1 min, só "menos de 1 min"
    - antes da primeira etapa o cartão não tem pé
27. IF um texto não cabe THEN the system SHALL cortá-lo com reticências, título e motivo em 3 linhas e pergunta em 6, e mostrar o texto inteiro ao parar o ponteiro nele

### S3: "Sua vez" diz o que falta de mim (P1)

A pessoa vê a pergunta, o motivo e há quanto tempo espera, a mais antiga primeiro.

**Acceptance Criteria**

28. The system SHALL ordenar "Sua vez" da espera mais antiga para a mais nova, com as ilegíveis no fim, e contar no menu e na coluna só o que está parado
    - 2 perguntas, 1 falha e 3 entregas sem avaliação → 3
29. The system SHALL mostrar em cada cartão de "Sua vez" a espera, o projeto, o título, a pergunta e o motivo

    | Parada | Pergunta | Motivo |
    | --- | --- | --- |
    | aprovação | "O ticket está pronto, com N casos. Aprova?"; com um, "com 1 caso"; sem dar para contar, "O ticket está pronto. Aprova?" | nenhum |
    | pergunta | a pergunta escrita no fluxo | o resumo do último trabalho |
    | limite de tempo | "O tempo acabou no meio de <etapa>. Continuo?" | "Continuar libera mais N min." |
    | limite de gasto | "O limite de gasto acabou no meio de <etapa>. Continuo?" | "Continuar libera mais US$ N." |
    | limite do plano | "O limite do seu plano acabou no meio de <etapa>. Continuo?" | "O limite volta às HH:MM."; noutro dia, "O limite volta em DD/MM, às HH:MM."; sem hora conhecida, nenhum |
    | crédito pago | "O limite do plano acabou, e o agente passou a usar créditos pagos. Continuo?" | nenhum |
    | condutor morto | "A execução parou sem terminar. Retomo?" | "O Ovenbird caiu no meio de <etapa>." |
    | testes do projeto já falhavam (`checks_failing`) | "Os testes do projeto já falham antes da mudança." | o detalhe gravado |
    | testes do projeto não rodaram (`checks_broken`) | "Não consegui rodar os testes do projeto." | o detalhe gravado |
    | outra falha | "A execução falhou em <etapa>." | o detalhe gravado |
    | falha ao encerrar, sem etapa: o passo gravado é o fim do fluxo, e não um passo dele (`copy_broken`, em `src/ending.ts`) | "A execução falhou ao terminar." | o detalhe gravado |
    | espera que precisa da pessoa (#46) | "A espera por outra execução precisa de você." | o texto de `stuck` |
    | ilegível | "Não consigo ler esta execução." | o erro da leitura |
    | fila presa (#39) | "A fila parou: machine.json tem um erro." | a mensagem do motor |
    | ilegível, com o condutor vivo | "Esta execução anda, mas a janela não consegue lê-la. Atualize o Ovenbird e abra de novo." | o erro da leitura |
    | estado desconhecido | "A execução parou por um motivo que esta janela não conhece." | o motivo gravado |

    - `<etapa>`: "Escrever a prova", "Planejar", "Implementar", "Revisar", "Provar o código de hoje", "Provar a mudança", "Entregar"; num script ou num passo de pessoa, o nome do passo
    - `<etapa>` é a do passo gravado na parada; no condutor morto, a do passo atual
    - uma pergunta sem resumo do último trabalho, e um limite de tempo ou de gasto sem `runtime.json` que dê para ler, não têm motivo; um ticket que não dá para ler, ou sem caso nenhum, fica em "O ticket está pronto. Aprova?"
    - condutor morto com os testes do projeto rodando → "O Ovenbird caiu no meio dos testes do projeto.", sem citar o passo que esperava por eles
    - condutor morto depois do fim do fluxo, sem o fim gravado → "O Ovenbird caiu ao terminar."
    - condutor morto quando a execução esperava uma vaga ou outra execução → "O Ovenbird caiu antes de <etapa>.", e nunca a frase dos testes do projeto
    - a parada veio antes de o passo começar → "antes de <etapa>" no lugar de "no meio de <etapa>" e de "em <etapa>": "O limite de gasto acabou antes de Planejar. Continuo?", "O Ovenbird caiu antes de Escrever a prova.", "A execução falhou antes de Escrever a prova."
    - a mudança provada foi alterada depois da prova (`changed_after_proof`) → sempre "em <etapa>", porque o passo gravado já tinha rodado
    - `checks_broken` numa base nova, antes de entregar → a mesma pergunta; o detalhe diz o commit e que a mudança provada voltou para a base anterior
    - `checks_failing` ou `checks_broken` gravado com o passo do testador → nem a pergunta nem o motivo citam "Escrever a prova"
30. The system SHALL mostrar a espera desde o último evento da execução: "agora", "há 17 min", "há 3 h", "há 1 dia", "há 2 dias"
    - 59 s → "agora"; 60 s → "há 1 min"; 59 min e 59 s → "há 59 min"; 47 h → "há 1 dia"; uma hora no futuro → "agora"
    - condutor morto → desde a última escrita dele; ilegível → sem espera; fila presa → desde que entrou na fila
31. IF ninguém espera a pessoa THEN the system SHALL mostrar em "Sua vez" o ninho vazio, "Nada espera você aqui" e "Quando um ticket parar para perguntar, ele aparece nesta coluna."; com um projeto escolhido, "Quando um ticket deste projeto parar para perguntar, ele aparece nesta coluna."
32. The system SHALL terminar cada cartão de "Sua vez" com "No terminal: ovenbird status <execução>", com o comando em JetBrains Mono, que dá para selecionar e copiar, e não ter botão nem campo de resposta
    - trocado pelo critério 2 da fatia [agir-na-janela](../agir-na-janela/plan.md): o cartão termina num botão que abre o painel

### S4: Menu lateral e filtro por projeto (P2)

A pessoa olha um projeto só, sem perder de vista o que espera por ela nos outros.

**Acceptance Criteria**

33. The system SHALL mostrar no menu o logo com "ovenbird", "Sua vez" com a contagem, "Quadro" com o total de cartões, "Projetos" com os que têm cartão, em ordem alfabética, e o rodapé
    - cada projeto traz a contagem de cartões, e o ponto magenta se algum espera a pessoa
    - as contagens de "Sua vez" e "Quadro", no menu, são sempre de todos os projetos
34. WHEN a pessoa clica num projeto, no menu ou nas abas THEN the system SHALL mostrar só os cartões, as contagens de coluna e o pé dele, marcar o projeto nos dois lugares e trocar "Todos os projetos" pelo nome dele no cabeçalho
    - "Todos", nas abas, e "Quadro", no menu, voltam a todos; "Sua vez", no menu, volta a todos e traz a coluna para a vista
    - ao abrir o aplicativo, o filtro é sempre "Todos"
35. The system SHALL tratar como um projeto só as execuções cujos repositórios têm a mesma origem no git, com o nome do repositório de origem, também no cartão
    - clones `ovenbird-33` e `ovenbird-paralelo`, os dois de `mrpaiva/ovenbird`, um por `https` e outro por `ssh`, com e sem `.git` → um projeto, "ovenbird"
    - sem origem, ou com a pasta apagada → o nome do `project.json`, um projeto por nome e pasta
    - dois projetos diferentes com o mesmo nome → o dono da origem, ou a pasta, ao lado: "loja (ana)"
    - a origem é lida da configuração local do git, sem rede
    - a origem que é uma pasta da máquina vale pelo caminho inteiro, também por `file://` ou por caminho relativo à pasta do repositório
    - o clone de uma pasta mostra ao lado `clone de <pasta>`, e a pasta sem origem, o caminho dela
    - o host entra ao lado quando o dono não basta (`github.com/ana`) ou não existe (`servidor`)
36. WHEN a pessoa clica em "Recolher o menu lateral" THEN the system SHALL esconder o menu e dar o espaço ao quadro; o botão vira "Mostrar o menu lateral"
37. IF o projeto escolhido fica sem cartão THEN the system SHALL mantê-lo escolhido, com as colunas vazias, até a pessoa trocar
38. The system SHALL não mostrar o que ainda não funciona: "Menu do aplicativo", "Voltar", "Avançar", "Buscar", "Novo pedido", "Entregas", "Conversar", "Ajustes" e "Avaliar"

### S5: O quadro se atualiza sozinho e diz quando está velho (P1)

A pessoa deixa a janela aberta e confia no que vê.

**Acceptance Criteria**

39. WHEN uma execução nasce, muda ou é apagada THEN the system SHALL mostrar a mudança em até 2 s, sem a pessoa fazer nada, e sem perder o filtro nem a rolagem
40. IF o condutor de uma execução morre, até com `kill -9`, THEN the system SHALL levá-la a "Sua vez" em até 2 s, embora nenhum evento seja gravado
41. WHILE nada muda the system SHALL não reler nenhum arquivo de eventos, e só mandar outro quadro quando um texto de tempo ou um lugar na fila mudar
    - 60 execuções lidas; os `events.jsonl` ficam estragados, com o inode, o tamanho e a data iguais → em 10 s, nenhuma vira ilegível; uma delas muda → só ela é relida
    - uma execução que espera outra muda a data do próprio arquivo o tempo todo, e por isso é relida a cada leitura
42. IF um evento está pela metade no momento da leitura THEN the system SHALL mostrar a execução como estava, e completá-la na leitura seguinte
43. IF a janela passa mais de 10 s sem notícia do leitor THEN the system SHALL manter o quadro e mostrar no alto "Sem notícias do Ovenbird desde HH:MM. O quadro pode estar velho."; o aviso some na primeira notícia
    - 10 s exatos → sem aviso; o leitor manda sinal de vida a cada 5 s, mesmo sem mudança
44. IF o leitor termina THEN the system SHALL mostrar o aviso do critério 43 na hora e abrir outro leitor a cada 5 s, até um responder; nunca há dois ao mesmo tempo
    - nenhum quadro chegou ainda → "Não consegui ler as execuções: <erro>. Tentando de novo."
    - antes da issue #99, o leitor é aberto uma vez só, e a frase acaba em "<erro>."
45. IF o leitor fala outra versão do contrato, ou manda uma linha que a janela não entende, THEN the system SHALL mostrar "A janela e o motor são de versões diferentes. Feche, rode npm run build em app/ e abra de novo.", sem quadro e sem tentar outra vez
46. WHEN o aplicativo fecha ou morre THEN o leitor SHALL terminar em até 2 s, sem deixar processo

### S6: Vagas e gasto de hoje (P2)

A pessoa sabe, pelo rodapé do menu, quanto da máquina está em uso e quanto gastou hoje.

**Acceptance Criteria**

47. The system SHALL mostrar os dois totais de vagas (#39), um em cada linha: "Agentes: 2 de 3 vagas" e "Provas: 1 de 2 vagas"
    - sem execução nenhuma: "Agentes: 0 de 3 vagas" e "Provas: 0 de 2 vagas"; mudar `machine.json` vale em até 2 s
48. IF `machine.json` não é válido THEN the system SHALL trocar as duas linhas por "Vagas: machine.json tem um erro", com a mensagem do motor ao parar o ponteiro, e levar quem está na fila para "Sua vez"
49. The system SHALL mostrar "US$ N hoje": a soma do gasto gravado desde a meia-noite da máquina, em todas as execuções, também nas canceladas e nas que estão fora do quadro
    - conta o preparo do ticket no dia em que a execução nasceu; não conta ticket preparado e nunca iniciado
    - um trecho que atravessa a meia-noite conta inteiro no dia em que terminou; à meia-noite o total volta a "US$ 0,00 hoje" em até 2 s
    - não muda com o filtro; ao parar o ponteiro: "Gasto dos agentes, estimado a preço de API. O trecho que está rodando entra quando termina."
50. IF uma execução com gasto hoje, ou que caiu hoje, tem gasto que não foi gravado, ou uma ilegível foi escrita hoje, THEN the system SHALL mostrar "ao menos US$ N hoje"

## O que se prova, e como

| Como | Critérios |
| --- | --- |
| Função pura do motor, `tests/` | 3 a 7, 22 a 26, 28 a 30, 35, 47 a 50 |
| Leitor como processo de verdade, com `World`, `tests/`; prazos só com `world.elapsed()` e `uncached()` | 1 (tempo), 18, 19, 39 a 42, 46 |
| Função pura e HTML gerado sem janela, `app/tests/` | 2, 8, 17, 22, 24, 27, 31 a 38, 43 a 45 |
| Texto dos arquivos | 15, 20, 21 |
| Electron de verdade em tela virtual, no CI e fora da caixa. O teste usa um arquivo de entrada só dele, que carrega o do aplicativo e olha a página por dentro do Electron, sem porta de depuração | 1, 12 a 16, 18, 19, 46 |
| Só uma pessoa vê, e fica em "O que não deu para testar" até alguém ver | 9 inteiro; em 13, a janela vir para a frente em Wayland; em 10, a troca com a janela aberta; em 11, arrastar, minimizar e maximizar em Wayland; a nitidez em tela com escala |

Quando a #77 existir, os casos de 9 a 12 podem virar prova de tela. Ela pede uma pasta de dados própria por execução: trocar `HOME` já muda as três pastas que o aplicativo usa. Dentro da caixa da prova, o Chromium não consegue se isolar: ali, e só ali, a #77 abre o Electron sem o isolamento dele, passando a opção por fora (Q9).

## Issues

O tamanho mira até US$ 5 e 45 min cada. A base são as 24 execuções desta máquina, lidas em 2026-12-29: de US$ 0,31 a 9,95, a maioria entre 1,30 e 5, e de 4 a 38 min. É estimativa. Cada issue leva no máximo 8 critérios.

| Issue | Critérios | Depende de | Fora da caixa |
| --- | --- | --- | --- |
| A. A pasta do aplicativo: janela vazia e isolada, CI e `AGENTS.md` | 11 a 16, 20, 21 | Q11 | tudo: instalar o Electron usa a rede, e o perfil pede a senha de administrador. **É feita numa sessão, e não pelo Ovenbird** |
| B. O motor põe cada execução numa coluna, e o leitor escreve o quadro uma vez | 3 a 7, 18 | #39, #46 | nada |
| C. A janela mostra o quadro | 1, 2, 8, 9, 10, 17, 19, e a rolagem das colunas do 12 | A, B | abrir com o Electron, e comparar com as telas |
| D. O cartão conta o que acontece | 22 a 27 | C | olhar o cartão |
| E. "Sua vez" | 28 a 32 | C | olhar o cartão |
| F. Menu e filtro | 33 a 38 | C | olhar o menu |
| G. O leitor acompanha as mudanças | 39 a 42, 46 | B | uma execução de verdade até o fim |
| H. A janela diz quando o quadro está velho | 43 a 45 | C, G | matar o leitor com a janela aberta |
| I. Vagas e gasto de hoje | 47 a 50 | F, G | nada |

- As issues A e B não dependem da #76: a A cria a pasta `app/`, que não importa valor de `src/`, e a B só cria arquivos novos em `src/`. A B sai em três partes, com um PR para cada.
- A coluna que rola sozinha, no critério 12, só existe com as colunas, e por isso fica na C. A issue A entrega o tamanho mínimo e a rolagem do quadro.
- A parte do critério 7 em que o leitor recomeça fica na G, e a que lê a origem no git, do 35, na F.
- As paradas e a espera pelos testes do projeto passam por três issues: a coluna (3) fica na B, a frase (23) na D, e os textos da parada (29) na E.
- D, E e F mexem na mesma página: uma de cada vez. G pode andar junto com qualquer uma delas.
- A caixa da prova não tem rede. As issues C a I precisam de `app/node_modules` já instalado no clone, e montado só para leitura (`readonly`, na configuração do projeto).
- A mais arriscada para o tamanho é a A. Se passar, o perfil do AppArmor e o CI saem numa issue própria.
- O CI usa a mesma pasta e o mesmo perfil, instalados na tarefa `janela` pelo mesmo script que a pessoa roda. Ele roda em Ubuntu 24.04, com AppArmor 4, e por isso o perfil começa com `abi <abi/4.0>,`, que o Ubuntu 26.04 também traz: um arquivo só, para que o CI prove o mesmo que a pessoa instala.

## O que falta o dono do projeto fazer

Uma vez por versão do Electron, antes do primeiro `npm start`, num terminal comum, na pasta do repositório:

```bash
sudo bash app/instalar-electron.sh
```

O script baixa o Electron da página de versões do projeto dele, confere a soma, que está fixa no script e é a mesma do `checksums.json` do pacote, põe em `/opt/ovenbird-electron/<versão>` e instala o perfil `app/apparmor/ovenbird-electron`. Pode rodar de novo. São 124 MB baixados e 275 MB no disco. Ele baixa em vez de copiar de `node_modules`, porque ali qualquer agente escreve, e a soma publicada é a do arquivo baixado, e não a da pasta aberta.

Para desfazer:

```bash
sudo bash app/instalar-electron.sh desfazer
```

## Out of scope

| Excluded | Why |
| --- | --- |
| Responder, aprovar, retomar, cancelar, avaliar | fatias 3 e 4; esta só lê, por decisão do dono do projeto |
| Abrir o cartão, ver ticket, código ou captura | fatias 2 e 3 |
| Novo pedido, Conversar, Ajustes, aviso, ícone na bandeja, primeiro uso | fatias 5 a 8. Os botões não aparecem antes de funcionar |
| Buscar | nenhuma fatia do plano tem a busca ainda |
| Instalador, atualização e atalho no menu do sistema | fatia 9. Até lá, abre com `npm start` |
| Windows, macOS e celular | Linux primeiro, por decisão do dono do projeto |
| Casos em aberto de uma recusa | o `ovenbird pending` já lista; aqui eles só mantêm a entrega no quadro |
| Lembrar filtro, tamanho da janela ou menu recolhido | seria estado novo, e a fatia não grava nada |
| Escolher o tema na janela | segue o computador, por decisão do dono do projeto |
| Tickets preparados e ainda não iniciados | não são execução, e ficam noutra pasta |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Plataforma | Linux primeiro; celular depois | está nas quatro recomendações do plano da interface | y |
| Ordem da prova de tela | #77 depois desta janela | idem | y |
| O que a janela mostra de diferente das telas | a lista de Q1 | as telas desenham o produto inteiro, e parte delas não existe no motor | y |
| Lista do que nunca pode acontecer | a tabela `Must never` | Q3 | y |
| Coluna de cada passo | a tabela do critério 3 | segue o papel, que é fixo no motor, e serve a fluxos com nomes próprios. Q4 | y |
| Entregas antigas | 7 dias, e as que ainda pedem algo ficam | Q5 | y |
| Atualização | olhar a cada 1 s, e mostrar em até 2 s | ver tamanho e data de 24 arquivos levou 0,3 ms aqui; reler tudo levou 46 a 122 ms. Q6 | y |
| Vagas e "US$ hoje" | duas linhas; a soma do critério 49 | Q7 | y |
| Isolamento do Chromium na caixa da prova | desligado só ali, pela #77 | Q9 | y |
| O que é um projeto no filtro | o repositório de origem | Q10 | y |
| Regra nova do `AGENTS.md` e as dependências de `app/` | doors 2 e 3 | Q8 | y |
| Onde fica o Electron | pasta fixa em `/opt`, com um perfil do AppArmor só para ela | Q2 | y |

**Open questions:** nenhuma. Q1 a Q11 respondidas.

- **Q11, respondida. O perfil do AppArmor funciona?** Sim, nos dois: no Ubuntu 24.04, pela tarefa `janela` do CI; no 26.04, em 2026-12-30, o dono do projeto o instalou, e a janela abriu num terminal comum.

## Answers

- O plano da interface, com as quatro recomendações (Linux primeiro, celular depois, prova de tela após a primeira janela, opções próprias nas perguntas): "Aprovar como recomendado" - Assumptions, linhas 1 e 2, e Out of scope. As opções próprias são da fatia 4, porque esta não responde.
- As telas: "as telas foram aprovadas agora precisamos planejar" - critério 9 (criteria 9) e Sources

As dez perguntas desta spec foram respondidas juntas, em 2026-12-29, num cartão: "Responder às dez perguntas da spec da janela e quadro como recomendado?". Ao lado da opção escolhida, o cartão dizia: "Aceita as 8 diferenças das telas e testo o Electron no seu computador, em pasta temporária, sem execução em andamento. Depois trago a spec final." Essa resposta não aprovou a spec: a aprovação veio depois, e está em **Approved**.

- Q1, sair das telas aprovadas em oito pontos: "Sim, as dez como recomendado" - AD-001 a AD-008, em Differences from the source; criteria 23, 25, 29, 31, 32, 38, 43, 47
- Q2, testar o Electron nesta máquina antes da aprovação, numa pasta temporária e sem execução em andamento; se ele pedir um perfil, pasta fixa em `/opt` e perfil só para ela: "Sim, as dez como recomendado" - criteria 15, External behavior. Teste feito em 2026-12-29: sem perfil, ele não abre num terminal comum
- Q3, as nove linhas do que nunca pode acontecer: "Sim, as dez como recomendado" - `Must never`; criteria 5, 6, 7, 15 a 19, 21, 32, 43, 44, 46
- Q4, a tabela de colunas, com planejar em "Código", testes do projeto e prova no código antigo em "Prova", criar a branch em "Conferência", e cancelada só na conta do pé: "Sim, as dez como recomendado" - criteria 3, 6
- Q5, ficam as entregas que ainda pedem algo, sem prazo, e as avaliadas por 7 dias: "Sim, as dez como recomendado" - criteria 5, 6
- Q6, o quadro muda em até 2 segundos: "Sim, as dez como recomendado" - criteria 39, 40
- Q7, "US$ hoje" é o que o motor já gravou, em todos os projetos, com "ao menos" quando faltar algo: "Sim, as dez como recomendado" - criteria 49, 50
- Q8, o aplicativo tem dependências e build próprios, com a regra nova do `AGENTS.md`, e o motor continua como está: "Sim, as dez como recomendado" - criteria 21, doors 2 e 3
- Q9, dentro da caixa da prova, e só ali, a janela pode abrir sem o isolamento do Chromium, com a #77 passando a opção por fora: "Sim, as dez como recomendado" - criteria 15, `Must never`; quem constrói é a #77
- Q10, os clones do mesmo repositório viram um projeto só, pela origem no git: "Sim, as dez como recomendado" - criteria 35

## Differences from the source

As oito foram aceitas em Q1. As decisões AD-001 a AD-008 estão em `.specs/STATE.md`.

| Source shows | Product shows | Confirmed |
| --- | --- | --- |
| "Menu do aplicativo", "Voltar", "Avançar", "Buscar", "Novo pedido", "Entregas", "Conversar", "Ajustes", "Avaliar", "Ler e aprovar", os botões de resposta e o campo "Ou escreva do seu jeito" | nada: cada um aparece quando funcionar | y - AD-001 |
| cartão de "Sua vez" que termina nos botões de resposta | "No terminal: ovenbird status <execução>", porque sem botão a pessoa precisa saber onde responder | y - AD-002 |
| "4 de 4 vagas" | duas linhas, uma de agente e uma de prova, porque o motor tem dois totais | y - AD-003 |
| "Três revisores releem a 2ª tentativa." | "O revisor relê a 2ª tentativa.", porque hoje há um só | y - AD-004 |
| frases que contam o conteúdo do ticket, como "O defeito apareceu no celular. Agora vem o plano." | as frases fixas do critério 23, porque escrevê-las pediria um modelo | y - AD-005 |
| "Voltou: contraste de 4,1, mínimo 4,5" | "Voltou: C2: esperado 4,5, veio 4,1", pelo mesmo motivo | y - AD-006 |
| nada sobre caso que não deu para testar, motivo da pergunta, entregas antigas ou quadro velho | o sinal "–", o motivo embaixo da pergunta, o pé "Fora do quadro" e os avisos de quadro velho | y - AD-007 |
| "Quando um ticket deste projeto parar para perguntar, ele aparece nesta coluna." | com todos os projetos à vista, o texto sem "deste projeto" | y - AD-008 |

## Sources

- "Ovenbird: telas", artefato privado do dono do projeto, versão `1798587747-0654`, lido em 2026-12-29 - binding - `Main.dc.html` (quadro escuro, 1440 × 900, sha256 `84fc04a6bc08b7d8d063042da70fe278a627f1cba61cab91ca6166d1dd8bd53f`), `QuadroClaro.dc.html` (quadro claro, `4748764a0492e9b9641b8493a487c96fff652ec3960366fae38cd7d249406fb5`) e `ovenbird.css` (cores e medidas, `6e89ce6f51c7ed0cbb2076dc6ec504ea3332998340c34012fa6aa283c642e9b1`)
- ![Quadro no tema escuro](captures/quadro-escuro.png) - binding - o quadro no escuro, 1440 × 900, tirado de `Main.dc.html`
- ![Quadro no tema claro](captures/quadro-claro.png) - binding - o quadro no claro, 1440 × 900, tirado de `QuadroClaro.dc.html`
- "Ovenbird: telas", as paradas por limite e por falha - binding só nos textos - "O tempo acabou no meio de Implementar. Continuo?" e "A execução parou sem terminar. Retomo?"
- O plano da interface, artefato privado, lido em 2026-12-29 - binding - as nove fatias, o processo à parte e a janela sem acesso ao Node
- [docs/marca.md](../../../docs/marca.md) - binding - cores, letras, logo e ninho
- Issues #39, #46, #76 e #77, lidas em 2026-12-29 - binding - vagas e fila, espera por outra execução, módulos e prova de tela
- O código da `main` em `fed67ab`: `state`, `store`, `pending`, `times`, `lock`, `launch`, `journal`, `proof` e `report` - conferido por leitura. A suíte do projeto não foi rodada para escrever esta spec
- O teste do Electron 45.8.2 nesta máquina, em 2026-12-29 - binding - Ubuntu 26.04.1, GNOME em Wayland, numa pasta temporária já apagada, sem mudar o sistema
