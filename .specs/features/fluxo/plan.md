# Fluxo

**Approved**: 2026-12-23, pelo dono do projeto
**Settled mid-build:** 2026-12-23, depois da aprovação e antes da construção: o projeto se chama Ovenbird; o comando é `ovenbird` e a pasta de estado é `~/.local/state/ovenbird`
**Review:** 2026-12-24, por um agente que não escreveu o código: 6 defeitos confirmados (critérios 1, 10, 23, 26, 28 e 29), em `review.md`
**Fix pass:** 2026-12-24, uma passada: os 6 corrigidos, cada um com teste; o do critério 1 segue com um limite, descrito em `review.md`
**Break the plan:** round 1 - critical: 0, high: 6 - todos aceitos: faltava dizer qual fluxo o projeto usa e onde os scripts rodam (door 7, critérios 2 e 14); "continuar" podia nunca chegar à prova (critério 17); queda do condutor não avisava ninguém (critério 23; reinício da máquina virou a pergunta Q3); `status` podia impedir uma execução de começar (door 4, critério 30); contêiner Docker escapa do encerramento (Must never e Out of scope); `cancel` não tinha como alcançar o condutor (door 3, critério 29)

## Problem

Hoje quem conduz o trabalho dos agentes é uma pessoa: ela pede, confere, devolve e decide quando parar. Se ela sai, o trabalho para; se o terminal fecha, perde-se o ponto em que estava. Um rascunho anterior automatiza parte disso, mas o processo está escrito dentro do código, e mudar uma etapa é mudar o programa. A fonte não traz medida de tempo perdido.

Quando isto ficar pronto, a pessoa descreve um processo num arquivo, inicia, fecha o terminal e volta depois. Encontra o trabalho concluído ou uma pergunta esperando por ela, com tudo o que aconteceu registrado. Nesta fatia os passos são scripts e perguntas; agentes entram na fatia Agente.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Tratar uma etapa quebrada ou uma resposta inválida como aprovação | só um veredito declarado em `next` escolhe o caminho; qualquer outra saída leva a `failed` | 4, 5 |
| Rodar para sempre sem uma pessoa saber | `check` recusa ciclo sem limite, e todo script tem prazo | 9, 10, 28 |
| Rodar o mesmo passo duas vezes ao mesmo tempo | trava exclusiva por execução, herdada pelo processo do passo (door 4) | 26 |
| Deixar vivo um processo que o passo abriu, depois de encerrá-lo | espaço de processos próprio no `bwrap`, que morre com o condutor | 6, 29 |
| Perder ou reescrever o que aconteceu | `events.jsonl` só recebe linhas novas, gravadas em disco antes do passo seguinte (door 2) | 7, 25 |
| Aprovar no lugar da pessoa porque ela demorou | passo de pessoa não tem prazo nem resposta padrão | 20 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `bwrap --unshare-pid --die-with-parent` encerra todos os descendentes, inclusive os destacados com `setsid`, quando é morto, quando o condutor leva `kill -9` e quando o comando principal termina | sandbox | 2026-12-23, bubblewrap 0.11.1: zero sobreviventes nos três casos; sem o `bwrap` sobraram 1 ou 2 |
| `bwrap` repassa entrada, saída e código de saída do comando | sandbox | 2026-12-23: entrada ecoada, `exit 3` devolveu 3; falha do próprio `bwrap` devolveu 1 com mensagem no stderr |
| `flock -n 3` sobre um arquivo aberto pelo Node trava aquele arquivo, a trava passa ao filho que herda o descritor e some quando todos morrem | sandbox | 2026-12-23, util-linux 2.41.3: o segundo condutor foi recusado; 1 ms depois do `kill -9` a trava estava livre e o passo, morto |
| `/proc/locks` mostra se a trava de um arquivo está presa sem precisar pegá-la | sandbox | 2026-12-23: 200 consultas seguidas não afetaram a trava |
| Um vigia `sh` percebe a morte do condutor por `kill -9` e pode avisar | sandbox | 2026-12-23: vigia de 2 MB registrou a saída 137, e a trava ficou livre |
| Um contêiner iniciado por um passo não morre com ele | sandbox | 2026-12-23: após matar o `bwrap`, o contêiner seguia no ar, porque pertence ao serviço do Docker |
| Processo lançado com `detached` e `unref` sobrevive ao fechamento do terminal | sandbox | 2026-12-23: continuou vivo após o fim da sessão de terminal |
| Node 24 executa arquivo `.ts` sem etapa de build, desde que a sintaxe seja só de tipos apagáveis | sandbox | 2026-12-23, v24.18.0: executou `t.ts` diretamente |

## Shape

Reaproveita as regras provadas no rascunho anterior (limite de tentativas, `bwrap`, estado fora do repositório), sem reaproveitar o código. As regras que mudam um resultado (validação, escolha do próximo passo, limites e cálculo do estado) ficam em `flow` e `state`, funções puras que os testes alcançam sem abrir processo.

1. `ovenbird run <projeto> <ticket>` -> `cli` (new) - lê os argumentos e chama a validação
2. `flow` (new) - abre o projeto (door 7) e confere o fluxo que ele aponta (door 1); com erro, nada é criado
3. `cli` (new) - cria a pasta da execução com cópias (door 3), pega a trava (door 4), lança o vigia e o condutor soltos do terminal e imprime o identificador
4. `conductor` (new) - recebe a trava já presa, lê os eventos e pede a `state` o próximo passo
5. `state` (new) - calcula a partir dos eventos o estado, as contagens e o próximo passo
6. `runner` (new) - executa o script no `bwrap`, entrega a entrada e lê o veredito (door 5)
7. `journal` (new) - acrescenta o evento (door 2) e só então o condutor volta ao hop 4
8. `conductor` (new) - em passo de pessoa grava a pergunta e termina o processo
9. out: `ovenbird status` só lê; `ovenbird answer` e `resume` pegam a trava e voltam ao hop 4; `ovenbird cancel` deixa um pedido na pasta, que o condutor atende

```mermaid
flowchart TD
  A["cli (new): 1 run, 9 status, answer, resume, cancel"] --> B["flow (new): 2 confere"]
  B -->|inválido| X["out: erros, nada criado"]
  B -->|válido| C["cli (new): 3 cria a execução"]
  C --> D["conductor (new): 4 lê os eventos"]
  D --> E["state (new): 5 calcula o próximo passo"]
  E -->|script| F["runner (new): 6 executa no bwrap"]
  F --> G["journal (new): 7 grava o evento"]
  G --> D
  E -->|pessoa| H["conductor (new): 8 grava a pergunta e sai"]
  H --> A
  E -->|fim| Z["out: delivered ou cancelled"]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | nada: é o primeiro código da fábrica depois do rascunho |
| stored data | nada a migrar |
| readers | nenhum |
| shared code | none - nothing existing changes |

```mermaid
erDiagram
  PROJECT ||--o{ RUN : "inicia"
  FLOW ||--o{ RUN : "conduz"
  RUN ||--|{ EVENT : "registra"
```

New: `Project`, `Flow`, `Run`, `Event` e suas relações. One-way constraints: `Event.seq` cresce de 1 em 1 dentro da execução (door 2); o identificador da execução é único (door 3).

```mermaid
stateDiagram-v2
  [*] --> running : run
  running --> running : veredito leva a outro script
  running --> waiting : passo de pessoa
  waiting --> running : answer
  running --> delivered : veredito leva a delivered
  waiting --> cancelled : veredito leva a cancelled, ou cancel
  running --> cancelled : veredito leva a cancelled, ou cancel
  running --> failed : passo quebrou, prazo estourou ou condutor morreu
  failed --> running : resume
  failed --> cancelled : cancel
  delivered --> [*]
  cancelled --> [*]
```

## Surface

None - nenhuma rota de rede. A superfície é a linha de comando, usada pelo dono da máquina:

- `ovenbird check <fluxo.json>`: imprime `válido` ou um erro por linha
- `ovenbird run <projeto.json> <ticket.md>`: imprime só o identificador da execução
- `ovenbird status [execução] [--json]`: lista todas, ou detalha uma
- `ovenbird answer <execução> <veredito> [texto]`: responde à pergunta pendente
- `ovenbird resume <execução>`: retoma uma execução `failed`
- `ovenbird cancel <execução>`: encerra uma execução que não terminou

Saída 0 quando o comando fez o que foi pedido, 1 quando foi recusado (com o motivo no stderr) e 2 quando os argumentos estão errados. `run` devolve 0 assim que a execução começa; o resultado dela se vê no `status`.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Formato do fluxo | `{"version":1,"flow":"software-change","start":"plan","steps":{"plan":{"kind":"agent","role":"planner","next":{"planned":"implement"}},"implement":{"kind":"agent","role":"implementer","max_visits":3,"next":{"done":"prove","blocked":"plan","exhausted":"ask"}},"prove":{"kind":"script","command":["node","steps/prove.mjs"],"timeout_seconds":1800,"max_same_failure":2,"next":{"passed":"delivered","failed":"plan","repeated":"ask"}},"ask":{"kind":"person","question":"Como seguir?","next":{"continue":"plan","cancel":"cancelled"}}}}` | árvore aninhada, como no zeroshot: exige blocos dentro de blocos para dizer "volte ao passo X", e nada aqui roda em paralelo. Nome de modelo dentro do passo: trocar de modelo mudaria o processo |
| 2. Registro de eventos | `events.jsonl`, uma linha por evento: `{"v":1,"seq":7,"at":"2026-12-23T21:40:00.000Z","type":"step_finished","step":"prove","verdict":"failed","failure":"case-2","summary":"..."}`; tipos `run_created`, `step_started`, `step_finished`, `asked`, `answered`, `failed`, `resumed`, `ended` | SQLite: dá consulta que ninguém pediu e deixa de ser legível com `cat`; cada execução tem um só escritor |
| 3. Pasta da execução | `~/.local/state/ovenbird/runs/<id>/` com `flow/` (cópia da pasta do fluxo), `project.json`, `ticket.md`, `events.jsonl`, `lock`, `cancel` quando pedido e `logs/<seq>-<passo>.log`; `<id>` tem 6 caracteres de `a-z0-9` | guardar dentro do repositório do projeto: o agente alcançaria o registro, e o projeto pode estar em um disco sem as garantias do Linux, como NTFS |
| 4. Trava | `flock` sobre `lock`, presa pela linha de comando, herdada pelo condutor e pelo passo; só quem a tem escreve eventos; `status` consulta `/proc/locks` e nunca a pega para si (desde a issue #67, numa execução que pareceria interrompida, testa a trava com `flock -s -n` e a solta na hora) | arquivo com número do processo: sobrevive à queda e o número pode ser reutilizado |
| 5. Contrato do script | entrada JSON no stdin: `{"v":1,"run":"k3f9ab","step":"prove","visit":2,"interrupted":false,"run_dir":"...","ticket":"...","project":{},"previous":{"step":"...","verdict":"...","summary":"...","data":{}},"results":{"plan":{"verdict":"planned","summary":"...","data":{}}},"answers":[]}`; saída no stdout: só `{"verdict":"failed","failure":"case-2","summary":"...","data":{}}`; diagnóstico no stderr; código 0 sempre que houve veredito | código de saída como veredito: só diz sim ou não, e confunde teste reprovado com script quebrado |
| 6. Linguagem e dependências | TypeScript executado direto pelo Node 24, testes com `node --test`, nenhuma dependência em execução; `typescript` só para conferir tipos | compilar com bundler: acrescenta uma etapa e uma dependência sem ganho para um programa local |
| 7. Projeto | `{"version":1,"name":"loja","repository":"/srv/projetos/loja","flow":"../flows/software-change/flow.json"}`; caminho relativo parte do arquivo do projeto; o fluxo mora em pasta própria com seus scripts, e `command` roda a partir da cópia dessa pasta | fluxo como argumento do `run`: cada início dependeria de lembrar o par certo, e o projeto é quem sabe seu processo |

- Nothing else in this change is hard to reverse

## Criteria

### S1: Um fluxo de scripts roda até o fim (P1)

A pessoa inicia um fluxo, fecha o terminal e depois vê que terminou.

**Acceptance Criteria**

1. WHEN a pessoa executa `ovenbird run` com projeto e ticket válidos THEN the system SHALL imprimir o identificador em até 2 segundos e continuar a execução depois que o terminal fechar
2. WHEN um script devolve um veredito declarado THEN the system SHALL executar o passo indicado em `next` para aquele veredito, entregando em `previous` o resultado do passo anterior, em `results` o último resultado de cada passo já executado, e usando como pasta de trabalho a cópia do fluxo
   - `["node","steps/a.mjs"]` → roda o `steps/a.mjs` copiado; o repositório do projeto chega só como caminho em `project`
3. WHEN um veredito leva a `delivered` ou `cancelled` THEN the system SHALL gravar `ended` e encerrar o condutor
4. IF um script devolve um veredito que não está no `next` dele THEN the system SHALL marcar a execução como `failed` com o motivo `invalid_verdict` e não executar outro passo
   - `"ok"` quando só existem `passed` e `failed` → `failed`; `exhausted` ou `repeated` vindo do script → `failed`, porque só o condutor os produz
5. IF um script sai com código diferente de 0, sem saída, com saída que não é um único objeto JSON ou com mais de 1 MiB THEN the system SHALL marcar a execução como `failed` com o motivo `step_broken` e guardar o stderr no log do passo
   - sai com 1 depois de imprimir `{"verdict":"passed"}` → `failed`
6. WHEN o comando principal de um passo termina THEN the system SHALL deixar zero processos daquele passo vivos, inclusive os destacados com `setsid`
7. The system SHALL gravar em disco o evento `step_finished` antes de iniciar o passo seguinte
8. WHEN a pessoa executa `ovenbird status` THEN the system SHALL mostrar cada execução com identificador, título do ticket, estado, passo atual e tempo desde o último evento, com as que esperam por ela primeiro e depois da mais recente para a mais antiga
   - nenhuma execução → `nenhuma execução`, saída 0; com `--json` → `[]`

### S2: O fluxo é conferido antes de rodar (P1)

Um fluxo errado é recusado antes de qualquer passo.

**Acceptance Criteria**

9. IF depois de esgotados todos os `max_visits` ainda existe um ciclo que não passa por uma pessoa THEN `ovenbird check` SHALL recusar o fluxo e listar os passos do ciclo
   - `implement` → `prove` → `implement` com `max_visits` em `implement` e `exhausted` → `ask` → válido; o mesmo com `exhausted` → `prove` → recusado; `deliver` → `prove` → `deliver` sem limite → recusado
10. IF um passo não pode ser alcançado a partir de `start`, um destino não existe, `next` está vazio, falta destino para `exhausted` ou `repeated` quando há limite, ou nenhum caminho chega a um fim THEN `ovenbird check` SHALL sair com 1 e imprimir uma linha por erro com o nome do passo
11. IF o arquivo tem campo desconhecido, `version` diferente de 1, limite menor que 1, ou passo chamado `delivered` ou `cancelled` THEN `ovenbird check` SHALL recusá-lo com o nome do campo ou passo
12. WHEN o arquivo é válido THEN `ovenbird check` SHALL imprimir `válido` e sair com 0, inclusive quando há passos `agent` de papéis diferentes, como `planner` e `implementer`
13. IF `ovenbird run` recebe fluxo inválido, passo `agent`, ticket inexistente ou vazio, projeto com campo desconhecido ou cujo `repository` ou `flow` não existe, ou pasta de fluxo maior que 10 MiB THEN the system SHALL sair com 1, dizer o motivo e não criar pasta de execução
14. WHILE uma execução não terminou the system SHALL usar a cópia da pasta do fluxo, do projeto e do ticket feita no início
    - editar o fluxo ou um script original no meio → a execução segue pelo antigo; a próxima usa o novo

### S3: Repetir tem limite (P1)

Um passo que falha volta para conserto poucas vezes.

**Acceptance Criteria**

15. WHEN um passo com `max_visits` já foi executado esse número de vezes e um script leva de novo a ele THEN the system SHALL não executá-lo e seguir o destino de `exhausted`
    - `max_visits` 3 e três falhas diferentes → o passo roda 3 vezes, e a quarta chegada segue `exhausted`
16. WHEN um passo com `max_same_failure` devolve pela N-ésima vez seguida o mesmo veredito com o mesmo `failure` THEN the system SHALL trocar o destino pelo de `repeated`
    - limite 2: `case-2`, `case-2` → `repeated` na segunda; `case-2`, `case-5`, `case-2` → nenhuma repetição; falha sem o campo `failure` → nunca conta como repetida
17. WHEN uma pessoa responde THEN the system SHALL dar uma execução extra a cada passo cujo `max_visits` esteja esgotado, sem mudar os demais nem zerar a contagem de falhas iguais
    - `implement` e `prove` com limite 3 e esgotados, resposta `continue` → `implement` roda, `prove` roda, e nova falha volta a perguntar
    - parou por `repeated`, resposta `continue`, `prove` devolve a mesma falha → `repeated` de novo, na primeira vez

### S4: Uma pessoa responde (P1)

A execução para, avisa, espera sem consumir a máquina e continua com a resposta.

**Acceptance Criteria**

18. WHEN o fluxo chega a um passo de pessoa THEN the system SHALL gravar `asked`, ficar em `waiting` e encerrar o condutor, sem deixar processo da execução vivo
19. WHEN a pessoa executa `ovenbird status <execução>` durante a espera THEN the system SHALL mostrar a pergunta, o resumo do passo anterior e as respostas possíveis
20. WHILE ninguém responde the system SHALL manter a execução em `waiting`, sem prazo
    - pergunta feita há 30 dias → ainda `waiting`
21. WHEN a pessoa executa `ovenbird answer` com uma resposta declarada THEN the system SHALL gravar `answered` com o texto, continuar pelo destino dela e entregar a resposta aos passos seguintes em `answers`
22. IF a resposta não está declarada, a execução não está em `waiting` ou não existe THEN `ovenbird answer` SHALL sair com 1, listar as respostas possíveis quando houver e não gravar evento
    - duas respostas ao mesmo tempo → uma é gravada, a outra sai com 1
23. WHEN uma execução entra em `waiting`, `failed` ou `delivered` THEN the system SHALL mostrar uma notificação na área de trabalho com o título do ticket e o motivo; IF a notificação falha THEN the system SHALL seguir sem alterar o estado
    - condutor morto com `kill -9` → o vigia avisa; máquina reiniciada → ninguém avisa, e o `status` mostra (Q3)

### S5: Cair e continuar (P1)

Queda, travamento e cancelamento não perdem nem duplicam trabalho.

**Acceptance Criteria**

24. IF o condutor morreu no meio de um passo THEN `ovenbird status` SHALL mostrar `failed` com o motivo `interrupted`, sem gravar nada
25. IF a última linha de `events.jsonl` está incompleta THEN the system SHALL descartá-la ao retomar e seguir do evento anterior; IF uma linha do meio é ilegível ou falta um `seq` THEN the system SHALL recusar a retomada com 1 e não alterar o arquivo
26. IF já existe condutor, ou processo de passo, vivo para a execução THEN `ovenbird resume` e `ovenbird answer` SHALL sair com 1 sem iniciar outro
27. WHEN a pessoa executa `ovenbird resume` em uma execução `failed` THEN the system SHALL executar de novo só o passo que não terminou, com `interrupted: true` na entrada, e sem contar uma nova visita
    - passo anterior já gravado como terminado → não roda de novo; execução `delivered`, `cancelled` ou `waiting` → sai com 1
28. IF um script passa de `timeout_seconds` THEN the system SHALL encerrá-lo e marcar a execução como `failed` com o motivo `timeout`
    - fluxo sem o campo → vale 1800 segundos
29. WHEN a pessoa executa `ovenbird cancel` THEN the system SHALL fazer o condutor encerrar o passo e gravar `ended` com `cancelled`, e deixar zero processos da execução vivos em até 5 segundos
    - em `waiting` ou `failed` → o próprio comando pega a trava e grava; condutor não atendeu em 5 segundos → sai com 1 e diz isso; em `delivered` ou `cancelled` → sai com 1
30. WHILE uma execução começa ou retoma, WHEN `ovenbird status` é consultado ao mesmo tempo THEN the system SHALL mostrá-la como `running` e nunca impedir o seu início
    - 200 consultas seguidas durante 10 inícios → as 10 execuções começam
31. IF um passo `agent` não tem `role`, ou traz nome de modelo ou de programa THEN `ovenbird check` SHALL recusá-lo com o nome do passo e do campo
    - `{"kind":"agent","role":"planner"}` → aceito; com `"model":"..."` → recusado, porque o modelo de cada papel fica no `RuntimePlan`
32. WHEN a prova falha e o fluxo volta ao planejamento THEN the system SHALL entregar ao planejador a falha em `previous`, e ao executor o plano mais recente em `results`
    - testado com scripts no lugar dos modelos: `plan` → `implement` → `prove` falha → `plan` → `implement` recebe o segundo plano, não o primeiro

## Out of scope

| Excluded | Why |
| --- | --- |
| Executar passo de agente, e escolher o modelo forte e o barato | fatia Agente (D9); aqui o formato já separa os papéis e leva o plano de um passo ao outro |
| Isolar arquivos e rede do passo | fatia Agente (D5); aqui o `bwrap` só garante o encerramento, e os scripts são nossos |
| Worktree e branch por execução | fatia Agente, que é a primeira a precisar delas |
| Encerrar contêineres e outros serviços que um passo peça a um programa externo | não são processos do passo; um script que use Docker limpa os seus ao receber `interrupted: true`, e a fatia Agente não dará acesso ao Docker |
| Vagas entre execuções | fatia Paralelo; aqui já podem existir várias, sem limite |
| Zerar contagens quando o ticket muda, e passo desligado por projeto | fatias Ticket e Prova; serão campos novos no formato |
| Custo no `status` | não há custo antes da fatia Agente |
| Apagar execuções antigas | os registros são pequenos; a limpeza chega com as worktrees |
| Windows | fora do escopo do design |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Como a pessoa fica sabendo que a fábrica parou | notificação na área de trabalho, além do `status` | ela vai sair de perto; sem aviso a pergunta fica esquecida | y |
| Retomada depois de queda ou reinício | manual, com `ovenbird resume`; depois de reiniciar a máquina não há aviso | um passo pode ter ficado pela metade; automatizar antes de confiar repete erro sem ninguém ver | y |
| Repositório do projeto | git local durante a construção, sem remoto | a construção é feita em commits | y |
| Idioma | mensagens em português; comandos, campos e código em inglês | o formato fica igual ao do design e legível para outras pessoas | y |

**Open questions:** none - all resolved or logged above.

## Answers

O dono do projeto aceitou as cinco propostas em 2026-12-23:

- Q1 o que nunca pode acontecer, com a lista de `Must never` - criteria 4, 5, 6, 7, 9, 10, 20, 25, 26, 28, 29
- Q2 aviso de parada por notificação na área de trabalho - criterion 23 / Assumptions
- Q3 retomada manual, sem aviso após reiniciar a máquina - criteria 23, 24, 27 / Assumptions
- Q4 repositório git local durante a construção, sem publicar - Assumptions
- Q5 mensagens em português, comandos e código em inglês - Assumptions
- Pedido junto com as respostas: um modelo forte planeja e um modelo mais fraco executa, e isso faz parte do desenho e da spec - criteria 12, 31, 32 / Out of scope

## Differences from the source

None - o design não traz tela

## Sources

- `docs/design.md`, fatia Fluxo e decisões D1, D2, D6, D7 e D9 - binding - comportamento, formato e limites
- [zeroshot](https://github.com/the-open-engine/zeroshot) - non-binding - inspiração: fluxo em arquivo e vereditos em lista fechada
