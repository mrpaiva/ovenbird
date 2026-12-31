verified_sha: 5a9d8108db48e774377a6a8b01b310d8700f7451
fix_pass_sha: 0580e22e94d6bfd95dbc96a4edd54e76cb548a54

# Revisão da fatia Agente

Este começo é a primeira revisão, de antes das correções. O estado atual está em [Integração com a `main`](#integração-com-a-main), no fim.

Feita em 2026-12-25 por um agente que não escreveu o código. Nenhum modelo foi chamado e nada foi gasto: as sondagens usaram o Claude de mentira dos testes ou o Claude Code de verdade numa caixa sem rede, com login e API de mentira.

**Veredito: não está pronta.** O caminho normal funciona, e a suíte passa (366 de 366). Mas duas configurações comuns de máquina quebram o isolamento (1 e 2), uma queda apaga trabalho já salvo (3), e um comando do agente alcança um arquivo fora da cópia e tranca a execução (4). O roteiro com o Claude de verdade (critério 40) deve esperar ao menos esses quatro.

## Findings

| # | Gravidade | Critério ou regra | O que acontece | Sondagem e resultado |
| --- | --- | --- | --- | --- |
| 1 | crítica | `Must never`: rodar fora da caixa código do agente | O condutor chama `git` pelo nome, com a cópia como pasta atual. Se o `PATH` da pessoa tem um trecho relativo, como `./node_modules/.bin`, ele roda o `git` que o agente deixou na cópia, com a pasta pessoal, o login e a rede ao alcance. | `PATH=./node_modules/.bin:...`, e o implementador cria `node_modules/.bin/git`. O programa rodou fora da caixa e gravou na pasta pessoal a lista do que há nela. A execução terminou em `delivered`, sem aviso. |
| 2 | crítica | 13, 14 e `Must never`: ver algo fora da cópia | As caixas montam em `/opt/node` a pasta dois níveis acima do Node. Com o Node instalado em `~/.local/bin`, isso é `~/.local` inteira: chaveiro, dados de programas e as outras execuções. Em `~/bin`, seria a pasta pessoal. A conferência do `run` não percebe, porque só procura no caminho original. | Node copiado para `~/.local/bin/node`. `check` respondeu `válido`, e um comando do agente leu `/opt/node/share/keyrings/segredo` e listou `/opt/node/state/ovenbird/runs`. |
| 3 | alta | 36, 6 e `Must never`: perder trabalho | Depois de aprovar a versão 2, o condutor grava `changes-1.patch` e apaga a cópia antiga. Se cai enquanto apaga, `resume` acha a cópia pela metade, regrava o arquivo a partir dela e perde o trabalho. | `kill -9` no condutor com a cópia parcialmente apagada, e `resume`. Antes, `changes-1.patch` tinha o trabalho; depois, só a remoção de `src/color.ts`. A execução terminou em `delivered`. |
| 4 | alta | 14, 33, 34 e `Must never`: mudar algo fora da cópia | O processo 1 da caixa segura a trava no descritor 3, e um comando do agente a abre por `/proc/1/fd/3`. É o arquivo `lock` da execução, que guarda quais processos estão vivos. Com lixo nele, `answer`, `resume` e `cancel` param de funcionar até alguém consertar à mão. | O comando `echo "{lixo" > /proc/1/fd/3` saiu com 0. Depois, `answer` e `cancel` saíram com 1 e `Expected property name or '}' in JSON`. Igual como administrador e como usuário comum. |
| 5 | alta | 4, 5, 6 | Se a pasta pessoal passa por um link, o git grava o caminho real da cópia, e o Ovenbird procura pelo caminho com link. A cópia é dada como sumida depois de o planejador já ter sido pago, e a linha dela fica em `git worktree list` para sempre. | `HOME` apontando para um link. A execução parou em `failed (copy_broken)` no implementador. `cancel` terminou em `unsaved`, e a cópia continuou na lista. |
| 6 | média | 8, 16 | `repository` pode ser uma subpasta de um repositório, e a cópia é sempre o repositório inteiro. `protected` passa a valer a partir da raiz, e o arquivo que a pessoa quis proteger fica solto, sem aviso. | `"repository":"repo/sub"` e `"protected":["package.json"]`. `check` respondeu `válido`, o agente trocou `sub/package.json`, o veredito foi `done` e a troca foi para `changes.patch`. |
| 7 | média | 13, 39, door 5 | A cobertura da pasta do login é montada uma vez, no começo. O que a sessão do dia a dia cria depois aparece na caixa, e um arquivo coberto que ela troca por outro com o mesmo nome fica descoberto. As ferramentas de arquivo do Claude de verdade recusaram essa pasta, então o que falha é a segunda barreira. No outro sentido, o programa cria na pasta da pessoa as pastas que ainda não existem lá. | Com o agente rodando, `settings.json` foi trocado e `CLAUDE.md` e `todos/a` foram criados: antes `settings.json` aparecia vazio, depois os três apareceram, os dois arquivos com o conteúdo. Com o Claude de verdade e uma pasta só com a credencial, sobraram `backups/`, `plugins/` e `sessions/`, os dois primeiros com arquivos. |
| 8 | média | 15, 24 | Ferramentas, chave de API e troca de modelo só são conferidas a cada 0,2 s, enquanto o programa roda. Se a resposta chega nesse intervalo, o veredito vale. O caminho que usa a resposta gravada antes de uma queda também não confere. | O implementador de mentira respondeu com outro modelo e, em outra vez, com `apiKeySource: user` e a ferramenta `Bash`: os dois viraram `done`. No Claude de verdade, a última resposta encerra a conversa sem outro pedido; com o modelo trocado nela, `readOutcome` devolveu o veredito. |
| 9 | média | 6, 36 | Se o trabalho da versão antiga não pode ser gravado, o condutor morre, e o `status` diz só `interrupted`. Depois do `cancel`, ele aponta uma pasta que não existe. | Gravação de `changes-1.patch` impedida. O resultado foi `interrupted: o condutor morreu`; depois, `unsaved` com o caminho de `worktree-2`, e o trabalho estava em `worktree-1`. |
| 10 | média | regra da Fluxo: uma execução estragada não esconde as outras | `status` sem argumento falha inteiro se faltar o `runtime.json` de uma execução que já gastou. | Arquivo apagado em uma de duas execuções: saída 1, `ENOENT`, e nenhuma linha. |
| 11 | baixa | 27 e "sem saldo, o passo não começa" | Se os pedidos mínimos gastam todo o limite, o passo começa mesmo assim, com teto 0. | Limite de 0,03 e dois pedidos de 0,02: o planejador rodou com `--max-budget-usd 0`, e o total foi a 0,54. O Claude de verdade recusa o 0, e o motivo vira `agent_broken` em vez de `cost_limit`. |
| 12 | baixa | 35 | Uma queda durante os pedidos mínimos perde o gasto deles, e o total não vira "ao menos", porque nenhum evento diz que começaram. | Dois pedidos de 0,30, queda e `resume`: `usd: 0` e `usage_incomplete: false`. |
| 13 | baixa | 9, door 5 | Com `~/.claude/projects` sendo um link, a caixa não abre, e o erro culpa o login. | `check` saiu com 1 e `não há login do plano`, com o login no lugar. |
| 14 | baixa | 6, 22 | O agente pode deixar algo que o git ou o Node não aceita, e o trabalho não vira arquivo. O motivo não chega ao agente no `resume`. | `.gitattributes` com `working-tree-encoding=UTF-16`, ou uma pasta `.GIT`: `copy_broken`. Pastas com 2.500 níveis: o condutor morre a cada `resume`. Nos três casos, `cancel` termina em `unsaved` e a cópia fica. |

## As correções da primeira revisão da spec

| Correção | Texto | Código |
| --- | --- | --- |
| `cancel` numa execução parada grava a mudança (6, door 4) | certo | faz, em `waiting`, `failed` e no meio do passo; falha na troca de versão (3 e 9) |
| trabalho pronto não vira `no_change` depois de uma queda (door 4, 17, 22) | certo | faz |
| limite do plano já no pedido mínimo (10) | certo | faz |
| crédito pago no mesmo aviso que diz `rejected` (29) | certo | faz |
| arquivo ignorado não entra na prova (16, 17) | certo | faz |
| configuração de git da pessoa não estraga o `changes.patch` (6) | certo | faz |
| depois de `continue`, o planejador recebe a falha (20) | certo | faz |
| opções que fecham a lista de ferramentas (15) | certo | passa todas; a conferência da lista tem o furo do 8 |
| `SIGINT` vai ao próprio programa (28) | certo | faz |
| door 5 e critério 39, mudados depois | a door 5 promete demais: "tudo o que há nela" só vale para o que havia no começo do passo | a renovação única funciona; a cobertura não acompanha a pasta (7) |

As respostas do dono do projeto foram seguidas: sem `login`, vale o login da pessoa, e as linhas de `Must never` que ele aprovou falham só no que está em `Findings`.

## Notes

- `cancel` com um agente que ignora o pedido e 20 mil arquivos no repositório levou 4,4 s. Um repositório maior deve passar dos 5 s; aí o comando sai com 1, e o condutor termina depois.
- Queda entre desfazer um arquivo protegido, ou apagar um `.git` plantado, e gravar o evento: no `resume`, o veredito deve virar `done` em vez de `blocked`. Não testado.
- Queda entre apagar a cópia e apagar a linha dela em `git worktree list`: a linha deve ficar, porque o próximo `run` só procura pastas. Não testado.
- Um script `isolated` deve alcançar a trava e o próprio log do mesmo jeito que no 4. Não testado.
- `protected` aceita `vitest.config.[jt]s` como texto literal, que não protege nada, e não avisa.
- A entrada de um script `isolated` leva caminhos da máquina, em `project` e em `approved.path`.
- Algo que suma da pasta do login entre a listagem e a montagem pode ser recriado vazio nela. Não testado.
- O README aponta para `docs/criterios-agente.md`, que não existe, e o `AGENTS.md` pede essa tabela.
- O que foi sondado e se comportou bem:
  - `run` com o Claude de verdade levou cerca de 0,35 s.
  - O teto de gasto numa conversa retomada conta só o trecho novo.
  - Um comando de 330 s devolveu a resposta ao programa.
  - Menção com `@` a um arquivo de fora não entrou no pedido ao modelo.
  - Um repositório plantado com `fsmonitor`, filtro e ganchos não rodou nada na caixa do programa.
  - Desfazer um arquivo protegido, com a pasta dele trocada por um link para fora, não tocou no que está fora.
- Não testado: modelos e login de verdade (critério 40), o roteiro `testar.sh`, disco cheio de verdade e queda de energia.

## Correções

Feitas em 2026-12-25 por quem construiu, em uma passada. Os testes estão em `tests/a9-review.test.ts` e falham no código revisado. Elas passaram pela segunda revisão, abaixo.

| # | O que mudou |
| --- | --- |
| 1 | programas são procurados só em pastas absolutas do `PATH` |
| 2 | do lugar em que o Node foi instalado, só entram o `node` e o `npm` |
| 3 | a cópia troca de nome antes de ser apagada, e uma meio apagada nunca é lida como inteira |
| 4 | os processos das caixas fechadas são anotados num arquivo que elas não alcançam |
| 5 | o caminho da cópia é comparado sem links |
| 6 | `repository` que não é a raiz do repositório é recusado |
| 7 | sem mudança no código: a trava da renovação precisa da pasta de verdade. A door 5 e o README agora dizem até onde vai a cobertura |
| 8 | ferramentas, chave e modelo são conferidos de novo antes de aceitar a resposta, também na que sobrou de uma queda |
| 9 | a execução para com `copy_broken`, e o `status` mostra a cópia que existe |
| 10 | sem o `RuntimePlan` guardado, o `status` mostra o gasto sem os limites |
| 11 | o saldo é conferido de novo depois dos pedidos mínimos |
| 12 | um evento marca o começo dos pedidos mínimos |
| 13 | com `projects` sendo um link, a pasta das conversas é montada no lugar para onde ele aponta |
| 14 | `.git` com qualquer mistura de maiúsculas é apagado, e pastas fundas não derrubam o condutor. Codificação trocada em `.gitattributes` continua parando com `copy_broken`, com a cópia guardada |

Das notas, também mudaram: `[ ]` em `protected` é recusado, scripts isolados usam o mesmo registro do 4, e a tabela de critérios existe.

## Segunda revisão: as correções

Feita em `068965c` por dois agentes que não escreveram o código. Achou uma falha crítica, cinco médias e quatro baixas, corrigidas em `d6c1c52`. Os testes estão em `tests/a10-review.test.ts`.

| Gravidade | O que acontecia | O que mudou |
| --- | --- | --- |
| crítica | um trecho vazio em `LD_LIBRARY_PATH` fazia o git do condutor carregar uma biblioteca deixada na cópia | o git recebe só `PATH`, `HOME` e `XDG_CONFIG_HOME`, e começa fora da cópia |
| média | uma falha ao gravar o registro o deixava ilegível | a linha incompleta é descartada na gravação seguinte |
| média | uma trava do git deixada por uma queda recusava todo `resume` | índice e trava nascem de novo a cada uso |
| média | uma resposta já paga era paga de novo depois de `copy_broken` | ela é conferida de novo, sem chamar o agente |
| média | nomes de arquivo que não são UTF-8 se perdiam | os nomes são tratados byte a byte |
| média | `copy_broken` perdia o gasto do passo | o gasto vai no evento |
| baixa | quatro casos de aviso errado, trava solta pelo agente e queda ao desfazer um protegido | corrigidos, um teste para cada |

Um terceiro agente conferiu `d6c1c52` e achou seis pontos menores, corrigidos em `19fdf59`. Um quarto conferiu `19fdf59` e achou dois baixos, corrigidos em `f890a27`.

## Terceira revisão: os textos acrescentados depois

Os critérios 2, 3, 14, 19 e 38 mudaram e o 41 e o 42 nasceram depois da construção. O código deles, `b86ad3e`, foi revisado por dois agentes que não o escreveram: um contra os textos aprovados, outro contra conteúdo hostil, quedas e regressões. Nada crítico nem alto. Os testes das correções estão em `tests/a12-review.test.ts`.

| Gravidade | O que acontecia | O que mudou |
| --- | --- | --- |
| média | uma parada com motivo inválido passava no formato do programa, e só o condutor recusava | cada veredito tem a sua forma, e o modelo corrige na mesma conversa |
| média | uma queda perdia o motivo da recusa, ou repetia um antigo | vale o que está no disco, e só até o agente voltar a falar |
| média | um script podia fazer o `status` falhar com um `data.stop` estranho | motivo e decisões só vêm de agente |
| média | o resumo de um passo podia imitar uma resposta da pessoa | cada um vai na sua cerca |
| média | instruções da execução estragadas levavam um texto vazio ao modelo, pago | a execução para com `roles_broken` antes de gastar |
| média | arquivo salvo com CRLF e depois marcado como texto contava como mudado, e protegido travava o ticket | vale o conteúdo no disco, e não o que o git converte |
| baixas | lista do que foi desfeito cortada ou forjada, tentativas escondidas por um script, `failure` em branco | corrigidas |

As correções foram conferidas quatro vezes, por um agente diferente a cada vez, porque três delas abriram um defeito novo:

| Commit conferido | O que apareceu | O que mudou |
| --- | --- | --- |
| `783da65` | alta: tirar o CR de um arquivo não chegava ao `changes.patch` | a comparação passou a usar o conteúdo cru (`b5dfbcd`) |
| `b5dfbcd` | média: a prova isolada via um CR que a pessoa não receberia | a cópia era reescrita antes da prova (`7fbe771`) |
| `7fbe771` | alta: uma queda durante essa reescrita estragava o trabalho do agente | a prova ganhou uma pasta só dela, `deliverable/`, e a cópia não é mais tocada (`137da0b`) |
| `137da0b` | nada que impeça a entrega | seis notas, abaixo |

**Veredito da última conferência:** pode ser entregue, e é seguro rodar o roteiro com o login de verdade. A suíte passou, 475 de 475, como administrador e como usuário comum, e `testar.sh` terminou em `TUDO CERTO` com o Claude Code de verdade, sem rede e com API de mentira.

O que ficou como está:

- Se a mudança mexe em `.gitattributes`, `git apply` pode deixar no disco um fim de linha diferente do que a prova leu. Depois do commit, o conteúdo é o mesmo.
- Regra de `info/attributes`, que só existe no repositório da pessoa, vale na prova e não num clone de outra pessoa.
- Uma prova que deixa uma pasta impossível de apagar deixa também `deliverable-<número>` na pasta da execução. Só ocupa disco.
- Se a pasta da execução perde a permissão de escrita no meio de uma prova, o condutor cai. Devolvida a permissão, `resume` termina.
- Se o agente fala e morre sem dizer o gasto, e a retomada seguinte cai antes de falar, uma recusa antiga pode ser dita de novo.
- Numa das sondagens, o Claude Code de verdade abriu uma vez por versão numa caixa com rede, com um login de mentira. Respondeu que não havia login, e nenhuma resposta de modelo apareceu.

## Integração com a `main`

Em 2026-12-26 a branch recebeu a `main` com o CI, as regras novas do `AGENTS.md` e o `npm run sabotage`. Três sabotagens da Fluxo passaram a apontar para `src/sandbox.ts`, para onde a fatia levou o código delas. Um agente que não escreveu a integração conferiu `2c25223` e não achou nada que impeça a entrega. As 33 sabotagens são pegas pelo mesmo motivo de antes. Das 28 que ele fez no código desta fatia, 4 passaram sem ser notadas, e viraram os dois primeiros achados:

| Gravidade | O que acontecia | O que mudou |
| --- | --- | --- |
| baixa | o teste da pasta trocada por um link passava mesmo sem a proteção, porque aceitava a falha do próprio `bwrap` | o teste exige que o comando tenha rodado |
| baixa | três limites não eram testados no valor exato: 100 KiB de diferença, 20 arquivos ignorados e a versão mínima do Claude Code | um teste para cada; o código já estava certo |
| baixa | no CI, sem o Claude Code instalado, o critério 39 não é conferido, e nada dizia isso | está escrito na tabela de critérios |
| baixa | `docs/teste-agente.md` dizia que o roteiro nunca tinha rodado | diz que só rodou com API de mentira |

Outro agente conferiu essas correções em `17d39d9`: as quatro fecharam. Ele achou mais um uso da mesma proteção contra links sem teste, o dos caminhos `readonly`, e o teste que ele escreveu entrou no do `protected`. Ficou como está: o teste dos 100 KiB falha para quem roda a suíte com `core.abbrev` diferente de 7 na configuração do git, e trocar o limite de 20 arquivos por 21 não seria notado.

O primeiro CI do PR derrubou 1 dos 491 testes, o que tenta soltar a trava pelo descritor 3 do processo 1 (critério 33). O produto estava certo. O teste exigia que o kernel deixasse pegar o descritor, e o Ubuntu recusa isso antes, por causa do `ptrace_scope`. Agora o teste lê essa configuração e exige o que cabe a ela: a recusa, ou o descritor solto sem efeito na trava. Nas máquinas que recusam, ele não prova que a caixa segura outro arquivo.

**Aberto:** o critério 40, o teste com o Claude de verdade num Ubuntu de mesa. O dono do projeto o adiou em 2026-12-26, até o Ovenbird dar para usar como produto.

## Issue 197: o limite de memória das caixas

Feita em 2026-12-30 por um agente que não escreveu o código, em duas voltas (`8d9ef20` e `3722c6f`). **Veredito: os oito critérios passam, com os escapes escritos em [criterios-agente.md](../../../docs/criterios-agente.md).**

| O que a revisão achou | Situação |
| --- | --- |
| uma pasta montada por cima do `/tmp` da caixa era medida como memória, e encerrava um comando legítimo | corrigido, com teste |
| o motivo sumia do resumo da prova, do quadro e do achado do revisor | corrigido, com teste |
| um programa encerrado no código antigo contava como falha de antes, no achado do revisor e no texto do PR | corrigido, com teste |
| memória dividida que não é arquivo, pasta na memória montada pelo próprio comando e pico entre duas conferências escapam do limite | escrito na documentação |

Das 12 sabotagens da primeira volta, os testes pegavam 6 e outra só por acaso. Agora pegam 9. Escapam: ignorar o disco de troca, conferir a cada 2 s em vez de 0,2 s, e a ordem entre prazo e memória na mensagem do comando.

## O que a caixa pode ocupar no condutor

Feita em 2026-12-31 por um agente que não escreveu o código, em duas voltas (`b118b3b` e `d309893`). **Veredito: aprovado, com os limites escritos em [criterios-agente.md](../../../docs/criterios-agente.md#o-que-a-caixa-pode-ocupar-no-condutor).**

| O que a revisão achou em `src/commands.ts` | Situação |
| --- | --- |
| um pedido esperando guardava o texto inteiro dele: 60 pedidos de 1 MB passavam de 1,2 GB | corrigido, com teste; com 100 pedidos, a memória fica em até 11 MB |
| um `id` com 200 mil níveis derrubava o condutor, também antes desta mudança | corrigido, com teste |
| as respostas repetiam um `id` de qualquer tamanho e se acumulavam | corrigido: o `id` tem até 200 caracteres |
| cem clientes que somem, com um destino que não fecha, ocupam todas as vagas da saída até `close()` | aceito e escrito na documentação |

Das 14 sabotagens, os testes pegam as 14.

## O que a saída de um agente pode ocupar no condutor

Feita em 2026-12-31 por um agente que não escreveu o código, em três voltas. O defeito foi achado ao construir o ticket F1 da issue 171, e já existia: `follow`, em `src/claude.ts`, juntava na memória uma linha que nunca termina. Medido por quem corrigiu: com 600 MB, o código antigo levou 68 s e falhou por passar do maior texto que o Node guarda.

| O que a revisão achou | Situação |
| --- | --- |
| uma saída contínua prendia a leitura, e o prazo e o cancelamento não eram olhados | corrigido, com teste: cada leitura para depois de 100 ms |
| linhas curtas que não são eventos custavam 2 µs cada, e 64 MB delas levavam mais de um minuto | corrigido, com teste: a linha que não começa com `{` é recusada antes |
| ids e nomes de modelo enormes, em linhas completas, passavam de 2 GB | corrigido, com teste: até 200 letras, 401 pedidos e 20 modelos |
| um link para `/dev/zero` no lugar da conversa guardada prendia o condutor | corrigido, com teste: só arquivo comum, e só dentro de uma pasta |
| um arquivo solto na pasta das conversas, ou uma conversa sem permissão de leitura, derrubava o condutor | corrigido, com teste |
| o motivo tirado do log começava no meio de uma linha enorme, sem dizer | corrigido, com teste: `[cortado]` |
| a saída e o log não têm limite em disco, e o fim da saída é lido de uma vez | aceito e escrito em [criterios-agente.md](../../../docs/criterios-agente.md#o-que-a-caixa-pode-ocupar-no-condutor) |
| um log que termina com mais de 65.536 caracteres em branco dá `saiu com N` | aceito |

Quem corrigiu mediu as sabotagens: os testes pegam todas, menos encurtar os 100 ms, que não faz mal.
