# Os 42 critérios da fatia Agente

Resultado de 2026-12-26, com Node 24.24.0, bubblewrap 0.9.0, util-linux 2.39.3 e git 2.43.0, no Linux em uma máquina na nuvem. A suíte tem 491 testes: os 247 que já estavam na `main`, dois deles ajustados porque passos `agent` deixaram de ser recusados, e 244 desta fatia. Passou inteira como administrador e como usuário comum. No nome dos testes, `A10` é o critério 10 desta spec: `node --test --test-name-pattern='A10\b' 'tests/*.test.ts'`.

Nenhum modelo foi chamado e nada foi gasto. Os testes usam um Claude de mentira. Os de `a3-claude.test.ts` e um de `a7-tickets.test.ts` usam o Claude Code de verdade (2.1.358) numa caixa sem rede, com login e API de mentira, e são pulados onde ele não está instalado, como no CI. O critério 39 só tem teste assim, então o CI não o confere.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 1 | `run` para na aprovação em até 2 s, sem chamar o programa | passou | 2 em `a1-agents.test.ts`, `a10-review.test.ts`, como "run imprime o identificador em até 2 s e para na aprovação sem chamar o programa" |
| 2 | modelo, esforço e texto chegam ao programa, com o que descreve o trabalho marcado como dado | passou | 4 em `a1-agents.test.ts`, `a11-owner.test.ts`, como "o programa recebe o modelo e o esforço do papel, e o texto vem pela entrada padrão" |
| 3 | plano gravado, com a solução pronta que foi procurada, e entregue inteiro ao implementador | passou | 11 em `a1-agents.test.ts`, `a3-claude.test.ts`, como "o plano fica em data.plan e chega inteiro ao implementador" |
| 4 | cópia do commit de partida, sem o que não tem commit | passou | 3 em `a1-agents.test.ts`, `a9-review.test.ts`, como "a cópia parte do commit do run, sem o que não tem commit, e não muda se a pessoa troca de branch" |
| 5 | o repositório da pessoa fica como estava | passou | 1 em `a1-changes.test.ts`, como "o repositório da pessoa fica como estava, e só a lista de worktrees muda enquanto a execução anda" |
| 6 | a mudança é salva em qualquer fim, e a cópia só é apagada depois | passou | 23 em `a1-changes.test.ts`, `a10-review.test.ts`, `a12-review.test.ts`, `a9-review.test.ts`, como "changes.patch leva arquivo novo, binário, link, permissão e remoção, e deixa de fora o que o git ignora" |
| 7 | fluxo com defeito é recusado, com o passo e o motivo | passou | 9 em `a2-preflight.test.ts`, como "sem aprovação é recusado com o passo e o motivo, sem criar pasta" |
| 8 | projeto e `RuntimePlan` com defeito são recusados, com o campo | passou | 18 em `a2-preflight.test.ts`, `a9-review.test.ts`, como "sem runtime é recusado com o nome do campo" |
| 9 | falta de programa, login, disco ou isolamento aparece no `run` | passou | 13 em `a2-preflight.test.ts`, `a9-review.test.ts`, como "sem o programa: run diz o que falta e o comando que resolve" |
| 10 | um pedido mínimo por modelo antes do primeiro agente | passou | 7 em `a10-review.test.ts`, `a2-preflight.test.ts`, `a3-claude.test.ts`, como "antes do primeiro agente, cada modelo recebe um pedido mínimo, contado no gasto" |
| 11 | revisor desligado responde `skipped` | passou | 1 em `a2-preflight.test.ts`, como "com review false, o passo reviewer responde skipped sem chamar o programa" |
| 12 | planejador só lê | passou | 2 em `a3-boxes.test.ts`, `a3-claude.test.ts`, como "o planejador lê a cópia sem poder mudá-la, e não recebe ferramenta de escrita nem de comando" |
| 13 | o programa do agente só vê o que a tabela das caixas lista | passou | 6 em `a3-boxes.test.ts`, `a9-review.test.ts`, como "o programa do agente só vê o que a tabela das caixas lista" |
| 14 | comando do agente sem rede, sem login e sem processo de fora | passou | 12 em `a10-review.test.ts`, `a3-boxes.test.ts`, `a9-review.test.ts`, como "um comando roda sem rede, sem login e sem processo de fora, e devolve código e texto" |
| 15 | nada que está escrito no projeto é carregado pelo programa | passou | 11 em `a10-review.test.ts`, `a3-boxes.test.ts`, `a3-claude.test.ts`, `a9-review.test.ts`, como "ferramenta ou servidor diferente dos do papel encerra o programa com agent_broken" |
| 16 | arquivo protegido mudado é desfeito, e o veredito vira `blocked` | passou | 11 em `a10-review.test.ts`, `a12-review.test.ts`, `a3-boxes.test.ts`, como "arquivo protegido mudado, criado ou apagado é desfeito, e só ele; o veredito vira blocked" |
| 17 | script isolado | passou | 15 em `a10-review.test.ts`, `a12-review.test.ts`, `a3-boxes.test.ts`, como "script isolado roda sem rede, com o fluxo só para leitura e a cópia em worktree, e o que ele muda some" |
| 18 | `.git` plantado na cópia | passou | 8 em `a10-review.test.ts`, `a3-boxes.test.ts`, `a9-review.test.ts`, como ".git plantado na cópia é apagado antes de o git olhar para ela, e o programa dele nunca roda" |
| 19 | dúvida vira pergunta, com motivo da lista e tentativas, e a resposta chega aos passos seguintes | passou | 27 em `a11-owner.test.ts`, `a12-review.test.ts`, `a3-claude.test.ts`, `a4-outcomes.test.ts`, como "o programa de verdade devolve ao modelo a resposta fora do formato, e ele corrige na mesma conversa" |
| 20 | planejador recebe a falha anterior | passou | 4 em `a12-review.test.ts`, `a4-outcomes.test.ts`, como "depois da falha, o planejador recebe plano, resultado, respostas e diferença, e o implementador só a revisão nova" |
| 21 | plano revisado | passou | 2 em `a4-outcomes.test.ts`, como "depois da falha, o planejador recebe plano, resultado, respostas e diferença, e o implementador só a revisão nova" |
| 22 | `done` sem mudança vira `no_change` | passou | 7 em `a12-review.test.ts`, `a4-outcomes.test.ts`, `a6-resume.test.ts`, como "done de quem não mudou nada vira no_change" |
| 23 | resposta sem veredito e programa que falha | passou | 9 em `a10-review.test.ts`, `a4-outcomes.test.ts`, `a6-resume.test.ts`, como "no_change vindo do agente é invalid_verdict, e o status traz a mensagem" |
| 24 | troca de modelo não é aceita | passou | 6 em `a3-claude.test.ts`, `a4-outcomes.test.ts`, `a9-review.test.ts`, como "o programa de verdade que responde com outro modelo não vale, mesmo com a resposta certa" |
| 25 | gasto e tempo somam na execução inteira | passou | 2 em `a10-review.test.ts`, `a5-limits.test.ts`, como "o gasto e o tempo somam na execução inteira, também entre versões do ticket, e só dos agentes" |
| 26 | o programa recebe como teto o que resta | passou | 2 em `a5-limits.test.ts`, como "o programa recebe como teto o que resta do limite" |
| 27 | limite de gasto pausa | passou | 5 em `a10-review.test.ts`, `a3-claude.test.ts`, `a5-limits.test.ts`, `a9-review.test.ts`, como "orçamento e conversa retomada no programa de verdade" |
| 28 | limite de tempo encerra e pausa | passou | 2 em `a5-limits.test.ts`, como "no limite de tempo o programa recebe SIGINT, e a pausa traz o gasto do trecho" |
| 29 | crédito pago e limite do plano | passou | 5 em `a3-claude.test.ts`, `a5-limits.test.ts`, como "o que o programa de verdade diz em cada falha vira o motivo certo" |
| 30 | pausa avisa, e só `resume` libera mais | passou | 5 em `a5-limits.test.ts`, como "cada pausa liberada soma um limite igual, só do tipo que acabou" |
| 31 | resultado gravado antes da queda não é pago de novo | passou | 2 em `a10-review.test.ts`, `a6-resume.test.ts`, como "resultado gravado antes da queda é usado sem chamar o programa de novo" |
| 32 | queda no meio continua a mesma conversa | passou | 7 em `a10-review.test.ts`, `a3-claude.test.ts`, `a6-resume.test.ts`, `a9-review.test.ts`, como "orçamento e conversa retomada no programa de verdade" |
| 33 | `kill -9` não deixa processo vivo | passou | 9 em `a10-review.test.ts`, `a6-resume.test.ts`, `a9-review.test.ts`, como "condutor morto com kill -9 não deixa processo das duas caixas" |
| 34 | `cancel` em até 5 s, com a mudança salva | passou | 8 em `a10-review.test.ts`, `a12-review.test.ts`, `a6-resume.test.ts`, `a9-review.test.ts`, como "cancel durante um agente que atende termina em até 5 s, com a mudança salva e o gasto que ele disse" |
| 35 | gasto perdido numa queda vira "ao menos" | passou | 4 em `a10-review.test.ts`, `a6-resume.test.ts`, `a9-review.test.ts`, como "morto no meio, resume continua a mesma conversa, com a cópia como estava, na mesma visita" |
| 36 | versão nova do ticket começa numa cópia limpa | passou | 4 em `a7-tickets.test.ts`, `a9-review.test.ts`, como "queda enquanto a cópia antiga é apagada não estraga o trabalho dela, que já estava salvo" |
| 37 | login e pasta dele não aparecem nos registros | passou | 1 em `a7-tickets.test.ts`, como "nada na pasta da execução traz o login nem o que mais há na pasta dele" |
| 38 | `status` mostra gasto, tempo, papel e modelo, e separa gasto e ciclos por papel | passou | 10 em `a10-review.test.ts`, `a11-owner.test.ts`, `a12-review.test.ts`, `a7-tickets.test.ts`, `a9-review.test.ts`, como "runtime.json com {} não derruba o status" |
| 39 | login compartilhado com a sessão do dia a dia | passou | 1 em `a7-tickets.test.ts`, como "com o login vencido, a caixa e uma sessão comum da pessoa fazem uma renovação só, e a pasta fica como estava" |
| 40 | roteiro de teste, do `run` ao `delivered` | passou com o Claude de mentira; falta com o de verdade | 2 em `a8-example.test.ts`, como "o exemplo do roteiro vai de run a delivered, e a prova dele pega um conserto errado" |
| 41 | a execução usa até o fim a cópia que fez das instruções | passou | 6 em `a11-owner.test.ts`, como "a execução usa até o fim as instruções que copiou, e a próxima usa as novas" |
| 42 | limite mostra as tentativas e questiona a premissa | passou | 11 em `a11-owner.test.ts`, `a12-review.test.ts`, como "no limite de falhas iguais, o status lista as tentativas e faz a pergunta fixa" |

## O limite de memória das caixas

É a [issue 197](https://github.com/mrpaiva/ovenbird/issues/197), depois da fatia. Os critérios são os da issue, e os testes estão em `tests/memory-limit.test.ts`, com um do texto do PR em `r3-pull.test.ts` e um do quadro em `board.test.ts`, com o número no nome.

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | o comando do agente que passa do limite é encerrado com o motivo, e o seguinte roda | passou |
| 2 | vale a soma dos processos, e o que eles dividem conta uma vez | passou |
| 3 | os arquivos em `/tmp` e nas outras pastas que ficam na memória contam | passou |
| 4 | um caso da prova que passa do limite não passa, mesmo com a resposta certa gravada | passou |
| 5 | um teste do projeto que passa do limite é falha; no código de partida, a execução para | passou |
| 6 | um script isolado que passa do limite para a execução | passou |
| 7 | o limite é um quarto da memória, e um comando abaixo dele não muda | passou |
| 8 | funciona sem senha de administrador e sem instalar nada | passou: os testes rodam como usuário comum, e o código só lê `/proc` |

O que ficou sem prova:

- **Num Ubuntu de mesa**, com o perfil do AppArmor que restringe o `bwrap`. Se ele não deixar ler `/proc` da caixa, os arquivos em `/tmp` deixam de contar, e o que os processos dividem conta mais de uma vez.
- **Várias caixas ao mesmo tempo perto do limite.** Com três agentes e duas provas, cinco caixas podem somar mais que a memória do computador. O limite é de cada uma.

O que escapa do limite, visto na revisão:

- **Memória dividida que não é arquivo**, como a de um `mmap` compartilhado e anônimo ou um `memfd`.
- **Uma pasta na memória que o próprio comando monta**, com `unshare` e `mount`.
- **Um programa que passa do limite e termina antes da conferência**, que é a cada 0,2 s.

## O que a caixa pode ocupar no condutor

O condutor atende dois sockets que um programa de dentro da caixa abre: o da ferramenta de comando (`src/commands.ts`) e o da saída do opencode (`src/exit.ts`). Sem um limite, esse programa podia fazer a memória do condutor crescer sem fim. Os testes estão em `tests/connection-limit.test.ts`.

| O que | Limite | Ao passar |
| --- | --- | --- |
| conexões da saída | 100 abertas | a nova é fechada, com aviso no log |
| conexões da ferramenta de comando | 20 abertas | a nova é fechada, com aviso no log |
| um pedido à ferramenta de comando | 1.048.576 caracteres | a conexão é fechada, com aviso no log. O maior comando que o Linux aceita tem 128 KB |
| comandos esperando | 100 | o pedido recebe um erro que diz isso |
| respostas que ninguém lê | as dos pedidos já aceitos, até 100 | a conexão para de ser lida até alguém ler |
| o número do pedido, que a resposta repete | número, ou texto de até 200 caracteres | a resposta sai com ele nulo |
| bytes que passam pela saída | o que cabe nos sockets | quem manda é segurado, nos dois sentidos |

O condutor também lê os arquivos em que o programa do agente escreve (`src/claude.ts`). Sem um limite, uma saída sem fim o prendia, e uma linha sem fim o derrubava com cerca de 512 MB. Os testes estão em `tests/endless-line.test.ts`.

| O que | Limite | Ao passar |
| --- | --- | --- |
| uma linha da saída ou da conversa guardada | 33.554.432 caracteres | a linha não conta, como a que não é um JSON inteiro; as seguintes contam |
| uma leitura da saída, a cada volta | 100 ms, olhados a cada bloco de 1 MB; um bloco leva até cerca de 1,5 s | o resto fica para a volta seguinte, depois de olhar o prazo e o cancelamento |
| o id de um pedido, o nome de uma ferramenta ou de um modelo | 200 caracteres | não é guardado |
| pedidos de ferramenta guardados | 401, um a mais que o limite de uso | o seguinte não é guardado |
| modelos que responderam | 20 | o seguinte não é guardado |
| o fim do log, de onde sai o motivo da falha | 65.536 caracteres | uma linha maior sai sem o começo, com `[cortado]` |

No disco, a saída e o log do agente não têm limite. Quando o programa termina, o que falta da saída é lido de uma vez: com gigabytes de linhas que parecem eventos, isso pode levar minutos.

Uma conexão da saída cujo cliente sumiu só dá lugar a outra quando o destino fecha a parte dele, ou quando manda algo. Um servidor comum fecha ao saber do fim.

## O que não deu para testar

- **Os modelos e o login de verdade (40).** Se os modelos seguem o contrato, se o plano que um escreve serve ao outro e quanto custa. É o que o [roteiro](teste-agente.md) confere, com até cerca de US$ 1. Em 2026-12-26 o dono do projeto deixou esse teste para quando o Ovenbird der para usar como produto, e a fatia entrou na `main` sem ele. No mesmo dia, o planejador e o implementador rodaram uma vez com os modelos de verdade no [teste da Prova](criterios-prova.md#teste-com-o-claude-de-verdade). O critério continua aberto: faltam a retomada depois de um `kill -9` e a conferência do login no fim.
- **As caixas num Ubuntu de mesa.** Ele restringe o isolamento que o `bwrap` usa, e o `run` recusa com o motivo se não conseguir. A máquina dos testes não tem essa restrição. Em 2026-12-26, num Ubuntu 26.04 de mesa com ela ligada e o perfil `bwrap-userns-restrict` do AppArmor, a suíte passou inteira, com os testes das caixas. No CI, um Ubuntu 24.04 em que um perfil do AppArmor libera o `bwrap`, as caixas abrem e isolam. Sem esse perfil, não foi testado.
- **O aviso de crédito pago e o de limite do plano (29).** O formato veio do próprio programa e da documentação. Nenhum foi visto acontecendo.
- **Renovação do login no serviço de verdade (39).** Foi testada com um serviço de mentira. Matar o programa à força no instante exato da renovação pode pedir um login novo.
- **Disco cheio e queda de energia.** O disco cheio foi simulado impedindo a gravação, e só foram simuladas mortes de processo.
- **Repositório muito grande.** `cancel` levou 4,4 s com 20 mil arquivos. Um maior pode passar dos 5 s do critério 34: o comando avisa, e a execução termina depois.
- **O formato da resposta na API de verdade (19).** O programa de verdade o aceita e devolve ao modelo o que veio errado. Se a API o recusar, a execução para no primeiro agente.
- **Se a marca de dado muda o que o modelo faz (2, 14).** Os testes mostram que o texto não consegue encerrá-la e que quem obedece a ele é barrado. Se um modelo obedece menos por causa dela, só dá para ver com modelos de verdade.
