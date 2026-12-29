# Avaliação

**Approved**: 2026-12-26 - pelo dono do projeto: "O plano foi aprovado. Pode executar"
**Settled mid-build:** 2026-12-26 - antes do código, outro agente releu as últimas correções, e o texto ficou mais preciso sem mudar o que é aceito, recusado ou contado: critério 9 (o que sobra depois de um `engano`), 10 e 11 (qual item vale quando há mais de um), 12 (em qual commit o arquivo é procurado, e as linhas impressas); e as linhas de tela que faltavam nos critérios 3, 6, 10, 13, 14 e 15. Depois da revisão do código: o critério 14 diz que a pausa no pedido mínimo é uma parada, como o 15 já mandava, o 15 diz qual limite vale quando há dois, e o 9 mostra a linha de um aceite sem texto. Três acréscimos pequenos ao texto aprovado: o 12 recusa um link simbólico e avisa quando a comparação com a entrega falha, e o 13 mostra o aviso também quando `stats <projeto>` não acha o projeto
**Review:** sent at 2acfbdd
**Fix pass:** done - os achados das duas revisões, com teste que falha no código de antes, menos o caractere de controle no caminho do repositório (sem teste) e o limite antigo num fluxo só de scripts, que segue o critério 15 aprovado e ficou como limite conhecido; quem conferiu as correções achou mais quatro pontos, também corrigidos. Tudo em `review.md`
**Break the plan:** round 1 - critical: 2, high: 6 - os críticos: `aceitaria` apagava recusa e defeito sem dizer, e agora só `engano`, item a item e com motivo, retira um (critérios 9 e 10); a sequência seguia a ordem em que a pessoa avaliava, e agora só conta entrega feita depois do último item, e uma sem avaliação no meio a interrompe (critério 8, Q4). Os altos, todos aceitos: `caso` aceitava arquivo antigo ou mudado sem commit, e agora ele precisa ser diferente do que era no começo da execução, e o commit fica gravado (critério 12); o número do item é obrigatório, e um caso errado pode ser trocado (critérios 4 e 12); a medida de paradas deixava de fora quem ainda espera (critério 14); tentativas esgotadas saíam com o nome do passo errado (critério 15); projetos de mesmo nome se somavam (critério 6); avaliar mudava a ordem da lista do `status` (critério 5). Outro agente conferiu as correções e achou mais seis pontos, também corrigidos: segunda recusa que sumia dentro da primeira (critério 9), caso que era o próprio teste da entrega (critério 12), texto de `Must never` diferente do critério 8, aceite dado por engano (critério 9), textos de tela que faltavam (critério 7) e a issue fechada cedo demais (`Out of scope`)

## Problem

O Ovenbird confere se o código está certo, e ninguém registra se a entrega serviu para quem a recebeu. O design já fala em dez entregas aceitas seguidas, em casos sem prova que viram rotina e em paradas demais, mas nada no código guarda ou soma isso, e nenhuma fatia diz o que acontece depois de uma recusa. Quem paga é a pessoa que decide o quanto confiar na fábrica: hoje ela decide de memória. A fonte, a issue 1, não traz medida.

Quando isto ficar pronto, a pessoa responde em um comando se aceitaria a entrega sem mexer, e outro comando mostra, por projeto, quantas aceitou seguidas, quantas vezes a fábrica parou para perguntar e por quê, e qual recusa ainda não virou caso. O texto da entrega e os casos aceitos sem prova ficam nas fatias que os produzem.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Contar como aceita uma entrega que ninguém avaliou | só o evento `reviewed` com `accepted` conta; sem ele, a entrega é "não avaliada", não soma, e interrompe a sequência se houver uma aceita mais nova que ela (door 1) | 2, 6, 8 |
| Um agente, ou um passo da própria execução, avaliar a entrega | só o comando `review` grava a avaliação, e só em execução `delivered`, quando não há mais passo rodando; a caixa do agente não alcança a pasta das execuções. Um script comum de outra execução alcança: ele é da pessoa | 5 |
| Perder ou reescrever uma avaliação anterior | correção, engano e caso trocado são eventos novos; `events.jsonl` só cresce | 9, 12 |
| Mostrar uma sequência maior do que a real | conta só o que foi entregue depois do último item, para numa entrega sem avaliação que venha antes de uma aceita, e fica em 0 com item em aberto; as mais novas que a última avaliada só aparecem em `sem avaliação`; registro ilegível aparece no aviso | 8, 11, 13 |
| Uma recusa ou um defeito sumir sem virar caso | fica em aberto no `status` e no `stats` até ter um caso, um motivo para não ter, ou um `engano` com motivo; `aceitaria` não retira nenhum | 9, 10, 11, 12 |
| Mudar uma execução terminada além da avaliação dela | os eventos novos não mudam estado, passo, ticket, mudança gravada nem lugar na lista | 5 |
| O número disparar merge, push ou outra ação | nada além do `stats` e do `review` lê a sequência | 8 |

A exceção que sobra: apagar a pasta de uma execução recusada apaga a recusa junto (`Out of scope`).

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `git ls-tree HEAD -- ./<caminho>` escreve uma linha `blob` para arquivo com commit, `tree` para pasta, e nada, com saída 0, para arquivo sem commit ou que não existe; caminho fora do repositório sai com 128 | sandbox | 2026-12-25, git 2.43.0: os cinco casos deram isso |
| Ele mostra a versão do commit, mesmo com o arquivo mudado no disco, e `./pasta/` lista o que há dentro como `blob` | sandbox | 2026-12-25, git 2.43.0: por isso o critério 12 compara o resumo do arquivo com o do começo da execução e exige que o caminho listado seja o pedido |
| `git rev-parse --verify --quiet <commit>^{commit}` sai com 1 quando o commit não existe mais no repositório | sandbox | 2026-12-25, git 2.43.0 |

## Shape

Reaproveita a trava, o registro, o cálculo do estado e a leitura de todas as execuções que o `status` já faz: não há arquivo novo na pasta da execução. As regras que mudam um resultado (situação da avaliação, sequência e contagem de paradas) ficam em `state` e `stats`, funções puras que os testes alcançam sem abrir processo.

1. `ovenbird review <execução> ...` -> `cli` (exists) - confere os argumentos, o estado e se a resposta cabe na situação atual
2. `cases` (new) - para `caso`, confere por `worktree` (exists) que o arquivo tem commit e mudou desde o começo da execução
3. `cli` (exists) - pega a trava, confere que nada mudou e grava por `journal` (exists) o evento da avaliação ou do caso (door 1)
4. `state` (exists) - calcula dos eventos a avaliação atual, os itens em aberto e as paradas da execução
5. `stats` (new) - junta as execuções de um projeto, que é o nome mais o repositório, e calcula sequência, entregas, defeitos e paradas
6. out: `ovenbird stats` e `ovenbird status`, por `report` (exists)

```mermaid
flowchart TD
  A["cli (exists): 1 review"] --> B{"é caso?"}
  B -->|sim| N["cases (new) e worktree (exists): 2 tem commit e mudou?"]
  N -->|não| X["out: erro, nada gravado"]
  N -->|sim| J["cli e journal (exists): 3 trava e evento"]
  B -->|não| J
  A -->|não terminou em delivered| X
  J --> S["state (exists): 4 avaliação, itens e paradas"]
  S --> T["stats (new): 5 soma por projeto"]
  T --> R["report (exists): 6 stats"]
  S --> U["report (exists): 6 status"]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `ended` era sempre o último evento de uma execução; agora os da avaliação podem vir depois. Quem olha para o fim hoje usa o estado calculado, e não a posição do evento: `cli.ts`, `report.ts`, `store.ts` e, na fatia Agente, `ending.ts`. O horário mostrado como "último evento", que também ordena a lista, passa a ser o do último evento da própria execução; a proteção contra comando atrasado, em `takeOver`, segue usando o último de todos |
| domain | `delivered` continua querendo dizer que a fábrica terminou, e não que a pessoa aceitou |
| stored data | nada a migrar: entrega antiga aparece como não avaliada e pode ser avaliada. Uma versão antiga do Ovenbird não lê uma execução que tenha os eventos novos |
| readers | `status <execução>` de uma entrega ganha a avaliação (critério 3); a lista do `status` e o aviso na área de trabalho não mudam |
| shared code | `computeState` ganha avaliação, itens, paradas e o passo que `follow` pulou por ter esgotado - `cli.ts`, `conductor.ts`, `store.ts`, `after-crash.ts`; `takeOver` passa a servir também ao `review` - `answer` e `resume`, em `cli.ts`; `worktree.ts`, que já chama o git sem a configuração da pessoa, ganha a leitura de um arquivo num commit e na mudança gravada, e `resolveBase` não muda - `intake.ts` |
| shared code | um teste muda, porque uma entrega ganha o campo `review` (critério 3): `A38`, em `a7-tickets.test.ts`, que confere os campos de uma execução sem agente |
| docs | o commit da spec muda o `docs/design.md`: fatia Avaliação entre Agente e Prova; `review` e a linha da recusa saem de Entrega; `Run.accepted` vira valor calculado; Prova e Entrega recebem o que está em `Out of scope`. O README ganha os dois comandos |

```mermaid
erDiagram
  RUN ||--|{ EVENT : "registra"
  RUN ||--o{ ITEM : "abre"
  ITEM ||--o| CASE_RECORD : "termina em"
  PROJECT ||--o{ RUN : "soma"
```

New: `Item` (uma recusa ou um defeito) e `CaseRecord` (o arquivo do caso e o commit em que ele estava, ou o motivo de não haver), os dois só como eventos. One-way constraints: o número de um item é o `seq` do evento que o abriu, único na execução (door 1).

```mermaid
stateDiagram-v2
  [*] --> nao_avaliada : delivered
  nao_avaliada --> aceita : aceitaria
  nao_avaliada --> recusada : recusaria
  aceita --> recusada : recusaria
  aceita --> com_defeito : defeito
  com_defeito --> com_defeito : outro defeito
  com_defeito --> recusada : recusaria
  com_defeito --> aceita : engano no único defeito que resta
  aceita --> nao_avaliada : engano no aceite
  recusada --> recusada : outra recusa, ou engano com outra recusa de pé
  recusada --> volta_ao_que_era : engano na única recusa que resta
```

## Surface

None - nenhuma rota de rede. Na linha de comando, com as mesmas saídas 0, 1 e 2:

- `ovenbird review <execução> aceitaria [texto]`
- `ovenbird review <execução> recusaria <motivo>`
- `ovenbird review <execução> defeito <o que aconteceu>`: achado depois do aceite
- `ovenbird review <execução> caso <item> <arquivo>`: o caso novo, já com commit no repositório do projeto
- `ovenbird review <execução> sem-caso <item> <motivo>`
- `ovenbird review <execução> engano <número> <motivo>`: o aceite, a recusa ou o defeito com esse número foi registrado por engano
- `ovenbird stats [projeto] [--json]`: as medidas de um projeto, pelo nome, ou de todos

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Eventos | `{"type":"reviewed","result":"accepted","text":""}`, com `compared` (`{"files":[...]}` ou `{"problem":"..."}`) no aceite comparado, e com `result` `accepted`, `refused` ou `defect`, e nos dois últimos também `"commit":"<sha>"`, o que `base` aponta no repositório do projeto na hora do registro, ausente se não der para ler; `{"type":"case_recorded","item":14,"file":"tests/frete.test.ts","commit":"<sha>"}` ou `{"type":"case_recorded","item":14,"none":"o ticket é que estava errado"}`; `{"type":"review_withdrawn","review":14,"text":"era outra execução"}`; `v` continua 1 | um arquivo de avaliações por projeto: seria número gravado à parte, e se perderia do resto da execução |
| 2. `stats --json` | `{"projects":[{"project":"loja","repository":"/srv/loja","streak":0,"target":10,"held_by":{"run":"p20xza","item":14},"deliveries":{"accepted":7,"adjusted":1,"defective":1,"refused":1,"unreviewed":["k3x9ab"],"uncompared":[]},"defects":1,"open_items":[{"run":"p20xza","item":14,"kind":"refusal","text":"..."}],"stops":{"last":{"runs":10,"stopped":3,"reasons":{"missing":2,"prove: repeated":1}},"before":{"runs":4,"stopped":2}}}],"unreadable":[{"run":"q1w2e3","problem":"..."}]}`; `held_by` é `null`, ou `{"run":"k3x9ab"}` quando quem segura é uma entrega sem avaliação, ou `{"run":"k3x9ab","adjusted":true}` quando quem segura é uma aceita com ajuste | só texto: a fatia Lição e um painel futuro teriam de ler a tela |
| 3. `review` no `status --json` | `"review":{"state":"refused","number":14,"text":"...","items":[{"item":14,"kind":"refusal","text":"...","case":null}]}`, com `state` `unreviewed`, `accepted`, `defective` ou `refused`, e `case` nulo, `{"file":"...","commit":"..."}` ou `{"none":"..."}`; sem avaliação, `number` é nulo e `text` é vazio; `compared` aparece quando o aceite foi comparado | repetir os eventos crus: cada leitor teria de refazer a conta |

- Nothing else in this change is hard to reverse

## Criteria

No nome dos testes, o critério 4 desta spec é `V4`.

### S1: A pessoa avalia uma entrega e vê a sequência (P1)

Uma resposta por entrega, e um número por projeto.

**Acceptance Criteria**

1. WHEN a pessoa executa `ovenbird review <execução> aceitaria` numa execução `delivered` THEN the system SHALL gravar `reviewed` com `accepted` e imprimir `avaliação gravada: aceitaria (#<número do evento>)` e, nas linhas seguintes, a linha `comparação:` (`igual ao que foi provado`, `difere do que foi provado: <arquivos>`, `só a documentação difere do que foi provado: <arquivos>` ou `não deu para comparar: <motivo>`) e a linha `sequência` do `stats`
   - texto depois de `aceitaria` → gravado em `text`; entrega feita antes desta fatia → avaliada do mesmo jeito
2. WHILE uma entrega não tem avaliação the system SHALL mostrá-la como não avaliada no `status` e no `stats`, e não somá-la às aceitas
   - três aceitas, e uma mais nova sem avaliação → `sequência: 3 de 10`, com a nova em `sem avaliação`
3. WHEN a pessoa executa `ovenbird status <execução>` numa entrega THEN the system SHALL mostrar a avaliação atual e o que falta fazer, com os comandos completos; com `--json` SHALL trazer o mesmo em `review`; com ajuste, a linha diz `avaliação: aceita com ajuste (#<número>)`, também com defeito depois, e `comparação:` vem logo depois dela quando a comparação foi feita
   - não avaliada → `avaliação: não avaliada` e `para avaliar: ovenbird review <execução> aceitaria, ou recusaria <motivo>`; aceita → `avaliação: aceita (#<número>)`; recusada → `avaliação: recusada (#<item>): <motivo>`, com a recusa mais nova não retirada; com defeito → `avaliação: aceita (#<número>), com defeito depois`
   - há itens → `itens:` e uma linha para cada um, do mais novo para o mais antigo: `  #<item> (<recusa ou defeito>): <texto>`, seguida de `; sem caso ainda`, `; caso: <arquivo>` ou `; fica sem caso: <motivo>`
   - item sem caso → `falta o caso de #<item>: ovenbird review <execução> caso <item> <arquivo>, ou sem-caso <item> <motivo>`
   - execução que não é `delivered` → nada disso aparece, e o `--json` é igual ao de hoje
4. IF falta o texto, o item ou o arquivo que a resposta pede, o texto só tem espaços, o item não é um número, a resposta não é uma das seis, ou sobra argumento THEN `ovenbird review` SHALL sair com 2, dizer o que falta e não gravar evento
   - `recusaria a cor voltou` sem aspas → `texto com espaços precisa vir entre aspas`; `sem-caso 14` → falta o motivo
5. IF a execução não está `delivered` THEN `ovenbird review` SHALL sair com 1, dizer o estado dela e não gravar evento; WHEN algo é gravado THEN the system SHALL manter estado, passo, ticket e arquivos da execução, a ordem da lista do `status` e o "último evento" como estavam
   - `cancelled` → recusado: não houve entrega; avaliada, e depois `answer`, `resume` ou `cancel` → a mesma recusa de antes
   - dois `review` ao mesmo tempo → um é gravado, e o outro sai com 1 e manda ver o `status`
6. WHEN a pessoa executa `ovenbird stats` THEN the system SHALL mostrar, para cada projeto, a sequência, as entregas separadas em aceitas, com defeito, recusadas e não avaliadas, os defeitos, as entregas sem avaliação e os itens sem caso, tudo calculado na hora; as aceitas com ajuste ficam fora de `aceitas` e aparecem em `aceita com ajuste`, e `aceitas sem comparação:` lista as que não puderam ser comparadas
   - um projeto é o nome mais o repositório guardados na execução: o mesmo nome em dois repositórios → duas contas, cada uma com o caminho ao lado do nome; repositório que mudou de pasta → outra conta, que começa do 0
   - `stats loja` → só os projetos com esse nome; nome que não existe → sai com 1 e lista os que existem; nenhuma execução → `nenhuma execução`
   - a linha `entregas` só traz as partes que não são 0, e sem entrega diz `entregas: nenhuma`; `1 da última execução` e `1 da anterior` no singular
   - mais de 10 sem avaliação → as 10 mais novas e `e mais <n>`

### S2: Recusa e defeito zeram, e terminam em um caso (P1)

O que a pessoa recusou não se perde, e a sequência só anda de novo depois que isso virou caso.

**Acceptance Criteria**

7. WHEN a pessoa recusa uma entrega, ou registra um defeito numa entrega aceita, THEN the system SHALL abrir um item, com o número do evento, zerar a sequência do projeto e imprimir `avaliação gravada: <resposta> (#<item>)`, a linha `falta o caso de #<item>` do critério 3 e a linha `sequência`
   - `defeito` em entrega não avaliada ou recusada → sai com 1: antes do aceite, o caminho é `recusaria`
   - segundo defeito na mesma entrega → outro item, e zera de novo
8. The system SHALL calcular a sequência só com as entregas que terminaram depois da abertura do último item do projeto: da mais nova avaliada para trás, quantas aceitas há até a primeira sem avaliação; e só mostrá-la; a aceita com ajuste também para a conta, e a linha diz `, desde <execução>, aceita com ajuste`, sem abrir item nem pedir caso
   - duas aceitas, uma recusa com o caso registrado, e depois duas entregas novas aceitas → 2
   - onze entregas esperando, a mais nova é recusada primeiro e as dez antigas são aceitas depois → 0
   - oito aceitas, e defeito registrado hoje na terceira → 0; a próxima entrega aceita → 1, com o caso registrado
   - aceita, sem avaliação, aceita → `1 de 10, até avaliar <execução>`; avaliada a do meio como aceita → 3
   - a sequência passa de 10 → continua contando, e nada mais acontece
9. WHEN a pessoa executa `engano` com o número de um registro e um motivo THEN the system SHALL retirar só ele das contas, imprimir `retirado: #<número> (<aceite, recusa ou defeito>): <texto>` e a linha `sequência`, e manter tudo em `events.jsonl`
   - recusa retirada → se há outra recusa não retirada, a entrega continua recusada; senão, vale o que dizem os registros não retirados: não avaliada, aceita ou com defeito; a sequência volta a ser a que seria sem a recusa
   - aceite sem texto → `retirado: #<número> (aceite)`
   - aceite retirado → a entrega volta a não avaliada; aceite com defeito ou recusa por cima → sai com 1 e pede para retirar o que veio depois antes
   - dois defeitos, um por engano → o outro continua; número que não existe ou já foi retirado → sai com 1
   - `recusaria` numa entrega já recusada, com outro motivo → abre outro item e zera de novo, com ou sem caso no anterior; para corrigir o texto de uma recusa, `engano` nela e `recusaria` de novo, que conta como recusa nova: zera e pede o caso outra vez
10. IF `aceitaria` é pedido numa entrega recusada ou com defeito THEN the system SHALL sair com 1, não gravar evento e mostrar os itens e o comando `engano` de cada um; um `aceitaria` repetido grava outro registro só se a comparação mudou ou nunca foi feita, e com o mesmo resultado diz `nada mudou`
    - `aceitaria` numa entrega já aceita e sem defeito, ou `recusaria` com o mesmo motivo de uma recusa não retirada → `nada mudou`, sem evento e com saída 0; o mesmo para `defeito` com o texto de um defeito não retirado
11. WHILE um projeto tem item sem caso the system SHALL mostrar a sequência em 0, com `até registrar o caso de <execução> #<item>`, o mais novo quando há mais de um, e listar cada item no `stats` e no `status` da execução
    - caso registrado → as aceitas de entregas posteriores ao item passam a contar todas de uma vez
12. WHEN a pessoa executa `caso` com um arquivo do repositório do projeto que tem commit e é novo ou mudou desde o commit de partida da execução, ou `sem-caso` com um motivo, THEN the system SHALL gravar `case_recorded`, com o commit em que o achou, fechar o item e imprimir `caso de #<item>: <arquivo>` ou `#<item> fica sem caso: <motivo>`, e a linha `sequência`
    - o arquivo é procurado no commit que `base` aponta agora e em `HEAD`: vale o primeiro em que ele está novo ou mudado sem pedir a linha `atenção` abaixo e, se não houver, o primeiro em que está novo ou mudado
    - sem commit, mudado só no disco, igual ao do commit de partida, pasta com ou sem barra no fim, link simbólico, caminho fora do repositório, ou repositório que sumiu → sai com 1, diz qual foi o caso e não grava
    - execução sem commit de partida guardado, ou com um que não existe mais → basta ter commit, e sai também `atenção: não deu para saber se <arquivo> é novo: a execução não tem um commit de partida que ainda exista`
    - o arquivo é igual ao do commit guardado no item, ou ao que a entrega gravou em `changes.patch` → aceito, com `atenção: <arquivo> é o mesmo que a entrega escreveu, ou não mudou depois do registro de #<item>; confira se ele falha sem a correção`; item sem commit guardado, ou com um que não existe mais → só a comparação com `changes.patch` e, se ela não disser nada, `atenção: não deu para comparar <arquivo> com o registro de #<item>`; a comparação com `changes.patch` falhou, com ou sem commit no item → a mesma linha; entrega sem `changes.patch` → só a comparação com o item
    - item que já tem caso → o novo substitui, e o anterior fica em `events.jsonl`; item retirado ou que não existe → sai com 1
    - o Ovenbird confere que o arquivo mudou, e não que ele prova o defeito: isso é da pessoa até a fatia Prova
13. IF o registro de uma execução não pode ser lido THEN `ovenbird stats` SHALL seguir com as outras e terminar com `aviso: não consegui ler <execução>: <problema>; se ela era deste projeto, a sequência pode ser menor`
    - `stats <projeto>` em que nenhuma execução legível tem esse nome → sai com 1, com o aviso junto
    - com `--json` → em `unreadable`; saída 0; o `review` mostra o mesmo aviso depois da linha `sequência`

### S3: O stats diz quanto a fábrica para, e por quê (P1)

A tendência aparece comparando as execuções recentes com as anteriores.

**Acceptance Criteria**

14. WHEN a pessoa executa `ovenbird stats` THEN the system SHALL mostrar quantas das últimas 10 execuções do projeto pararam para perguntar, quantas das 10 anteriores, e os motivos das paradas das últimas 10, do mais comum para o menos
    - entra a execução que já iniciou um passo que não é de pessoa e que terminou, ou que já parou ao menos uma vez; a ordem é a de criação
    - pausa no pedido mínimo, que vem antes do primeiro passo → já parou, e entra; cancelada ali sem ter pausado → não entra
    - cinco entregues sem parar e cinco esperando resposta há um mês → `5 das últimas 10 execuções`; rodando sem nenhuma parada, ou em `failed` sem ter parado antes → ainda não entra
    - menos de 10 → usa as que há e diz quantas; nenhuma → `paradas para perguntar: nenhuma execução ainda`
    - uma execução que parou duas vezes conta uma vez no número, e as duas nos motivos
15. The system SHALL contar como parada cada `asked` fora do passo de aprovação e cada `paused`, com um motivo tirado dos eventos e do fluxo guardado
    - um limite desviou o caminho até a pergunta → `<passo>: mesma falha repetida` ou `<passo>: tentativas esgotadas`, com o passo que tem o limite, mesmo que ele não seja o que rodou por último: `plan` responde `planned` e `implement` já esgotou → `implement: tentativas esgotadas`; com mais de um limite no caminho, o último
    - sem limite, e o passo anterior traz `data.stop.reason` → esse motivo, por extenso como no `status`; `paused` → `limite de gasto`, `limite de tempo`, `limite de uso do plano` ou `crédito pago em uso`; o fluxo começa por uma pergunta que não é a aprovação → `<passo>: começo do fluxo`; qualquer outro → `<passo>: <veredito>`
    - aprovação do ticket, inclusive a de uma versão nova → não conta; a pergunta que levou à mudança do ticket → conta

Texto do `stats`, com as linhas vazias omitidas:

```
projeto: loja
sequência: 0 de 10, até registrar o caso de p20xza #14
entregas: 10 (7 aceitas, 1 com defeito, 1 recusada, 1 não avaliada)
defeitos depois do aceite: 1
paradas para perguntar: 3 das últimas 10 execuções; 2 das 4 anteriores
  falta um fato, acesso ou dependência que só outra pessoa tem: 2
  prove: mesma falha repetida: 1
sem avaliação: k3x9ab
sem caso:
  p20xza #14 (recusa): o botão voltou para a cor antiga
```

## Contradictions found

| Where | What does not match | What this spec does |
| --- | --- | --- |
| issue 1, "Ordem", e design | a issue põe `review` e as medidas na fatia Entrega; nada neles depende de commit, PR ou prova, só de `delivered`, que já existe | uma fatia própria, logo depois de Agente (Q1); só o texto da entrega fica em Entrega |
| issue 1, "Casos aceitos sem prova" | a issue diz que sai dos eventos, mas nenhuma fatia grava isso: um `accept` diz que a pessoa aceitou, e não quais casos | a fatia Prova grava os casos em `answered` e acrescenta a linha ao `stats` |
| issue 1, "gravar o motivo de cada parada" na fatia Agente | já está coberto: `paused.reason` está na spec aprovada, e `data.stop` no texto que entra nela; os limites do fluxo se calculam dos eventos | nada a mais em Agente; o critério 15 usa os três |
| design, `Run.accepted` | um campo gravado, enquanto o `AGENTS.md` manda não gravar o que dá para calcular | calculado dos eventos `reviewed` |

## Out of scope

| Excluded | Why |
| --- | --- |
| "A entrega diz, no começo e sem jargão: o que mudou para quem usa, como conferir à mão e o que ficou sem prova" | critério de aceite da issue que vai inteiro para a spec de Entrega, que é quem escreve esse texto |
| Contar casos aceitos sem prova | fatia Prova: ela grava `"unproven":["case-2"]` em `answered` e soma no `stats` |
| Entrega que o gabarito reprova, e rodar a issue A | fatia Banco de prova; não sai dos eventos da execução |
| Tempo gasto consertando a fábrica | a issue decidiu: anotação manual |
| Merge automático, nota dada por um modelo e painel | a issue os deixa de fora |
| Categoria na recusa | Q3; entra depois como campo opcional, sem migrar nada |
| Escrever o caso novo, ou rodá-lo | fatia Prova; aqui só fica o vínculo entre a recusa e o arquivo |
| Execução cuja pasta a pessoa apagou | os eventos são a única fonte: a avaliação some junto, inclusive uma recusa. O README avisa |
| Avaliar de dentro do PR | Entrega decide se quer isso |
| Fechar a issue 1 | o PR desta fatia a cita sem `Closes`: faltam o texto da entrega, os casos sem prova e o banco de prova |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Quando isto entra (Q1) | fatia própria, depois de Agente e antes de Prova, construída sobre a Agente já na `main` | só precisa de `delivered`; assim as primeiras entregas de verdade já são avaliadas, ao custo de a Prova começar uma fatia depois | y |
| Nome do comando das medidas (Q2) | `ovenbird stats` | curto, e em inglês como os outros comandos | y |
| O que a recusa registra (Q3) | só texto livre | com poucas recusas, ler todas ensina mais do que uma categoria, que cabe depois | y |
| Regra da sequência (Q4) | depois de uma recusa ou defeito, só entregas novas contam, e só depois de registrar o caso; uma entrega sem avaliação no meio interrompe | o número serve para decidir se o merge pode ser automático, então ele erra para menos; o custo é avaliar cada entrega e registrar cada caso, ou o motivo de não haver | y |

**Open questions:** none - all resolved or logged above.

## Answers

O dono do projeto aprovou a spec com as cinco sugestões em 2026-12-26.

- Q1 fatia própria, depois de Agente e antes de Prova: "O plano foi aprovado. Pode executar" - Assumptions
- Q2 o comando das medidas é `ovenbird stats`: "O plano foi aprovado. Pode executar" - criteria 6, 14 / Assumptions
- Q3 a recusa registra só texto livre: "O plano foi aprovado. Pode executar" - criteria 4, 7 / Assumptions / Out of scope
- Q4 a regra da sequência: "O plano foi aprovado. Pode executar" - criteria 7, 8, 11, 12 / Assumptions
- Q5 o que nunca pode acontecer são as linhas de `Must never`: "O plano foi aprovado. Pode executar" - criteria 2, 5, 6, 8, 9, 10, 11, 12, 13

## Differences from the source

None - a issue não traz tela

## Sources

- issue 1 do repositório, "Medir a qualidade da entrega do ponto de vista de quem usa", aberta em 2026-12-25 - binding - medidas, critérios de aceite, ordem e o que fica de fora
- `docs/design.md`, "Como saberemos que funcionou" e fatias Prova, Entrega e Banco de prova - binding - alvos e contrato do `review`
- `.specs/features/fluxo/plan.md` e `.specs/features/ticket/plan.md` - binding - comandos, eventos e critérios que continuam valendo
- `.specs/features/agente/plan.md` - binding - `paused` e `data.stop`, de onde saem os motivos
