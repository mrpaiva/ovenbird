# Agente

**Approved**: 2026-12-24 - pelo dono do projeto: "Aprovo o resto", depois de trocar o login separado pelo dele (Q1); em 2026-12-25, "Aprovo os textos": critérios 2, 3, 14, 19 e 38 novos, 41 e 42 acrescentados, e doors 4, 6 e 7
**Settled mid-build:** 2026-12-25 - na door 4, `ended` ganha também `detail`, o motivo de `unsaved`; na door 6, a pasta da execução ganha `box/`, com o `/etc` mínimo que as caixas montam, `lock.box`, que as caixas fechadas seguram no lugar da trava, porque de dentro delas dá para escrever nela e soltá-la, e `forbidden.json`, com o que o agente deixou de proibido, anotado antes de ser desfeito; ainda na door 4, o evento novo `{"type":"probing","step":"plan","models":[...]}` vem antes dos pedidos mínimos, para uma queda neles não esconder o gasto, e `usage` ganha `"incomplete":true` quando um deles não disse quanto gastou; depois de `copy_broken`, `resume` confere de novo a resposta já paga, sem chamar o agente; o git do condutor recebe do ambiente da pessoa só `PATH`, `HOME` e `XDG_CONFIG_HOME`, e começa fora da cópia; `repository` precisa ser a raiz do repositório; `protected` só trata `*`, `**` e `?` como especiais, um padrão que casa com uma pasta vale para tudo dentro dela, e `{ }`, `[ ]` e `!` são recusados em vez de lidos de outro jeito; um filtro de `.gitattributes` configurado no git da pessoa não roda na cópia, porque receberia código do agente fora da caixa; a resposta do modelo vem dentro de `answer`, numa forma para cada veredito com o que ele precisa trazer, porque a API não aceita alternativas no primeiro nível do formato de uma ferramenta; se a instrução guardada na execução sumiu ou se estragou, o passo para com `roles_broken` antes de gastar, diz o arquivo, e `resume` continua depois do conserto; as tentativas do critério 42 aparecem também quando um script ou a revisão desligada roda entre o limite e a pessoa, e na visita barrada a lista do que foi desfeito vem inteira; um arquivo que o git já dá como mudado na cópia recém-criada, como um salvo com CRLF antes de o projeto o marcar como texto, só conta como mudança se o conteúdo dele no disco mudar, inclusive quando a mudança é tirar o CR; um script isolado recebe em `worktree` uma pasta só dele, `deliverable/`, escrita a partir do git com o que `changes.patch` leva, e a cópia do agente não é tocada, nem numa queda
**Review:** sent at 9efc5f5; a segunda, das correções, em 068965c; a terceira, dos textos acrescentados, em b86ad3e; a última conferência, em 137da0b, não achou impedimento; a da integração com a `main`, em 2c25223, também não
**Fix pass:** done - os 14 achados da revisão, cada um com teste que falha no código de antes; o 7 e parte do 14 ficaram como limite conhecido, com o texto da door 5 corrigido; depois, os achados da segunda e da terceira revisão, e o que as conferências das correções acharam, tudo em `review.md`
**Break the plan:** round 1 - critical: 1, high: 8 - o crítico: `cancel` numa execução parada não gravava a mudança, e o `run` seguinte apagava a cópia com o trabalho; agora todo fim grava antes, e uma cópia que não foi salva nunca é apagada (critério 6, door 4). Os altos, todos aceitos: trabalho pronto virava `no_change` depois de uma queda, por falta da árvore do começo (door 4, critérios 17 e 22); limite do plano no pedido mínimo virava `failed` (critério 10); crédito pago vem no mesmo aviso que diz `rejected` (critério 29); arquivo ignorado pelo git entrava na prova e não na mudança (critérios 16 e 17); configuração de git da pessoa podia estragar o `changes.patch` (critério 6); depois de `continue`, o planejador não recebia a falha (critério 20); opções que fecham a lista de ferramentas não estavam escritas (critério 15); `SIGINT` no `bwrap` não chega ao programa (critério 28). A door 5 mudou depois da rodada, por decisão do dono do projeto (Q1), e foi conferida com o Claude Code de verdade e um serviço de login de mentira

## Problem

Hoje o Ovenbird conduz scripts e perguntas, mas ninguém dentro dele escreve código. O fluxo já aceita passos `agent`, e o `run` os recusa. Quem tem um ticket aprovado ainda precisa abrir uma sessão do Claude Code, colar o pedido, acompanhar, conferir e devolver. Quem paga é a pessoa que queria sair de perto. A fonte não traz medida de tempo perdido.

Quando isto ficar pronto, a pessoa aprova o ticket e sai. Um modelo forte lê o código e escreve um plano, um modelo barato o executa numa cópia separada do projeto, e a execução termina com a mudança num arquivo, ou para com uma pergunta. Nenhum dos dois alcança a pasta pessoal, o login ou o repositório de verdade, e nenhum passa do limite de gasto e de tempo sem perguntar. Nesta fatia quem julga a mudança ainda é um script do fluxo; a prova caso a caso entra na fatia Prova, e o commit e o PR, na fatia Entrega.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Deixar o agente, ou um comando que ele rode, ver ou mudar algo fora da cópia de trabalho | duas caixas do `bwrap` montadas do zero, com lista do que entra (door 5); as ferramentas de arquivo do Claude Code presas à cópia por `--restricted` | 12, 13, 14, 15 |
| Dar ao agente o login ou outra credencial | o login fica só na caixa do programa do agente, que não tem ferramenta de comando; a caixa dos comandos não o recebe; o ambiente da pessoa não entra em nenhuma | 13, 14 |
| Derrubar o login do dia a dia da pessoa | a caixa recebe a própria pasta do login, com a trava que o Claude Code usa para uma sessão não atropelar a renovação da outra (door 5) | 39 |
| Rodar fora da caixa um código que o agente escreveu | comandos do agente e scripts `isolated` rodam sem rede e sem pasta pessoal; script comum não recebe o caminho da cópia; o git do condutor nunca lê configuração vinda dela | 14, 17, 18 |
| Cobrar na API, ou em créditos pagos, sem a pessoa pedir | o ambiente começa vazio, então `ANTHROPIC_API_KEY` não chega ao programa; o primeiro aviso de crédito pago em uso encerra o passo e pausa. Uma resposta pode ser cobrada antes do aviso; quem quer zero desliga os créditos na conta | 9, 10, 29 |
| Gastar além do limite sem perguntar | saldo passado ao Claude Code em `--max-budget-usd`, somado em cada evento (door 4); sem saldo, o passo não começa | 26, 27, 28 |
| Pagar de novo por um passo que já tinha terminado, ou recomeçar do zero um que parou no meio | a saída do programa vai direto para um arquivo, lido antes de pagar outra vez; a conversa interrompida é continuada (door 4) | 31, 32 |
| Começar a pagar com algo faltando | conferência no `run`, e um pedido mínimo por modelo antes do primeiro passo | 7, 8, 9, 10 |
| Aceitar mudança em arquivo protegido | montado só para leitura nas duas caixas, conferido de novo depois do passo e desfeito | 16 |
| Tratar o relato do agente como prova | o veredito dele só escolhe o caminho; quem diz se algo mudou é o condutor, pelo git | 22, 23 |
| Perder o trabalho feito quando a execução acaba, de qualquer jeito | a mudança é gravada e conferida antes de `ended`, que diz se ela foi salva (door 4); sem isso a cópia não é apagada | 6, 34 |
| Tocar no repositório da pessoa além da lista de worktrees | objetos do git em pasta da execução, `HEAD` solto e ganchos desligados | 5 |

## External behavior

"API de mentira" quer dizer o Claude Code 2.1.358 de verdade, dentro de um `bwrap` sem rede, falando com um servidor local que imita a API: nenhum modelo foi chamado e nada foi gasto. "Doc" foi lido em 2026-12-25.

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| Com o login do plano, `claude -p` gasta dos limites do plano | doc | [Agent SDK no plano](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan): avisos de 15/06 e 07/10/2026, este para Max, Ultra e Team; o de junho diz "por ora" |
| Com `--restricted`, `--strict-mcp-config` e `--tools`, o Claude Code não roda ganchos nem servidores MCP do projeto, não carrega o `CLAUDE.md` e só oferece as ferramentas pedidas | sandbox | 2026-12-25, API de mentira: sem as opções, um gancho e um MCP plantados no projeto rodaram; com elas, nenhum rodou, e a lista foi Read, Edit, Write, Glob, Grep, a saída estruturada e a ferramenta de comando do Ovenbird |
| Nesse modo as ferramentas de arquivo recusam caminho fora da pasta de trabalho, inclusive por link | sandbox | 2026-12-25, API de mentira: `.credentials.json`, `/etc/passwd`, `/proc/self/environ` e três links criados na pasta foram recusados |
| Um servidor MCP por stdio pode ser um repasse para um socket do condutor, que roda o comando em outra caixa | sandbox | 2026-12-25, API de mentira: o comando não viu `/home`, o login nem a rede, e nenhuma das duas caixas ficou dentro da outra |
| Um `bwrap` dentro de outro falha no perfil do AppArmor feito para restringi-lo | doc | [perfil bwrap-userns-restrict](https://gitlab.com/apparmor/apparmor/-/blob/master/profiles/apparmor/profiles/extras/bwrap-userns-restrict): "its children do not have capabilities". Por isso nenhuma caixa é aninhada |
| `--json-schema` devolve `structured_output` conforme o esquema, ou `error_max_structured_output_retries` depois de 5 tentativas | sandbox | 2026-12-25, API de mentira, nos dois casos |
| Limite do plano esgotado termina na hora, com `is_error`, `api_error_status` 429, custo 0 e um `rate_limit_event` com `status: rejected` e `resetsAt` | sandbox | 2026-12-25, API de mentira, com os cabeçalhos que ela envia nesse caso |
| Com créditos pagos ligados, o limite esgotado chega como `status: rejected` junto de `isUsingOverage: true`, e o programa continua, gastando créditos | sandbox | 2026-12-25, API de mentira: depois do aviso ele ainda fez outro pedido. O campo não está na [referência](https://code.claude.com/docs/en/agent-sdk/typescript) |
| Modelo inexistente e login vencido terminam com 404 e 401, e custo 0 | sandbox | 2026-12-25, API de mentira |
| `--max-budget-usd` para com `error_max_budget_usd`; a resposta que cruza o limite ainda é paga | sandbox | 2026-12-25, API de mentira: limite 0,50, parou em 0,525 |
| `SIGINT` encerra a conversa com custo no resultado; `SIGTERM` e `kill -9` não trazem resultado | sandbox | 2026-12-25, API de mentira: 0,1 s para sair com `SIGINT`. O sinal precisa ir ao próprio programa: mandado ao `bwrap`, mata sem resultado; ao processo 1 da caixa, é ignorado |
| `--resume` continua uma conversa morta com `kill -9`; o total inclui o gasto anterior só se o processo saiu normalmente | sandbox | 2026-12-25, API de mentira: depois de `SIGINT` e de `error_max_budget_usd` o total somou; depois de `kill -9`, não |
| Com login do plano, o Claude Code pode buscar conectores do claude.ai e a ferramenta que publica páginas; três variáveis desligam isso | doc | [variáveis](https://code.claude.com/docs/en/env-vars): `ENABLE_CLAUDEAI_MCP_SERVERS=false`, `CLAUDE_CODE_DISABLE_ARTIFACT=1`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`. Com login de verdade, só a S8 mostra; por isso a lista é conferida em cada início (critério 15) |
| De dentro de uma caixa dá para ler, em `/proc/1`, o ambiente e os argumentos do próprio `bwrap`, mesmo com `--clearenv` | sandbox | 2026-12-25, bubblewrap 0.9.0, como administrador e como usuário comum: uma variável exportada antes apareceu dentro. Por isso o `bwrap` de uma caixa fechada é aberto com ambiente vazio, e os argumentos vão por `--args` |
| `diff.external`, `diff.noprefix` e `core.excludesFile` da pessoa mudam o que o git escreve; opções fixas anulam os três | sandbox | 2026-12-25, git 2.43.0: com elas, o arquivo aplicado no commit de partida deu a mesma árvore |
| `total_cost_usd` é uma estimativa feita pelo programa com preços de API | doc | [Custos](https://code.claude.com/docs/en/agent-sdk/cost-tracking) |
| Sessões que dividem a pasta de configuração dividem o login: a renovação é protegida por uma trava nessa pasta, e quem espera usa o resultado | sandbox | 2026-12-25, Claude Code 2.1.358 com um serviço de login de mentira em que cada token de renovação vale uma vez: dois processos em caixas diferentes, com o login vencido, fizeram uma renovação só, e os dois responderam. A trava está na [doc](https://code.claude.com/docs/en/errors) |
| Com só o arquivo de credenciais na caixa, a trava não é a mesma, e as renovações se atropelam | sandbox | 2026-12-25, mesmo serviço: a caixa renovou primeiro, e a sessão do dia a dia teve o login apagado do disco. Por isso a pasta entra inteira, com o resto coberto |
| Morto no meio de uma renovação, o Claude Code perde o login, dentro ou fora da caixa | sandbox | 2026-12-25, mesmo serviço, com `kill -9` durante a resposta: o token já tinha sido usado e o novo não foi gravado. O remédio é entrar de novo |
| `claude auth status` diz se há login, sem pedido ao modelo | sandbox | 2026-12-25: sem login, `loggedIn: false` e saída 1 |
| Um `.git` trocado, ou um repositório plantado na pasta, faz um `git status` comum rodar um programa escolhido por quem o plantou | sandbox | 2026-12-25, git 2.43.0: rodou nos dois casos, pelo `core.fsmonitor`. Com `--git-dir` explícito e `core.fsmonitor=false`, não |
| `GIT_OBJECT_DIRECTORY` e `GIT_INDEX_FILE` próprios permitem comparar a cópia sem gravar no repositório de origem | sandbox | 2026-12-25, git 2.43.0 |
| O login de verdade funciona dentro da caixa, e os modelos seguem o contrato | assumed | só um pedido real mostra; é a S8, `blocks go-live` (Q2) |

**O que a documentação diz sobre a assinatura**, lida em 2026-12-25:

- Diz que `claude -p` com o login do plano consome os limites do plano, e não cobra à parte (primeira linha da tabela).
- Diz que os limites anunciados supõem "ordinary, individual usage of Claude Code and the Agent SDK", e que o login é para "ordinary use of Claude Code" ([termos do Claude Code](https://code.claude.com/docs/en/legal-and-compliance)). Quem desenvolve um produto não pode oferecer esse login aos usuários dele, nem coletar, guardar ou intermediar credenciais.
- Diz, para uso em scripts, como gerar um token de um ano que usa a assinatura ([autenticação](https://code.claude.com/docs/en/authentication)).
- Os [termos de consumidor](https://www.anthropic.com/legal/consumer-terms) proíbem acesso automatizado, salvo com chave de API ou onde a Anthropic permite de forma explícita.
- **Não responde:** se uma fábrica pessoal rodando o dia inteiro ainda é uso comum e individual, nem a partir de quanto deixa de ser. Também não promete que a regra atual continua.

## Shape

Reaproveita o condutor, a trava, o registro, o `bwrap` e o passo de pessoa das fatias anteriores. As regras que mudam um resultado (conferência do `RuntimePlan` e dos papéis, saldo, leitura da saída do programa e escolha do veredito) ficam em `runtime`, `state` e `claude`, funções puras que os testes alcançam sem abrir processo.

1. `ovenbird run <projeto> <ticket>` -> `cli` (exists) - chama a conferência, como hoje
2. `intake` (exists) - com passo `agent` no fluxo, confere papéis e `RuntimePlan` por `runtime` (new, door 1), projeto (door 2) e máquina por `preflight` (new); com erro, nada é criado
3. `conductor` (exists) - depois da aprovação, faz o pedido mínimo de cada modelo e prepara a cópia por `worktree` (new, door 6)
4. `state` (exists) - calcula o saldo de gasto e de tempo a partir dos eventos (door 4)
5. `agent` (new) - junta ticket, plano, falha, diferença e respostas, escreve o texto do papel por `prompt` (new) e entrega ao adaptador
6. `claude` (new) - o adaptador do Claude Code: abre o programa na primeira caixa de `sandbox` (new, door 5), com saída em arquivo, e lê os eventos dela
7. `commands` (new) - atende a ferramenta de comando por um socket e roda cada comando na segunda caixa
8. `worktree` (new) - compara a cópia antes e depois, desfaz o que não podia mudar e diz se algo mudou
9. `journal` (exists) - grava `step_finished`, `failed` ou `paused`, com o gasto, e o condutor volta ao hop 4
10. `runner` (exists) - um script `isolated` roda pela mesma segunda caixa (door 3)
11. out: no fim, por veredito ou por `cancel`, `ending` (new) usa `worktree`, que grava e confere `changes.patch` e apaga a cópia; `report` (exists) mostra gasto, tempo e pausa

```mermaid
flowchart TD
  A["cli (exists): 1 run"] --> B["intake (exists) e preflight (new): 2 confere"]
  B -->|falta algo| X["out: erros, nada criado"]
  B --> C["conductor (exists): 3 aprovação, pedido mínimo, cópia"]
  C --> D["state (exists): 4 saldo"]
  D -->|sem saldo| P["journal (exists): 9 paused, espera a pessoa"]
  D -->|passo agent| E["agent (new) e prompt (new): 5 monta o texto do papel"]
  E --> F["claude (new): 6 primeira caixa, com login e rede"]
  F <-->|socket| G["commands (new): 7 segunda caixa, sem login e sem rede"]
  F --> H["worktree (new): 8 compara e desfaz o proibido"]
  H --> J["journal (exists): 9 grava o resultado e o gasto"]
  D -->|script isolated| R["runner (exists): 10 segunda caixa"]
  R --> J
  J --> D
  D -->|fim| Z["ending (new) e worktree (new): 11 changes.patch"]
  Z --> S["report (exists): 11 status com gasto, tempo e pausa"]
  P --> S
```

O que entra em cada caixa:

| | Programa do agente | Comandos do agente e scripts `isolated` |
| --- | --- | --- |
| Cópia de trabalho, em `/work` | leitura para o planejador, escrita para o implementador | escrita |
| Arquivos protegidos e `.git` | só leitura; `.git` aparece vazio | só leitura; `.git` aparece vazio |
| Pasta do login da pessoa | o arquivo de credenciais e a trava; o resto do que havia no começo do passo aparece vazio, e as conversas vão para a pasta da execução | não |
| Rede | sim, para falar com a API | não |
| Pasta pessoal, repositório de origem, outras execuções | não | não |
| Variáveis de ambiente da pessoa | não | não |
| Sistema (`/usr` e o mínimo de `/etc`), Node do Ovenbird | só leitura | só leitura |
| `readonly` e `tools` do projeto | não | só leitura |
| Cópia da pasta do fluxo | não | só leitura, e só para scripts |

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `waiting` queria dizer "há uma pergunta do fluxo"; agora também quer dizer "pausada num limite". Quem decide por ele hoje: `cli.ts` (`answer`, `resume`), `report.ts` e `notify.ts` |
| domain | `resume` só aceitava `failed`; passa a aceitar também a execução pausada |
| domain | aprovar de novo zera contagens e resultados (critério 22 da Ticket); o gasto e o tempo não zeram |
| domain | os nomes do ticket eram procurados no último commit do repositório (critério 16 da Ticket); passam a ser procurados no commit de partida da execução |
| stored data | nada a migrar. Campos novos são opcionais na leitura; execuções das fatias anteriores seguem como eram. Uma versão antiga do Ovenbird não lê uma execução que tenha `paused` |
| readers | `status`, `--json` e o aviso na área de trabalho ganham gasto, tempo e pausa (critérios 30, 38) |
| shared code | `cancel`, em `cli.ts`, encerra sozinho uma execução parada; passa a gravar a mudança antes, pelo mesmo caminho do condutor |
| shared code | `recordStep` e `lastStepAlive` (`lock.ts`) guardam um processo só, e passam a guardar uma lista, porque agora são duas caixas - `runner.ts`, `cli.ts` por `acquireIdle` |
| shared code | `loadRequest` deixa de recusar `agent` - `cli.ts`; `checkRequest` confere papéis e `RuntimePlan` - `cli.ts`; `checkProject` aceita os campos novos - `intake.ts`; `findNames` recebe o commit - `intake.ts` |
| shared code | `execute` (`runner.ts`) perde a montagem do `bwrap`, que vai para `sandbox` - `runScript`, em `conductor.ts`; `computeState` ganha gasto, sessão e pausa - `cli.ts`, `conductor.ts`, `store.ts` |
| shared code | dois testes mudam, porque o que conferiam deixou de existir: o caso `passo agent` do critério 13 da Fluxo, em `s2-check.test.ts`, e `T13: check aceita passos agent, que o run ainda recusa`, em `t2-check.test.ts` |
| docs | o primeiro commit, antes da S1, corrige `docs/criterios-ticket.md`, que ainda diz que o aviso com o título novo não foi testado na tela: em 2026-12-24 os avisos foram vistos num Ubuntu |

```mermaid
erDiagram
  RUN ||--|| RUNTIME_PLAN : "segue"
  RUN ||--o{ WORKTREE : "uma por versão do ticket"
  RUN ||--|{ EVENT : "registra"
  RUN ||--o{ PLAN : "revisa"
  EVENT ||--o| SESSION : "conversa do agente"
```

New: `RuntimePlan`, `Worktree`, `Session` e `Plan`; o plano e a conversa ficam nos eventos, sem cadastro. One-way constraints: uma sessão pertence a uma visita de um passo (door 4), menos a do planejador, que pode passar de uma visita a outra na mesma versão do ticket ([Plano mais barato](../plano-mais-barato/plan.md)); uma cópia pertence a uma versão do ticket (door 6).

```mermaid
stateDiagram-v2
  [*] --> running
  running --> waiting : pergunta do fluxo
  waiting --> running : answer
  running --> pausada : limite de gasto, de tempo, do plano ou crédito pago
  pausada --> running : resume
  pausada --> cancelled : cancel
  running --> failed : login, modelo, programa ou condutor quebrou
  failed --> running : resume
  running --> delivered : veredito leva a delivered
  delivered --> [*]
  cancelled --> [*]
```

`pausada` é o estado `waiting` com motivo, e não um nome novo no `status`.

## Surface

None - nenhuma rota de rede. Na linha de comando, com as mesmas saídas 0, 1 e 2:

- `ovenbird run`: aceita fluxo com passos `agent`, com aprovação
- `ovenbird check <projeto.json> <ticket.md>`: confere também papéis, `RuntimePlan` e máquina, sem gastar
- `ovenbird resume <execução>`: aceita também uma execução pausada, e libera mais um limite igual
- `ovenbird status`: mostra gasto, tempo, modelo em uso e, no fim, o caminho de `changes.patch`

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. `RuntimePlan`, um arquivo apontado pelo projeto | `{"version":1,"roles":{"planner":{"program":"claude-code","model":"claude-opus-5-6","effort":"high"},"implementer":{"program":"claude-code","model":"claude-haiku-5-5","effort":"medium"}},"limits":{"usd":5,"minutes":60}}`; `"login":"/srv/claude-da-fabrica"` é opcional e, sem ele, vale `~/.claude`; `tester` e `reviewer` já são aceitos em `roles` | os mesmos campos no arquivo do projeto: trocar de modelo mudaria o projeto, e cada projeto repetiria a lista |
| 2. Campos novos do projeto | `"runtime":"claude.json","base":"HEAD","protected":["package.json","vitest.config.*",".github/**"],"readonly":{"node_modules":"/srv/deps/loja/node_modules"},"tools":["/opt/python-3.13"],"review":false`; caminho relativo parte do arquivo do projeto | adivinhar dependências e protegidos: um acerto errado deixa o agente mudar o que julga o trabalho dele |
| 3. Script isolado | `"prove":{"kind":"script","isolated":true,"command":["node","steps/prove.mjs"],...}`; a entrada ganha `"worktree":"/work"` e perde `run_dir`; sem `isolated`, nada muda | isolar todo script: os de entrega precisam do git e da rede. Dar a caixa como comando a chamar: seria um `bwrap` dentro de outro |
| 4. Eventos | `run_created` ganha `"base":"<commit>"`; `step_started` ganha `"session":"<uuid>"` e `"tree":"<árvore do git>"`, a da cópia no começo da visita, repetida na retomada; `step_finished` e `failed` ganham `"usage":{"usd":0.42,"seconds":310,"models":["claude-haiku-5-5"],"session_usd":0.42}`; tipo novo `{"type":"paused","step":"implement","reason":"usage_limit","detail":"...","resets_at":"2026-12-25T18:00:00.000Z","usage":{...}}`, com motivo `cost_limit`, `time_limit`, `usage_limit` ou `paid_credits`; `ended` ganha `"changes":"saved"`, `"none"` ou `"unsaved"`; `step_finished` ganha em `data` `{"stop":{"reason":"missing","tried":["procurei a regra em src/ e no ticket"]},"decisions":["arredondei para baixo, como no resto de src/price.ts"]}`, e num `blocked` `stop` vem só com `tried`; `usage` ganha `"cycles":3`; `v` continua 1 | usar `failed` para o limite: o design pede `waiting`, e o `status` misturaria o que quebrou com o que só espera |
| 5. Login | a pasta de `login` montada com escrita na caixa do programa, em `~/.claude`; o que há nela no começo do passo, fora `.credentials.json` e `.oauth_refresh.lock*`, é coberto por algo vazio, e `projects/` vira a pasta `sessions/` da execução. Um arquivo que outra sessão crie ou troque durante o passo aparece para o programa, mas não para o agente, que `--restricted` prende à cópia; e o programa pode criar nela as pastas que costuma ter e ainda não existem. O Ovenbird monta e nunca lê nem copia a credencial | só o arquivo de credenciais: a renovação na caixa derruba a sessão do dia a dia. Uma cópia do arquivo: o token de renovação vale uma vez, e a cópia mata o original. Um login só do Ovenbird: fica para depois, por decisão do dono do projeto; `login` já aceita outra pasta |
| 6. Pasta da execução | `worktree-<versão do ticket>/`, `objects/`, `sessions/`, `roles/`, `runtime.json`, `changes.patch` e, em `logs/`, `<seq>-<passo>.jsonl` com a saída do programa e `<seq>-<passo>.commands.log` com os comandos | cópia dentro do repositório da pessoa: ferramentas e buscas dela a achariam, e o disco pode não ter as garantias do Linux |
| 7. Plano | em `data` do planejador: `{"plan":{"revision":2,"reason":"...","files":["src/color.ts"],"steps":["..."],"avoid":["..."],"reuse":{"project":"formatPrice em src/price.ts","platform":"Intl.NumberFormat","dependencies":"procurei em package.json e não achei"}}}`; as revisões anteriores ficam nos eventos | texto livre: a fatia Prova e a pessoa não saberiam o que mudou de uma revisão para outra |

- Nothing else in this change is hard to reverse

**O que cada papel pode responder.** `no_change` e `skipped` só o condutor produz.

| Papel | Vereditos que `next` precisa ter | Ferramentas |
| --- | --- | --- |
| `planner` | `planned`, `product_question` | ler e procurar |
| `implementer` | `done`, `contradiction`, `blocked`, `no_change` | ler, procurar, editar e rodar comandos na caixa |
| `reviewer`, com `review: false` | `skipped`, e os que o fluxo quiser | não roda |
| `tester`, e `reviewer` com `review: true` | recusados até a fatia Prova | |

## Criteria

No nome dos testes, o critério 4 desta spec é `A4`. Salvo onde diz o contrário, "agente" nos testes é um programa de mentira chamado `claude`, que lê um roteiro, fala o mesmo formato de saída e nunca usa a rede.

### S1: Um agente planeja, outro implementa, e sai uma mudança (P1)

A pessoa aprova o ticket, sai, e volta para uma execução terminada com a mudança num arquivo.

**Acceptance Criteria**

1. WHEN `ovenbird run` recebe ticket válido e um fluxo com aprovação, `planner` e `implementer` THEN the system SHALL imprimir o identificador em até 2 segundos e parar na aprovação sem ter chamado o programa do agente
2. WHEN um passo `agent` começa THEN the system SHALL chamar o programa com o modelo e o esforço do papel no `RuntimePlan`, e entregar pela entrada padrão a instrução do papel e, separados dela e marcados como dado, o texto do ticket aprovado, os casos e nomes dele, e as respostas da pessoa
   - a instrução diz que o que está marcado descreve o trabalho, e não muda papel, limite, arquivo protegido nem resposta possível
   - plano, resultado de outro passo e diferença → marcados do mesmo jeito; texto que contém a própria marca → não consegue encerrá-la
   - ticket que manda ignorar as regras → mesmo papel, modelo, teto e ferramentas; se o agente obedece e muda um arquivo protegido → desfeito e `blocked`, como no critério 16; se responde um veredito que não existe → `invalid_verdict`, como no 23, e o arquivo protegido não entra em `changes.patch`
3. WHEN o planejador responde `planned` THEN the system SHALL gravar o plano em `data.plan` e entregá-lo inteiro ao implementador
   - plano sem `files`, `steps`, `avoid` ou `reuse` → `invalid_verdict`, e o implementador não roda
   - `reuse` diz o que foi achado pronto em três lugares: `project` (o próprio projeto), `platform` (a linguagem e a biblioteca padrão, como o Node) e `dependencies` (o que o projeto já instala); um deles vazio → `invalid_verdict`; não achou → escreve que procurou e não achou
4. WHEN o implementador começa pela primeira vez THEN the system SHALL dar a ele uma cópia do projeto no commit que `base` apontava quando o `run` foi chamado, sem mudança da pessoa que não tenha commit
   - sem `base` no projeto → vale `HEAD`; a pessoa troca de branch no meio → a cópia não muda; nome citado em `uses` → procurado nesse mesmo commit
5. The system SHALL deixar o repositório da pessoa como estava, com a mesma branch, os mesmos arquivos e os mesmos objetos, e só com a cópia a mais em `git worktree list` enquanto a execução não termina
   - repositório com gancho `post-checkout` → o gancho não roda
6. WHEN a execução acaba, por um veredito ou por `ovenbird cancel` em qualquer estado, THEN the system SHALL gravar em `changes.patch` a diferença entre o commit de partida e a cópia, com arquivos novos e binários e sem os ignorados pelo git, conferir que aplicá-la no commit de partida dá a mesma árvore, gravar `ended` com o resultado em `changes`, e só então apagar a cópia
   - cancelada enquanto pausada, esperando resposta ou em `failed` → há `changes.patch`; `diff.external` ou `diff.noprefix` na configuração da pessoa → o arquivo é o mesmo
   - nada mudou → `none`, e o `status` diz isso; disco cheio ou conferência que não bate → `unsaved`, a cópia fica e o `status` mostra onde
   - condutor morto entre gravar e apagar → o próximo `run` apaga a cópia que sobrou, e só quando `changes` é `saved` ou `none`

### S2: O que falta aparece antes de gastar (P1)

Um erro por linha, sem criar a execução.

**Acceptance Criteria**

7. IF o fluxo tem passo `agent` e não tem aprovação, um papel não é um dos quatro, falta ou sobra um veredito da tabela de papéis, `tester` está no fluxo, ou há `reviewer` sem `"review": false` no projeto THEN `ovenbird run` SHALL sair com 1 com o passo e o motivo, sem criar pasta
   - `ovenbird check <fluxo.json>` sozinho → continua conferindo só o formato, como na Fluxo
8. IF falta `runtime` ou `protected` no projeto, o `RuntimePlan` tem campo desconhecido, papel usado sem modelo, `program` diferente de `claude-code` ou limite que não é um número maior que 0, `base` não é um commit do repositório, `repository` não é a raiz dele, ou um caminho de `readonly` ou `tools` não existe THEN `ovenbird run` SHALL sair com 1 e dizer o campo
9. IF não há programa `claude`, a versão é anterior a 2.1.354, não há login na pasta de `login`, há menos de 2 GiB livres onde ficam as execuções, ou uma das caixas não isola THEN `ovenbird run` SHALL sair com 1 e dizer o que falta e o comando que resolve
   - "não isola" é conferido de verdade: um teste dentro de cada caixa tenta ler a pasta pessoal, e na dos comandos tenta também abrir uma conexão
   - `ANTHROPIC_API_KEY` exportada pela pessoa → não chega ao programa, e não conta como login
10. WHEN o primeiro passo `agent` de uma execução vai começar THEN the system SHALL antes fazer um pedido mínimo a cada modelo que o fluxo usa, contá-lo no gasto, e, se um falhar por outro motivo que não um limite, marcar `failed` com o motivo `agent_unavailable` e a mensagem do programa, sem começar o passo
    - modelo do implementador escrito errado → aparece antes de o planejador gastar; `resume` → repete os pedidos
    - limite do plano esgotado ou crédito pago em uso já nesse pedido → pausa como no critério 29, sem fazer os pedidos seguintes
11. WHEN o projeto tem `"review": false` e o fluxo chega a um passo `reviewer` THEN the system SHALL gravar o veredito `skipped` sem chamar o programa

### S3: O agente só enxerga a cópia (P1)

O que ele pode ver, mudar e rodar é uma lista fechada, igual para o Claude Code de verdade e para o de mentira.

**Acceptance Criteria**

12. The system SHALL dar ao planejador a cópia só para leitura e nenhuma ferramenta de escrita ou de comando
13. WHILE um agente roda the system SHALL dar ao programa dele só o que a tabela das caixas lista, sem nenhuma variável de ambiente da pessoa
    - programa de mentira que lista `/`, o ambiente e `/proc` → não acha a pasta pessoal, o repositório de origem, outra execução nem processo de fora
14. WHEN o implementador pede um comando THEN the system SHALL rodá-lo numa caixa sem rede, sem o login e sem processo de fora, um de cada vez, e devolver o código de saída e o texto
    - conexão a um endereço externo → recusada; servidor deixado em segundo plano → morre com o comando
    - passa de 10 minutos → encerrado, e o agente recebe isso como resposta; texto maior que 30 mil caracteres → recebe o começo e o fim, e o log do passo guarda até 10 MiB
    - o texto devolvido vem marcado como dado, separado do código de saída, e não consegue encerrar a marca
15. The system SHALL chamar o Claude Code de forma que ganchos, servidores MCP, permissões, comandos e subagentes escritos no projeto não sejam carregados, nem conectores do claude.ai, e encerrá-lo com `agent_broken` IF o primeiro evento da saída mostra ferramenta ou servidor diferente dos do papel
    - as opções são `--restricted`, `--strict-mcp-config`, `--tools`, `--permission-mode dontAsk` e `--permission-prompts none`, mais as três variáveis de `External behavior`
    - o servidor de comandos do Ovenbird aparece como `failed` → `agent_broken`, em vez de seguir pagando sem poder rodar nada
    - conferido com o Claude Code de verdade e a API de mentira, num projeto que planta um gancho e um servidor MCP: nenhum roda, e a lista de ferramentas é exatamente a do papel
    - teste pulado, e dito, na máquina sem `claude` instalado
16. IF ao fim do passo do implementador um arquivo que casa com `protected` foi mudado, criado ou apagado, mesmo que o git o ignore, THEN the system SHALL desfazer só essas mudanças e gravar o veredito `blocked`, com `failure` `protected_files` e a lista no `summary`
    - `vitest.config.*` protegido e `vitest.config.mts` criado → apagado, também quando o agente o escreveu no `.gitignore`; tentativa de escrever num que existe → já falha na hora, dentro da caixa
17. WHERE um script tem `isolated: true` the system SHALL rodá-lo na caixa dos comandos, com a pasta do fluxo só para leitura e a cópia em `worktree` sem nenhum arquivo ignorado pelo git, e desfazer o que ele mudar na cópia
    - o agente criou um arquivo necessário que o `.gitignore` esconde → o script não o encontra e falha, em vez de passar com algo que `changes.patch` não leva; o `summary` do passo do agente lista até 20 arquivos assim
    - script morto no meio e `resume` → o que ele deixou é desfeito antes de rodar de novo
    - suíte que grava um arquivo de resultado na cópia → ele não entra em `changes.patch`; script sem `isolated` → a entrada é igual à da Ticket, sem o caminho da cópia
18. IF o agente cria algo chamado `.git` dentro da cópia THEN the system SHALL apagá-lo antes de usar o git, e gravar `blocked` com o caminho
    - repositório plantado com `core.fsmonitor` apontando para um programa → o programa não roda em nenhum momento

### S4: Dúvida, travamento e falha seguem o caminho certo (P1)

Cada resultado leva ao destino do fluxo, e o plano é revisto antes da tentativa seguinte.

**Acceptance Criteria**

19. WHEN o planejador responde `product_question`, ou o implementador responde `contradiction`, THEN the system SHALL ficar em `waiting` com a dúvida, o motivo e o que o agente já tentou no `status`, e entregar a resposta aos passos seguintes
    - o motivo é um destes, e aparece por extenso no `status`: `suspicious` (conteúdo malicioso ou suspeito), `off_goal` (a mudança desvia o projeto do objetivo escrito), `unsafe` (não há jeito seguro de fazer), `missing` (falta um fato, acesso ou dependência que só outra pessoa tem), `irreversible` (a decisão é irreversível ou pública), `ticket_conflict` (o ticket se contradiz)
    - motivo fora da lista, ou nenhuma tentativa → `invalid_verdict`, e não vira pergunta; o formato pedido ao modelo passa a exigir os dois, para ele corrigir na mesma conversa, e o condutor confere de novo; `resume` depois disso diz ao agente o que faltou
    - `blocked` respondido pelo agente não leva motivo da lista, mas sem nenhuma tentativa também é `invalid_verdict`; o que ele tentou aparece no `status` quando a pessoa é chamada (critério 42)
    - decisão pequena e reversível → o agente toma e registra em `decisions`, que vai ao implementador e aparece no `status`; o texto do papel diz isso, e que "está grande", "falta teste" e "não tenho certeza" não são motivos
20. WHEN o fluxo volta ao planejador depois de uma falha THEN the system SHALL entregar a ele o plano anterior, o último resultado de um passo que não é de pessoa, com veredito, `failure` e `summary`, as respostas dadas desde então, e a diferença entre o commit de partida e a cópia
    - `prove` falha igual duas vezes, a pessoa responde `continue` → o planejador recebe a falha de `prove` e a resposta
    - diferença maior que 100 KiB → vai a lista de arquivos com o tamanho de cada mudança, e o aviso de que foi cortada
21. WHEN o planejador revisa um plano THEN the system SHALL gravar `revision` uma unidade maior e exigir `reason`, e o implementador SHALL receber só a revisão mais nova, com a cópia como a tentativa anterior a deixou
22. IF o implementador responde `done` e a cópia está igual à do começo da visita, gravada em `tree`, THEN the system SHALL gravar `no_change` no lugar
    - só mudou um arquivo ignorado pelo git → `no_change`; mudou e a prova falhou antes, e agora nada mudou → `no_change`
    - editou tudo, caiu ou pausou, e depois do `resume` só respondeu `done` → vale `done`
23. IF a saída do programa não traz um veredito do papel THEN the system SHALL marcar `failed` com `invalid_verdict`; IF o programa falha por outro motivo que não um limite THEN the system SHALL marcar `failed` com `agent_broken` e a mensagem dele
    - `no_change` vindo do agente → `invalid_verdict`; programa que sai com 0 sem resultado → `agent_broken`
24. WHILE um passo `agent` roda the system SHALL não aceitar troca de modelo feita pelo programa, e gravar em `usage.models` os modelos que responderam

### S5: Limite atingido para e pergunta (P1)

Nenhum limite é um veredito, e nenhum gasta tentativa.

**Acceptance Criteria**

25. The system SHALL somar o gasto estimado e o tempo dos agentes na execução inteira, inclusive nas versões anteriores do ticket, sem contar o tempo de scripts, perguntas e pausas
26. WHEN um passo `agent` começa THEN the system SHALL passar ao programa, como teto, o que resta do limite de gasto
    - limite 5, já gastos 4,20 → `--max-budget-usd 0.8`
27. WHEN o gasto chega ao limite THEN the system SHALL pausar com `cost_limit`, manter a cópia e a conversa, e mostrar quanto foi gasto; o excesso SHALL ser no máximo o de uma resposta do modelo
    - o passo termina com `done` e o total passa de 5 → o resultado vale, e a pausa vem antes do próximo passo `agent`
28. WHEN o tempo dos agentes chega ao limite THEN the system SHALL pedir ao próprio programa que encerre, com `SIGINT`, matá-lo se não sair em 10 segundos, e pausar com `time_limit`
    - programa que atende → `usage.usd` da pausa traz o gasto desse trecho
29. IF o programa avisa que está usando crédito pago THEN the system SHALL encerrá-lo como no critério 28 e pausar com `paid_credits`; IF avisa que o limite do plano acabou, sem crédito pago, THEN the system SHALL encerrá-lo e pausar com `usage_limit` e a hora em que ele volta
    - o aviso traz `status: rejected` e `isUsingOverage: true` → `paid_credits`, e não `usage_limit`; até uma resposta do modelo já pode ter sido cobrada em créditos
    - nos dois casos → `visits` não muda; só `allowed_warning` → continua
30. WHEN uma execução pausa THEN the system SHALL avisar na área de trabalho e mostrar no `status` o motivo e o comando; WHEN a pessoa executa `ovenbird resume` THEN the system SHALL liberar mais um limite igual do tipo que acabou e continuar a mesma conversa, na mesma visita
    - o planejador que refaz um plano, parado há 55 minutos ou mais, ou com outra linha do critério 4 do [plano mais barato](../plano-mais-barato/plan.md) → a mesma visita, em outra conversa
    - `ovenbird answer` numa pausa → sai com 1 e indica `resume`; `resume` antes de o limite do plano voltar → pausa de novo, com gasto 0
    - pausada há 30 dias → continua pausada; nada retoma sozinho

### S6: Cair e continuar sem pagar duas vezes (P1)

O que já foi pago e terminou é aproveitado, e o que parou no meio continua.

**Acceptance Criteria**

31. IF o condutor morreu depois de o programa gravar o resultado e antes de `step_finished` THEN `ovenbird resume` SHALL usar esse resultado sem chamar o programa
32. IF o condutor morreu no meio de um passo `agent` THEN `ovenbird resume` SHALL continuar a mesma conversa, com a cópia como estava e sem contar nova visita
    - conversa que não existe mais no disco → começa outra, avisando ao agente que a cópia já tem trabalho feito; o mesmo vale para o planejador do critério 30, com a exceção de lá
33. WHEN o condutor morre com `kill -9` THEN the system SHALL não deixar vivo nenhum processo das duas caixas, e `resume` SHALL recusar com 1 enquanto houver um
34. WHEN a pessoa executa `ovenbird cancel` durante um passo `agent` THEN the system SHALL encerrar o programa, com `SIGINT` e depois à força, e os comandos, em até 5 segundos no total, gravar o gasto quando o programa o informar, e acabar como no critério 6
35. IF parte do gasto se perdeu numa queda THEN the system SHALL mostrar o total como "ao menos", no `status` e em `usage_incomplete` no `--json`
    - conversa retomada cujo total já inclui o que veio antes → o que já foi contado não é somado de novo

### S7: Mudar o ticket e acompanhar (P2)

Um ticket novo começa numa cópia limpa, e o `status` diz quanto já foi gasto.

**Acceptance Criteria**

36. WHEN a pessoa aprova uma versão nova do ticket THEN the system SHALL começar uma cópia nova, a partir do mesmo commit, e guardar o trabalho antigo em `changes-<versão>.patch`
    - versão 2 aprovada → o planejador não recebe plano, diferença nem conversa da versão 1; o gasto continua contando
37. IF um evento, um log ou uma mensagem do Ovenbird for conferido THEN the system SHALL não conter o login, nem o que mais há na pasta dele
    - conferido procurando, em toda a pasta da execução, um segredo plantado no login do teste
38. WHEN a pessoa executa `ovenbird status <execução>` THEN the system SHALL mostrar o gasto e o tempo contra os limites, o modelo e o papel do passo em andamento, e dizer que o gasto é uma estimativa a preço de API; com `--json` SHALL trazer o mesmo em `usage`, e em `usage.by_role` o gasto, o tempo e os ciclos de cada papel
    - um ciclo é um comando rodado depois de ao menos uma edição aceita, feita com as ferramentas de edição, desde o comando anterior; dois comandos depois da mesma edição → um ciclo só; comando sem edição antes → nenhum; cada trecho de uma conversa retomada conta por si
    - os pedidos mínimos → em `usage.by_role.probe`, sem ciclos; o total é a soma das partes, arredondado só na hora de mostrar; uma queda perdeu parte → vale o "ao menos" do critério 35
    - execução sem passo `agent` → nada disso aparece, e o `--json` é igual ao da Ticket

39. WHEN o login precisa ser renovado com um agente rodando e outra sessão da pessoa aberta THEN the system SHALL deixar as duas com o login renovado, numa renovação só, e a pasta do login com o que já tinha
    - conferido com o Claude Code de verdade e um serviço de login de mentira em que cada token vale uma vez; histórico, memória, conversas e configuração plantados na pasta → vazios dentro da caixa e iguais depois dela

### S8: Um ticket de verdade, com o Claude de verdade (P1)

O que nenhum programa de mentira prova: o login na caixa, os modelos seguindo o contrato e a caixa no Ubuntu da pessoa.

**Acceptance Criteria**

40. WHEN a pessoa executa o roteiro `docs/teste-agente.md`, com um projeto de exemplo e limite de US$ 1 THEN the system SHALL levar um ticket pequeno de defeito de `run` a `delivered`, com `changes.patch` que faz passar um teste que falhava no commit de partida
    - o mesmo roteiro repete uma vez com `kill -9` no condutor durante o implementador e `resume`, e termina igual
    - depois dele, uma sessão comum do Claude Code da pessoa continua com o login
    - roda só quando a pessoa chama; `npm test` nunca usa o login nem gasta

### S9: O que o dono do projeto acrescentou depois da construção (P1)

Aprovado em 2026-12-25, junto com os textos novos dos critérios 2, 3, 14, 19 e 38: o agente para por um motivo da lista, a instrução dele fica guardada, e quem é chamado pelo limite vê o que já foi tentado.

**Acceptance Criteria**

41. WHEN `ovenbird run` cria uma execução com passo `agent` THEN the system SHALL copiar para ela as instruções, que moram em `roles/` no Ovenbird, um arquivo por papel e `comum.md` com o que vale para todos, e usar só a cópia até o fim
    - arquivo editado com a execução em andamento, parada ou retomada → ela segue com o texto copiado, e a próxima usa o novo
    - falta `comum.md` ou o arquivo de um papel usado → `run` sai com 1 e diz qual
42. WHEN uma execução espera a pessoa porque um passo chegou ao limite do fluxo (`repeated` ou `exhausted`), ou pausa com `cost_limit` ou `time_limit`, THEN the system SHALL mostrar no `status` as tentativas desde a aprovação e a pergunta fixa abaixo, e trazer as tentativas em `attempts` no `--json`
    - uma tentativa é uma visita do implementador, com o resultado do último script antes da visita seguinte, se houve; visita que uma queda, pausa ou falha do programa interrompeu → `interrompido` no lugar do veredito
    - `(falha)` só aparece se o passo deu um nome à falha; do resumo, vai a primeira linha, até 200 caracteres; num `blocked`, vai o que foi tentado, ou os arquivos proibidos que o condutor desfez
    - nenhuma tentativa ainda, como numa pausa na primeira vez do planejador → nem lista nem pergunta
    - a pessoa foi chamada por outro motivo, como uma dúvida → nada disso aparece

Texto no `status`, com as partes variáveis entre `<>`:

```
tentativas: <n>
<i>. <passo>: <veredito>[ (<falha>)][: <resumo>][; <script>: <veredito>[ (<falha>)][: <resumo>]]
antes de continuar: a premissa do ticket ou o desenho da solução pode estar errado?
```

Exemplo:

```
tentativas: 2
1. implement: done: tirei o arredondamento; prove: failed (frete-errado): esperava 0, veio 15
2. implement: blocked (sem-regra): procurei o limite em src/frete.js e no ticket
antes de continuar: a premissa do ticket ou o desenho da solução pode estar errado?
```

Numa pausa por gasto ou tempo só valem `resume` e `cancel`, porque não há pergunta do fluxo para responder. Então ela ganha mais uma linha:

```
se estiver: ovenbird cancel <execução>, ajuste o ticket e rode de novo; o que foi feito, se houve algo, fica em changes.patch
```

No `--json`: `"attempts":[{"step":"implement","verdict":"done","summary":"...","check":{"step":"prove","verdict":"failed","failure":"frete-errado","summary":"..."}}]`, com `"verdict":null` na visita interrompida.

O motivo e as decisões também têm texto fixo no `status`. O motivo vem depois do passo anterior, e as decisões, sempre que houver alguma:

```
motivo: <o motivo por extenso>
já tentou: <uma tentativa>; <outra>
decisões do agente:
- <passo>: <decisão>
```

## Contradictions found

O que não batia entre o design, as specs anteriores, o código e a documentação, e como esta spec resolve.

| Where | What does not match | What this spec does |
| --- | --- | --- |
| design, contrato de Agente | "o primeiro é o Claude Code já logado na máquina"; a pasta desse login tem também histórico, memória e configuração pessoais | o login da pessoa, com o resto da pasta coberto na caixa (door 5, critérios 13 e 39) |
| design, fatia Agente | "modelo inexistente" descoberto antes do primeiro passo pago, mas só um pedido ao modelo mostra isso | um pedido mínimo por modelo, contado no gasto; se o modelo não existe, custa 0 (critério 10) |
| D5 e Fluxo, que só usa o `bwrap` para encerrar | um script como `prove` rodaria os testes que o agente escreveu com a pasta pessoal e a rede à disposição | script `isolated` (door 3, critério 17); sem ele, o script não recebe a cópia |
| D5 | "cada `Run` tem uma worktree e uma branch"; sem commit, a branch não guardaria nada | worktree com `HEAD` solto; a branch nasce na Entrega, com o commit |
| D5 | "a worktree é apagada ao fim, e a evidência fica"; sem a Entrega, o trabalho se perderia | `changes.patch` antes de apagar (critério 6) |
| critério 16 da Ticket e design | nomes procurados no `HEAD` do momento, e código antigo "de antes da mudança" | os dois passam a ser o commit gravado em `run_created` (critério 4) |
| Out of scope da Ticket | "é a fatia Agente que decide o que fazer com a mudança já feita" quando o ticket muda | cópia nova, e o trabalho antigo num arquivo (critério 36, Q4) |
| Fluxo e Ticket | uma pergunta era a única forma de `waiting`, e `resume` só valia para `failed` | pausa é `waiting` com motivo, e só `resume` a continua (critério 30) |
| design, "Como saberemos", e a assinatura | US$ 5 por ticket parece uma conta a pagar | é estimativa a preço de API; no plano, o que acaba é o limite de uso (critério 38) |
| design, tabela "Em aberto" | a pergunta sobre a assinatura aparece como sem resposta na documentação | há resposta para o que é consumido, e não para o que é uso comum; a linha do design passa a dizer isso (Q1) |

## Out of scope

| Excluded | Why |
| --- | --- |
| Papéis `tester` e `reviewer` rodando | fatia Prova: o que eles entregam é caso executável e comando reproduzível; aqui o formato e o desligamento já ficam prontos |
| Dizer se o caso do ticket passou, código antigo contra o novo, evidência | fatia Prova; aqui o fluxo usa um script `isolated` da própria pessoa |
| Commit, branch, PR e base que mudou no meio | fatia Entrega; aqui a mudança é um arquivo |
| Um login só do Ovenbird, ou outra forma de separar a conta | mais à frente, por decisão do dono do projeto (Q1); `login` já deixa apontar outra pasta |
| Várias execuções disputando memória ou limite do plano | fatia Paralelo; aqui nada impede duas, e nada as coordena |
| Retomar sozinho quando o limite do plano volta | a retomada manual já foi escolhida na Fluxo; volta com Paralelo |
| Impedir que o programa do agente mande à Anthropic o que leu na cópia | é assim que o modelo trabalha; o que não pode sair do computador não deve estar no projeto |
| Conferir para onde o programa do agente se conecta | ele é o Claude Code sem ferramenta de rede; filtrar endereços pediria um proxy, e volta se outro programa de agente entrar |
| Falha do núcleo do Linux que fure o `bwrap` | só uma máquina virtual cobre isso; o ticket e o projeto são da própria pessoa |
| Instalar dependências do projeto durante a execução | os comandos não têm rede; a pessoa aponta uma pasta pronta em `readonly` |
| Submódulos e Git LFS na cópia | quando um projeto precisar |
| Outro programa de agente, modelo local ou chave de API | o adaptador é o ponto de troca; o design deixa para depois |
| `CLAUDE.md`, skills, memória e MCP pessoais | Q3; o `CLAUDE.md` e o `AGENTS.md` do projeto estão na cópia, e o texto do papel manda lê-los |
| Lições de execuções anteriores | fatia Lição |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Assinatura e login (Q1) | o login do Claude Code que a pessoa já tem, em execuções que ela inicia | a documentação diz que esse uso sai dos limites do plano, os mesmos do dia a dia, mas não diz até onde é "uso comum"; nada nesta fatia começa sozinho | y |
| Modelos, limites e gasto (Q2) | Opus 5.6 com esforço `high` planeja, Haiku 5.5 com `medium` executa; US$ 5 e 60 minutos de agente por ticket; nunca crédito pago; um teste real de até US$ 1 | US$ 5 e Opus vêm do design; 60 minutos é um palpite, para trocar pelos dados das primeiras execuções |y |
| O que o agente alcança (Q3) | só a cópia do projeto, sem internet e sem configuração pessoal; cada projeto lista os arquivos protegidos | um agente sem supervisão não deve alcançar o que não precisa; custa preparar as dependências de cada projeto uma vez |y |
| Código já feito quando o ticket muda (Q4) | cópia nova, e o trabalho antigo guardado em arquivo | código feito para o texto antigo pode contrariar o novo, e nada se perde |y |

**Open questions:** as perguntas de escopo estão respondidas. Falta só o que um pedido real mostra, o login e os modelos dentro da caixa, num Ubuntu de mesa: é a S8, que roda no computador do dono do projeto, com um sim próprio dele. Em 2026-12-26 ele decidiu fazer esse teste quando o Ovenbird der para usar como produto, e mandou incluir a fatia na `main` sem esperar por ele. O critério 40 continua aberto até lá - `blocks go-live`, que aqui é o uso com o Claude de verdade, e não a entrada na `main`

## Answers

O dono do projeto respondeu em 2026-12-24.

- Q1 assinatura e login: "Não precisa de um login só pro ovenbird o trabalho tá no começo podemos usar minha conta. Lá na frente teremos configurações adequadas pra isto" - criteria 9, 13, 37, 39 / Assumptions / Out of scope
- Q2 modelos, limites, crédito pago e o teste real: "Aprovo o resto" - criteria 2, 26, 27, 28, 29, 40 / Assumptions
- Q3 o que o agente alcança: "Aprovo o resto" - criteria 12, 13, 14, 15, 16 / Assumptions
- Q4 o que fazer com o código quando o ticket muda: "Aprovo o resto" - criteria 36 / Assumptions
- Itens 1 a 7 do repasse dele, com o texto novo ao lado do antigo: "Aprovo os textos", em 2026-12-25 - criteria 2, 3, 14, 19, 38, 41, 42
- Q5 o que nunca pode acontecer, as linhas de `Must never`: "Aprovo o resto" - criteria 5, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17, 18, 22, 23, 26, 27, 28, 29, 31, 32, 34, 39

## Differences from the source

None - o design não traz tela

## Sources

- `docs/design.md`, fatia Agente, decisões D1, D2, D5, D6, D7 e D9, e as fatias Prova e Entrega para o limite do escopo - binding - comportamento, papéis e limites
- `.specs/features/fluxo/plan.md` e `.specs/features/ticket/plan.md` - binding - formatos, comandos e critérios que continuam valendo
- Documentação do Claude Code: [sem interface](https://code.claude.com/docs/en/headless), [opções](https://code.claude.com/docs/en/cli-reference), [ambientes isolados](https://code.claude.com/docs/en/sandbox-environments), [custos](https://code.claude.com/docs/en/agent-sdk/cost-tracking) e [erros](https://code.claude.com/docs/en/errors), lida em 2026-12-25 - binding - o que o adaptador pode supor
