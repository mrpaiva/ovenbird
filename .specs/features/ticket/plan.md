# Ticket

**Approved**: 2026-12-24 - pelo dono do projeto: "aprovo com as 5"
**Settled mid-build:** none
**Review:** 2026-12-24, por um agente que não escreveu o código: 12 defeitos confirmados (critérios 2, 5, 9, 10, 12, 16, 24, 25 e 27), em `review.md`
**Fix pass:** 2026-12-24, uma passada: os 12 corrigidos, cada um com teste
**Break the plan:** round 1 - critical: 1, high: 10 - o crítico: uma resposta da aprovação que não fosse `approved` podia levar a um script; agora só leva à própria aprovação ou a `cancelled` (critério 14). Os altos, todos aceitos: entrada dos passos sem campo novo em fluxo sem aprovação (critério 15); critério recuado ou colado ao anterior sumia sem erro (critério 10); número com letra e formato do `tlc-spec-driven` (critério 10, Q1); texto dado na resposta que muda o ticket se perdia (critério 20); arquivos deixados pelo trabalho antigo (critério 3, Q3); ordem de gravação da versão (critério 23); nome que só existe como palavra comum (critérios 2 e 16); busca de vários nomes em uma chamada (critério 18); linhas de andamento do TLC contavam como edição (critério 25); cópia apagada impedia o `cancel` (critério 5)

## Problem

Hoje o Ovenbird recebe o ticket como texto solto e o repassa aos passos. Ninguém confere se cada coisa pedida tem como ser provada, e uma pergunta de aprovação no fluxo é igual a qualquer outra: não guarda o que foi aprovado, não percebe que o arquivo mudou e não sabe trocar o ticket no meio. Quem paga é a pessoa que saiu de perto: ela volta e encontra um trabalho feito sobre um pedido incompleto ou diferente do que ela leu. A fonte não traz medida de tempo perdido.

Quando isto ficar pronto, o esperado e o roteiro que o prova chegam juntos, já conferidos, e a pessoa aprova os dois de uma vez. Dali em diante todo passo trabalha com aquele texto, e ele só muda se ela escolher mudar e aprovar de novo. Nesta fatia os passos continuam sendo scripts e perguntas; o agente que lê o ticket entra na fatia Agente, e quem roda os casos, na fatia Prova.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Executar um passo com um esperado que a pessoa não aprovou | a aprovação é o primeiro passo do fluxo, só `approved` sai dela para outro passo e só uma pessoa leva de volta a ela; o `check` recusa o resto | 1, 3, 4, 14 |
| Mudar o esperado de uma execução sem nova aprovação | cada versão é uma cópia com resumo `sha256` no registro (doors 3 e 4), conferida quando o condutor começa e na aprovação | 5, 20, 26 |
| Aprovar um texto diferente do que a pessoa deixou no arquivo dela | `approved` é recusado quando o original mudou depois da pergunta | 24 |
| Levar à aprovação um critério sem caso, ou esconder uma linha que não foi entendida | conferência antes de criar a execução e antes de aceitar uma versão nova | 7, 10, 21 |
| Entregar a um passo, no ticket novo, um resultado, um plano ou um aceite do antigo | a aprovação recomeça contagens, resultados e respostas | 22 |
| Perder a versão que foi aprovada | cada versão tem o próprio arquivo, gravado com a trava presa e antes do evento que a cita, e nunca regravado depois dele (door 4) | 23 |
| Quebrar uma execução criada pela fatia Fluxo | os campos novos são opcionais na leitura, e nada é migrado | 15, 29 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `git grep -n -o -I -F -w -e <nome> -e <outro> HEAD` mostra arquivo e linha de cada nome que aparece como palavra inteira no último commit; não vê o que ainda não teve commit | sandbox | 2026-12-24, git 2.43.0: achou `parseColor` em `src/color.ts:1`; nome só em arquivo sem commit não apareceu |
| Essa busca acha a palavra, não a função: um comentário também serve | sandbox | 2026-12-24: `retry`, que só estava em um comentário, foi achado. Por isso a aprovação mostra onde cada nome foi achado (critério 2) |
| `-- ':(exclude)*.md'` tira os documentos da busca | sandbox | 2026-12-24: nome citado só em `docs/plan.md` foi achado sem o filtro e não com ele |
| Em pasta sem git, ou em repositório sem commit, `git grep` sai com 128 e explica no stderr | sandbox | 2026-12-24: 128 nos dois casos |
| `git cat-file -e HEAD:./<caminho>` diz se um caminho existe no último commit | sandbox | 2026-12-24: 0 para arquivo com commit, 128 para arquivo sem commit |
| A busca cabe no tempo do `run` | sandbox | 2026-12-24, 4 núcleos: 0,3 s para dez nomes numa só chamada, em 20 mil arquivos e 79 MB, e 0,8 s quando um deles aparece 3 milhões de vezes; dez chamadas separadas levaram 2,3 s, e por isso a busca é uma só |
| O `plan.md` que o TLC escreve já traz os critérios numerados em `## Criteria` | doc | [modelo do tlc-spec-lean 3.4.0](https://github.com/tech-leads-club/agent-skills), lido em 2026-12-24; nos 32 critérios da spec da Fluxo não há linha que o critério 10 recusaria |

## Shape

Reaproveita o passo de pessoa, a trava, o registro e a cópia de entrada da Fluxo: não há comando novo, tipo de passo novo nem evento novo. As regras que mudam um resultado (leitura e conferência do ticket, conferência do fluxo e cálculo do estado) ficam em `ticket`, `flow` e `state`, funções puras que os testes alcançam sem abrir processo.

1. `ovenbird run <projeto> <ticket>` -> `cli` (exists) - chama a conferência, como hoje
2. `intake` (exists) - se o fluxo tem aprovação (door 2), passa o texto por `ticket` e os nomes por `names`; com erro, nada é criado
3. `ticket` (new) - lê o formato (door 1) e devolve critérios, casos e nomes, ou um erro por linha
4. `names` (new) - procura no último commit do repositório os nomes que o ticket não define
5. `cli` (exists) - grava a versão 1 e o seu resumo em `run_created` (doors 3 e 4) e lança o condutor
6. `conductor` (exists) - confere o resumo da versão atual, pergunta e sai; depois de `approved`, entrega a cada passo o texto e os casos (door 5)
7. `ovenbird answer` com uma resposta que leva à aprovação -> `cli` (exists) - relê o original, repete os hops 2 a 4, grava a versão seguinte e devolve ao hop 6
8. `state` (exists) - calcula a versão atual, se ela está aprovada, e recomeça as contagens na aprovação
9. out: `ovenbird status`, por `report` (exists) - mostra critérios e casos na aprovação e avisa quando o original mudou

```mermaid
flowchart TD
  A["cli (exists): 1 run, 7 answer que muda o ticket"] --> B["intake (exists): 2 confere"]
  B --> C["ticket (new): 3 lê critérios e casos"]
  B --> N["names (new): 4 procura os nomes"]
  C -->|erro| X["out: um erro por linha, nada gravado"]
  N -->|não existe| X
  C --> D["cli (exists): 5 grava a versão"]
  N --> D
  D --> E["conductor (exists): 6 confere o resumo e pergunta"]
  E --> F["state (exists): 8 versão atual e aprovada"]
  F -->|approved| G["conductor (exists): 6 passos com a versão aprovada"]
  G -->|pessoa escolhe mudar| A
  F --> R["report (exists): 9 status e aviso"]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | "a cópia do ticket" era uma só, feita no início; agora é a versão atual, e muda só com nova aprovação. Isso troca o critério 14 da Fluxo no que toca ao ticket; fluxo e projeto continuam copiados uma vez |
| domain | uma resposta declarada era sempre aceita e entregue em `answers` (critério 21 da Fluxo), e `results` tinha todo passo já executado (critério 2); agora a que muda o ticket pode ser recusada pelos critérios 20, 21 e 24, e a aprovação esvazia os dois |
| domain | uma resposta nunca zerava contagem (critério 17 da Fluxo); agora `approved` no passo de aprovação zera todas. As outras respostas seguem como eram |
| stored data | nada a migrar. `ticket.md` continua sendo a versão 1; as seguintes são arquivos novos. Execução sem o campo `ticket` em `run_created` é da Fluxo e segue pelas regras dela |
| readers | `status`, o aviso na área de trabalho e a entrada dos passos passam a usar o título e o texto da versão atual (critérios 3, 28) |
| shared code | `checkFlow` aceita `approves` - chamado em `intake.ts`; `loadRequest` confere o ticket - `cli.ts`; `computeState` ganha a versão e o recomeço - `cli.ts`, `conductor.ts`, `store.ts`; `readTitle` lê a versão atual - `conductor.ts`, `store.ts`; `viewRun` leva a versão e o aviso - `cli.ts`, `after-crash.ts` |
| shared code | a correção do aviso de fim, que passa a ser `critical`, muda as mesmas linhas de `notify` em `conductor.ts` e `after-crash.ts`; ela é o primeiro commit, antes da S1 |

```mermaid
erDiagram
  RUN ||--|{ TICKET_VERSION : "guarda"
  TICKET_VERSION ||--|{ CRITERION : "traz"
  CRITERION ||--|{ CASE : "é provado por"
  TICKET_VERSION ||--o{ NAME : "define"
  RUN ||--|{ EVENT : "registra"
```

New: `TicketVersion`, `Criterion`, `Case` e `Name`, só como arquivo dentro da execução; não existe cadastro de tickets. One-way constraints: a versão cresce de 1 em 1 dentro da execução (door 4); o número do critério e o identificador do caso são únicos no ticket (door 1).

```mermaid
stateDiagram-v2
  [*] --> em_aprovacao : run com ticket válido
  em_aprovacao --> aprovada : approved
  em_aprovacao --> em_aprovacao : change_ticket com original novo e válido
  em_aprovacao --> cancelada : cancel
  aprovada --> em_aprovacao : change_ticket numa pergunta do fluxo
  aprovada --> [*] : execução termina
  cancelada --> [*]
```

Os estados acima são da versão do ticket. Os da execução continuam os da Fluxo: durante a aprovação ela está em `waiting`.

## Surface

None - nenhuma rota de rede. Na linha de comando muda o seguinte, com as mesmas saídas 0, 1 e 2:

- `ovenbird check <projeto.json> <ticket.md>`: forma nova, com dois argumentos; confere projeto, fluxo e ticket sem criar nada. Com um argumento continua conferindo só o fluxo
- `ovenbird run`: recusa o ticket que não passa na conferência, quando o fluxo tem aprovação
- `ovenbird answer`: uma resposta que leva à aprovação relê o arquivo original do ticket
- `ovenbird status`: mostra critérios, casos e versão na aprovação, e avisa quando o original mudou; `--json` ganha o campo `ticket`

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Formato do ticket | o `plan.md` do TLC, mais a linha `**Kind**: defect` ou `**Kind**: feature` antes da primeira seção, uma seção `## Cases` e, se preciso, `## Names`; exemplo inteiro logo abaixo | JSON com critérios e casos: reaproveita a conferência do fluxo, mas a pessoa aprova lendo, e comandos com aspas ficam ilegíveis. Roteiro em outro arquivo: um poderia mudar sem o outro, e a aprovação é uma só |
| 2. Passo de aprovação | `"approve":{"kind":"person","approves":"ticket","question":"Aprova o ticket e o roteiro?","next":{"approved":"prove","change_ticket":"approve","cancel":"cancelled"}}`; só `approved` é nome fixo; `version` do fluxo continua 1 | um quarto tipo de passo: o design fechou em três, e a aprovação é uma pergunta. Reconhecer pelo nome do passo: renomear mudaria o comportamento |
| 3. Eventos | em fluxo com aprovação, `run_created` ganha `"ticket":{"version":1,"source":"/srv/tickets/cor.md","sha256":"...","found":{"parseColor":"src/color.ts:12"}}`; `answered` ganha `"ticket":{"version":2,"sha256":"...","found":{}}` quando a resposta trouxe versão nova; `v` continua 1 | evento próprio `ticket_changed`: uma queda entre ele e a resposta deixaria a execução com ticket novo na pergunta antiga |
| 4. Versões na pasta da execução | `ticket.md` é a versão 1, e as seguintes são `ticket-2.md`, `ticket-3.md`; texto igual ao do original | regravar `ticket.md`: perde o que foi aprovado antes |
| 5. Entrada dos passos | ao lado de `ticket`, que segue sendo o texto, entra `"approved":{"version":1,"path":".../ticket.md","kind":"defect","criteria":[{"id":"1","text":"..."}],"cases":[{"id":"case-1","criterion":"1","level":"command","action":"...","expected":"...","uses":[],"old_code":"fails"}],"names":[{"name":"formatColor","text":"..."}],"found":{"parseColor":"src/color.ts:12"}}`; em fluxo sem aprovação o campo não existe | cada passo ler o Markdown por conta própria: as fatias Agente e Prova teriam leituras diferentes do mesmo roteiro |

- Nothing else in this change is hard to reverse

Um ticket inteiro no formato:

````markdown
# A cor do botão some no tema escuro

**Kind**: defect

## Problem

No tema escuro o botão fica da cor do fundo. Texto livre: aqui cabe tudo o que o TLC escreve.

## Criteria

### S1: O botão aparece no tema escuro (P1)

**Acceptance Criteria**

1. WHEN o tema é escuro THEN the system SHALL desenhar o botão com a cor `#0af`
2. The system SHALL manter a cor do botão no tema claro
   - tema claro → `#036`

## Cases

### case-1

- criterion: 1
- level: command
- action: rodar `npm run theme -- dark`
- expected: a saída contém `button: #0af`
- uses: none
- old_code: fails

### case-2

- criterion: 2
- level: command
- action: chamar `formatColor` com o tema claro
- expected: devolve `#036`
- uses: formatColor, src/color.ts

## Names

- formatColor: função exportada em `src/color.ts`; recebe o tema e devolve a cor em hexadecimal
````

Em `## Cases`, cada caso começa em `### <id>` e traz os campos abaixo, um por linha; a continuação de um campo vem recuada.

| Campo | Valor |
| --- | --- |
| `criterion` | o número de um critério |
| `level` | `command`, `api` ou `screen` |
| `action` | o que fazer |
| `expected` | o que precisa ser observado |
| `uses` | nomes internos de que o caso depende, separados por vírgula, com ou sem crases: função, tipo ou caminho de arquivo; ou `none` quando ele só usa o que é público |
| `old_code` | opcional; só `fails`: o caso precisa falhar no código antigo |

## Criteria

No nome dos testes, o critério 4 desta spec é `T4`, para não se confundir com o 4 da Fluxo.

### S1: Um ticket conferido é aprovado e roda (P1)

A pessoa inicia, lê critérios e casos no `status`, aprova uma vez e a execução segue com aquele texto.

**Acceptance Criteria**

1. WHEN `ovenbird run` recebe um ticket válido e um fluxo com passo de aprovação THEN the system SHALL guardar o texto como versão 1, gravar em `run_created` o caminho absoluto do original e o `sha256`, e parar em `waiting` na aprovação sem ter executado nenhum outro passo
2. WHILE a execução espera a aprovação, WHEN a pessoa executa `ovenbird status <execução>` THEN the system SHALL mostrar a versão, o tipo, cada critério com o seu texto e, sob ele, cada caso com identificador, nível, ação, esperado, `uses` e `old_code`, além dos nomes definidos, do arquivo e linha onde cada nome existente foi achado e do caminho da cópia que está sendo aprovada
   - `retry` só num comentário → a pessoa vê o arquivo e a linha, e percebe que não é a função
   - versão 2 em diante → mostra também o caminho da última versão aprovada, se houve uma; com `--json` → o mesmo no campo `ticket`
3. WHEN a pessoa responde `approved` THEN the system SHALL seguir o destino dela e entregar a todos os passos seguintes, em `ticket`, o texto daquela versão e, em `approved`, os critérios, casos e nomes dela
   - original apagado ou editado logo depois → os passos continuam recebendo a versão aprovada; versão 2 aprovada → `approved.path` aponta para `ticket-2.md`
4. WHILE ninguém responde `approved` com `ovenbird answer` the system SHALL não executar nenhum passo nem tratar o ticket como aprovado
   - arquivo com a linha `**Approved**: 2026-12-24` que o TLC escreve → continua em `waiting`; pergunta feita há 30 dias → continua em `waiting`
5. IF a cópia da versão atual sumiu ou não confere com o `sha256` gravado THEN the system SHALL recusar `approved` com 1, e o condutor que começa SHALL marcar a execução como `failed` com o motivo `ticket_altered`, sem executar passo
   - passo interrompido, `ticket.md` da pasta da execução editado, `resume` → `failed`; cópia restaurada, `resume` → continua; `status` → mostra a pergunta e avisa que a cópia foi alterada ou sumiu, em vez de mostrar critérios e casos; `cancel` → funciona nos dois casos
6. WHEN um passo devolve um veredito que leva a uma pessoa e descreve no `summary` uma contradição do ticket THEN the system SHALL ficar em `waiting` com esse texto no `status`, sem executar outro passo até a resposta
   - testado com um script no papel do implementador, com `contradiction` → `ask_work`

### S2: Ticket ou fluxo errado não chega à aprovação (P1)

O que falta aparece antes de criar a execução, um erro por linha.

**Acceptance Criteria**

7. IF um critério não tem nenhum caso THEN `ovenbird run` SHALL sair com 1, imprimir uma linha com o número do critério descoberto e não criar pasta de execução
   - critérios 1, 2 e 3 com casos só para o 1 → duas linhas, uma para o 2 e outra para o 3
8. IF um caso aponta para critério que não existe, repete o identificador de outro, não tem um dos campos obrigatórios, repete um campo, tem campo desconhecido ou `level` fora da lista THEN the system SHALL recusar o ticket com o nome do caso, o número da linha e o campo
   - `criterion: 1, 2` → recusado: cada caso prova um critério
9. IF falta o título, `**Kind**`, `## Criteria` ou `## Cases`, se uma dessas seções está vazia ou aparece duas vezes, ou se `**Kind**` não é `feature` nem `defect` THEN the system SHALL recusar o ticket e dizer o que falta
10. IF `## Criteria`, `## Cases` ou `## Names` tem uma linha que parece um item e não segue o formato THEN the system SHALL recusar o ticket com o número da linha, em vez de ignorá-la
    - em `## Criteria`, critério é `<número>. <texto>` sem recuo, com letra opcional no número, como `4a.`, e continuação recuada; subtítulo, rótulo em negrito e parágrafo separado por linha em branco valem como contexto
    - em `## Criteria`, recusados: linha sem recuo que começa com número ou marcador e não é um critério, ou que traz `SHALL` fora de um; linha recuada que começa com `<número>.`; linha sem recuo colada ao critério de cima; número repetido
    - em `## Cases` e `## Names` → só valem as linhas do formato, a continuação recuada e linha em branco
    - `## Cases` dentro de um bloco de código → não abre seção; arquivo com quebras de linha do Windows ou com BOM → aceito
11. IF `**Kind**` é `defect` e nenhum caso traz `old_code: fails` THEN the system SHALL recusar o ticket e dizer que um defeito precisa de um caso que falhe no código antigo
12. IF `expected`, fora de trechos entre crases, contém `corretamente`, `como esperado`, `conforme esperado`, `adequadamente`, `normalmente`, `correctly`, `as expected` ou `properly` THEN the system SHALL recusar o ticket com o caso e o termo
    - `funciona corretamente` → recusado; ``mostra `salvo corretamente` `` → aceito
13. WHEN a pessoa executa `ovenbird check <projeto.json> <ticket.md>` THEN the system SHALL imprimir `válido` e sair com 0 se nada está errado, ou sair com 1 e um erro por linha, sem criar pasta de execução
    - o exemplo de `docs/ticket.md`, que esta fatia cria → `válido`; fluxo com passos `agent` → conferido como no `check` de um argumento, embora o `run` ainda os recuse
14. IF um fluxo com `approves` tem valor diferente de `ticket`, dois passos de aprovação, `start` em outro passo, falta de `approved` em `next`, `approved` que volta à própria aprovação, outra resposta da aprovação que leva a algo além dela mesma ou de `cancelled`, ou um passo `script` ou `agent` que leva à aprovação THEN `ovenbird check` SHALL recusá-lo com uma linha por erro e o nome do passo
    - `approve` com `details` → `explain`, um script → recusado: ele rodaria sem aprovação
15. WHERE o fluxo não tem passo de aprovação the system SHALL tratar o ticket como na Fluxo: texto livre, que só não pode estar vazio, sem campo novo nos eventos, no `status` ou na entrada dos passos
    - os testes da Fluxo passam sem nenhuma alteração

### S3: Caso preso a um nome que não existe é recusado (P1)

Quem escreve o ticket define o nome ou troca o caso por algo público.

**Acceptance Criteria**

16. IF um caso cita em `uses` um nome que não está em `## Names` nem no último commit do repositório do projeto THEN the system SHALL recusar o ticket com o caso, o nome e as duas saídas: definir o nome em `## Names` ou usar uma superfície pública
    - nome como palavra inteira em arquivo com commit, dentro de `repository` → aceito; caminho de arquivo com commit → aceito; só em arquivo sem commit → recusado; só em arquivos `.md` → recusado, porque o próprio ticket pode estar lá
17. IF é preciso procurar um nome e `repository` não é um repositório git com ao menos um commit THEN the system SHALL recusar o ticket e dizer isso
    - todos os casos com `uses: none`, ou só com nomes definidos em `## Names` → aceito mesmo sem git
18. WHEN o ticket cita 10 nomes e o repositório tem 20 mil arquivos THEN `ovenbird run` SHALL imprimir o identificador em até 2 segundos

### S4: Mudar o ticket na mesma execução (P1)

A pessoa corrige o arquivo, responde que quer mudar e aprova de novo; o trabalho recomeça sobre o texto novo.

**Acceptance Criteria**

19. The system SHALL considerar que uma resposta muda o ticket quando o destino dela é o passo de aprovação, qualquer que seja o nome da resposta ou o passo que perguntou
20. WHEN a pessoa dá uma resposta que muda o ticket, com o original editado e válido THEN the system SHALL guardar o texto novo como a versão seguinte, gravar a resposta com a versão e o `sha256`, e perguntar a aprovação de novo sem executar outro passo
    - `change_ticket "agora use azul"` → sai com 1 e pede para escrever isso no ticket: esse texto não passaria pela aprovação
    - duas dessas respostas ao mesmo tempo → uma é gravada, a outra sai com 1 e não toca no arquivo da versão gravada
21. IF o original não existe, não passa na conferência dos critérios 7 a 12, 16 e 17, ou é igual à versão atual THEN `ovenbird answer` SHALL sair com 1, dizer o motivo e o caminho do arquivo, não gravar evento e manter a mesma pergunta
22. WHEN a pessoa aprova uma versão THEN the system SHALL recomeçar as visitas, as execuções extras, a contagem de falhas iguais, `results` e `answers`, que passam a ter só o que vier dessa aprovação em diante
    - `implement` com `max_visits` 3 já esgotado, ticket mudado e aprovado → roda até 3 vezes de novo, a primeira com `visit: 1`
    - `prove` com `max_same_failure` 2 falhou com `case-2` antes da mudança → a mesma falha depois conta como a primeira
    - o que um script deixou em arquivo, na pasta da execução ou no repositório, continua lá; ele sabe que o ticket mudou por `approved.version`
    - `accept` dado antes da mudança → não aparece em `answers` depois dela, e continua em `events.jsonl`
23. The system SHALL guardar o arquivo de uma versão em disco, com a trava presa, antes de gravar o evento que a cita, e nunca alterá-lo nem apagá-lo depois
    - comando morto entre guardar o texto e gravar a resposta → a execução continua na mesma pergunta, e repetir a resposta usa o mesmo número de versão; versão 2 cancelada na aprovação → `ticket.md` continua igual ao que foi aprovado
24. IF o original mudou desde a versão que está em aprovação THEN `ovenbird answer <execução> approved` SHALL sair com 1, não gravar evento e dizer como carregar o texto novo
    - aprovação sem resposta que recarregue → diz para restaurar o arquivo ou cancelar; original apagado → a versão guardada pode ser aprovada

### S5: O status avisa que o ticket mudou (P2)

A pessoa edita o arquivo e fica sabendo que a execução não usa a edição.

**Acceptance Criteria**

25. WHILE uma execução com aprovação não terminou, IF o original está diferente da versão atual THEN `ovenbird status` SHALL avisar, na lista e no detalhe, que o arquivo mudou e qual versão a execução segue
    - "diferente", aqui e nos critérios 21 e 24, não conta as linhas `**Approved**`, `**Review:**`, `**Fix pass:**` e `**Break the plan:**` do cabeçalho, que o TLC preenche com o andamento; `**Settled mid-build:**` conta, porque traz decisão nova
    - arquivo volta ao texto antigo → aviso some; execução `delivered` ou `cancelled` → sem aviso; original apagado → o detalhe diz que não o encontrou; com `--json` → `ticket.source_state` é `same`, `changed` ou `missing`
26. WHEN o original é editado durante a execução THEN the system SHALL seguir com a versão aprovada, sem parar, perguntar nem gravar evento
27. WHEN o `status` mostra uma pergunta que tem resposta que muda o ticket THEN the system SHALL mostrar o caminho do original a editar e o comando dessa resposta
28. The system SHALL usar o título da versão atual no `status` e no aviso da área de trabalho
29. WHEN uma execução criada pela versão anterior do Ovenbird recebe `status`, `answer`, `resume` ou `cancel` THEN the system SHALL agir como na Fluxo, sem aviso sobre o ticket
    - testado com pastas de execução geradas pelo commit `466f724`, em `waiting` e em `failed`

## Contradictions found

O que não batia entre o design, a spec da Fluxo e o código, e como esta spec resolve.

| Where | What does not match | What this spec does |
| --- | --- | --- |
| design, fatia Ticket e trecho do fluxo padrão | "implementador encontra contradição" para com a pergunta, e D6 chama na hora; no trecho, nenhum veredito de `implement` pergunta na hora: `blocked` e `no_change` voltam ao planejador e gastam tentativa | vale D6: o design ganha o veredito `contradiction` em `implement`, com destino `ask_work` (critério 6) |
| design, trecho do fluxo padrão, e critério 9 da Fluxo | `prove` → `review` → `deliver` → `prove`, por `base_changed`, é uma repetição sem limite, e o `check` de hoje recusa esse fluxo; conferido em 2026-12-24 com os passos que faltam no trecho | fora desta fatia; precisa de um limite em `deliver` antes da fatia Entrega |
| critério 14 da Fluxo e D4 | a Fluxo usa até o fim a cópia do ticket feita no início; D4 deixa mudar o ticket na mesma execução | a cópia passa a ser a versão atual (critérios 3, 20) |
| critérios 2 e 21 da Fluxo e D4 | todo resultado e toda resposta seguem para os passos seguintes; com ticket novo, levariam prova e aceite do antigo | a aprovação esvazia `results` e `answers` (critério 22) |
| critério 17 e Out of scope da Fluxo | uma resposta não zera a contagem de falhas iguais; o Out of scope manda zerar quando o ticket muda | só a aprovação zera (critério 22) |
| Out of scope da Fluxo e design, fatia Agente | "passo desligado por projeto" está nas fatias Ticket e Prova; o campo `Project.review` está na fatia Agente | fica para Agente, com o campo |
| design, desenho da visão geral e D4 | na aprovação, o desenho só tem "sim" e "não, cancelada"; corrigir uma vírgula exigiria outra execução | o fluxo pode oferecer `change_ticket` também na aprovação (door 2) |
| modelo do TLC e D4 | o TLC pede uma aprovação própria e a escreve no arquivo; o design quer uma só | a linha não aprova nada nem conta como edição; só `ovenbird answer` aprova (critérios 4 e 25) |
| design, "Não muda" e fatia Ticket | o jeito de escrever tickets com o TLC não mudaria, mas o TLC não escreve roteiro, `Kind` nem nomes | muda pouco: a conversa ganha essas partes, descritas em `docs/ticket.md` para o TLC seguir (Q1) |
| design, "Como ler" | cita `tlc-spec-lean` e `tlc-spec-driven`, que têm formatos diferentes | só o do `tlc-spec-lean` é lido; o outro é recusado com o motivo (Q1) |

## Out of scope

| Excluded | Why |
| --- | --- |
| Rodar os casos, e exigir que o defeito apareça no código antigo | fatia Prova; aqui o roteiro só é conferido e entregue |
| Agente que lê o ticket, planeja ou acha contradição | fatia Agente; aqui um script faz esse papel |
| Exigir passo de aprovação em fluxo com passo `agent` | fatia Agente, que é quando o `run` deixa de recusá-los |
| Passo desligado por projeto | fatia Agente, junto do campo `Project.review` |
| Descobrir sozinho que um caso usa um nome que ele não declarou em `uses` | exigiria entender o texto do caso; a pessoa vê `uses` na aprovação |
| Garantir que um nome achado no repositório é mesmo a função citada | a busca é por palavra; a aprovação mostra onde achou, e a pessoa confere |
| Desfazer arquivos e código que o trabalho antigo deixou quando o ticket muda | até a fatia Agente não há worktree para descartar; é ela que decide o que fazer com a mudança já feita |
| Ler o `spec.md` do `tlc-spec-driven` | os critérios ficam em histórias, com numeração que recomeça; volta se um ticket real precisar |
| Dizer se `level` é o mais barato possível, ou se o caso prova bem o critério | é julgamento, e é o que a pessoa aprova |
| Recusar caso de tela enquanto a fatia Tela não existe | o design já decidiu: ele termina em pergunta, na fatia Prova |
| Escrever ou editar o ticket dentro da fábrica, e cadastro de tickets | o design assume que ele nasce fora, em conversa com o TLC |
| Mostrar a diferença entre duas versões | o `status` dá os dois caminhos, e `diff` resolve |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Formato do ticket (Q1) | o `plan.md` do `tlc-spec-lean` com `**Kind**`, `## Cases` e `## Names` | o ticket já nasce em conversa com o TLC; assim nada é copiado nem reescrito, e a pessoa lê um arquivo só | y |
| Como saber que um caso depende de nome interno (Q2) | o caso declara em `uses`, campo obrigatório, e o Ovenbird confere no último commit | o design pede erro até escolher, mas não diz como descobrir; um campo obrigatório faz quem escreve decidir | y |
| O que sobra quando o ticket muda (Q3) | contagens, plano, provas e respostas recomeçam, e o histórico fica no registro; arquivos e código já mudados ficam onde estão | um plano ou aceite feito para o texto antigo pode contrariar o novo; custa refazer o trabalho | y |
| Fluxo sem passo de aprovação (Q4) | continua aceito, com ticket livre | os fluxos da Fluxo seguem funcionando, e serve para automações que não mudam código | y |

**Open questions:** none - all resolved or logged above.

## Answers

O dono do projeto aprovou a spec com as cinco sugestões em 2026-12-24.

- Q1 o ticket é o próprio `plan.md` do `tlc-spec-lean`, com o roteiro em `## Cases`: "aprovo com as 5" - criteria 7, 8, 9, 10 / Assumptions
- Q2 cada caso declara os nomes internos em `uses`, conferidos no repositório: "aprovo com as 5" - criteria 2, 16, 17, 18 / Assumptions
- Q3 aprovar de novo recomeça contagens, plano, provas e respostas: "aprovo com as 5" - criteria 20, 22 / Assumptions
- Q4 fluxo sem passo de aprovação continua com ticket livre: "aprovo com as 5" - criteria 15 / Assumptions
- Q5 o que nunca pode acontecer são as sete linhas de `Must never`: "aprovo com as 5" - criteria 1, 3, 4, 5, 7, 10, 14, 15, 20, 21, 22, 23, 24, 26, 29

## Differences from the source

None - o design não traz tela

## Sources

- `docs/design.md`, fatia Ticket, decisões D4 e D6, modelo de dados e o que Agente e Prova recebem - binding - comportamento e campos
- `.specs/features/fluxo/plan.md` - binding - formatos, comandos e critérios que continuam valendo
- [tlc-spec-lean](https://github.com/tech-leads-club/agent-skills) - binding - formato em que o ticket é escrito
