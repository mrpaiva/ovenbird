# Caminho curto para ticket pequeno

**Approved**: 2026-12-28 - user: "Construir com as quatro", em resposta a "Devo construir com as quatro sugestões?"; e 2026-12-28 - user: "Só depois da aprovação", em resposta a onde parar quando os testes do projeto já falham, com os dois ajustes que o primeiro ticket real mostrou (critérios 4, 10 e 23, e o critério 23 e a decisão Q3 da [Prova](../prova/plan.md)); e 2026-12-28 - user: "Aprovar o reduzido, pelo curto", o ticket com o texto da sugestão quando nenhum arquivo conta (critério 4); e 2026-12-28 - user: "Aprovar e rodar", o ticket da [issue 33](https://github.com/mrpaiva/ovenbird/issues/33), com o andamento no terminal e a segunda leitura fácil de ler (critérios 17 e 20); o ticket da [issue 55](https://github.com/mrpaiva/ovenbird/issues/55) trouxe o critério 24
**Settled mid-build:** S2 - o módulo se chama `short-path`, para não se confundir com o `path` do Node; cada motivo de risco traz a palavra que o mostrou. S3 - `setup` só decide, e quem lê, grava e acha a configuração pelo nome é `configured`; o fluxo e os modelos vêm de `examples/entrega`, que ganhou `approved_short`. S4 - quem escreve responde campo a campo, e o arquivo quem monta é o Ovenbird (`draft`), então nada de fora deles chega ao ticket; `issue` lê o GitHub; o que já custou e a conversa com a pessoa ficam em `tickets/25.preparo.json`; o ticket de um arquivo se chama `arquivo-<nome>-<parte do caminho>.md`, para não se passar pelo de uma issue; o modelo de quem escreve e de quem lê é o Opus com esforço médio, a medir no primeiro ticket real
**Review:** sent at f11f51f, a dois leitores, um para cada parte da spec; os dois ajustes de depois do primeiro ticket real, em b2d00e1, a outro leitor
**Fix pass:** done - um risco que aparece depois de sair do curto também refaz a prova que veio dele (critério 11), e o plural de cada palavra de risco conta (5); a revisão curta também lê os arquivos de regra (9); os testes do projeto que não terminam continuam na linha deles (1, 2); um campo que começa por bloco de código não estraga o ticket, o que nenhum ticket resolve é dito antes do gasto, e um `25-2.md` também impede gastar (18); o que já custou e a resposta da pessoa são gravados a cada chamada, e fechar o terminal não perde o ticket que valia (21, 22); um pedido grande demais é recusado, e o de um arquivo tem nome próprio (16); num fluxo sem o curto, `## Scope` é texto livre também na aprovação (7, 19); uma pasta com o nome do projeto não se passa por configuração (15); um lint que muda arquivos fica fora de `checks`, escrito de outro jeito ou chamado por outro script (13); dois `ovenbird ticket` ao mesmo tempo não gastam os dois (18). As correções passaram por três conferências independentes, que estão em `review.md`. Dos dois ajustes: uma execução de antes deles, com a base gravada e nenhum agente chamado, também para uma vez (23); `.Specs` vale como `.specs` (10); e o README e esta spec dizem o que faltava. Um ticket só de documentação era sugerido com `0 arquivos previstos`, e a execução `reebv1` trocou esse texto depois do merge (4). Da issue 33, feita pela execução `pctt0b`: numa interrupção, a linha da etapa é encerrada antes de qualquer aviso, menos em `lendo a issue`, em que o comando morre na hora e a linha fica sem quebra; o ajuste disso foi tentado e retirado, como conta `review.md` (17)
**Break the plan:** round 1 - critical: 2, high: 6, todos aceitos - críticos: dinheiro e permissão chegavam ao fim pelo curto, porque a marca `Leia com atenção` não os conhece (agora há uma lista própria, que também lê o texto do ticket, e um risco achado tarde refaz a prova: critérios 5, 6 e 11); e `ticket` podia gravar por cima de um rascunho ou ticket editado (18). Altos: a resposta a uma dúvida chegava sem a pergunta (21); a aprovação não mostrava o texto livre, que agora sai de um modelo que leu a issue (19); a revisão leve não procurava o que quebrou (9); o `setup` não avisava do prazo nem da caixa (14); o pedido mínimo e o `status` liam só o modelo do completo (8); uma queda contava como trabalho (2)

## Problem

Um ticket pequeno passa pelas mesmas etapas de um grande. Na issue 18 mudou uma conta, num arquivo, e o trabalho levou mais de uma hora: 53 minutos antes do `run`, onde o Ovenbird não ajuda (11 para escolher, 8 para escrever o ticket e a configuração, 33 em três rodadas de revisão do ticket), e uns 16 dentro dele. O dono do projeto resumiu: "53 minutos é muito pra iniciar uma tarefa até mesmo para um humano."

A revisão do ticket não foi à toa: ela achou dois consertos errados que os primeiros casos deixariam passar.

Quando isto ficar pronto, quem tem uma issue roda um comando e recebe um ticket já conferido para aprovar. O Ovenbird diz se ele é pequeno e por quê, a pessoa escolhe o caminho, e o `status` mostra quanto cada etapa levou. A meta, da issue à entrega e sem contar a espera pela pessoa, é de 20 minutos: 10 de preparo e 10 de execução. Ela é um alvo a medir nos primeiros tickets reais, e não algo que esta fatia prove.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Login, permissão, dinheiro, dados ou dependência nova pelo caminho curto | o curto é recusado se o ticket declara o risco, se o texto dele fala disso ou se um arquivo previsto o mostra. Se só a mudança pronta o mostra, a prova é refeita e a revisão é completa | 5, 6, 11 |
| O curto pular a aprovação, o caso que falha no código antigo, os testes do projeto ou as regras do repositório | ele usa os mesmos passos do fluxo. Só mudam o modelo de cada papel e a instrução do revisor | 8, 9 |
| Uma mudança maior do que a prevista sair com a revisão leve | o Ovenbird compara os arquivos mudados com os previstos depois da prova, sem perguntar a um modelo | 10, 12 |
| Um texto da issue, que qualquer um pode ter escrito, mandar no Ovenbird | quem escreve o ticket só lê a cópia do projeto: não edita, não roda comando e não tem rede. A issue vai marcada como dado, o ticket gerado não tem seção livre além de `## Problem`, e a aprovação mostra tudo o que os agentes vão ler | 16, 19 |
| Gastar sem a pessoa pedir, ou além do que ela viu | só `ovenbird ticket` gasta antes da aprovação, com teto próprio, mostrado antes; ele nunca começa uma execução | 17, 19 |
| Apagar um ticket ou uma configuração que a pessoa editou | `setup` e `ticket` recusam antes de gastar se há ticket, rascunho ou configuração, e a gravação falha se o arquivo nasceu nesse meio | 14, 18 |
| Começar a gastar numa versão do ticket em que um item de `checks` falha inteiro no código de partida, sem ter parado uma vez para a pessoa ver | a execução o roda antes do primeiro modelo, e para | 23 |
| O `setup` rodar algo porque o repositório mandou | ele só lê arquivos e escreve a configuração, que a pessoa confere | 14 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `gh api repos/<dono>/<repo>/issues/<n>` devolve título, corpo e número de comentários, e `/comments` devolve os comentários em páginas | sandbox | 2026-12-28, com a issue 25 deste repositório: só leitura |
| Um PR também responde em `/issues/<n>`, com o campo `pull_request` | doc | [referência da API](https://docs.github.com/en/rest/issues/issues#get-an-issue). O critério 16 recusa um PR |
| O Claude Code aceita `--max-budget-usd`, continua uma conversa com `--resume` e respeita as ferramentas de `--tools` | test | é o que a fatia Agente já usa e testa; o teste com o Claude de verdade passou em 2026-12-26 e 2026-12-27 |

## Shape

Reaproveita `runClaude`, as caixas de `sandbox`, a conferência do ticket de `intake` e o fluxo de exemplo, sem dependência nova. O que decide um resultado (se o ticket é pequeno, se a mudança saiu do previsto, o tempo de cada etapa, o que o `setup` deduz) fica em funções puras.

1. `ovenbird setup <repositório>` -> `configured` (new) - lê o repositório, e grava a configuração que `setup` (new) deduz (door 1)
2. `ovenbird ticket <projeto> <issue>` -> `drafting` (new) - lê a issue por `issue` (new), chama quem escreve, monta o arquivo com `draft` (new), confere com `intake` (exists), chama quem lê com desconfiança, e grava o ticket e o tempo gasto; `progress` (new) mostra a etapa atual e o tempo dela, só num terminal
3. `ovenbird run` ou `check` -> `intake` (exists) - lê `## Scope` por `ticket` (exists, door 2); `short-path` (new) sugere o caminho
4. aprovação -> `state` (exists) - `approved` segue no completo, `approved_short`, no curto (door 3)
5. `agent` (exists) - escolhe o modelo e a instrução pelo caminho (door 4)
6. prova no código novo -> `proving` (exists) e `short-path` (new) - compara a mudança com o previsto; se passou, o resto é completo, e se há risco a prova é refeita antes
7. out: `report` (exists) - mostra o caminho e o tempo de cada etapa, calculados dos eventos

```mermaid
flowchart TD
    A["1. configured (new) e setup (new), uma vez por repositório"] --> B["2. drafting (new), issue (new), draft (new), progress (new) e intake (exists): a issue vira ticket conferido"]
    B --> C["3. intake (exists), ticket (exists) e short-path (new): sugerem o caminho"]
    C --> D{"4. state (exists): a pessoa escolhe"}
    D -->|approved_short| E["5. agent (exists): modelos do curto"]
    D -->|approved| F["5. agent (exists): modelos do completo"]
    E --> G{"6. proving (exists) e short-path (new): a mudança saiu do previsto?"}
    G -->|não: revisão leve| H["7. report (exists): entrega e tempo de cada etapa"]
    G -->|sim: revisão completa| H
    F --> H
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `approved` deixa de ser a única resposta que aprova. Quem compara com ela: `state`, `cli`, `flow`, `prompt`; os quatro passam a usar uma função só |
| stored data | nada a migrar: sem os campos novos, uma execução antiga vale como caminho completo |
| readers | `status`, `status --json` e `entrega.md` ganham o caminho, e a aprovação mostra `## Problem` e `## Scope`; o texto do PR não muda |
| shared code | `checkRuntime` e `checkApproval` aceitam os campos novos - callers: `intake`, `report`. `runtime.roles[papel]` vira uma função que conhece o caminho - callers: `runAgent` e `probeModels` em `agent`, `toUsage` em `report`; `git grep` em 2026-12-28 |

Data: none - o estado continua sendo só os eventos.

States: none - o caminho é um valor calculado dos eventos: começa em `curto` e só pode passar a `completo`, nunca voltar.

## Surface

None - nenhuma rota de rede. Comandos:

- `ovenbird setup <repositório>`: grava a configuração, e diz o que falta conferir
- `ovenbird ticket <projeto> <issue> [texto]`: a issue é `25`, `dono/repo#25` ou um arquivo; o texto é a palavra da pessoa, e pode ser `concordo` ou `escreva` para responder a uma recomendação de não mudar nada. Imprime o ticket gravado, o caminho sugerido e o próximo comando
- `ovenbird check`, `run`: aceitam o nome do projeto no lugar do `projeto.json`, e mostram o caminho sugerido
- `ovenbird answer <execução> approved_short`: como `approved`, pelo caminho curto

Saída 0: feito. Saída 1: recusado, com o motivo no stderr; no `ticket`, também sem um ticket válido, ou com uma dúvida, ou com uma recomendação de não mudar nada. Saída 2: argumentos errados.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Lugar da configuração | `~/.config/ovenbird/<nome>/` com `project.json`, `claude.json`, `flow/` e `tickets/`: `25.md` para a issue do `origin`, `dono-repo-25.md` para a de outro repositório | dentro do repositório: iria para o commit e para os colegas |
| 2. Seção do ticket | `## Scope` com `- files: src/cli.ts, src/process.ts` e `- risk: none`, ou uma lista de `login`, `permission`, `money`, `data`, `dependency` | adivinhar pelos nomes de `uses`: são nomes de função, e nem todo caso os traz |
| 3. Aprovar pelo curto | a resposta `approved_short`, só num fluxo que a tem em `next`, com o mesmo destino de `approved` | um texto depois de `approved`: o texto já vai aos agentes como a palavra da pessoa |
| 4. Modelos | em `claude.json`, `"short": { "tester": {...}, "planner": {...}, "reviewer": {...} }`, cada um opcional, e `"ticket": { "writer": {...}, "reader": {...}, "limits": { "usd": 1.5, "minutes": 10 } }` | outro arquivo de modelos: seriam dois limites para manter iguais |
| 5. Eventos | `run_created` ganha `"prepared":{"seconds":372,"usd":0.62}`; o resultado da prova no código novo ganha `"widened":["src/a.ts: fora dos arquivos previstos"]`, com `"risky":true` se há risco; `resumed` ganha `"died_at"`, se o condutor caiu | gravar o caminho: dá para calcular |

- Nothing else in this change is hard to reverse

## Criteria

### S1: O `status` mostra o tempo de cada etapa (P1)

**Acceptance Criteria**

1. WHEN a pessoa vê uma execução com `status <execução>` THEN the system SHALL mostrar `tempo por etapa:`, uma linha por passo na ordem em que começaram, com as visitas somadas, e o total
   - `  plan (2 vezes): 3 min 10 s`; `  total: 15 min 54 s, fora 41 min esperando você`
   - os testes do projeto na base aparecem como `testes do projeto, antes de começar`; um passo em andamento termina com `até agora`
2. The system SHALL contar como espera, e não como trabalho, o tempo entre uma pergunta, pausa ou falha e o que a pessoa fez depois
   - o condutor caiu às 22h e a pessoa retomou às 8h → o passo conta só até a última escrita dele em disco, com `ao menos`
3. WHEN a opção é `--json` THEN the system SHALL trazer o mesmo em `times`, em segundos

### S2: A pessoa aprova pelo caminho curto (P1)

**Acceptance Criteria**

4. WHEN o fluxo tem `approved_short` e o ticket tem até 3 arquivos previstos, fora os de teste e os de documentação, até 5 casos e nenhum risco THEN the system SHALL sugerir o curto no `check` e na aprovação: `caminho sugerido: curto (2 arquivos previstos, 5 casos, nenhum risco)`
   - 3 arquivos e 5 casos → curto; 4 arquivos, ou 6 casos → completo, e a pessoa ainda pode escolher o curto
   - documentação é um `README` ou `CHANGELOG`, sem extensão ou com `.md`, `.rst` ou `.adoc`, em qualquer pasta; e um `.md`, `.rst` ou `.adoc` dentro de uma pasta `docs`, `doc` ou `.specs`. Um risco ou um arquivo de regra, como `AGENTS.md`, vence
   - 3 arquivos de código, o README e `docs/uso.md` → curto; `prompts/revisor.md` conta como código, e uma instrução para agente guardada em `docs/` passa por documentação
   - o risco continua procurado na documentação, no nome do arquivo e nas linhas novas que apagam dados, e o revisor continua a ler toda ela
   - 4 arquivos de código e o README → `são 4 arquivos previstos, fora testes e documentação, e o curto é para até 3`
   - nenhum arquivo previsto conta no tamanho → no lugar do número, `caminho sugerido: curto (só documentação, 2 casos, nenhum risco)`, `caminho sugerido: curto (só testes, 2 casos, nenhum risco)` ou, com ao menos um de cada e em qualquer ordem, `caminho sugerido: curto (só testes e documentação, 2 casos, nenhum risco)`; um arquivo de documentação numa pasta de testes, como `tests/README.md`, vale como documentação
5. IF o ticket mostra um risco ou não tem `## Scope` THEN the system SHALL sugerir o completo com o motivo e dizer `o curto não vale para este ticket`. O risco é qualquer um destes:
   - `risk` diferente de `none`
   - um arquivo previsto que `Leia com atenção` marcaria, lendo também o que há nele, ou um arquivo de dependências, como `package.json` e `*.csproj`
   - uma palavra inteira de dinheiro, permissão ou dados no caminho de um arquivo previsto, no título, nos critérios ou em `changes`, como `preço`, `payment`, `checkout`, `pix`, `role`, `acl`, `schema`, `migration`; a lista toda fica num lugar só, com o que cada uma marcou em repositórios de verdade
   - `src/checkout/preco.ts` com `risk: none` → completo, sem escolha; um alarme falso custa só o caminho de hoje
6. IF a pessoa responde `approved_short` num ticket do critério 5 THEN the system SHALL sair com 1, com o mesmo motivo, sem gravar evento
7. WHERE o fluxo não tem `approved_short` the system SHALL funcionar como hoje, sem falar de caminho
8. WHILE a execução está no curto the system SHALL usar o modelo de `short` para cada papel que o tem, e os mesmos passos, limites, provas e regras do completo; o `status` diz o modelo que está mesmo rodando
   - um modelo que não existe, em qualquer dos dois caminhos → a execução para antes do primeiro agente
9. WHILE a execução está no curto the system SHALL pedir ao revisor que olhe só os arquivos que a mudança tocou e quem os chama direto, procurando neles tudo o que procura hoje: o que funcionava e quebrou, valor copiado da prova, teste afrouxado, o que o ticket diz que nunca pode acontecer e regra não seguida
10. WHEN a prova roda no código novo e a mudança tocou um arquivo fora dos previstos ou passou de 200 linhas, fora os testes e a documentação, THEN the system SHALL passar ao completo dali em diante, com o motivo no `status` e no `entrega.md`
    - `caminho: completo desde prove: src/a.ts, fora dos arquivos previstos`
    - um arquivo de teste ou de documentação fora dos previstos → continua no curto, menos um de `.specs`, porque uma spec aprovada não muda sem aviso
    - 200 linhas → curto; 201 → completo, com `são 201 linhas mudadas fora dos testes e da documentação, e o curto é para até 200`
11. IF a mudança pronta mostra um risco do critério 5 que o ticket não mostrava THEN the system SHALL passar ao completo e refazer a prova com o modelo dele, antes da revisão completa
    - `caminho: completo desde prove: src/acl.ts fala de permissão (acl); a prova vai ser refeita`
12. IF a revisão leve confirma um defeito THEN the system SHALL passar ao completo dali em diante, com a próxima revisão completa

### S3: A configuração é feita uma vez (P1)

**Acceptance Criteria**

13. WHEN a pessoa roda `setup` numa pasta que é a raiz de um repositório THEN the system SHALL gravar a configuração da door 1, com a branch padrão, o `node_modules` se existe, os testes, os tipos e o lint de `package.json`, e protegidos os arquivos de dependência, de CI e de configuração de teste
    - Vitest e `node --test` entram com relatório JUnit; outro comando, só pelo código de saída
    - sem `package.json` → `checks` vazio, com o aviso de que nenhum teste do projeto vai rodar
14. The system SHALL dizer no `setup` cada coisa que deduziu e o arquivo a conferir, avisar que `cada item de checks precisa terminar em 10 minutos, sem rede e sem abrir outra caixa`, não rodar comando do repositório, e recusar se já existe configuração com esse nome
15. WHEN `check`, `run` ou `ticket` recebe um nome no lugar do `projeto.json` THEN the system SHALL usar a configuração com esse nome; se não há, sair com 1 e listar as que existem

23. IF, antes do primeiro agente de uma versão do ticket, um item de `checks` sai com erro no código de partida e nenhum teste dele passou, THEN the system SHALL parar com `failed (checks_failing)`, sem chamar nenhum modelo, e mostrar uma linha por item que falhou e, no fim, o que fazer
    - `<item>: já sai com <código> no código antigo, e não vai mostrar se algo piorou: <última linha|não imprimiu nada>`
    - `a caixa não tem rede nem deixa abrir outra caixa. Se o comando não serve: ovenbird cancel <execução>, corrija checks e rode outra vez. Se a falha é esperada, ou é o que este ticket conserta: ovenbird resume <execução>`
    - com `junit`, a linha é `<item>: já sai com <código> no código antigo, sem nenhum teste passar, e só vai mostrar falha a mais: <última linha|não imprimiu nada>`
    - um item sem `junit` não diz que testes passaram → para sempre que sai com erro
    - `resume` roda todos os itens de novo, e nenhuma falha dessas para outra vez nesta versão do ticket: segue com o aviso de hoje. Uma versão nova do ticket pode parar de novo
    - um item que não começa, passa do prazo ou não grava o relatório → continua `checks_broken`, que vence se houver os dois
    - os itens rodam de novo mais tarde, porque a base andou ou a evidência foi apagada → não para; segue com o aviso de hoje
    - com `junit`, uns passam e outros falham → segue, como hoje, porque os que passam ainda são comparados um a um
    - no `status`, cada item fica numa linha; a notificação diz só quantos falham, e manda ver o `status`

### S4: Da issue ao ticket (P1)

**Acceptance Criteria**

16. WHEN a pessoa roda `ticket loja 25` THEN the system SHALL ler a issue e os comentários com o `gh` dela, no repositório do remoto `origin`, sem escrever nada no GitHub, e recusar um PR
17. The system SHALL mostrar o teto antes de gastar, `teto: US$ 1,50 e 10 min`, e parar nele
    - num terminal, a saída de erro mostra cada etapa (`lendo a issue`, `escrevendo o ticket`, `conferindo o ticket`, `corrigindo o ticket`, `segunda leitura`) numa linha `<etapa>: <tempo>`, reescrita no lugar; fora de um terminal, nada disso é escrito
18. WHEN o ticket passa pela mesma conferência do `check`, com `## Scope` e `## Delivery`, THEN the system SHALL gravá-lo no lugar da door 1 e mostrar o caminho sugerido e o comando `ovenbird run loja <arquivo>`
    - já há ticket ou rascunho dessa issue → recusa antes de gastar, com o caminho dele
    - o arquivo nasceu enquanto o comando trabalhava → grava como `25-2.md`, e diz
    - um ticket que não passa volta a quem o escreveu até 2 vezes; depois disso vira `25.rascunho.md`, com os erros na tela e saída 1
19. The system SHALL dar a quem escreve e a quem lê só a leitura da cópia do projeto, com a issue marcada como dado; recusar num ticket gerado qualquer seção além de `## Problem` e das que a conferência lê; e mostrar `## Problem` e `## Scope` na aprovação
    - um ticket escrito à mão com outra seção → a aprovação diz `também vai aos agentes, e está só no arquivo: ## Fora do escopo`
20. WHEN o ticket passa na conferência THEN the system SHALL pedir a outra conversa, uma vez, até 3 consertos errados que passariam em todos os casos, devolver o que ela achar a quem escreveu, uma vez, e mostrar na tela cada um e o que mudou
    - o teto acaba nesse meio → o ticket válido é gravado, com `aviso: a segunda leitura não terminou`
    - cada conserto sai com o número, `passaria porque:` e `o que mudou:`, uma linha em branco antes de cada um e depois do último; as linhas têm até 80 letras, quebradas entre palavras, com a continuação recuada em 3 espaços; uma palavra que não cabe, como um caminho, fica inteira numa linha dela

    ```
    a segunda leitura achou um conserto errado que passaria em todos os casos:

    1. trocar só o valor do exemplo
       passaria porque: nenhum caso testa 99
       o que mudou: entrou o case-3, com 99

    ticket gravado em ...
    ```
21. IF a issue deixa em aberto algo que muda o que a pessoa vai receber THEN the system SHALL mostrar a pergunta, sem gravar o ticket, e o comando para responder: `ovenbird ticket loja 25 "<resposta>"`; a chamada seguinte recebe todas as perguntas e respostas de antes
22. WHEN a pessoa roda o ticket gravado THEN the system SHALL mostrar o preparo como a primeira linha de `tempo por etapa`, com todas as chamadas somadas
24. IF quem escreve responde `not_recommended` THEN the system SHALL mostrar a recomendação na saída de erro, depois da linha `preparo:`, e não gravar ticket nem tocar na issue
    - o motivo é `already_done`, `configuration` ou `contradicts`, cada um com o seu texto; o porquê e ao menos um item visto que aponte um arquivo do projeto são exigidos; se nenhum item aponta um arquivo do projeto, e um caminho que sai dele não aponta, a recomendação volta a quem escreveu, dentro das mesmas 2 voltas; depois disso o comando para sem ticket, com `nenhum ticket foi gravado: a recomendação de não mudar nada não aponta nenhum arquivo do projeto`
    - a tela tem as linhas `não recomendo esta mudança: <motivo>`, `por quê: <porquê>`, `visto em <caminho>: <texto>` por item, `nenhum ticket foi gravado`, `para concordar: ovenbird ticket loja 25 concordo` e `para escrever mesmo assim: ovenbird ticket loja 25 escreva, ou ovenbird ticket loja 25 "escreva: <motivo>"`; a saída é 1
    - `concordo` sai com 0, sem chamar quem escreve, com `anotado: a mudança não será feita, e a issue continua como está`; rodar sem resposta depois dele repete a tela, com `você concordou em não fazer esta mudança:` como primeira linha
    - sem resposta, ou com uma que não se entende, repete a tela com `falta decidir:` ou `não entendi a resposta: <texto>` como primeira linha, sem gastar
    - `escreva`, sozinho ou com `: <motivo>`, grava o ticket; depois disso, quem escreve não recomenda mais que nada mude naquela issue
    - nada disso escreve no GitHub

## Out of scope

| Excluded | Why |
| --- | --- |
| Escolher a issue | é prioridade, que é da pessoa; foram 11 dos 53 minutos |
| Aprovar sozinho um ticket pequeno | está na visão, e depende de dez entregas aceitas |
| Deduzir a configuração de projetos que não são Node | o `setup` grava o que o git mostra, e a pessoa completa `checks` uma vez |
| Rodar a suíte que não cabe na caixa da prova | é outra limitação, e a issue só a cita |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| O que é um ticket pequeno (Q1) | até 3 arquivos fora os testes e a documentação, até 5 casos e nenhum risco. O risco sempre proíbe o curto; o tamanho só sugere | mistura arquivo e risco, que o Ovenbird consegue conferir depois; o tipo não ajuda, porque há defeito grande e melhoria pequena. A issue 18 caberia | y |
| Gastar para escrever o ticket (Q2) | `ovenbird ticket` gasta antes da aprovação, uma exceção ao que a issue diz que não muda, com teto de US$ 1,50 e uma segunda leitura no lugar de três rodadas | é onde estão 41 dos 53 minutos, e a pergunta da segunda leitura é a que pegou os dois consertos errados. O teto é um palpite, e muda em `claude.json` | y |
| Modelo mais rápido (Q3) | no curto, a prova e o plano usam o Sonnet; a revisão continua no Opus, com esforço médio, e olha só o que a mudança tocou | a prova é conferida duas vezes depois, no código antigo e pelo revisor; ninguém confere o revisor | y |
| Meta de tempo (Q4) | 20 minutos, 10 de preparo e 10 de execução | hoje são 69; o `status` mostra, e nada é cortado por passar dela | y |
| Testes do projeto que já falham (Q5) | a execução para uma vez, logo depois da aprovação. Rodar os testes também antes do `ticket` faria cada ticket esperar por eles, e no `setup` quebraria a promessa de não rodar nada do repositório | no teste com a issue 23, o `setup` gravou um `npm test` que abre outra caixa, o que falha numa caixa como a da prova, e nada avisava antes do gasto. O ticket já pago não se perde | y |

**Open questions:** none - all resolved or logged above.

## Answers

- Q1 o que é um ticket pequeno: "Construir com as quatro" - criteria 4, 5, 6, 10, 11 / Assumptions
- Q2 gastar até US$ 1,50 para escrever o ticket, com uma segunda leitura: "Construir com as quatro" - criteria 17, 20 / Assumptions
- Q3 modelo mais rápido na prova e no plano, e revisão só do que mudou: "Construir com as quatro" - criteria 8, 9 / Assumptions
- Q4 meta de 20 minutos: "Construir com as quatro" - Assumptions
- Q5 onde parar quando os testes do projeto já falham: "Só depois da aprovação" - criterion 23 / Assumptions

## Differences from the source

None - o que a issue 25 pede está nos critérios ou em Out of scope

## Sources

- [issue 25](https://github.com/mrpaiva/ovenbird/issues/25) - binding - o que se espera, o que não muda e o que decidir aqui
- [docs/visao.md](../../../docs/visao.md) - binding - rigor proporcional ao risco, e a pessoa decide
