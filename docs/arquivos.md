# Onde fica cada coisa

A configuração feita pelo `setup` e os tickets moram em `~/.config/ovenbird/<projeto>/`; ao lado de cada ticket, `25.preparo.json` guarda quanto ele custou, o que você respondeu e a recomendação, se houve uma. As conversas do `ticket` ficam em `~/.local/state/ovenbird/tickets/`.

O estado de uma execução mora em `~/.local/state/ovenbird/runs/<id>/`. `events.jsonl` é o registro, e o estado é sempre calculado a partir dele. `ticket.md` é a primeira versão do ticket, e as seguintes são `ticket-2.md`, `ticket-3.md`. Numa entrega reaberta com `reprove`, `deliveries/<n>/` guarda a `entrega.md`, o `pr.md` e o `changes.patch` da entrega que foi reaberta, de número `n`. `changes-<versão>.patch` é o trabalho de uma versão do ticket que foi trocada; `changes-<versão>-espera-<n>.patch` é o código escrito antes de uma espera que um agente apontou, comparado com a base antiga, e `n` conta toda espera que acabou na execução. `waiting_on` e `wait_over` marcam o começo e o fim de uma espera. A conversa do opencode fica na pasta `opencode/` da execução.

Uma onda mora em `~/.local/state/ovenbird/waves/<id>/`, ao lado de `runs/`, com `events.jsonl` e `lock`, a trava, e a cópia do que foi conferido ao abrir: `wave.json`, `spec.md` e `tickets/<número>.md`. O estado dela sai só dos eventos.

O motor, em `src/`, é dividido em módulos. Um módulo só usa os da coluna "Pode usar", e só pela porta deles, `src/<módulo>/index.ts`; `tests/modules.test.ts` confere.

| Módulo | O que faz | Pode usar |
| --- | --- | --- |
| [`system`](#system) | o que depende do sistema operacional, os caminhos e os textos de base | nenhum |
| [`run`](#run) | fluxo, eventos, estado, disco, vagas e tempos de uma execução | `system` |
| [`repository`](#repository) | o repositório da pessoa: cópias, branches e costumes | `system`, `run` |
| [`ticket`](#ticket) | formato do ticket, a conferência e o caminho curto | `system`, `run`, `repository` |
| [`proof`](#proof) | casos, testes do projeto e achados | `system`, `run`, `repository`, `ticket` |
| [`delivery`](#delivery) | commit, texto e publicação | `system`, `run`, `repository`, `ticket`, `proof` |
| [`parallel`](#parallel) | uma execução olha as outras: sobreposição, espera e nova prova | `system`, `run`, `repository`, `ticket`, `proof`, `delivery` |
| [`agent`](#agent) | papéis e os programas de agente | `system`, `run`, `repository`, `ticket`, `proof`, `delivery`, `parallel` |
| [`preparation`](#preparation) | o que vem antes da execução: `setup`, `ticket` e a conferência do pedido | `system`, `run`, `repository`, `ticket`, `delivery`, `parallel`, `agent` |
| [`evaluation`](#evaluation) | aceite, medidas e o que espera a pessoa | `system`, `run`, `repository`, `ticket`, `delivery`, `agent` |
| [`conductor`](#conductor) | roda os passos, percebe a queda e diz o motivo do aviso | `system`, `run`, `repository`, `ticket`, `proof`, `delivery`, `parallel`, `agent` |
| [`control`](#control) | o que a pessoa manda fazer com uma execução, sem imprimir nada | `system`, `run`, `repository`, `ticket`, `proof`, `delivery`, `parallel`, `agent`, `preparation`, `evaluation` |
| [`wave`](#wave) | confere o arquivo de uma onda, a spec dela, o fluxo da onda, o ticket de cada issue, o que já está na branch de partida e as branches que ocupam o nome da onda, sem gravar nada; abre uma onda, copiando o que foi conferido, criando a branch e gravando o começo; mostra em que pé está uma onda | `system`, `run`, `repository`, `ticket`, `parallel`, `preparation` |
| [`board`](#board) | o quadro da janela | `system`, `run`, `repository`, `proof`, `delivery`, `parallel`, `evaluation` |
| [`window`](#window) | o painel de uma execução e o pedido que a janela manda | `system`, `run`, `repository`, `ticket`, `proof`, `delivery`, `parallel`, `preparation`, `evaluation`, `control`, `board` |
| [`terminal`](#terminal) | lê os argumentos e imprime | `system`, `run`, `repository`, `ticket`, `proof`, `delivery`, `parallel`, `preparation`, `evaluation`, `control`, `wave` |

## Direto em `src/`

As portas do programa. Elas são abertas pelo caminho, às vezes por algo que começou antes de uma atualização, e por isso nunca saem do lugar.

| Arquivo | Papel |
| --- | --- |
| `src/cli.ts` | o comando `ovenbird`: chama `src/terminal/cli.ts` |
| `src/board-feed.ts` | a porta do programa que a janela abre para o quadro: chama `src/board/board-feed.ts` |
| `src/run-feed.ts` e `src/run-order.ts` | as portas dos programas que a janela abre para o painel e para o pedido: chamam os de mesmo nome em `src/window/` |
| `src/watch.sh` | o vigia: abre `src/conductor.ts` e percebe quando ele morre sem avisar |
| `src/after-crash.ts` | o programa que o vigia abre depois da queda: chama `src/conductor/after-crash.ts` |
| `src/conductor.ts` | a porta do programa que o vigia abre: chama `src/conductor/conductor.ts` |
| `src/bridge.ts` | a ponte: roda dentro da caixa do opencode, abre o programa e leva as conexões dele ao socket da saída |
| `src/relay.ts` | roda dentro da caixa do agente e leva cada pedido de comando a quem o atende fora dela |

## system

| Arquivo | Papel |
| --- | --- |
| `src/system/index.ts` | a porta do módulo `system`: só o que os outros módulos usam dele |
| `src/system/lock.ts` | trava da execução: pegá-la, ver quem a segura e encerrar o que sobrou do último passo; e a espera por uma trava, que a das cópias usa |
| `src/system/errors.ts` | os erros de pedido recusado e de uso errado, e a limpeza do texto que vem de fora: uma linha só, sem sequências de controle do terminal, e o jeito de citar caminhos e textos na tela |
| `src/system/text.ts` | os textos de base: cortar, comparar, juntar nomes, encurtar um commit, o resumo sha256 e as línguas da entrega; funções puras |
| `src/system/paths.ts` | todo caminho da máquina: a pasta pessoal, as pastas do Ovenbird dentro dela, os arquivos do motor que são abertos pelo caminho e o programa do Node; e o nome da pasta da prova dentro da pasta de trabalho |
| `src/system/process.ts` | identificar e encerrar processos, e fechar o que um programa herdou aberto de quem o chamou |
| `src/system/memory.ts` | quanta memória uma caixa usa, e quanto ela pode usar |
| `src/system/log.ts` | o log de um passo, que para de crescer em 10 MB ou se o disco encher |
| `src/system/launch.ts` | lança o condutor solto do terminal, pelo vigia |
| `src/system/runner.ts` | executa um script no `bwrap` e lê o veredito |
| `src/system/sandbox.ts` | as caixas do `bwrap`: o que cada uma enxerga |
| `src/system/machine.ts` | confere o espaço em disco, se há `bwrap` e se a caixa isola, e roda nela um comando da conferência |
| `src/system/notify.ts` | envia o aviso na área de trabalho e guarda o final dele, que o corte não alcança |

## run

| Arquivo | Papel |
| --- | --- |
| `src/run/index.ts` | a porta do módulo `run`: só o que os outros módulos usam dele |
| `src/run/flow.ts` | formato do fluxo e do projeto, e a conferência; funções puras |
| `src/run/state.ts` | estado, contagens e próximo passo a partir dos eventos; funções puras |
| `src/run/results.ts` | os tipos dos resultados que uma execução grava, da prova, da revisão e da entrega, e a lista dos casos e testes que terminaram de um jeito; funções puras |
| `src/run/runtime.ts` | formato do `RuntimePlan`, papéis e saldo dos limites; funções puras |
| `src/run/times.ts` | o tempo de cada etapa, a partir dos eventos; funções puras |
| `src/run/versions.ts` | grava e confere as versões do ticket |
| `src/run/store.ts` | pasta da execução e leitura do estado atual; também reconhece, pelo nome, os projetos de exemplo; a comparação da trava com os eventos também serve à onda; montar e dar nome a uma pasta (`draftDir`, `publishDir`, `syncDir`) serve também à onda |
| `src/run/journal.ts` | gravação e leitura de `events.jsonl`; a leitura das linhas e a gravação de um evento (`appendEvent`) servem também à onda |
| `src/run/slots.ts` | vagas de agente e de prova: a fila em `~/.local/state/ovenbird/slots/` e os totais de `~/.config/ovenbird/machine.json` |
| `src/run/plan-limit.ts` | se o limite do plano, ou a cota gratuita de um modelo do opencode, que acabou numa execução ainda vale para as outras, em funções puras, e a leitura dos eventos delas |

## repository

| Arquivo | Papel |
| --- | --- |
| `src/repository/index.ts` | a porta do módulo `repository`: só o que os outros módulos usam dele |
| `src/repository/names.ts` | procura no repositório os nomes que o ticket cita |
| `src/repository/worktree.ts`, `src/repository/ending.ts` | a cópia de trabalho e a mudança que sai dela; a trava das ondas (`oneWaveAtATime`), uma de cada vez por repositório |
| `src/repository/attention.ts` | o que marca uma mudança delicada, pelos nomes dos arquivos e pelo que há neles: dados, login ou permissão, atualização automática, o que roda sozinho e regra do repositório; funções puras |
| `src/repository/branch.ts` | o nome da branch da entrega e o nome curto de uma referência; criar (`startBranch`) e apagar (`dropBranch`) uma branch sem corrida |
| `src/repository/habits.ts` | o jeito de um repositório: que arquivos são regra, a língua, o formato dos commits e o nome das branches; funções puras |
| `src/repository/rules.ts` | as regras que um plano ou uma revisão citam: o trecho existe, o que volta e o que cada linha diz; funções puras |
| `src/repository/template.ts` | lê o modelo de PR do repositório; funções puras |
| `src/repository/repository.ts` | lê do commit de partida o que os três acima precisam |

## ticket

| Arquivo | Papel |
| --- | --- |
| `src/ticket/index.ts` | a porta do módulo `ticket`: só o que os outros módulos usam dele |
| `src/ticket/ticket.ts` | formato do ticket e a conferência; funções puras |
| `src/ticket/check.ts` | confere um ticket contra o repositório e o fluxo: as seções, os nomes que ele cita e a branch que ocuparia o nome da entrega; diz também que pastas não podem ir para um texto publicado |
| `src/ticket/short-path.ts` | sugere o caminho e diz se a mudança passou do que o ticket previa; funções puras |
| `src/ticket/planned.ts` | o nome da branch que a entrega vai ter, pelo ticket e pelo costume do repositório; funções puras |

## proof

| Arquivo | Papel |
| --- | --- |
| `src/proof/index.ts` | a porta do módulo `proof`: só o que os outros módulos usam dele |
| `src/proof/proof.ts` | as regras da prova: o que é uma prova quebrada, comparar com o esperado e juntar tudo num veredito; funções puras |
| `src/proof/junit.ts` | lê o relatório dos testes do projeto e compara o antes com o depois; funções puras |
| `src/proof/findings.ts` | decide se um achado do revisor bloqueia; funções puras |
| `src/proof/prover.ts` | roda um caso, um teste do projeto ou um achado, cada um numa caixa e numa pasta limpas, e guarda a evidência |
| `src/proof/proving.ts` | conduz os passos com `prove` |
| `src/proof/proof-report.ts` | o que o `status` diz da prova e da revisão |

## delivery

| Arquivo | Papel |
| --- | --- |
| `src/delivery/index.ts` | a porta do módulo `delivery`: só o que os outros módulos usam dele |
| `src/delivery/delivery.ts` | o que a entrega diz: a mensagem do commit, o texto, o que ficou sem prova e o aviso de que a base andou; funções puras |
| `src/delivery/delivering.ts` | conduz o passo de entrega, cria o commit e a branch, e vê se a base andou |
| `src/delivery/delivery-report.ts` | o que o `status` diz da entrega |
| `src/delivery/pull-text.ts` | escreve o `pr.md` no modelo de PR; funções puras |
| `src/delivery/habits-report.ts` | o que o `check` e a aprovação dizem do repositório, com os avisos, e como a entrega vai sair, para o planejador |
| `src/delivery/publishing.ts` | o `publish`: o único lugar que envia algo, com o git e o `gh` da pessoa; o `ticket` só lê a issue por eles |

## parallel

| Arquivo | Papel |
| --- | --- |
| `src/parallel/index.ts` | a porta do módulo `parallel`: só o que os outros módulos usam dele |
| `src/parallel/overlap.ts` | avisa que outra execução ou entrega mexe nos mesmos arquivos, e quando a prova de uma entrega ficou velha: o que é o mesmo repositório, o que já foi juntado e a lista em comum, só lendo o git |
| `src/parallel/dependency.ts` | a espera pelo `after` do `## Scope`: grava `waiting_on` e `wait_over`, confere a partida a cada 5 s, avisa `precisa de você` uma vez por motivo e atende `resume --now`; a espera que um agente aponta também, e o fim dela guarda o código antes de recomeçar |
| `src/parallel/after.ts` | o `after` do `## Scope`: de que issue ou execução o ticket depende, em que pé ela está, se já foi juntada, o que a pessoa precisa fazer (`precisa de você`) e os nomes que ainda não existem; só lendo o git e as execuções |
| `src/parallel/others.ts` | confere se dá para esperar pela execução que um agente apontou, e diz por que não (`não existe neste repositório`, `já está na main`, `foi cancelada` e outros); também lista as outras execuções para os agentes; só lendo o git e as execuções |
| `src/parallel/reprove.ts` | confere se uma entrega pode ser provada de novo na base de hoje, e diz por que não pode |

## agent

| Arquivo | Papel |
| --- | --- |
| `src/agent/index.ts` | a porta do módulo `agent`: só o que os outros módulos usam dele |
| `src/agent/agent.ts`, `src/agent/prompt.ts`, `src/agent/handoff.ts` | conduz um passo de agente e escreve o que ele recebe |
| `src/agent/planner-talk.ts` | decide se o planejador que volta continua a conversa de antes ou abre outra; função pura |
| `roles/`, `src/agent/roles.ts` | as instruções de cada papel, e a cópia que a execução guarda |
| `src/agent/claude.ts` | chama o Claude Code e entende o que ele responde |
| `src/agent/claude-box.ts` | a caixa do Claude Code: o que ela monta do login, as variáveis que o acalmam, onde o programa aparece nela e a pasta do login padrão |
| `src/agent/programs.ts` | o que o motor sabe de cada programa de agente: o nome, o formato do modelo e do esforço, que papel pode usá-lo, os modelos que uma execução pede e o aviso de que o código sai do computador; funções puras |
| `src/agent/opencode-call.ts` | faz uma chamada do opencode na caixa dele, acompanha a saída e o encerra na hora certa |
| `src/agent/opencode.ts` | lê o que o opencode diz na saída e decide o desfecho, o lembrete, a retomada e quando ele parou de avançar; funções puras |
| `src/agent/exit.ts` | a saída: fora da caixa, só liga a `opencode.ai:443` |
| `src/agent/answers.ts` | os formatos em que o agente responde ao preparar um ticket, e a leitura deles; funções puras |
| `src/agent/commands.ts` | a ferramenta de comando do agente, atendida fora da caixa dele |
| `src/agent/preflight.ts` | confere a máquina antes de gastar: junta o que `src/system/machine.ts` diz do disco e da caixa com o programa de cada agente (se existe, a versão, o login ou os modelos), e diz que programas a caixa não acha |

## preparation

| Arquivo | Papel |
| --- | --- |
| `src/preparation/index.ts` | a porta do módulo `preparation`: só o que os outros módulos usam dele |
| `src/preparation/setup.ts`, `src/preparation/configured.ts` | o que o `setup` deduz de um repositório, em funções puras, e quem lê, grava e acha a configuração pelo nome |
| `src/preparation/drafting.ts` | o `ticket`: chama quem escreve e quem lê, dentro dos limites que existem, e grava |
| `src/preparation/draft.ts`, `src/preparation/issue.ts` | o que os dois recebem e o arquivo que sai da resposta, em funções puras, as linhas da segunda leitura e da recomendação de não mudar nada na tela, e a leitura da issue |
| `src/preparation/progress.ts` | a linha do andamento do `ticket`: a etapa atual e o tempo dela, só num terminal |
| `src/preparation/cases.ts` | confere se um arquivo pode ser o caso novo de uma recusa ou defeito |
| `src/preparation/intake.ts` | o que uma execução recebe: lê e confere o fluxo, o projeto e o pedido inteiro, lê a versão nova do ticket e copia a pasta do fluxo |

## evaluation

| Arquivo | Papel |
| --- | --- |
| `src/evaluation/index.ts` | a porta do módulo `evaluation`: só o que os outros módulos usam dele |
| `src/evaluation/review.ts` | os pedidos do `review`, e se cabem na avaliação de agora; funções puras |
| `src/evaluation/adjusted.ts` | compara a entrega com o que foi provado, pela branch da entrega e pela de partida, só lendo os objetos do git |
| `src/evaluation/redone-merge.ts` | acha o squash de uma entrega na branch principal, quando ela partiu da branch de outro trabalho, e o compara com o merge refeito em memória; só lê os objetos do git |
| `src/evaluation/stats.ts` | sequência, entregas e paradas de cada projeto, e a sequência geral; funções puras |
| `src/evaluation/pending.ts` | quem espera a pessoa, e em que ordem; funções puras |
| `src/evaluation/figures.ts` | as contas de tempo, gasto e casos de uma execução, que o terminal e a janela usam; só lê |

## conductor

| Arquivo | Papel |
| --- | --- |
| `src/conductor/index.ts` | a porta do módulo `conductor`: só o que os outros módulos usam dele |
| `src/conductor/after-crash.ts` | depois da queda, encerra o que sobrou e avisa a pessoa |
| `src/conductor/conductor.ts` | executa um passo por vez até terminar ou parar |
| `src/conductor/notice.ts` | o motivo do aviso, pelo estado em que a execução parou; função pura |

## control

| Arquivo | Papel |
| --- | --- |
| `src/control/index.ts` | a porta do módulo `control`: só o que os outros módulos usam dele |
| `src/control/control.ts` | o que a pessoa manda fazer com uma execução, sem imprimir nada: começar, responder, avaliar, publicar, retomar, seguir sem esperar, cancelar (também conferido: só encerra a execução parada no evento que a pessoa viu, sem condutor vivo) e provar de novo; não fica com a trava depois de abrir o condutor |

## wave

| Arquivo | Papel |
| --- | --- |
| `src/wave/index.ts` | a porta do módulo `wave`: só o que os outros módulos usam dele |
| `src/wave/wave.ts` | o formato do arquivo da onda, a lista de issues, a spec (aprovação e critérios), os passos que o fluxo da onda exige e a ordem em que as issues vão andar; a regra do `after` dos tickets; o que já está na branch de partida para as issues de fora da lista (`Outside`) e as linhas delas; funções puras |
| `src/wave/check.ts` | `wave check`: lê o arquivo da onda, o projeto, as branches que ocupam o nome da onda, o fluxo da onda, a spec do commit de partida, o que já foi entregue das issues de fora da lista e o ticket de cada issue, e devolve as linhas, os avisos ou os erros, e o que leu (`CheckedWave`), para a abertura copiar o mesmo texto; só lê, e nada grava |
| `src/wave/events.ts` | os eventos de uma onda, com os campos de cada um, e a leitura das linhas de `events.jsonl`; funções puras |
| `src/wave/state.ts` | o estado de uma onda a partir dos eventos, a linha de cada issue e a lista de ondas; `openStart`, a onda que ainda está aberta; funções puras |
| `src/wave/status.ts` | `wave status`: lê as pastas de `waves/`, e mostra a lista ou o detalhe de uma onda; só lê; `listWaves`, `readWave` e `wavesRoot` dão as ondas a quem abre uma |
| `src/wave/open.ts` | `openWave`: abre uma onda a partir do arquivo que `wave check` aceita; confere de novo a partida e as ondas abertas no repositório, copia o conferido para `waves/<id>/`, cria a branch `onda/<nome>` e grava `wave_started`; uma abertura de cada vez por repositório, e desfaz a pasta e a branch se algo falha depois da cópia |

## board

| Arquivo | Papel |
| --- | --- |
| `src/board/index.ts` | a porta do módulo `board`: só o que os outros módulos usam dele |
| `src/board/board.ts` | o cartão de cada execução no quadro: a coluna, a frase, os casos, o motivo da volta, o tempo e o gasto, e o que ela espera da pessoa; os projetos; as vagas ocupadas; e o gasto de hoje; funções puras |
| `src/board/seen.ts` | lê uma execução do disco para quem a mostra: o que o cartão do quadro usa, e o tempo e o gasto; não faz nada ao ser importado; só lê |
| `src/board/follow.ts` | o laço de um leitor aberto: escreve numa linha JSON o que quem o chama leu das execuções, de novo quando isso muda, e um sinal de vida a cada 5 s, até a entrada fechar; recomeça com o motor do disco diante de um evento que não conhece; não faz nada ao ser importado; só lê |
| `src/board/board-feed.ts` | lê as execuções do disco. Sem argumento, escreve o quadro numa linha JSON, uma vez; com `--follow`, fica aberto, escreve outro quadro quando algo muda e um sinal de vida a cada 5 s, até a entrada fechar, e recomeça com o motor do disco diante de um evento que não conhece; só lê |

## window

| Arquivo | Papel |
| --- | --- |
| `src/window/index.ts` | a porta do módulo `window`: só o que os outros módulos usam dele |
| `src/window/panel.ts` | o cabeçalho do painel de uma execução (o título, o resumo do ticket, a tentativa, o tempo e o gasto), os passos e a última volta, e o que o ticket diz (os casos, o que fica de fora, os limites, de onde ele veio, o texto inteiro e os avisos), a tabela das provas (o que cada caso viu no código de hoje e em cada tentativa), ou por que ela não pode ser mostrada, a caixa da aprovação (a pergunta, as respostas que o motor aceita e o caminho que ele sugere, ou por que o ticket não pode ser aprovado), a caixa da pergunta (o que foi perguntado, por que o agente parou, o que ele tentou, as respostas que o motor aceita e para qual delas vai o texto livre), a caixa de uma parada por limite (qual limite acabou, quanto já foi usado e o que retomar libera), a de uma queda ou de uma falha (quando e onde foi, e o que retomar faz), a do que só o terminal resolve (a pergunta e, com o condutor vivo, o comando), e a confirmação de cancelar (o que sai do quadro, o que fica guardado e quanto já foi gasto, ou, numa nova prova, a entrega que volta a valer); funções puras |
| `src/window/run-feed.ts` | lê do disco a execução que recebe como argumento e escreve numa linha JSON o que `src/window/panel.ts` decide, uma vez; com `--follow` depois dela, fica aberto, escreve de novo quando a linha muda e um sinal de vida a cada 5 s, até a entrada fechar, e recomeça com o motor do disco diante de um evento que não conhece; só lê |
| `src/window/run-order.ts` | recebe pela entrada, numa linha JSON, a resposta, a retomada ou o cancelamento conferido que outro programa pede a uma execução, confere a forma, chama `src/control/control.ts` e diz numa linha se ela valeu ou por que foi recusada |

## terminal

| Arquivo | Papel |
| --- | --- |
| `src/terminal/index.ts` | a porta do módulo `terminal`: só o que os outros módulos usam dele |
| `src/terminal/cli.ts`, `src/terminal/report.ts` | comandos e o que eles imprimem |

## Fora de `src/`

| Arquivo | Papel |
| --- | --- |
| `skills/ovenbird/` | a [instrução](conversa.md) que um agente segue para conversar pela pessoa |
