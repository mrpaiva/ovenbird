# Prova

**Approved**: 2026-12-26 - pelo dono do projeto: "Construir a Prova", em resposta a "Devo construir a Prova com as minhas seis sugestões?"
**Settled mid-build:** nada que mude o que foi aprovado; os detalhes que a spec não dizia entraram nos critérios 2, 7, 12, 28, 33 e 35, com o texto exato. Depois da revisão, os critérios 2, 6, 14, 15, 22, 23, 28, 34 e 35 ficaram mais exigentes ou ganharam um aviso, pelos motivos de `review.md`
**Review:** sent at 3508c74
**Fix pass:** done - o que as duas revisões acharam foi corrigido, e cada rodada de correções foi conferida por outro agente até não sobrar nada além dos limites escritos em `review.md`
**Break the plan:** round 1 - critical: 3, high: 7 - os críticos: com a prova errada ou um teste instável, um código certo nunca voltava a ser provado (`ready_changed`, `recheck` em `ask_work`, `no_change` leva à prova, critérios 3 e 21); um achado errado do revisor prendia a entrega (`repeated` leva à pessoa, critério 34); import ou símbolo ausente ainda podia contar como defeito, quando o programa gravava o erro (critérios 8 e 15). Os altos, todos aceitos: os testes do projeto só mostravam erro de configuração depois de um modelo pago (critério 23); a pergunta da revisão falava de código que ninguém reviu (sem limite de visitas no revisor, critério 34); ninguém comparava o esperado da prova com o aprovado (critério 2); revisor desligado passaria a pedir modelo (critério 32); prova rodava sem existir (critério 15, `ask_tester`); uma fila em `/out` travava o condutor (critério 14); a caixa do planejador não abria (`External behavior`). Outro agente comparou a spec com o design e o código e achou mais dez pontos altos, quatro deles os mesmos; os outros, também corrigidos: defeito só com casos sem programa, dúvida do revisor que segurava a entrega, textos de tela que faltavam, planejador sem saber que teste do projeto falhou, item sem `junit` e três diferenças do design que não estavam ditas. Um terceiro agente conferiu as correções: nada crítico e quatro altos, corrigidos: o `check` recusaria o próprio exemplo (critério 6), exigir na prova o valor entre crases travava tickets comuns e virou aviso (critério 2), o defeito que é um erro na tela não tinha saída escrita (critério 15), e um achado com hora na resposta nunca chegava à pessoa (critério 34). Um quarto agente conferiu essas últimas: nada crítico nem alto, e doze ajustes de texto, aplicados

## Problem

Hoje quem julga a mudança é um script que a própria pessoa escreve para cada ticket. O ticket já traz os casos, com ação e resultado esperado, mas ninguém os executa: a pessoa traduz cada um em código, decide o que conta como falha e confere sozinha se o defeito existia antes. Se ela não faz isso, sobra o relato de quem escreveu o código. O custo aparece tarde: um defeito que ninguém reproduziu pode ser dado como corrigido. A fonte não traz medida própria; o design cita um estudo em que os mantenedores aceitaram cerca de 24 pontos a menos do que o avaliador automático aprovava.

Quando isto ficar pronto, a pessoa aprova o ticket e não escreve script de prova. Um agente que nunca vê a mudança transforma os casos em programas, o Ovenbird os roda no código antigo e no novo, compara o que cada um viu com o esperado, e o `status` mostra caso a caso o que passou, o que já passava antes e o que ficou sem prova. Um revisor, se ligado, só segura a entrega com um defeito que o Ovenbird consiga repetir.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Entregar com um caso que falhou, ou com um que não rodou sem a pessoa aceitar | o veredito sai de uma função pura em que falha vence tudo; o `check` recusa fluxo com caminho até `delivered` que não passe por `passed` ou por `accept` (doors 1 e 2) | 6, 16, 17, 24, 25 |
| Quem implementa mudar a prova | ela mora fora da cópia e entra nas caixas só para leitura; o resumo de cada arquivo é conferido antes de rodar (door 3) | 10, 12 |
| Quem escreve a prova se guiar pelo código novo | o testador trabalha numa pasta feita do commit de partida, e não recebe plano, diferença nem resultado do código novo | 11 |
| Um programa de prova quebrado passar por defeito reproduzido | arquivo ausente ou vazio, prazo esgotado e valor com cara de código ausente voltam ao testador (door 4); o caso não pode depender de um nome que ainda não existe; a exceção é o texto que o próprio caso ou o critério dele traz entre crases | 8, 15 |
| A prova esperar outra coisa que não o que a pessoa aprovou, sem ela ver | o `status` mostra sempre, lado a lado, o esperado do ticket e o da prova, e avisa quando nenhum valor entre crases do ticket está na prova | 2, 26 |
| Um programa que rodou código do agente dizer que passou | quem compara é o condutor, fora da caixa, com o esperado gravado antes de existir código | 4, 13 |
| Entregar um código diferente do que foi provado | a árvore da prova é comparada com a da mudança antes de `ended` | 28 |
| Um teste do projeto sumir, ou ser pulado, sem a pessoa saber | com `junit`, os testes são comparados pelo nome com os do código antigo; sem ele, o `status` diz que só o código de saída foi comparado | 22, 26 |
| A opinião do revisor segurar uma entrega | só bloqueia o achado que o condutor rodou e viu falhar; o resto é observação, e o mesmo achado pela segunda vez vai à pessoa, que pode entregar | 33, 34 |
| A prova, a evidência ou um achado entrar na mudança ou no repositório da pessoa | ficam na pasta da execução; a cópia nunca os recebe | 2, 10 |
| Código do agente alcançar a máquina por causa da prova | casos, testes do projeto e achados rodam na caixa dos comandos, sem rede; o que não é arquivo comum em `/out` não é lido | 13, 14 |
| Pagar de novo por uma prova ou revisão que já tinha terminado, ou pagar a prova sem antes tentar rodar os testes do projeto | as regras de retomada da Agente valem para os dois papéis; os testes do projeto rodam no código antigo antes do primeiro modelo | 23, 29 |

## External behavior

"API de mentira" quer dizer o Claude Code 2.1.358 de verdade, numa caixa sem rede, com um servidor local no lugar da API: nenhum modelo foi chamado e nada foi gasto.

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| Uma pasta montada só para leitura dentro da cópia, em `/work/.ovenbird`, roda programas que importam o código e as dependências do projeto, e não pode ser mudada, apagada nem trocada de lugar | sandbox | 2026-12-26, bubblewrap 0.9.0 e Node 24.24.0: `import '../src/frete.mjs'` e um pacote de `node_modules` funcionaram; escrever deu `EROFS`; `rm -rf` e `mv` falharam. A pasta vazia precisa existir antes, porque numa cópia só para leitura, como a do planejador, o `bwrap` não consegue criá-la; o git não a guarda |
| O Claude Code, com as opções da Agente, escreve e edita em `/work/.ovenbird` quando a pasta é dele, e não consegue mudar o que está nela quando é só para leitura | sandbox | 2026-12-26, API de mentira: os dois casos, com as ferramentas de arquivo e com a de comando |
| Um símbolo ou arquivo que não existe nem sempre derruba o programa | sandbox | 2026-12-26: `import { naoExiste }` saiu com 1, sem gravar; mas `import * as m` gravou `undefined`, um `try/catch` gravou `TypeError: ... is not a function`, e o redirecionamento do shell deixou o arquivo vazio. Por isso os três contam como prova quebrada (critério 15) |
| `--json-status-fd` do `bwrap` só traz `exit-code` quando o programa chegou a começar | sandbox | 2026-12-26: programa inexistente não trouxe; um programa que imprimiu a mesma mensagem de erro do `bwrap` e saiu com 1, trouxe |
| Na caixa sem rede, um servidor e um cliente em `127.0.0.1` se falam | sandbox | 2026-12-26, com HTTP |
| Abrir com `O_NOFOLLOW` e `O_NONBLOCK` recusa um link e não fica preso numa fila (`mkfifo`) | sandbox | 2026-12-26: `ELOOP` no link; na fila, abriu na hora e deu para ver que não é arquivo comum. Sem `O_NONBLOCK`, o condutor parou |
| Com `node_modules` só para leitura, o Vitest não carrega um arquivo de configuração, a não ser com `--configLoader runner` | sandbox | 2026-12-26, Vitest 5.1.2 na caixa dos comandos: sem a opção, saiu com 1, `mkdir '/work/node_modules/.vite-temp'`, sem relatório; com ela, passou. Por isso os testes do projeto rodam antes de qualquer modelo (critério 23) |
| O relatório JUnit do `node --test` e o do Vitest dizem nome, grupo, falha e teste pulado, e um arquivo que não carrega vira um teste que falhou | sandbox | 2026-12-26, Node 24.24.0 e Vitest 5.1.2. Um `todo` que falha vem com `skipped` e `failure` juntos, por isso pulado vence |
| Escrever do git uma pasta limpa com 20 mil arquivos | sandbox | 2026-12-26, git 2.43.0: de 0,15 a 0,21 s, e o mesmo para apagar. Por isso cada caso ganha a sua |
| Os modelos escrevem provas que servem e revisões que valem o que custam | assumed | só execuções pagas mostram; o dono do projeto adiou os testes no computador dele - `blocks go-live` |

## Shape

Reaproveita a caixa dos comandos, a conversa retomável, a pasta escrita do git e o registro da Agente; não há dependência nova, e o leitor de JUnit é uma função pequena, porque o Node não lê XML. As regras que mudam um resultado (comparar com o esperado, juntar os casos num veredito, comparar testes, decidir o que bloqueia) ficam em `proof` e `junit`, funções puras que os testes alcançam sem abrir processo.

1. `ovenbird run <projeto> <ticket>` -> `intake` (exists) - confere fluxo, projeto e ticket com as regras da prova (doors 1, 2 e 5); com erro, nada é criado
2. `conductor` (exists) - aprovado o ticket, pede a `prover` (new) os testes do projeto no código antigo, antes de chamar o primeiro modelo
3. `agent` (exists) - o testador trabalha numa pasta feita do commit de partida e devolve um programa por caso, que fica guardado na execução (door 3)
4. `prover` (new) - com `"prove": "old"`, confere a prova e roda os casos no código antigo, cada um numa caixa e numa pasta limpas, e guarda a evidência (door 4)
5. `proof` (new) e `junit` (new) - comparam o que foi visto com o esperado e escolhem o veredito
6. `agent` (exists) - planejador e implementador recebem a prova só para leitura
7. `prover` (new) - com `"prove": "new"`, roda casos e testes do projeto no que a mudança entrega
8. `agent` (exists) - o revisor recebe ticket, diferença e resultados, e devolve achados; `prover` (new) roda cada um, e `proof` (new) decide se bloqueia
9. out: `ending` (exists) confere que a mudança é a que foi provada; `report` (exists) mostra casos, testes, revisão e o que ficou sem prova

```mermaid
flowchart TD
  A["intake (exists): 1 confere"] -->|falta algo| X["out: erros, nada criado"]
  A --> B["conductor (exists) e prover (new): 2 ticket aprovado, testes do projeto no código antigo"]
  B --> T["agent (exists): 3 testador, no commit de partida"]
  T --> O["prover (new): 4 roda no código antigo"]
  O --> OV["proof e junit (new): 5 veredito"]
  OV -->|broken_proof, uma vez| T
  OV -->|not_reproduced ou environment| P["out: pergunta à pessoa"]
  OV -->|ready_changed| N
  OV -->|ready| I["agent (exists): 6 planeja e implementa"]
  I --> N["prover (new): 7 roda no código novo"]
  N --> NV["proof e junit (new): 5 veredito"]
  NV -->|failed| I
  NV -->|repeated| P
  NV -->|inconclusive ou environment| P
  NV -->|passed| R["agent (exists) e prover (new): 8 revisa e repete os achados"]
  R -->|defect| I
  R -->|repeated| P
  P -->|deliver| E
  R -->|clean ou skipped| E["ending e report (exists): 9 confere e mostra"]
  P -->|accept| R
```

O que cada papel novo recebe:

| | Testador | Revisor |
| --- | --- | --- |
| Pasta de trabalho | o commit de partida, descartada no fim | o que a mudança entrega, descartada no fim |
| Pode | ler, escrever nela e rodar comandos na caixa | o mesmo |
| Recebe | ticket aprovado, casos, nomes, respostas da pessoa e, se a prova é refeita, a anterior e o que ela viu no código antigo | ticket aprovado, respostas da pessoa, diferença, prova e resultados nos dois códigos |
| Não recebe | plano, diferença, resultado do código novo, relato de outro agente | plano, relato e decisões de quem implementou |
| Do que deixa, fica | só `.ovenbird/` | só `.ovenbird/review/` |

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `script` queria dizer um comando da pessoa; um script com `prove` é do próprio Ovenbird. Quem decide por ele hoje: `checkStep` e `usesCopy` em `flow.ts`, `conductor.ts`, `noteWork` em `state.ts` |
| domain | "tentativa", no critério 42 da Agente, leva o resultado do último script; num fluxo com prova passa a ser só o de `"prove": "new"` (critério 20) |
| domain | `review` do projeto só aceitava `false` quando o fluxo tem revisor; passa a aceitar `true`, e continua obrigatório |
| stored data | nada a migrar: eventos e projetos antigos seguem como eram. Uma versão antiga do Ovenbird não lê um fluxo com `prove` |
| readers | `status`, `--json` e, com a fatia Avaliação, `stats` ganham prova, testes, revisão e casos aceitos sem prova (critérios 26, 27, 35) |
| shared code | `Worker`, `TOOLS`, `SCHEMAS`, `AGENT_VERDICTS` e `VERDICTS` ganham os dois papéis - `claude.ts`, `runtime.ts`, `prompt.ts`, `agent.ts`; `checkRole` deixa de recusá-los - `checkRoles`, em `intake.ts`; `rolesInUse` passa a olhar `review`, para um revisor desligado não pedir modelo nem pedido mínimo - `intake.ts`, `agent.ts` |
| shared code | `runAgent` supõe a cópia de trabalho e trata só o implementador como quem escreve; passa a receber a pasta de cada papel - `conductor.ts` |
| shared code | `commandBox` ganha `/out` e a pasta da prova, e `programBox` só a pasta da prova - `agent.ts`, `conductor.ts`, `preflight.ts`, `tests/real-claude.ts`; `openBox` ganha `--json-status-fd` - `runner.ts`, `commands.ts`, `claude.ts`, `preflight.ts` |
| shared code | `exportDeliverable` passa a escrever também o commit de partida - `conductor.ts`; `endRun` confere a árvore provada - `conductor.ts`, `cli.ts` |
| shared code | `approve`, em `state.ts`, zera também prova e aceite; `computeState` faz `resume` de `changed_after_proof` voltar ao passo `"prove": "new"`, e ganha o evento `baseline` - `cli.ts`, `conductor.ts`, `store.ts`; `answer`, em `cli.ts`, confere e grava o aceite |
| shared code | mudam os testes da Agente que esperam os papéis `tester` e `reviewer` recusados, em `a2-preflight.test.ts`, porque o que conferiam deixou de existir |
| docs | o commit da spec muda o `docs/design.md`: trecho do fluxo com os passos da prova, linhas de Prova que estão em `Contradictions found`, e os dois defaults. README explica o fluxo com prova, e `docs/ticket.md`, para que servem as crases no esperado e no texto de um erro |

Fluxo sem `tester` e sem `prove` continua valendo como hoje, com o script da pessoa.

```mermaid
erDiagram
  RUN ||--o{ PROOF : "guarda"
  PROOF ||--|{ CASE_PROGRAM : "tem"
  CASE ||--o{ CASE_PROGRAM : "vira"
  RUN ||--o{ CASE_RESULT : "produz"
  RUN ||--o{ CHECK_RESULT : "produz"
  RUN ||--o{ FINDING : "confirma"
```

New: `Proof`, `CaseProgram`, `CaseResult`, `CheckResult` e `Finding`, gravados nos eventos; programas e evidência, em arquivos da execução. One-way constraints: um resultado pertence a uma prova e a um dos dois códigos (door 4); um aceite pertence ao resultado que a pessoa viu (door 2).

```mermaid
stateDiagram-v2
  [*] --> escrita : testador responde proof_ready
  escrita --> escrita : broken_proof, o testador refaz uma vez
  escrita --> em_pergunta : not_reproduced, environment ou limite
  escrita --> valida : ready_changed, já há código a julgar
  em_pergunta --> escrita : redo_proof
  em_pergunta --> em_pergunta : recheck
  em_pergunta --> valida : recheck, e agora ready ou ready_changed
  escrita --> valida : ready
  valida --> escrita : redo_proof
  valida --> valida : failed, volta ao planejador
  valida --> provada : passed
  valida --> falta_aceite : inconclusive ou environment
  falta_aceite --> valida : recheck, ou fix
  falta_aceite --> aceita_sem_prova : accept
  provada --> valida : o revisor confirma um defeito
  aceita_sem_prova --> valida : o revisor confirma um defeito
  provada --> [*] : delivered
  valida --> [*] : entregue pela pessoa, com o defeito do revisor à vista
  aceita_sem_prova --> [*] : delivered
```

Mudar o ticket descarta a prova em qualquer estado.

## Surface

None - nenhuma rota de rede. Nenhum comando novo:

- `ovenbird check <projeto.json> <ticket.md>` e `run`: conferem também as regras da prova
- `ovenbird status`: mostra casos, testes do projeto, revisão e onde está a evidência
- `ovenbird answer <execução> accept [texto]`: aceita o que ficou sem prova

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Passo de prova | `"prove_old":{"kind":"script","prove":"old","next":{"ready":"plan","ready_changed":"prove","not_reproduced":"ask_proof","broken_proof":"write_proof","environment":"ask_proof"}}` e `"prove":{"kind":"script","prove":"new","timeout_seconds":600,"max_same_failure":2,"next":{"passed":"review","failed":"plan","repeated":"ask_work","inconclusive":"ask_unproven","environment":"ask_unproven"}}`; `prove` entra no lugar de `command`, e `timeout_seconds` vale para cada caso e cada item de `checks`, com 600 se faltar; `ready_changed` quer dizer que a prova serve e já existe código a julgar | um quarto tipo de passo: o design fechou em três. Um script pronto que a pessoa copia: rodaria dentro da caixa, junto do código que ele julga |
| 2. Aceite sem prova | `"ask_unproven":{"kind":"person","accepts":"unproven","question":"...","next":{"accept":"review","recheck":"prove","fix":"plan","change_ticket":"approve","cancel":"cancelled"}}`; só `accept` tem nome fixo; `answered` ganha `"unproven":["case-3"]` e, se for o caso, `"unproven_checks":["testes"]` | calcular o aceite pelo nome da resposta: um fluxo que o chame de outro jeito entregaria sem registro |
| 3. A prova | o testador responde `{"verdict":"proof_ready","cases":[{"case":"case-1","command":["node",".ovenbird/case-1.mjs"],"expected":"0"},{"case":"case-4","cannot":"precisa de internet"}]}`; em `step_finished`, `data.proof` é `{"number":1,"cases":[...],"files":{"case-1.mjs":"<sha256>"}}`; os arquivos ficam em `proof-1/` na execução e aparecem em `/work/.ovenbird/` | um teste no formato do projeto: cada linguagem diria a falha de um jeito, e um import quebrado sairia igual a um defeito. Dentro da cópia: o implementador poderia mudá-la |
| 4. Resultado | o programa grava em `/out/observed` o que viu, em texto, e passou é ser igual a `expected`, sem contar quebras de linha no fim nem a diferença entre o espaço comum e U+00A0 ou U+202F; `step_finished` traz `data` `{"side":"new","proof":1,"cases":[{"case":"case-1","outcome":"failed","why":"different","expected":"0","observed":"15"}],"checks":[{"check":"testes","outcome":"passed","exit":0,"passed":212,"known":["a.test.ts > soma"],"missing":[]}],"evidence":"evidence/14"}`; os testes do projeto no código antigo ficam num evento próprio, `{"type":"baseline","checks":[...],"evidence":"evidence/3"}`; `outcome` é `passed`, `failed`, `inconclusive` ou `environment`; `why` é `different`, `silent`, `timeout`, `missing_code`, `screen`, `cannot`, `not_started` ou `unchanged` | o código de saída: um programa que quebra sai com 1, igual a um que achou o defeito. O programa responder que passou: o código do agente roda junto dele |
| 5. Testes do projeto | `"checks":[{"name":"testes","command":["node","--test","--test-reporter=junit","--test-reporter-destination=/out/junit.xml"],"junit":true},{"name":"tipos","command":["npm","run","-s","typecheck"]}]`; com `junit`, o comando grava `/out/junit.xml` | adivinhar o comando de teste: um palpite errado pareceria um projeto sem defeito. Ler a saída de cada ferramenta: um formato para cada uma |
| 6. Revisão | o revisor responde `{"verdict":"reviewed","findings":[{"text":"...","at":"src/frete.js:12","criterion":"2","command":["node",".ovenbird/review/a.mjs"],"expected":"15"}],"notes":["..."],"guards":[{"never":"...","code":"src/frete.js:8","test":"tests/frete.test.js: limite"}]}`; o condutor grava `clean` ou `defect`, com `data.review` e cada achado com `confirmed` | o revisor escolher entre aprovar e reprovar: em [mil PRs conferidos à mão](https://arxiv.org/html/2509.01494), o melhor revisor automático acertou cerca de 17% do que apontou |

- Nothing else in this change is hard to reverse

O fluxo do exemplo, com a prova inteira. Os destinos podem mudar em cada projeto; os vereditos, não:

```json
{
  "version": 1,
  "flow": "com-prova",
  "start": "approve",
  "steps": {
    "approve": { "kind": "person", "approves": "ticket", "question": "Aprova o ticket e o roteiro?",
      "next": { "approved": "write_proof", "change_ticket": "approve", "cancel": "cancelled" } },
    "write_proof": { "kind": "agent", "role": "tester", "max_visits": 2,
      "next": { "proof_ready": "prove_old", "product_question": "ask_tester", "exhausted": "ask_proof" } },
    "prove_old": { "kind": "script", "prove": "old",
      "next": { "ready": "plan", "ready_changed": "prove", "not_reproduced": "ask_proof", "broken_proof": "write_proof", "environment": "ask_proof" } },
    "plan": { "kind": "agent", "role": "planner", "max_visits": 3,
      "next": { "planned": "implement", "product_question": "ask_work", "exhausted": "ask_work" } },
    "implement": { "kind": "agent", "role": "implementer", "max_visits": 3,
      "next": { "done": "prove", "contradiction": "ask_work", "blocked": "plan", "no_change": "prove", "exhausted": "ask_work" } },
    "prove": { "kind": "script", "prove": "new", "max_same_failure": 2,
      "next": { "passed": "review", "failed": "plan", "repeated": "ask_work", "inconclusive": "ask_unproven", "environment": "ask_unproven" } },
    "review": { "kind": "agent", "role": "reviewer", "max_same_failure": 2,
      "next": { "clean": "delivered", "skipped": "delivered", "defect": "plan", "repeated": "ask_review" } },
    "ask_tester": { "kind": "person", "question": "Quem escreve a prova tem uma dúvida. Como seguir?",
      "next": { "continue": "write_proof", "change_ticket": "approve", "cancel": "cancelled" } },
    "ask_proof": { "kind": "person", "question": "A prova ainda não serve para julgar o código novo. Como seguir?",
      "next": { "redo_proof": "write_proof", "recheck": "prove_old", "change_ticket": "approve", "cancel": "cancelled" } },
    "ask_work": { "kind": "person", "question": "Como seguir?",
      "next": { "continue": "plan", "recheck": "prove", "redo_proof": "write_proof", "change_ticket": "approve", "cancel": "cancelled" } },
    "ask_unproven": { "kind": "person", "accepts": "unproven", "question": "Isto ficou sem prova. Aceita assim?",
      "next": { "accept": "review", "recheck": "prove", "fix": "plan", "change_ticket": "approve", "cancel": "cancelled" } },
    "ask_review": { "kind": "person", "question": "O mesmo defeito apontado pela revisão apareceu de novo. Como seguir?",
      "next": { "deliver": "delivered", "fix": "plan", "change_ticket": "approve", "cancel": "cancelled" } }
  }
}
```

**O que cada papel e cada lado pode responder.** Falta de destino, ou um veredito que não está na tabela, é erro no `check`. Os de limite, `repeated` e `exhausted`, seguem as regras da Fluxo.

| Passo | Vereditos que `next` precisa ter | Quem escolhe |
| --- | --- | --- |
| `tester` | `proof_ready`, `product_question` | o agente |
| `"prove": "old"` | `ready`, `ready_changed`, `not_reproduced`, `broken_proof`, `environment` | o condutor |
| `"prove": "new"` | `passed`, `failed`, `inconclusive`, `environment` | o condutor |
| `reviewer`, com `review: true` | `clean`, `defect`; `skipped` é aceito | o condutor, a partir dos achados |
| `reviewer`, com `review: false` | `skipped`; `clean` e `defect` são aceitos | o condutor |

## Criteria

No nome dos testes, o critério 4 desta spec é `P4`. "Agente" nos testes é o programa de mentira da Agente. "Código antigo" é o commit de partida da execução; "código novo", o que `changes.patch` levaria. Um caso "que precisa falhar" é um com `old_code: fails`.

### S1: Um ticket é provado do começo ao fim sem script da pessoa (P1)

A pessoa aprova, sai, e volta para uma entrega que diz o que cada caso mostrou antes e depois.

**Acceptance Criteria**

1. WHEN o ticket é aprovado num fluxo com `tester` THEN the system SHALL chamar o testador antes do planejador e do implementador, com o modelo do papel dele no `RuntimePlan`
2. WHEN o testador responde `proof_ready` THEN the system SHALL guardar os arquivos que ele deixou em `.ovenbird/` como `proof-<n>/`, gravar em `data.proof` o comando e o esperado de cada caso e o resumo de cada arquivo, e descartar o resto da pasta em que ele trabalhou
   - mudou `src/` para experimentar → não aparece na cópia do implementador nem em `changes.patch`
   - o `expected` do ticket tem valores entre crases, e nenhum é uma linha do `expected` da prova → não bloqueia, e o `status` avisa ``atenção: <caso>: o ticket diz "<esperado do ticket>", e a prova espera `<esperado da prova>`; confira se é o mesmo``; sem crases → o mesmo aviso
   - falta um caso, há um repetido, um que o ticket não tem ou um de tela, `expected` vazio, `cannot` sem motivo, caractere nulo no comando, link, mais de 10 MiB ou de 1.000 arquivos, caminho longo demais, ou `command` cujo primeiro item é um caminho do projeto fora de `.ovenbird/` e das pastas `readonly` e `tools` → prova quebrada, com o motivo em `data.proof.problems`, sem rodar nada; o mesmo se o primeiro item é um arquivo de `.ovenbird/` que não existe ou não tem permissão de execução
   - programa novo do projeto, como `./bin/exportar` → chamado por um programa de `.ovenbird/`, para a falta dele ser resposta do caso, e não da máquina
3. WHEN `"prove": "old"` roda THEN the system SHALL executar cada caso com programa no código antigo, sem parar no primeiro que falha, e seguir com `ready` só se ao menos um caso que precisa falhar tem programa e todos os que têm falharam por `different`, ou se o ticket não tem nenhum
   - caso sem `old_code` que já passa, ou que não responde porque a função ainda não existe → fica registrado, e não impede `ready`
   - já existe código no lugar do implementador, como depois de `redo_proof` → `ready_changed` no lugar de `ready`, e no exemplo o código é julgado sem chamar planejador nem implementador
4. WHEN `"prove": "new"` roda THEN the system SHALL executar todos os casos no código novo, comparar fora da caixa o que está em `/out/observed` com `expected`, e responder `passed` só se nenhum falhou, nenhum ficou sem prova e nenhum teste do projeto piorou
   - `expected` `0` e observado `0` com quebra de linha no fim → passou; `0.0` ou ` 0` → falhou por `different`; arquivo vazio → é o mesmo que ausente
   - espaço que não quebra linha (U+00A0 e U+202F), como o que o Node põe em `R$ 10,00`, conta como espaço
   - o código novo é igual ao antigo → `failed`, por `unchanged`, sem rodar nada
5. WHEN um caso roda THEN the system SHALL dar a ele uma pasta do projeto escrita do git só para ele, `/out` vazia, a prova só para leitura em `/work/.ovenbird`, e as pastas `readonly` e `tools` do projeto
   - `case-1` apaga um arquivo do projeto → `case-2` o encontra; arquivo que o git ignora → não existe para nenhum
   - nível `api` e nível `command` → o mesmo caminho; servidor em `127.0.0.1` dentro do caso → funciona

### S2: O que falta aparece antes de gastar (P1)

Um erro por linha, sem criar a execução.

**Acceptance Criteria**

6. IF um fluxo com `tester`, `prove` ou `accepts` quebra uma das regras abaixo THEN `ovenbird check` SHALL recusá-lo com uma linha por erro e o nome do passo
   - tem exatamente um passo `tester`, um `"prove": "old"` e um `"prove": "new"`, sem `command` nem `isolated` nos dois últimos
   - `proof_ready` leva a `"prove": "old"`, e nem `implementer` nem `"prove": "new"` é alcançado sem passar por `ready` ou `ready_changed`
   - `delivered` não é alcançado sem passar por `passed` de `"prove": "new"` ou por `accept` do passo com `accepts`: `ask_work` com `continue` → `delivered`, ou outro `implementer` entre `passed` e `delivered`, é recusado
   - `reviewer` não é alcançado sem passar por `passed` ou por `accept`; e de `defect`, `repeated` ou `exhausted` dele, direto ou por outros passos, não se chega a `delivered` sem outra revisão ou a resposta de uma pessoa, porque a prova que já tinha passado passaria de novo com o defeito no código
   - só `inconclusive` e `environment` de `"prove": "new"` levam ao passo com `accepts`: `failed` → `ask_unproven` é recusado, porque um caso que falhou poderia ser aceito
7. IF o projeto ou o fluxo quebra uma das regras abaixo THEN `ovenbird run` SHALL sair com 1 e dizer o passo ou o campo
   - cada passo tem os destinos da tabela de papéis e lados, e fluxo com `reviewer` ligado tem prova
   - fluxo com prova pede `checks` no projeto: cada item com `name`, sem repetir, e `command`, cujo programa existe na caixa; `[]` é aceito; `checks` num fluxo sem prova é recusado, porque seria ignorado
   - fluxo com `reviewer` e prova pede `review`, `true` ou `false`
   - o commit de partida não tem nada em `.ovenbird`
8. IF o fluxo tem prova e, no ticket, um caso que precisa falhar cita em `uses` um nome definido em `## Names` que não é achado no commit de partida, ou todos os que precisam falhar são de tela, THEN `ovenbird run`, `ovenbird check` e a resposta que muda o ticket SHALL recusá-lo com o caso e o motivo
   - `<caso>: precisa falhar no código antigo, mas depende de <nome>, que ainda não existe nele; use algo que já existe, ou tire old_code: fails se este caso não mostra o defeito`
   - `nenhum caso mostra o defeito no código antigo: <casos> são de tela, e ainda não há quem os execute`
9. WHILE a execução espera a aprovação, IF o ticket tem caso de tela THEN `ovenbird status` SHALL avisar `aviso: <caso> é de tela, e ainda não há quem o execute: no fim, a execução vai perguntar se você o aceita sem prova`

### S3: Quem faz não prova (P1)

Cada papel só alcança o que a tabela lista.

**Acceptance Criteria**

10. WHILE o planejador ou o implementador trabalha the system SHALL mostrar a prova em `/work/.ovenbird` só para leitura, nas ferramentas de arquivo e nos comandos, e dizer a ele o comando e o esperado de cada caso, marcados como dado
    - o implementador tenta escrever, apagar ou trocar a pasta de lugar → falha na hora, e `proof-<n>/` continua igual; `/out` existe nos comandos dele, para ele rodar um caso
    - prova, evidência e achados nunca aparecem em `changes.patch` nem no repositório da pessoa, mesmo que ele crie algo com o nome `.ovenbird`
11. The system SHALL dar ao testador só o commit de partida, o ticket, as respostas da pessoa e a prova anterior com o que ela viu no código antigo, também quando a prova é refeita depois de existir código
    - `redo_proof` depois de duas falhas no código novo → o texto entregue ao testador não tem o plano, a diferença, o que o código novo respondeu nem o relato de outro agente
    - a prova tinha servido no código antigo, e a pessoa dá, sem texto, uma resposta que leva ao passo `tester`, a não ser que a pergunta seja do próprio testador → `answer` sai com 1 e pede o que está errado nela
12. IF um arquivo de `proof-<n>/` sumiu ou não confere com o resumo gravado THEN the system SHALL marcar a execução como `failed` com `proof_altered` antes de rodar qualquer caso ou de chamar outro agente, e `resume` SHALL continuar depois que ele for restaurado; um arquivo a mais na pasta conta como mudança
13. WHEN um caso, um teste do projeto ou um achado roda THEN the system SHALL usar a caixa dos comandos da Agente, sem rede, sem login e sem processo de fora, e nunca tirar o resultado do que o programa imprimiu
    - programa que imprime `{"verdict":"passed"}` e grava `15` → falhou; a saída vai para a evidência, até 10 MiB
14. IF o que está em `/out/observed` ou `/out/junit.xml` não é um arquivo comum, ou se o primeiro passa de 64 KiB ou o segundo de 50 MiB, THEN the system SHALL tratá-lo como ausente e dizer isso no resultado, sem segui-lo e sem ficar esperando
    - link para `/etc/hostname` → `silent`, e o conteúdo não aparece em lugar nenhum; fila criada com `mkfifo` → `silent`, e `cancel` continua atendido em até 5 segundos; `/out` sem permissão de leitura → o condutor a devolve e lê o que há

### S4: Cada resultado segue o caminho certo (P1)

Falha volta a quem planeja, prova ruim volta a quem prova, e dúvida vai à pessoa.

**Acceptance Criteria**

15. IF, no código antigo, um caso que precisa falhar não respondeu, passou do prazo ou respondeu algo com cara de código ausente, ou a prova tem um defeito do critério 2, THEN `"prove": "old"` SHALL responder `broken_proof`, com o caso, o motivo e o fim do que ele imprimiu, e o testador SHALL receber isso ao refazer
    - cara de código ausente, por `missing_code`: a resposta inteira é `undefined`, ou contém `is not a function`, `is not defined`, `is not a constructor`, `does not provide an export`, `Cannot find module`, `ERR_MODULE_NOT_FOUND`, `ModuleNotFoundError`, `No module named`, `ImportError`, `NameError`, `AttributeError`, `unexpected keyword argument`, `MissingMethodException`, `Missing script`, `command not found`, `No such file or directory`, `ENOENT`, um dos erros `CS0103`, `CS0117`, `CS0234`, `CS0246`, `CS1061`, `CS1501` e `CS7036`, ou uma linha que termina em `: <número>: <nome>: not found`, qualquer que seja o começo, e aí o termo é `<nome>: not found`
    - o próprio caso, ou o critério que ele prova, tem um trecho entre crases que contém o termo da lista, e assim para cada termo que aparece na resposta → é o próprio defeito, como um `AttributeError` que o usuário vê: vale `different`
    - o motivo na tela: ``a resposta `<observado>` parece código ausente; se ela é o próprio defeito, escreva `<termo>` entre crases neste caso ou no critério dele, e responda <resposta que muda o ticket>``
    - no exemplo, a segunda prova também quebrada → a pessoa é chamada
    - `"prove": "old"` sem nenhuma prova guardada → `broken_proof`
16. IF um caso que precisa falhar passa no código antigo, ou nenhum deles tem programa, THEN `"prove": "old"` SHALL responder `not_reproduced`, e o planejador e o implementador SHALL não ser chamados até a pessoa responder
    - `redo_proof` → prova nova, com outro número, e a antiga continua na pasta
    - numa funcionalidade, todos os casos já passam no código antigo → segue, e o `status` diz até o fim `atenção: todos os casos já passavam antes da mudança; a prova não mostra que ela fez diferença`
17. WHEN um passo `prove` junta os resultados THEN the system SHALL responder o primeiro destes que houver: no código antigo, `environment`, `not_reproduced`, `broken_proof`, e então `ready` ou `ready_changed`; no novo, `failed`, `environment`, `inconclusive`, `passed`
    - no código novo, um caso falhou e outro é de tela → `failed`; caso de tela, ou com `cannot` → sempre `inconclusive`, sem rodar nada
18. IF um programa começou no código novo e terminou sem responder, ou passou do prazo mesmo tendo respondido, THEN the system SHALL contar o caso como `failed`, por `silent` ou `timeout`, e entregar ao planejador o fim do que ele imprimiu, até 2 mil caracteres
    - o implementador esqueceu de exportar a função que `## Names` define → `failed`, e a pessoa não é chamada; se a errada é a prova, a mesma falha na segunda vez chama a pessoa, que tem `redo_proof`
19. IF a caixa não abriu, o programa do caso não existe nela, ou faltou disco THEN the system SHALL repetir só aquele item uma vez e, se persistir, responder `environment` com o motivo, sem contar visita do implementador
    - um programa que imprime a mensagem de erro do `bwrap` e sai com 1 → `silent`, e não `environment`
20. WHEN `"prove": "new"` responde algo que não é `passed` THEN the system SHALL gravar em `summary` uma linha por item que não passou, entregar ao planejador essas linhas e o fim do que imprimiu cada item que falhou, caso ou item de `checks`, até 2 mil caracteres por item, e, se for `failed`, em `failure` um valor igual só quando são os mesmos a prova, os itens que falharam e o que cada um respondeu
    - `<caso>: esperado <esperado>, veio <observado>`; `<caso>: esperado <esperado>, não respondeu`; `<item>: passou de <s> segundos`; `<caso>: não deu para testar: <caso de tela|motivo do testador>`; `<item de checks>: pioraram <k>: <até 20 nomes>`; `<item de checks>: sumiram ou foram pulados <k>: <até 20 nomes>`; `<item de checks>: saiu com <código>, e antes saía com 0`; `<item de checks>: não gravou um relatório que dê para ler`; `<item>: a máquina não conseguiu rodar: <motivo>`; `nada mudou em relação ao código antigo`
    - `15` nas duas vezes → a mesma falha, e chama na segunda; `15` e depois `14` → falhas diferentes; prova refeita → a contagem recomeça
    - um caso que não respondeu é comparado por `silent` ou `timeout`, e não pelo texto do erro, que pode ter hora e caminho
    - no `status`, cada tentativa traz o resultado de `"prove": "new"`, e nunca o de `"prove": "old"`
21. IF o mesmo código falha numa prova e passa na seguinte, com a mesma prova, THEN the system SHALL dizer no `status` até o fim `atenção: este mesmo código falhou na prova anterior: <itens>`
    - no exemplo, o implementador não acha o que mudar e responde `no_change` → a prova roda de novo; a mesma falha → a pessoa é chamada

### S5: Os testes que o projeto já tinha não pioram (P1)

O que já falhava antes não atrapalha, e o que sumiu não passa em silêncio.

**Acceptance Criteria**

22. WHEN `"prove": "new"` roda um item de `checks` com `junit` THEN the system SHALL compará-lo, teste a teste, com o do código antigo, contar como `failed` se há um teste falhando que não falhava antes, e como `inconclusive` se um que passava sumiu ou foi pulado, com os nomes
    - já falhava antes → não conta, e aparece como aviso; teste novo do implementador falhando → `failed`; passou a pular → `inconclusive`, e nunca `passed`
    - nome repetido no mesmo grupo e arquivo, como num laço → cada teste conta: falhar mais do que antes é piora, e passar menos do que antes sem falhar mais é sumiço; não falham mais do que antes, mas a posição no relatório não mostra que são os mesmos, ou o total mudou e ainda há falha ou há mais pulados → `inconclusive`, porque um pode ter sido consertado e outro quebrado; teste com `skipped` e `failure` juntos → pulado
    - falha que o relatório conta e não nomeia, como a de um teste do Node que tem outros dentro, ou a de um grupo inteiro → conta como as outras; se já havia uma sem nome antes, `inconclusive`, porque não dá para saber se é a mesma
    - teste que já falhava e sumiu ou foi pulado → não segura a entrega, e o `status` diz
    - saiu com erro sem nenhum teste falhando, e antes saía com 0 → `failed`; o mesmo, quando antes o erro tinha um teste que o explicava → `inconclusive`, porque pode já ser assim; relatório ausente, cortado, com mais de 100 grupos um dentro do outro ou com nomes que somam mais de 100 milhões de letras, ou item que passou do prazo, com ou sem `junit` → `failed`
    - item sem `junit` → comparado pelo código de saída: 0 passa; diferente de 0 é `failed` se antes saía com 0, e só um aviso se já falhava antes
23. WHEN o primeiro agente de uma versão do ticket vai começar THEN the system SHALL antes rodar os `checks` no código antigo e gravá-los em `baseline`, e IF um deles não começa, passa do prazo ou promete `junit` e não grava um relatório que dê para ler THEN the system SHALL marcar `failed` com `checks_broken`, o item e o fim da saída, sem chamar nenhum modelo
    - a pessoa conserta algo fora do projeto, como uma dependência, e usa `resume` → rodam de novo; o erro é no próprio `checks` → a mensagem manda cancelar, corrigir o projeto e rodar outra vez
    - item sem `junit` que já sai com erro → a execução para uma vez, pelo critério 23 do [Caminho curto](../caminho-curto/plan.md); depois do `resume`, segue, e o `status` diz desde então `atenção: <item> já sai com <código> no código antigo, e não vai mostrar se algo piorou: <última linha do que imprimiu|não imprimiu nada>`
    - item com `junit` que sai com erro sem nenhum teste passar → o mesmo, com `atenção: <item> já sai com <código> no código antigo, sem nenhum teste passar, e só vai mostrar falha a mais: <última linha do que imprimiu|não imprimiu nada>`
    - item com `junit` que sai com 0 sem rodar nenhum teste → a execução segue, e o `status` diz `atenção: <item> não rodou nenhum teste no código antigo, e não vai mostrar se algo piorou`
    - prova refeita → não rodam de novo; a evidência deles foi apagada → rodam; o prazo é o do passo `"prove": "new"`, e `cancel` durante eles encerra como no critério 30

### S6: A pessoa sabe o que ficou sem prova, e só ela aceita (P1)

O aceite vale para o que ela viu, e nada mais.

**Acceptance Criteria**

24. WHEN a pessoa responde `accept` no passo com `accepts` THEN the system SHALL gravar em `answered` os casos e testes sem prova do último resultado, seguir o destino, e mostrá-los no `status` até o fim como `aceito por você sem prova`
    - há dois sem prova e ela só aceita um → não há meio aceite: `fix`, `recheck` ou `change_ticket`
25. IF o código muda depois de um `accept` THEN the system SHALL descartar o aceite, e uma nova prova com o mesmo caso sem prova SHALL perguntar de novo
    - o revisor confirma um defeito depois do aceite → conserto, prova e outra pergunta
26. WHEN a execução já rodou uma prova THEN `ovenbird status` SHALL mostrar um dos dois textos abaixo, com o resultado mais recente de cada código para a prova atual, e trazer o mesmo em `proof` no `--json`, com o caminho da evidência; antes disso, só as linhas `atenção` do critério 23, se houver
27. WHEN a pessoa executa `ovenbird stats` THEN the system SHALL mostrar, por projeto, a linha `aceitos sem prova: <n> em <m> das <t> entregas`, omitida quando `<n>` é 0, somando casos e itens de `checks`, e trazer os dois separados em `unproven` no `--json`
28. IF a mudança não é a que foi provada THEN the system SHALL recusar `accept` com 1 e indicar a resposta que prova de novo, e, no fim do fluxo, marcar `failed` com `changed_after_proof` em vez de `delivered`, com `resume` voltando ao passo `"prove": "new"`; se a cópia não pode ser lida para comparar, `copy_broken`, e nunca `delivered`
    - a pessoa conserta à mão um arquivo da cópia enquanto a execução espera, e responde `recheck` → vale: o que ela fez é provado e entregue
    - o que ela mudou é protegido → é desfeito, como sempre, e ela fica sabendo: a resposta que continuaria a execução sai com 1 e diz os arquivos; com a execução parada por erro, a prova depois do `resume` mostra `atenção: isto mudou na cópia fora da vez do agente, não pode mudar nesta execução, e foi desfeito: <arquivos>`

Texto do `status`, com as partes variáveis entre `<>` e as linhas vazias omitidas. Enquanto só o código antigo rodou:

```
prova <n>, no código antigo:
- <caso>: falhou, como devia: esperado `<esperado>`, veio `<observado>`
- <caso>: já passa, e precisava falhar: veio `<observado>`
- <caso>: prova quebrada: <motivo>
- <caso>: <já passa|ainda não passa>
- <caso>: não dá para testar: <caso de tela|motivo do testador>
- <caso>: a máquina não conseguiu rodar: <motivo>
- <caso>: o ticket diz "<esperado do ticket>"
atenção: <cada aviso dos critérios 2, 16 e 23>
evidência: <pasta>
```

Depois que o código novo rodou:

```
prova <n>, escrita <antes|depois> do código:
- <caso>: passou: esperado `<esperado>`; antes da mudança <veio `<observado>`|já passava|não respondia>
- <caso>: falhou: esperado `<esperado>`, veio `<observado>`
- <caso>: falhou: <terminou sem responder|passou de <s> segundos>: <última linha do que imprimiu>
- <caso>: não deu para testar: <caso de tela|motivo do testador>[; aceito por você sem prova]
- <caso>: a máquina não conseguiu rodar: <motivo>[; aceito por você sem prova]
- <caso>: o ticket diz "<esperado do ticket>"
- nada mudou em relação ao código antigo, então nenhum caso rodou
testes do projeto: <nenhum configurado, quando a lista é vazia>
- <item>: nenhum piorou[; <k> já falhavam antes: <até 5 nomes>]
- <item>: pioraram <k>: <até 5 nomes>
- <item>: sumiram ou foram pulados <k>: <até 5 nomes>[; aceito por você sem prova]
- <item>: falham como antes, mas podem não ser os mesmos: <até 5 nomes>[; aceito por você sem prova]
- <item>: <k> que já falhavam sumiram ou foram pulados: <até 5 nomes>
- <item>: saiu com <código> sem nenhum teste falhando, e não dá para saber se piorou[; aceito por você sem prova]
- <item>: não gravou um relatório que dê para ler
- <item>: passou de <s> segundos
- <item>: a máquina não conseguiu rodar: <motivo>[; aceito por você sem prova]
- <item>: <passou|falhou: saiu com <código>, e antes saía com 0|já falhava antes, e não dá para saber se piorou>; só o código de saída foi comparado, então teste apagado ou pulado não aparece
atenção: <cada aviso dos critérios 2, 16, 21, 23 e 28>
evidência: <pasta>
```

A linha `o ticket diz` vem logo abaixo da linha de cada caso. O `<motivo>` de uma prova quebrada é um destes: `não respondeu: <última linha do que imprimiu>`, `passou de <s> segundos`, o texto de `missing_code` do critério 15, ou o defeito do critério 2, como `falta o caso` e `o programa chama <arquivo> direto`.

### S7: Cair, cancelar e mudar o ticket (P1)

As regras das fatias anteriores valem para os passos novos.

**Acceptance Criteria**

29. IF o condutor morreu durante o testador ou o revisor THEN `ovenbird resume` SHALL usar a resposta que já estava no disco ou continuar a mesma conversa, com a pasta de trabalho dele como estava, sem contar nova visita
    - morreu depois da resposta do revisor e no meio dos achados → os achados rodam de novo, e o modelo não é chamado
30. WHEN um passo `prove` é interrompido e retomado THEN the system SHALL rodá-lo inteiro de novo numa evidência nova, e WHEN `ovenbird cancel` chega durante ele THEN the system SHALL encerrar em até 5 segundos, sem processo vivo e com a mudança salva
31. WHEN a pessoa aprova uma versão nova do ticket THEN the system SHALL descartar prova, resultados e aceites da anterior, e chamar o testador de novo
    - `proof-<n>/` antiga continua na pasta, e o número da nova é o seguinte; o testador não recebe nada da versão antiga

### S8: O revisor só segura com o que o Ovenbird repete (P2)

Um olhar novo procura o que os casos não viram, e opinião não bloqueia.

**Acceptance Criteria**

32. WHEN o fluxo chega ao `reviewer` com `"review": true` THEN the system SHALL chamá-lo numa conversa nova, com o que a tabela dos papéis lista, e sem o plano, o relato nem as decisões de quem implementou
    - `"review": false` → `skipped`, sem chamar o programa, sem pedir o modelo dele no `RuntimePlan` e sem pedido mínimo
33. WHEN o revisor responde `reviewed` THEN the system SHALL rodar o programa de cada achado no código novo e no antigo, e responder `defect` só se ao menos um for confirmado
    - confirmado: não respondeu o esperado no código novo, e cita um critério do ticket ou respondeu o esperado no código antigo
    - a máquina não conseguiu rodar o achado, mesmo repetindo → observação, com o motivo; se ele já estava confirmado, continua valendo como não consertado
    - programa que não responde em nenhum dos dois, que dá o esperado no novo, ou sem critério e que também falha no antigo → observação, com o motivo, e não bloqueia
    - o mesmo defeito em outro lugar, que já existia e o ticket não cobre → observação; nenhum achado → `clean`
    - achado sem texto ou sem o esperado, critério que não existe no ticket, ou programa fora de `.ovenbird/review/` → observação, com o motivo; o que não pôde ser guardado, como um link, também vira observação
34. WHEN o planejador recebe um `defect` THEN the system SHALL entregar a ele cada achado confirmado, com o esperado, o observado e o texto do programa que o mostra e do que ele importa, e WHEN o fluxo volta ao revisor THEN the system SHALL rodar primeiro os achados já confirmados, e responder `defect` sem chamar o modelo se um deles ainda falha
    - `failure` é igual quando são os mesmos achados, qualquer que seja a resposta de cada um, que pode trazer hora ou caminho; no exemplo, na segunda vez a pessoa é chamada, vê o achado e pode entregar assim mesmo
    - achado consertado → o revisor é chamado de novo, porque o código que ele viu mudou
35. WHEN há revisão THEN `ovenbird status` SHALL mostrar o texto abaixo, e o mesmo em `reviewer` no `--json`, em que `<achado>` é `r<revisão>-<ordem>`, ligando cada linha de `## Must never` que o revisor leu no ticket ao código que a protege e ao teste que cai sem ele

Texto no `status`, com as linhas vazias omitidas:

```
revisão: <nenhum defeito confirmado|<k> defeitos confirmados|desligada no projeto>[, num código que mudou depois]
- <achado>: <texto> (<arquivo>:<linha>): esperado `<esperado>`, <veio `<observado>`|não respondeu|a máquina não conseguiu rodar de novo: <motivo>>[; entregue assim por você]
- observação: <texto>[; não bloqueia: <motivo>, se era um achado]
o que nunca pode acontecer, segundo o revisor, sem conferência do Ovenbird:
- <linha do ticket>: protege: <código|nada>; teste que cai sem isso: <teste|nenhum>
```

### S9: Instruções, exemplo e sabotagem (P1)

O que fecha a fatia: o texto dos papéis, um exemplo que roda e testes que provam as proteções.

**Acceptance Criteria**

36. The system SHALL trazer `roles/tester.md` e `roles/reviewer.md`, copiados para cada execução como os outros, sem pedir economia de tokens, de tempo ou de tamanho
    - o testador é instruído a gravar o valor visto, e não um sim ou não nem um código de saída; a não capturar erro de import ou de símbolo; a rodar cada programa no código antigo antes de responder; e a observar demora com prazo próprio
    - o testador sabe que, na prova, `.ovenbird` é só para leitura, a pasta do projeto vem limpa do git e `/out` começa vazia: o que precisa compilar grava em `/tmp`, e o próprio programa faz a compilação de que depende; um programa do próprio projeto é chamado de dentro de um arquivo de `.ovenbird/`, e nunca como primeiro item do comando; se o ticket é sobre o tipo de espaço, a prova grava o código do caractere, porque a comparação trata todos como espaço comum
    - o revisor é instruído a gravar em `/out/observed` a queda ou o erro que o código deu, porque um programa que não responde em nenhum dos dois códigos vira só observação
    - o revisor é instruído a procurar o mesmo defeito em lugares parecidos, valor copiado da prova para o código, prova que espera algo diferente do que o ticket pede, teste do projeto afrouxado, e resposta do código antigo que seja erro do programa, e não o defeito
37. WHEN o exemplo `examples/prova` roda com o Claude de mentira THEN the system SHALL ir de `run` a `delivered` passando por uma prova quebrada, um conserto errado e um certo, e terminar com `changes.patch` que faz o caso passar
    - o mesmo exemplo roda com o Claude de verdade só quando a pessoa chama o roteiro; `npm test` nunca gasta
38. WHEN `npm run sabotage` roda THEN the system SHALL trazer ao menos uma sabotagem para cada linha de `Must never` desta spec, e `docs/criterios-prova.md` SHALL ligar cada linha ao código que a protege e ao teste que cai sem ele

## Contradictions found

O que não batia entre o design, as specs anteriores e o código, e como esta spec resolve.

| Where | What does not match | What this spec does |
| --- | --- | --- |
| design, Prova, e repasse do dono do projeto: caso que não pôde rodar, erro de import ou símbolo ausente é `inconclusive`; a fatia Tela: se só o código novo não abre, é `failed` | com um nome só, uma função que o implementador esqueceu de exportar chamaria a pessoa, em vez de voltar a quem conserta | vale a regra de Tela: programa que começou e não respondeu no código novo é `failed`; no antigo, nunca conta como defeito: é prova quebrada (critérios 15 e 18) |
| design, desenho da visão geral | defeito que não aparece vai direto à pessoa, sem separar prova quebrada de defeito inexistente | prova quebrada volta uma vez ao testador (Q2); defeito que não aparece vai direto à pessoa |
| D3 | os casos são escritos antes do código; `redo_proof` depois de duas falhas os refaz com código já escrito | o testador continua sem ver o código novo, e o `status` diz que a prova foi escrita depois (critérios 11 e 26) |
| design, "Ordem" | um ticket com caso de tela "termina em pergunta, nunca em entrega"; a tabela de Prova deixa a pessoa aceitar o que não pôde rodar | nunca entrega sozinho: a pessoa pode aceitar (critério 24) |
| Ticket, Out of scope | caso de tela não é recusado | continua assim, menos no defeito em que só casos de tela o mostrariam: ele pararia sempre no mesmo lugar, depois de gastar (critério 8) |
| design, trecho do fluxo | `no_change` volta ao planejador; com a prova errada, ou um teste que falha às vezes, um código certo nunca voltaria a ser provado | no exemplo, `no_change` leva à prova (critério 21) |
| design, default 2 de Prova | defeito que escapou "vira caso permanente do projeto", e aqui a prova fica fora do projeto | o caso permanente é um teste do projeto, que a Avaliação já pede em `review ... caso` e que `checks` roda dali em diante |
| design, desenho e trecho do fluxo | aceitar sem prova pula o revisor | no exemplo, `accept` leva ao revisor, porque é a mudança com menos prova; quem quiser muda o destino |
| design, contrato de Prova | comando e API seriam dois executores | é um só: o programa do testador age e grava o que viu. Tela entra depois com o mesmo contrato |
| design, `CaseResult.evidence` | "sem evidência, `inconclusive`" | sem resposta no código novo é `failed`, com o fim da saída como evidência |
| Agente, critério 19 | os seis motivos para parar não citam uma prova que contradiz o ticket | a lista não muda: as instruções mandam usar `ticket_conflict` e dizer o caso |
| Avaliação, critério 12 | "conferir que o arquivo prova o defeito é da pessoa até a fatia Prova" | um defeito que escapou vira um ticket com `old_code: fails`, e a prova dele no código antigo é essa conferência; `review ... caso` não muda |
| repasse do dono do projeto, tabela dos "nunca pode" | não diz se é da entrega ou desta fatia | as duas: o revisor a preenche para o ticket (critério 35), e esta fatia tem a sua, com sabotagem (critério 38) |

## Out of scope

| Excluded | Why |
| --- | --- |
| Executar caso de tela | fatia Tela; até lá ele termina em pergunta |
| Commit, branch, PR e texto da entrega | fatia Entrega; aqui a prova fica pronta para ela anexar |
| Pôr os programas da prova no projeto | Q1; a evidência fica na execução |
| Ter certeza de que a prova pede o mesmo que o ticket, ou de que a resposta do código antigo é o defeito e não um erro que a lista do critério 15 não conhece | exigiria entender o texto; o `status` mostra os dois valores, e o revisor é instruído a conferir |
| Conferir que o teste citado na tabela do revisor cai mesmo | exigiria sabotar o projeto da pessoa a cada entrega; por isso a tabela é mostrada como relato |
| Esconder casos do implementador | o design decide que ele pode ler a prova; o revisor procura valor copiado dela |
| Impedir um código feito de má-fé de enganar o programa que o importa | os dois rodam no mesmo processo; a prova pega erro e atalho, e o revisor é a segunda barreira |
| Dizer se uma asserção foi afrouxada num teste que continua com o mesmo nome | não dá para ver no relatório; fica com o revisor, e `protected` impede em arquivos que não podem mudar |
| Repetir sozinho um teste do projeto que falha às vezes | esconderia falha de verdade; quando o mesmo código falha e depois passa, o `status` avisa (critério 21) |
| Relatório que não seja JUnit, como o TRX do .NET | sem ele vale o código de saída; entra quando um projeto precisar |
| Mais de um revisor, ou outro fornecedor | quando os números mostrarem que um só deixa passar |
| Issue 3, os testes fracos da Fluxo | correção própria, fora de fatia |
| Trocar `checks` numa execução em andamento | o projeto é copiado no `run`, como sempre; o erro aparece antes de gastar |
| Várias provas pesadas ao mesmo tempo | fatia Paralelo; aqui os casos rodam um por vez |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Onde a prova fica (Q1) | guardada na execução, fora da mudança; os testes que o implementador escreve entram na mudança | o implementador não alcança a prova, e o projeto não ganha arquivos num formato que não é o dele; o custo é que ela não vira teste permanente sozinha | y |
| Prova que não serve no código antigo (Q2) | quebrada, volta sozinha ao testador uma vez, se ele ainda tem a segunda visita; defeito que não aparece chama a pessoa na hora; import ou símbolo ausente não é `inconclusive`, como diz o repasse: no código antigo é prova quebrada, e no novo é falha e volta ao planejador; caso que precisa falhar e depende de nome inexistente é recusado antes de começar | um import errado não merece a atenção da pessoa; um defeito que não existe, sim. Custa até mais uma chamada do modelo forte. Numa funcionalidade, prova quebrada só aparece no código novo, depois de duas tentativas | y |
| Testes do projeto (Q3) | todo projeto com prova declara `checks`, que pode ser `[]`; item sem relatório JUnit que já sai com erro no código antigo para a execução uma vez, antes do primeiro modelo, e a pessoa corrige ou segue com o aviso (mudou em 2026-12-28, com o Caminho curto: antes, só gerava o aviso); teste que passava e sumiu ou foi pulado chama a pessoa, que aceita ou manda consertar | apagar um teste pode ser parte do ticket ou um atalho, e só ela sabe; só dá para ver com relatório JUnit | y |
| Revisor (Q4) | entra nesta fatia, por último; só bloqueia com defeito que o Ovenbird repete e que fere um critério ou quebra algo que funcionava; no mesmo defeito pela segunda vez, a pessoa decide e pode entregar; cada projeto diz se liga | sem ele, só os casos do ticket são conferidos; o custo é ao menos mais uma chamada do modelo forte por entrega, dentro do limite de US$ 5 | y |
| Alcance do aceite (Q5) | `accept` vale para tudo o que a pergunta lista, e cai se o código mudar; depois dele o revisor, se ligado, ainda é chamado | o aceite é sobre aquela mudança, que é a menos provada; custa responder de novo se houver conserto depois, e uma chamada do modelo forte | y |

**Open questions:** none

Os modelos escrevendo provas de verdade: `blocks go-live`, e não a construção.

## Answers

O dono do projeto aprovou a spec com as seis sugestões em 2026-12-26.

- Q1 a prova fica na execução, fora da mudança: "Construir a Prova" - criteria 2, 10 / Assumptions / Out of scope
- Q2 prova quebrada volta uma vez ao testador, e defeito que não aparece chama a pessoa: "Construir a Prova" - criteria 8, 15, 16, 18 / Assumptions
- Q3 os testes do projeto são declarados em `checks`: "Construir a Prova" - criteria 7, 22, 23 / Assumptions
- Q4 o revisor entra nesta fatia, por último: "Construir a Prova" - criteria 32, 33, 34, 35 / Assumptions
- Q5 o alcance do aceite sem prova: "Construir a Prova" - criteria 24, 25 / Assumptions
- Q6 o que nunca pode acontecer são as linhas de `Must never`: "Construir a Prova" - criteria 2, 4, 6, 8, 10, 11, 12, 13, 14, 15, 16, 17, 22, 23, 24, 25, 26, 28, 29, 33, 34

## Differences from the source

None - o design não traz tela

## Sources

- código lido para a spec: branch `feature/agente`, commit 9c6b850, sobre a `main` 89facb8 - binding - o que já existe e onde a Prova encaixa. A construção começou nela com a `feature/avaliacao` (eb77b14), e foi levada para a `main` cfad6ec, que tem as duas
- `docs/design.md`, fatia Prova, decisões D2, D3, D4, D6 e D9, desenho da visão geral, trecho do fluxo e fatias Tela e Entrega para o limite do escopo - binding - comportamento e contratos
- `.specs/features/fluxo/plan.md`, `.specs/features/ticket/plan.md` e `.specs/features/agente/plan.md` - binding - formatos, comandos e critérios que continuam valendo
- `.specs/features/avaliacao/plan.md` - binding - o que ela deixou para cá: casos aceitos sem prova em `answered` e no `stats`. Esta fatia começa depois que ela estiver na `main`
- repasse do dono do projeto de 2026-12-25 - binding - falha no comportamento, tabela dos "nunca pode", defeito em lugares parecidos, e testador e revisor sem pedido de economia
- [SWR-Bench](https://arxiv.org/html/2509.01494) - binding - quanto um revisor automático erra, e por isso achado só bloqueia com um programa que o condutor repete
