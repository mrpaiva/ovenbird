# Onda: várias issues com uma aprovação só

**Approved**: 2026-12-30 - user: "Aprovar e publicar a spec", em resposta a "Aprova a spec da onda, com as entregas juntadas numa branch própria?"; e 2026-12-30 - user: "Aprovar e publicar", em resposta a "Aprova pôr a regra de mudança pequena do Akita na spec da onda?" (critérios 52 e 53)
**Settled mid-build:** none
**Review:** pendente
**Fix pass:** pendente
**Break the plan:** round 1 - critical: 1, high: 7, todos aceitos - crítico: uma entrega que caiu com a branch já criada voltaria sem nova prova, e o avanço apagaria a entrega de outra; agora quem avança é a própria execução, com a trava, conferindo que a ponta está contida nela (17). Altos: uma queda curta da rede pararia tudo (21); nada dizia em que fluxo o `auditor` entra (door 7, 12, 36); "Approved: pendente" passaria por aprovada (12); a conferência de risco é por nomes, e não uma garantia (29); um commit da pessoa na branch da onda a travaria para sempre (18); a onda reescreveria um ticket que a pessoa já leu (23); o conserto da auditoria quebraria a regra de um item por parte (41, door 3). Depois da rodada, o dono do projeto trocou "sem limite" por "limite opcional": a S1, os critérios 23, 52 e 53 e a resposta `more` não passaram por ela

As decisões do dono do projeto, e as cinco recomendações que ele aceitou, estão em [Answers](#answers). Código lido em `de14e2c`.

## Problem

O Ovenbird para e espera a pessoa por motivos que não são decisão de produto. Em 30/12/2026:

- **Issue 45** (`blivnn`): entregue por US$ 7,80. Depois, uma revisão de fora achou dois defeitos que o revisor de dentro não confirmou, e o trabalho parou para a pessoa escolher o que fazer.
- **Issue 40** (`wogvyb`): parou duas vezes em `cost_limit`, com US$ 10,38 gastos, o código pronto e dois testes novos errados.
- **Issues 46 e 47**: pararam para pedir licença para dividir cada uma em dois tickets. Este caso veio no pedido; não há execução delas nos registros para conferir.

Quem paga é a pessoa: volta horas depois e acha uma pergunta que a ferramenta podia ter resolvido. Nas palavras dela: "Uma fábrica que para a produto tempo todo é prejuízo."

O limite por execução piora isso. Seis execuções de verdade bateram nele. Nas duas acima, a última chamada começou com centavos de saldo, gastou de US$ 0,37 a 0,48 e foi cortada sem terminar. E ninguém escolheu esse limite: o `setup` o grava, e o Ovenbird recusa uma configuração sem ele.

Quando isto ficar pronto, a pessoa aprova uma vez uma lista de issues e a spec que elas seguem, e vai embora. O Ovenbird escreve os tickets, divide, constrói, prova, conserta e junta tudo numa branch da onda. O que não avança fica de lado, sem segurar o resto. No fim, ela vê tudo junto e decide se publica.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| A onda mexer na branch de partida da pessoa, enviar ou publicar sozinha | a onda só avança `refs/heads/onda/<nome>`, e só `ovenbird wave publish` usa a rede para enviar | 16, 47 |
| Um caso sem prova, ou um defeito reproduzido, entrar na branch da onda | a onda não tem a resposta `accept` nem `deliver`; só o caminho provado chega em `deliver` | 23, 39 |
| Uma issue rodar para sempre quando não há limite configurado | visitas por passo, retomadas, partes e recomeços contados dos eventos, com teto em cada um | 5, 6, 21, 34 |
| A onda dar a si mesma tentativas sem fim | resposta gravada com `by: "wave"` não libera visita extra nem zera as já feitas | 22 |
| Um critério sumir, mudar ou aparecer do nada na divisão ou no ticket | o código compara os identificadores com os da issue congelada; o sentido fica com quem lê desconfiado, e aparece no resumo | 27, 32 |
| Juntar uma mudança que o Ovenbird ou o `auditor` viu mexer em dados, login, permissão ou no que roda sozinho, sem a pessoa ter previsto | `allows` no arquivo da onda, conferido no ticket, nos arquivos mudados e na resposta do `auditor`, antes de juntar. **Não é garantia:** o código procura nomes e padrões, e um risco que ninguém notou passa | 29 |
| A onda passar sozinha por um limite que a pessoa configurou | a parte espera; só `more`, da pessoa, libera mais um limite igual | 23 |
| Usar crédito pago sozinho | `paid_credits` para a onda inteira, e só a pessoa a retoma | 51 |
| Duas entregas se atropelarem na branch da onda | a execução avança com a trava de entrada na mão, só se a entrega contém a ponta de hoje, e com `update-ref` pedindo o valor antigo | 17 |
| O trabalho de uma parte largada se perder | a execução, a cópia e o `changes.patch` ficam onde estão hoje; a onda não apaga nada | 24 |
| O texto de uma issue mandar na onda depois da aprovação | issues e spec são copiadas no `start`; só a cópia vale, marcada como dado | 13 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `git update-ref <branch> <novo> <antigo>` recusa se a ponta andou, e a branch fica como estava | sandbox | 2026-12-30, git 2.53.0, repositório temporário: o segundo avanço saiu com 128, `is at … but expected …` |
| `update-ref` funciona com a branch aberta numa pasta, e deixa essa pasta mostrando os arquivos novos como apagados | sandbox | 2026-12-30, mesmo repositório: saída 0, e `git status` mostrou `D  d3`. Por isso o critério 18 |
| `update-ref` não confere se o commit novo contém o antigo: um commit irmão, com o valor antigo certo, entra e apaga o outro da branch | sandbox | 2026-12-30, na rodada de quebra, git 2.53.0: saída 0, e a primeira entrega sumiu do `git log`. Por isso a conferência do critério 17 |
| Não dá para ter as branches `onda` e `onda/x` ao mesmo tempo | sandbox | 2026-12-30: `cannot lock ref`, saída 128. Por isso a recusa no critério 12 |
| Sem `--max-budget-usd`, o Claude Code não tem teto próprio de gasto | doc | https://code.claude.com/docs/en/agent-sdk/agent-loop.md, "Max budget … No limit", lido em 2026-12-30 |
| Um agente trabalhando fica no máximo 600 s sem escrever nada | production | 2026-12-30, 190 saídas de execuções de verdade: 600 s com um comando rodando, que é o prazo do próprio comando, e 240 s sem comando. Comandos pedidos juntos rodam um por vez e podem somar mais que isso: por isso, no critério 5, comando rodando ou na fila não conta como silêncio |
| Os limites do plano supõem "ordinary, individual usage"; nada diz se um programa pode retomar sozinho quando eles voltam | doc | https://code.claude.com/docs/en/legal-and-compliance, lido em 2026-12-30. A dúvida é a Q3, e a recomendação não depende da resposta |
| Um PR com `Closes #N` fecha a issue quando entra na branch padrão do GitHub | doc | https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue; não testado por mim |

## Shape

Reusa execução, prova, revisão, vagas, conferência de ticket e avisos de arquivo em comum; a onda é um condutor em volta das execuções, e não outro motor. As regras que mudam um resultado são funções puras (`wave`, `wave-state`, `wave-split`), que `tests/` alcança.

1. `ovenbird wave start <onda.json>` -> `cli` (exists) - confere o arquivo, copia spec e issues, cria a branch da onda
2. `wave-conductor` (new) - um processo por onda, com trava; grava em `events.jsonl` da onda (door 2)
3. `wave` (new) - função pura: dos eventos, diz o próximo ato. Nenhum modelo escolhe
4. `drafting` (exists) - escreve o ticket da parte, e outra conversa o lê desconfiada; `wave-split` (new) confere cobertura e divisão (door 3)
5. `conductor` (exists) - conduz cada execução, a partir da ponta da branch da onda
6. `wave` (new) - responde às perguntas da execução pela tabela, ou põe a parte de lado
7. `delivering` (exists) - com a trava de entrada, prova na ponta de hoje e avança a branch da onda (door 4), no processo da própria execução
8. auditoria do conjunto, com mais de três entregas
9. out: `resumo.md`, um aviso, e `ovenbird wave publish` quando a pessoa quiser

```mermaid
flowchart TD
    A["1. cli: wave start"] --> B["2. wave-conductor"]
    B --> C["3. wave: próximo ato"]
    C -->|parte pronta para começar| D["4. drafting e wave-split: ticket e conferência"]
    D -->|dividir| C
    D --> E["5. conductor: prova, plano, código, duas revisões"]
    E -->|pergunta ou falha| F["6. wave: decide ou põe de lado"]
    F -->|decide| E
    F -->|de lado| C
    E -->|provada| G["7. delivering: entra na branch da onda"]
    G --> C
    C -->|acabaram as partes| H["8. auditoria"]
    H -->|defeito reproduzido| D
    H --> I["9. resumo, e a pessoa publica"]
```

**O arquivo da onda.** É o que a pessoa aprova.

```json
{ "version": 1, "name": "paralelo-3", "project": "ovenbird", "spec": ".specs/features/paralelo/plan.md",
  "issues": [
    { "issue": "#46", "criteria": [22, 23, 25, 26, 27, 28, 29], "after": ["#45"], "allows": [] },
    { "issue": "#47", "criteria": [24, 25, 26, 28], "after": ["#46"], "allows": [], "ticket": "tickets/47.md" }
  ] }
```

`criteria` são números da spec. `after` e `allows` podem faltar. `allows` aceita `dados`, `login ou permissão`, `dinheiro`, `dependência`, `roda sozinho`, `atualização automática` e `regra do repositório`. `ticket` é um ticket que a pessoa já leu, e dispensa a escrita; na S2 ele é obrigatório, e o exemplo acima só vale inteiro depois dela. Não há campo de gasto nem de tempo da onda.

**Item:** a unidade que se cobre e se divide. É cada linha `- [ ] T9-C1 [critério 22] …` da issue. Se a issue não tem linhas assim, é cada critério da spec. **Parte:** o que vira um ticket e uma execução. Uma issue começa com uma parte, `46`; dividida, vira `46.1`, `46.2`.

**O que a onda faz em cada parada.** "Decide" grava a escolha e segue. "De lado" larga a parte, com o motivo, e segue as que não dependem dela. "Para" é a onda inteira.

| Parada de hoje | Na onda |
| --- | --- |
| `approve` | decide: aprova quando o ticket passa nos critérios 27 a 29 |
| motivo `suspicious`, `off_goal`, `unsafe`, `irreversible`, `rule_conflict` | de lado |
| motivo `missing` (fato, acesso ou dependência) | de lado |
| motivo novo `choice` (muda o que a pessoa recebe), fácil de desfazer | decide pela mais fácil de desfazer, e vai para o resumo |
| `choice` difícil de desfazer, ou que tira, adia ou troca um critério | de lado: é decisão de produto |
| `ticket_conflict`, `contradiction`; `not_reproduced` | refaz o ticket uma vez por parte, sem zerar as tentativas; depois, de lado. Ticket que a pessoa entregou nunca é refeito: de lado |
| `ask_proof`, `ask_work` por tentativas esgotadas ou falha repetida | pergunta uma vez se a mudança é pequena e de escopo único (critério 53): se não é, divide; senão, de lado |
| `ask_proof`, `ask_unproven` por `environment` ou `inconclusive` | confere de novo uma vez; depois, de lado. Nunca aceita |
| `ask_review`, mesmo defeito duas vezes | a mesma pergunta; senão, de lado, com o programa que mostra o defeito |
| `ask_base`, conflito com a branch da onda | recomeça da ponta de hoje, uma vez por issue; depois, de lado |
| o planejador responde `split` | confere e divide (critérios 31 a 35) |
| escrita do ticket: `open_question` | como `choice` ou `missing` |
| escrita do ticket: `not_recommended`, ou erros depois das voltas | de lado |
| `interrupted`, `agent_broken`, `agent_idle`, `agent_endless`, `invalid_verdict`, `timeout`, `step_broken`, `checks_broken`, `copy_broken`, `delivery_failed` | retoma, até três vezes por execução, com espera antes; a mesma falha no mesmo passo duas vezes seguidas, de lado |
| `proof_altered`, `ticket_altered`, `changed_after_proof`, `roles_broken` | de lado, sem retomar: alguém mexeu no que não podia mudar |
| `agent_unavailable`: nem o pedido mínimo responde | espera 1, 5 e 15 minutos, sem gastar tentativa; depois, para |
| `checks_failing` na ponta da onda | para: todas falhariam igual |
| `cost_limit`, `time_limit`: só existem se a pessoa configurou o limite | a parte espera a pessoa, sem retomada sozinha; as que não dependem dela seguem |
| `usage_limit` | para até a pessoa retomar (Q3) |
| `paid_credits` | para |

**O que segura uma issue quando não há limite configurado.** Os quatro primeiros números já existem no fluxo de exemplo; os outros são desta spec (Q5).

| O que se repete | Teto | De onde vem |
| --- | --- | --- |
| escrever a prova; planejar; implementar | 2; 3; 3 por execução | `max_visits` |
| mesma falha seguida na prova ou na revisão | 2 | `max_same_failure` |
| provar de novo porque a base andou | 2 por execução | `MAX_MOVES` |
| escrever e ler um ticket | 4 e 1 chamadas | `MAX_RETURNS`, 2 voltas |
| chamada parada ou sem fim | 15 min sem linha nova; 400 usos de ferramenta | novo; o máximo visto foi 600 s e 105 rodadas |
| retomada técnica | 3 por execução | novo |
| ticket refeito | 1 por parte | novo |
| a pergunta sobre o tamanho, numa parte que travou | 1 por parte | novo |
| partes de uma issue | 4 no fim, e cada divisão só reparte itens | novo |
| recomeço por conflito | 1 por issue | novo |

Hoje, uma chamada cortada por limite **não** conta como tentativa: ela repete na mesma visita, e nada conta as retomadas. Com limite configurado isso continua, porque só a pessoa retoma. Sem limite e sem os tetos novos, retomar sozinho não teria fim.

**Pior caso sem limite, em chamadas de modelo.** Os dólares usam a chamada mais cara já vista de cada papel: prova 2,10, plano 3,68, código 0,65, revisão 1,96. São estimativa, e não teto: essas chamadas rodaram com limite, e sem ele podem custar mais.

| | Chamadas | US$ |
| --- | --- | --- |
| Uma execução fora da onda: 2 provas, 3 planos, 3 códigos, 5 revisões | 13 | 26,99 |
| Uma execução na onda: mais 5 segundas revisões e 3 retomadas, ao preço do plano | 21 | 47,83 |
| Uma parte: mais dois tickets de 5 chamadas, a US$ 1,50 cada, e a pergunta do critério 53, ao preço do plano | 32 | 54,51 |
| Uma issue: 4 partes finais, 3 divididas no meio e 1 recomeço | 256 | 436,08 |
| A onda, uma vez: auditoria e uma parte de conserto | 32 | 52,79 |

Com o opencode no código, cada abertura do passo são até três chamadas, por causa dos dois lembretes: até 6 a mais por execução. Num modelo gratuito elas custam zero, e a conta acima diminui no que o código custava.

Tentar de novo sozinho, no critério 7, não aumenta a conta: a chamada que travou gasta uma visita, e a nova usa a seguinte. Um `resume` depois de duas travadas dá no máximo uma visita a mais, e as 3 retomadas da tabela já a contam.

O comum fica longe disso: as execuções de verdade gastaram de US$ 0,82 a 17,11, com 4 a 10 chamadas. **O risco é este:** uma issue ruim gasta mais do plano antes de ser largada, e pode acabar com o limite de uso que as outras dividem.

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | "limite de custo e tempo" passa de obrigatório a opcional, e cada um vale sozinho; `missing` perde "uma escolha que muda o que ela vai receber", que vira `choice`. Quem decide por esses nomes hoje: `state`, `agent`, `pending`, `report`, `runtime`, `roles/comum.md` |
| domain | "branch de partida" de uma execução da onda é a branch da onda; `after` e `overlap` a leem de `state.from`, sem mudar |
| stored data | nada é migrado. Um `claude.json` de hoje, com os dois limites, continua valendo como está, também na cópia de cada execução. **Consequência:** os projetos já configurados pelo `setup` continuam parando em US$ 2 ou 30 minutos, ou no que estiver escrito, até a pessoa apagar `limits` |
| readers | `status`, `pending`, `stats` e os `--json`: `usage.limits` e `releases` passam a trazer só o limite que existe; entra `wave`. A janela, em outra branch, pode contar com os dois campos: conferir antes de juntar |
| shared code | limites - `src/runtime.ts` (`grantedLimits`, `balance`, `checkRuntime`), `src/agent.ts` (`limitReached`, `hasRoom`, `probeModels`), `src/claude.ts`, `src/state.ts` (`grants`), `src/pending.ts`, `src/report.ts`, `src/configured.ts`: critérios 1 a 10 |
| shared code | `src/drafting.ts` tem limite próprio (`ticket.limits`): critério 8 |
| shared code | `setup`, em `src/configured.ts`, copia `examples/entrega/claude.json` inteiro; os três exemplos têm `limits`: critério 1 |
| shared code | papel novo `auditor` - tudo o que compara com `'reviewer'`: `src/agent.ts`, `conductor.ts`, `delivery.ts`, `flow.ts`, `proof-report.ts`, `roles.ts`, `rules.ts`, `runtime.ts`, `state.ts`: critérios 36 a 39 |
| shared code | `grantExtraVisits` e `approve`, em `src/state.ts`, olham `by`; quem chama é só `computeState`: critério 22 |
| shared code | `VERDICTS` exige destino para todo veredito do papel; `split` entra como aceito, e não exigido, para os fluxos de hoje continuarem válidos: critério 31 |

```mermaid
erDiagram
    ONDA ||--|{ ISSUE : "lista"
    ISSUE ||--|{ ITEM : "tem"
    ISSUE ||--|{ PARTE : "vira"
    PARTE ||--o{ ITEM : "cobre"
    PARTE |o--o{ PARTE : "divide em"
    PARTE }o--o{ PARTE : "espera"
    PARTE ||--o{ RUN : "roda em"
    RUN |o--o| ENTREGA : "termina em"
```

New: ONDA, ISSUE, ITEM e PARTE, com as relações entre elas. RUN e ENTREGA já existem. One-way constraints: um ITEM fica em exatamente uma PARTE final (door 3); a parte de conserto não tem ITEM, e sim os defeitos da auditoria.

```mermaid
stateDiagram-v2
    [*] --> waiting: onda começa
    waiting --> drafting: dependências juntadas
    drafting --> split: divisão aceita
    drafting --> running: ticket aprovado
    drafting --> aside: não cabe na spec
    running --> split: planejador divide
    running --> waiting: conflito, uma vez por issue
    running --> joined: provada e na branch da onda
    running --> aside: sem avanço ou decisão da pessoa
    running --> held: bateu no limite configurado
    held --> running: wave answer more
    held --> dropped: wave answer drop
    waiting --> blocked: dependência de lado
    blocked --> waiting: a pessoa a trouxe de volta
    aside --> waiting: wave answer retry
    aside --> dropped: wave answer drop
    split --> [*]: as partes seguem
    joined --> [*]
    dropped --> [*]
```

A onda fica `running`, `waiting (usage_limit)`, `failed (<motivo>)`, `finished`, `published` ou `cancelled`.

### Onde visão e desenho se contradizem

| Onde | Frase de hoje | O que muda |
| --- | --- | --- |
| visão | "Por exemplo, apagar dados reais, abrir uma permissão ou gastar além do limite." | "ou gastar além do limite que ela configurou" (decidido) |
| visão × desenho | visão: "só pergunta quando a escolha é difícil de desfazer". Desenho: "Dúvida de produto chama na hora." | na onda vale a visão; fora dela, o desenho (Q2) |
| visão | "O merge automático faz parte da visão, conquistado projeto a projeto." | não muda: a onda junta na branch dela, e não na `main` (Q1) |
| visão | "Todo fluxo com agente começa pela aprovação do ticket, e o merge é sempre da pessoa." | na onda, a pessoa aprova a lista e a spec, e não cada ticket (Q2); a segunda metade fica |
| visão | "Os pontos e as respostas acima são direção futura e não autorizam nada agora." | dizer quais pontos a onda põe em uso |
| desenho, Como funciona | "Ele nunca pede opinião a um modelo para decidir o caminho." | "Um modelo só responde com um veredito da lista. O condutor confere a resposta e decide o caminho." |
| desenho, D1 | "e o teto de custo e tempo" | "e, se a pessoa quiser, um limite de custo, de tempo ou os dois" (decidido) |
| desenho, D2 | "Esgotar custo, tempo ou uso da assinatura não é veredito" | não muda; `split` entra na lista de vereditos |
| desenho, D4 | "Uma única aprovação cobre o ticket e o roteiro." | na onda, essa aprovação é do condutor. O esperado congela do mesmo jeito, mas a pessoa só vê os casos no resumo (Q2) |
| desenho, D6 | "Na segunda ou terceira falha, a fábrica chama uma pessoa." | na onda, põe de lado e segue; os números não mudam |
| desenho, tabela da Agente | "Limite de custo ou de tempo atingido" → "para e mostra até onde chegou" | a linha vale só com limite configurado (decidido) |
| desenho | `RuntimePlan.limits`: "custo e tempo de agente máximos por ticket" | cada um é opcional e vale sozinho (decidido) |
| desenho | "Limite por ticket. **Default: US$ 5 estimados.**" | opcional (decidido); o padrão passa a ser nenhum (leitura, Q5) |
| desenho, sinais | "Custo por ticket": "até US$ 5" | vira medida para acompanhar, e não trava |
| desenho, Entrega | "nunca move nem junta outra" | exceção: a branch da onda, que o Ovenbird criou |
| AGENTS.md | "Um PR por fatia" e "Push, PR, merge e publicação só com o sim do dono do projeto." | não muda: uma onda é um PR, com o sim dela. Avançar a branch da onda não é nenhum dos quatro |
| spec Paralelo, Out of scope, aprovada por ele | "Dividir uma issue em várias, ou escolher a ordem delas": "é prioridade, que é da pessoa" | **ele mudou** em 30/12: o modelo forte divide e ordena |
| spec Paralelo, Out of scope | "Iniciar sozinho a issue de que outra depende": "gastaria sem a pessoa pedir" | na onda, ela pediu a lista inteira; fora, continua |
| spec Paralelo, Q1 | "só o `resume` da pessoa continua, um por execução" | na onda, um `wave resume` vale para todas (Q3) |
| spec Entrega, critério 33 | a terceira vez que a base anda pergunta à pessoa | na onda, a trava de entrada evita quase todas; a que sobrar recomeça uma vez |
| spec Conversa | "Gastar mais … sem a pessoa saber que é isso" | não muda: com limite, só a pessoa libera mais; sem ele, o gasto continua à vista |
| spec Caminho curto, Q2, aprovada por ele | `ovenbird ticket` "com teto de US$ 1,50" | vira opcional do mesmo jeito, e o padrão, nenhum (leitura, Q5) |

### Contra os princípios do projeto

| Princípio | Aqui |
| --- | --- |
| Evidência vale, relato não | só o que o condutor viu rodar bloqueia ou aprova; o resto vai para o resumo |
| O teste precisa morder | cada caso ainda falha no código antigo e passa no novo |
| Corrija a classe | o defeito volta ao planejador, e não a quem escreveu a linha |
| Mudança pequena, sempre publicável | antes do código, o modelo forte julga se a mudança é pequena, de escopo único e preserva o que funciona, e divide se não for (52); cada entrega entra provada sobre as anteriores: a onda pode parar em qualquer ponto |
| Quem julga não executa | a segunda revisão e a auditoria são outra conversa, com outro papel |
| Pare só por motivo da lista | a tabela acima fecha a lista |
| Três tentativas e pare | três planos por execução; depois, a pergunta sobre o tamanho (53); depois, de lado |
| Pesquise antes | não muda: é regra do planejador |
| Todo erro vira regra ou teste | o programa que mostra o defeito volta como teste do conserto. **Lacuna:** nada transforma uma parte largada em regra; isso é D8, fora daqui |
| O conhecimento mora no projeto | **lacuna:** os eventos ficam na máquina; o corpo do PR leva decisões, notas e o que ficou de lado |
| Lançamento só quando a pessoa pede | `wave publish` é dela, e o merge também |

## Surface

None - nenhuma rota de rede. Comandos novos, de quem tem acesso à conta na máquina. Saída 0, feito; 1, recusado, com o motivo no stderr; 2, argumentos errados.

- `ovenbird wave check <onda.json>`: mostra partes, ordem e o que falta
- `ovenbird wave start <onda.json>`: começa, e diz o nome da onda e o da branch
- `ovenbird wave status [onda]`: partes, estados, decisões, gasto e tempo. A issue 115, parte 6, traz só as partes e os estados: `--json`, o gasto e o tempo vêm depois
- `ovenbird wave answer <onda> <parte> <retry|more|drop> [texto]`: traz uma parte de volta, libera mais um limite igual, ou tira a parte da onda
- `ovenbird wave resume <onda>`: continua uma onda parada
- `ovenbird wave cancel <onda>`: encerra, e diz o que fica guardado
- `ovenbird wave review <onda> <aceitaria|recusaria> [motivo]`: avalia a onda
- `ovenbird wave publish <onda> [<dono/repositório>]`: abre o PR; sem destino, só mostra

Comandos que mudam: `setup` e `run` (critério 1), `check` e `ticket` (8), `status` (1 a 4, 20), `pending` e `stats` (44, 45), `answer`, `resume`, `cancel`, `reprove` e `publish` (20).

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Limite opcional em `claude.json` | `"limits": { "usd": 5, "minutes": 45 }`, `{ "usd": 5 }`, `{ "minutes": 45 }`, ou sem o campo `limits`; `ticket.limits` igual. `usd` é dólar estimado, e `minutes`, minuto de agente; número maior que 0. É o que a tela da issue 108 vai ler e gravar | `0` ou `null` para "sem limite": pareceria um limite de zero, e o motor de hoje já recusa os dois |
| 2. Eventos da onda em arquivo próprio | `~/.local/state/ovenbird/waves/<id>/`, com `events.jsonl` e `lock`, a trava igual à de uma execução; os campos dos eventos que já existem estão logo abaixo da tabela. Os nomes: `wave_started`, `part_added`, `ticket_ready`, `run_started`, `decided`, `run_resumed`, `part_split`, `split_refused`, `part_joined`, `part_aside`, `part_answered`, `audited`, `tip_adopted`, `wave_paused`, `wave_resumed`, `wave_reviewed`, `wave_published`, `wave_ended` | tipos novos no registro da execução: um Ovenbird antigo recusa o registro inteiro |
| 3. Divisão em campos fixos | veredito `split`, com `{ "parts": [{ "title": "…", "items": ["T9-C1"], "after": [1], "why": "…" }] }`; cada item em exatamente uma parte. A de conserto fica fora desta regra: não tem itens, não se divide, e há uma só | item em mais de uma parte: a soma cresceria a cada divisão, e nada garantiria o fim |
| 4. Uma branch por onda | `refs/heads/onda/<nome>`, só com avanço direto, um commit por entrega com `Ovenbird-Run: <id>` | juntar cada entrega na `main` (Q1): o erro chegaria antes de a pessoa ver |
| 5. O ticket diz o que cobre | `- covers: T9-C1, T9-C3` em `## Scope`, e cada critério termina com `[T9-C1]` | comparar os textos: uma frase reescrita pareceria um critério novo |
| 6. Quem respondeu fica no evento | `answered` ganha `"by": "wave"`, e `run_created` ganha `"wave": { "id": "…", "name": "…", "part": "46.1" }`; o nome vai junto para a recusa não depender de outra pasta | adivinhar pelo texto da resposta: a pessoa pode escrever o mesmo texto |
| 7. A onda tem fluxo próprio | em `project.json`, `"wave": { "flow": "onda/flow.json" }`; o exemplo novo tem `review: clean → audit → deliver` e `plan: split → ask_split` | o condutor enfiar passos no fluxo de hoje: contraria a D1, e o fluxo que roda não seria o do arquivo |

Os campos da decisão 2, nos eventos que a issue 115, parte 6, já lê:

- Em toda linha: `v` (1), `seq` (a partir de 1), `at` e `type`.
- `wave_started`, sempre o primeiro: `name`, `project` (o nome do projeto), `repository`, `spec`, `base` (o commit de partida), `from` (a branch de partida, como `refs/heads/main`), `branch` (como `onda/n`) e `issues` (a lista do arquivo da onda, sem `ticket`).
- `run_started`: `part` e `run`. `part_joined`: `part`, `run` e `commit`. `part_aside`: `part` e `reason`, um texto. `wave_ended`: `state`, que é `finished` ou `cancelled`.
- A parte é o número da issue como texto, sem `#`: `"46"`. Uma issue tem uma parte só, até existir a divisão.
- Os outros nomes da tabela são desconhecidos até a parte que os grava.

- Nothing else in this change is hard to reverse

## Criteria

### S1: O limite de custo e de tempo é opcional (P1)

Vale sozinha, sem a onda, e é a primeira issue. "Bater no limite" é como hoje: a execução para, espera, e `resume` libera mais um igual, do mesmo passo.

**Acceptance Criteria**

1. WHERE `claude.json` não tem `limits` the system SHALL rodar a execução sem parar por custo nem por tempo, e chamar o Claude Code sem `--max-budget-usd`
   - o caso da issue 40: US$ 10,38 gastos e um defeito confirmado na revisão → o terceiro plano começa sem parada, e não existe `cost_limit` no registro
   - `status` → `gasto dos agentes: US$ 10,38, estimado a preço de API` e `tempo dos agentes: <n> min`, sem "de <limite>"
   - `setup` e os três exemplos não gravam `limits`, e o `setup` diz `limite: nenhum; para pôr um, acrescente limits em <arquivo>`
   - `run` e `wave start` dizem o que vale: `limite: nenhum`, `limite: US$ 5`, `limite: 45 min` ou `limite: US$ 5 e 45 min`
2. WHERE `limits` tem só `usd` the system SHALL parar em `cost_limit` ao chegar nele, e nunca em `time_limit`
   - US$ 5, e 3 horas de agente com US$ 4,90 gastos → continua; US$ 5,00 → para
   - `status` → `US$ 4,90 de 5,00`, e o tempo sem "de"
3. WHERE `limits` tem só `minutes` the system SHALL parar em `time_limit` ao chegar nele, e nunca em `cost_limit`
   - 45 min, e US$ 20 gastos em 44 min → continua; 45 min → para
4. WHERE `limits` tem os dois the system SHALL parar no que chegar primeiro, e `resume` libera só aquele
   - um `claude.json` de hoje, com os dois → funciona sem mudar nada
   - uma execução antiga parada em `cost_limit` ou `time_limit` → `resume` libera mais um igual, como hoje
5. IF uma chamada de modelo passa 15 minutos sem escrever nenhuma linha, e sem nenhum comando dela rodando ou na fila, THEN the system SHALL encerrá-la e gravar `agent_idle`: `o agente ficou 15 minutos sem dar sinal`
   - 14 min 59 s → continua; um comando de 10 minutos, que é o prazo dele → continua; 2 horas escrevendo → continua
   - um comando rodando, ou na fila atrás de outro, não é silêncio: dois pedidos juntos, de 10 minutos cada → continua. Quando o último termina, os 15 minutos começam de novo
6. IF uma chamada passa de 400 usos de ferramenta THEN the system SHALL encerrá-la e gravar `agent_endless`: `o agente usou ferramentas 400 vezes sem terminar`
   - 400 → continua; 401 → encerra
7. WHEN uma chamada termina em `agent_idle` ou `agent_endless` THEN the system SHALL contá-la como visita do passo e tentar de novo sozinho, numa conversa nova
   - no mesmo passo, duas seguidas → `failed`, e a pessoa decide com `resume`
   - sem visita sobrando → segue `exhausted`, como hoje
   - a primeira travada segue sozinha: a visita conta, e a próxima é numa conversa nova, com o aviso e a `tree` de quem travou (só para o implementador); o planejador que travou não continua a conversa dele
   - os dois motivos contam juntos, em qualquer combinação: uma `agent_idle` e depois uma `agent_endless` seguidas, no mesmo passo, também param
   - `failed` vale antes de `exhausted`: se a segunda travada é também a última visita, a execução para em `failed`, e não na pergunta
   - um resultado de qualquer passo, uma espera que um agente aponta e uma resposta da pessoa zeram a conta; uma pausa, uma queda do condutor e outra falha não
   - a conta é de um passo só: a travada de outro passo começa a dele
   - `resume` tenta numa visita e conversa novas, com a conta zerada, e dá mais uma visita ao passo se as dele acabaram
8. IF um limite escrito não é um número maior que 0 THEN the system SHALL recusar `run`, `check` e `ticket` com 1, antes de gastar
   - `0`, `-1`, `"5"`, `null` → `limits: usd precisa ser um número maior que 0`, como hoje
   - `{}` → `limits: diga usd, minutes ou os dois; para não ter limite, apague o campo`
   - campo que não existe → `limits: campo desconhecido: <campo>`, como hoje
   - `ticket.limits` segue os critérios 1 a 4 e este; no lugar de `teto: US$ 1,50 e 10 min`, o comando diz a linha `limite:` do critério 1
9. The system SHALL manter os prazos dos programas: 600 s por item da prova, 600 s por comando do agente e 1800 s por script
10. WHEN o revisor aponta uma regra não cumprida THEN the system SHALL decidir a volta ao planejador pelas visitas que restam e, só para o limite que existe, também pelo saldo, como hoje

### S2: Uma onda com tickets prontos (P1)

A pessoa entrega a lista, e as entregas se juntam sozinhas na branch da onda. Nesta fatia, toda issue traz `ticket`.

**Acceptance Criteria**

11. WHEN a pessoa roda `wave check` THEN the system SHALL mostrar as partes, a ordem e o que cada `allows` libera, sem gastar nem gravar
    - a saída, com 0: `onda paralelo-3: 2 issues, da spec docs/spec.md`; depois, uma linha por issue, na ordem em que vão andar: `1. #46: critério 1` e `2. #47, depois de #46: critérios 3 e 2; libera: dados, login ou permissão`; por fim, `válido; a máquina e o login só são conferidos ao começar`
    - com uma issue só, `1 issue`; com três ou mais itens em `after` ou em `criteria`, `1, 2 e 3`; a cada vez, vai a primeira do arquivo cujas issues de `after` já foram
    - uma issue de `after` que não está na lista, mas que o Ovenbird já entregou e que está na branch de partida, sai na linha com ` (já na main)` depois do número, e conta como pronta na ordem (issue 115, parte 5, critérios 1 e 4)
12. IF o arquivo, a spec ou uma issue não serve THEN `wave check` e `wave start` SHALL sair com 1 e um erro por linha
    - o critério pedido é um número inteiro; um com letra, como `4a`, não pode ser pedido numa onda
    - o arquivo que não pode ser lido (issue 115, parte 1, critério 3 do ticket), e aí só sai este erro: `não consegui ler a onda: <arquivo> não existe`; `a onda <arquivo> não é um JSON válido: <motivo>`; `a onda precisa ser um objeto JSON`
    - o formato, com uma linha por erro, e aí só saem os erros dele: `campo desconhecido: <campo>`, e em `model` com a dica que os outros arquivos já dão; `falta o campo <campo>`; `version precisa ser 1`; `project precisa ser um texto`; `name só aceita letras minúsculas sem acento, números e hífen`; `spec precisa ser um caminho relativo dentro do repositório`; `issues precisa ser uma lista com ao menos uma issue`
    - o formato de cada issue, com `#46: ` antes do erro, ou `issues: o item 2: ` quando a issue não é certa, contando a partir de 1: `precisa ser um objeto`; `issue precisa ser como "#46"`; `criteria precisa ser uma lista de números inteiros a partir de 1, sem repetir`; `after precisa ser uma lista de issues como "#46", sem repetir`; `ticket precisa ser um texto`; `allows só aceita, sem repetir: dados, login ou permissão, dinheiro, dependência, roda sozinho, atualização automática, regra do repositório`
    - a lista (issue 115, parte 1, critério 4 do ticket): `#46 aparece mais de uma vez em issues`; `#47: #45 não está nesta onda`; `#46 e #47 esperam uma pela outra`; `#46, #47 e #48 esperam umas pelas outras`; `#46 espera por ela mesma`; nesta ordem, e com issue repetida as voltas não são procuradas; e, para uma issue de `after` fora da lista que não está na branch de partida, `#47: #45 não está nesta onda nem na main: <o que se viu>`, ou, quando não dá para saber se foi entregue, `#47: #45 não está nesta onda, e não deu para conferir se já foi entregue: <motivo>` (issue 115, parte 5, critério 2)
    - a spec (issue 115, parte 1, critério 5 do ticket): `a spec <arquivo> não está aprovada`; `#46: a spec <arquivo> não tem o critério 99`; `#46: o critério 2 aparece mais de uma vez na spec <arquivo>`; `a spec <arquivo> não tem critérios numerados em ## Criteria`; `a spec <arquivo> não existe no commit <os 12 primeiros> de <repositório>`
    - a spec está aprovada se a primeira linha que começa por `**Approved**:`, antes do primeiro título de nível 2 e fora de bloco de código, segue com uma data `AAAA-MM-DD` que existe no calendário, um hífen entre espaços e `user: "…"`, com algo entre as aspas; `pendente` é recusado; uma aprovação dentro de um comentário HTML, inteira ou em parte, conta como se o que está nele não existisse; uma marca de comentário entre crases, ou que não fecha no parágrafo em que abriu, é texto, e não esconde a aprovação (issue 115, parte 4, critérios 1 e 3 do ticket)
    - um critério da spec é uma linha `<número>. <texto>` sem recuo, fora de bloco de código, numa seção `## Criteria`; se há mais de uma seção com esse nome, valem todas; um número dentro de um comentário HTML não conta nem repete, e um critério cujo texto está só num comentário HTML não é critério. Um comentário que começa a linha e nunca fecha esconde tudo o que vem depois; um aberto no meio de um parágrafo que não fecha nele é texto (issue 115, parte 4, critério 2 do ticket)
    - o projeto (issue 115, parte 1, critério 6 do ticket): `não há uma configuração com o nome <nome>`; `projeto: base: <base> não é um commit de <repositório>`; a ordem é a dos erros da lista, depois os do projeto, e a spec só é lida se o projeto serve; e, na spec, a aprovação vem antes dos critérios. Um projeto que não pode ser lido dá os erros que `check` já dá; `project` é primeiro um nome configurado e só depois um caminho, a partir da pasta do arquivo da onda
    - argumentos errados saem com 2, e não com 1: `falta o comando da onda: check ou status`; `comando da onda desconhecido: foo`; `esperava 1 argumento(s) e recebi 0`; `esperava 1 argumento(s) e recebi 2`
    - do projeto, com a ordem lista, projeto, branches da onda, fluxo da onda, spec e tickets: com o projeto errado, nem o fluxo nem a spec são lidos; com o fluxo errado, a spec ainda é, e os tickets só são lidos se o projeto e o fluxo servem. Saem com o projeto `projeto: repository precisa ser a raiz do repositório, e não uma pasta de dentro dele: <pasta>` e os erros de `wave`: `projeto: wave precisa ser um objeto`, `projeto: wave: falta o campo flow`, `projeto: wave: flow precisa ser um texto`, `projeto: wave: campo desconhecido: <campo>` (issue 115, parte 2, critérios 1 e 4 do ticket)
    - do fluxo da onda: `falta o fluxo da onda em <arquivo>`, só quando o projeto não tem `wave`; os erros de `ovenbird check <fluxo.json>`, com `fluxo da onda: ` antes; `fluxo da onda: precisa de um passo que aprova o ticket` e `fluxo da onda: precisa de um passo que entrega numa branch` (issue 115, parte 2, critério 2 do ticket)
    - dos tickets, depois de tudo o mais (issue 115, parte 3, critérios 1 a 3 e 5 do ticket): `#46: não consegui ler o ticket: 46.md não existe`; `#46: o ticket está vazio: 46.md`; `#46: ticket: falta a seção ## Cases`; `#47: o ticket 46.md já é o da #46`; `#47: o ticket depende de #45, que não está em after na onda`; e, como aviso com saída 0, `#47: novoNome ainda não existe na main; será conferido quando #46 ficar pronta`, que só sai se não há nenhum erro
    - o `after` de um ticket da onda só aceita `#N`: `dono/repositório#N` e o nome de uma execução são recusados; com issue repetida na lista, ele não é comparado
    - das branches (issue 115, parte 5, critérios 2 e 3): a issue de `after` fora da lista sai com `nem na <partida>: <o que se viu>`, ou com `e não deu para conferir se já foi entregue: <motivo>`; `#45 não está nesta onda` só sai quando o projeto não pode ser lido, não tem commit de partida ou não aponta para a raiz do repositório. Das branches que ocupam o nome da onda, só as do repositório contam, e não as do remoto: `já existe uma branch chamada onda em <repositório>, e o git não aceita outra que comece por onda/; troque o nome dela`; e `já existe a branch onda/<nome> em <repositório>; troque o nome da onda`, com a que existe, também para uma branch dentro de `onda/<nome>/`. Outra onda aberta no mesmo repositório é conferida por `wave start`, que ainda não existe
13. WHEN a pessoa roda `wave start` THEN the system SHALL copiar a spec, as issues e os tickets, criar `onda/<nome>` na ponta da branch de partida e começar sem outra pergunta
    - `a onda <nome> começou, com <n> issues, na branch onda/<nome>`
    - a issue muda no GitHub depois → vale a cópia
14. The system SHALL calcular o estado da onda só dos eventos, e decidir o próximo ato em código
    - a issue 115, parte 6, cobre a primeira metade: o estado sai só dos eventos, em `wave status`; a segunda metade é a parte 11
    - a issue 115, parte 11, decide o próximo ato em `nextWaveAct`, uma parte por vez, e nenhum comando a usa ainda (o condutor vem depois, e andar em paralelo é o critério 15)
    - os sete atos: `start`, `wait`, `approve`, `join`, `aside`, `pause` e `end`
    - o motivo de ficar de lado: `espera uma resposta no passo <passo>: <pergunta>`, `parou no passo <passo> (<reason>): <detail>` (sem `detail`, termina no parêntese), `espera outra execução: <motivo>`, `o ticket não passa mais: <erros, separados por "; ">`, `a execução foi cancelada`, `a execução terminou sem entrega`, `a execução não pode ser lida: <motivo>` e `a execução não existe mais`
    - pausam a onda, e não largam a parte: `usage_limit`, `paid_credits`, `free_limit`, `checks_failing` e `agent_unavailable`, em qualquer passo
    - até existirem os critérios 21 e 23, as falhas técnicas, `interrupted`, `cost_limit`, `time_limit` e as perguntas põem a parte de lado
15. WHILE há mais de uma parte pronta para começar the system SHALL rodá-las ao mesmo tempo, dentro das vagas de `machine.json`, na ordem do arquivo
    - duas partes cujos tickets citam o mesmo arquivo → uma depois da outra
    - uma parte só começa quando todas as partes de cada issue do seu `after` entraram
16. WHEN uma execução da onda é provada THEN the system SHALL avançar `onda/<nome>` até a entrega dela, sem rede e sem tocar na branch de partida
17. WHILE uma execução está entre `deliver` e a entrada na branch da onda the system SHALL segurar a trava de entrada no processo dela, e avançar só se a entrega contém a ponta de hoje
    - a ponta andou antes da vez → prova de novo na ponta de hoje, com a trava, e entra
    - a revisão manda voltar ao plano, ou o condutor cai → a trava é solta
    - o condutor cai com a branch da entrega já criada, e outra entra no meio → ao voltar, prova de novo na ponta de hoje e entrega em outra branch. Fora da onda, uma branch que já nasceu continua sendo entregue como está
    - o condutor cai depois de avançar e antes de gravar → ao voltar, acha a própria entrega dentro da branch da onda e grava; não entra duas vezes
    - `delivered` só é gravado depois do avanço: não existe entrega da onda pronta e fora dela
18. IF a branch da onda está aberta numa pasta, ou andou sem ser pela onda, THEN the system SHALL parar a onda antes de avançar
    - `a branch onda/<nome> está aberta em <pasta>; mude de branch lá e rode ovenbird wave resume <nome>`
    - `a branch onda/<nome> tem <n> commits que não são da onda; para seguir com eles: ovenbird wave resume <nome>`
    - `wave resume` com commits da pessoa → roda ali os casos de tudo o que já entrou e os testes do projeto; passou, segue dessa ponta; falhou, continua parada e diz o que falhou
    - uma entrega sumiu da branch → recusa, e mostra o commit para onde voltar
19. IF o condutor da onda cai THEN `wave status` SHALL mostrar `failed (interrupted)`, e `wave resume` SHALL continuar sem repetir execução nem entrega
    - a issue 115, parte 6, cobre a primeira metade: `wave status` mostra `failed (interrupted)` quando ninguém segura a trava; `wave resume` fica para uma parte seguinte
    - caiu entre criar a execução e gravar → acha a execução pelo campo `wave` dela
20. WHEN a pessoa roda `answer`, `resume`, `cancel`, `reprove` ou `publish` numa execução da onda THEN the system SHALL recusar com 1: `esta execução é da onda <nome>; use ovenbird wave`
    - `wave cancel` encerra as execuções, e guarda a branch da onda e as entregas; fica para uma parte seguinte
    - vale também para `resume --now` e para `publish` com e sem destino, sem gravar nem enviar nada, e é a primeira recusa: vem antes da máquina, de `--seen` e do estado
    - `status <execução>` mostra `onda: <nome>, parte <parte>` logo depois de `estado:`, e o `--json` traz `wave`; a issue 115, parte 7, cobre tudo isso

### S3: Nenhuma parada à toa (P1)

Depende da S2.

**Acceptance Criteria**

21. WHEN uma execução da onda cai numa falha técnica da tabela THEN the system SHALL retomá-la sozinho, até 3 vezes por execução
    - espera 1 minuto antes da primeira, 5 antes da segunda e 15 antes da terceira
    - a mesma falha no mesmo passo, duas seguidas → de lado; a quarta falha técnica, mesmo diferente → de lado
    - em `agent_idle` e `agent_endless`, a retomada sozinha só começa depois das duas travadas seguidas do critério 7; cada `resume` pode dar mais uma visita ao passo
    - antes de largar por `agent_broken`, faz o pedido mínimo; ele também falha → é `agent_unavailable`, da onda inteira, e a parte não perde tentativa
    - rede fora por 10 minutos, com três partes andando → as três continuam; por mais de 21 → a onda para, e nenhuma vai para o lado
22. WHEN a onda responde a uma execução THEN the system SHALL gravar `by: "wave"`, sem liberar visita extra nem zerar visitas, falhas seguidas ou provas refeitas
    - o planejador pergunta na terceira visita → não há quarta, e a parte fica de lado
    - a pessoa responde fora da onda → libera mais uma visita, como hoje
23. WHEN uma execução da onda para num passo de pessoa THEN the system SHALL seguir a tabela da Shape, linha por linha, e nunca aceitar caso sem prova
    - uma parte bate no limite que a pessoa configurou → fica `held`, não é retomada sozinha, e as que não dependem dela seguem: `a 46 chegou ao limite de US$ 5; para liberar mais um igual: ovenbird wave answer <onda> 46 more`
    - um ticket que a pessoa entregou e se contradiz → de lado, sem reescrever; até a S4 existir, todo ticket é assim
24. WHEN uma parte fica de lado THEN the system SHALL gravar o motivo, a evidência e onde está o trabalho, e seguir com toda parte que não depende dela
    - as que dependem → `espera a 46, que ficou de lado`
    - sem nada mais que possa andar → a onda termina, e avisa uma vez
25. WHEN um agente responde `choice` THEN the system SHALL exigir as opções, a mais fácil de desfazer e o que ela muda, e decidir por ela só se nenhum item sai, é adiado ou trocado e nada toca no que `allows` não libera
    - o que o agente chama de fácil, mas toca em dados → de lado
    - decidida → aparece no resumo em `escolhi por você`, com a outra opção
    - fora da onda → `choice` pergunta à pessoa, como `missing` hoje
26. WHEN a pessoa roda `wave answer <onda> <parte> retry [texto]` THEN the system SHALL tentar a parte outra vez, da ponta de hoje, com o texto e as tentativas do começo
    - `more` numa parte `held` → continua do mesmo passo, com mais um limite igual; em outra parte → recusa com 1
    - `drop` → a parte sai da onda, e o que depende dela continua sem poder andar
    - onda publicada ou cancelada → recusa com 1

### S4: O ticket nasce da spec aprovada (P1)

Depende da S2, da S6 (o `auditor`) e da Q2.

**Acceptance Criteria**

27. WHEN a onda escreve o ticket de uma parte THEN the system SHALL conferir em código que `covers` é igual aos itens da parte, que cada critério do ticket cita ao menos um deles, e que cada item é citado
    - falta `T9-C3` → volta a quem escreveu, com `falta cobrir T9-C3`
    - um critério sem item, ou com um item de outra parte → volta, com `o critério 4 não vem de nenhum item desta parte`
28. WHEN o ticket passa no critério 27 THEN outra conversa SHALL lê-lo contra o texto da spec e da issue, e apontar item enfraquecido, trocado ou inventado
    - apontou → volta a quem escreveu, nas mesmas voltas; acabaram → de lado
    - o código não sabe se o sentido bate; por isso o resumo mostra item, critério e caso, lado a lado
29. IF o ticket, ou depois a mudança pronta, toca num risco que `allows` não libera THEN the system SHALL pôr a parte de lado, sem juntar
    - `mexe em dados (<arquivo>), e a onda não previu isso`
    - o código procura nomes e padrões, e não vê, por exemplo, um `fs.rmSync` num arquivo comum. Por isso o `auditor` também diz em que risco a mudança toca, e isso basta para pôr de lado
    - liberado → segue, e o resumo marca o arquivo; nada notado → o resumo diz `nenhum risco notado`, e não "sem risco"
30. WHEN o ticket passa nos critérios 27 a 29 THEN the system SHALL aprová-lo como `by: "wave"`, congelar o esperado e usar o caminho completo

### S5: O modelo forte divide (P1)

Depende da S4. A decisão de dividir é dele; conferir e executar é do código.

**Acceptance Criteria**

31. WHERE a execução é da onda, quem escreve o ticket e quem planeja SHALL poder responder `split`, antes de começar ou no meio
    - o caso das issues 46 e 47: quem escreve divide cada uma em duas → as partes começam sem nenhuma pergunta
    - `wave start` recusa um fluxo da onda sem destino para `split`; fora da onda, um fluxo sem ele continua válido, e o papel não recebe a opção
32. WHEN chega uma divisão THEN the system SHALL aceitá-la só se cada item está em exatamente uma parte, nenhuma está vazia, nenhum item é novo e as dependências não fecham um círculo
    - com menos de duas partes → não é divisão, e é recusada
33. WHEN uma divisão é aceita THEN the system SHALL seguir a ordem do modelo: partes sem `after` entre si andam ao mesmo tempo, as outras esperam
    - quem dependia da issue espera todas as partes dela
    - no meio de uma execução → ela é encerrada, e o código já escrito fica guardado
34. IF a divisão deixaria a issue com mais de 4 partes finais THEN the system SHALL recusá-la, e a parte segue inteira
    - uma parte pode ser dividida de novo; com um item só, não
35. IF a divisão não passa THEN the system SHALL devolvê-la ao modelo com o erro, contando como tentativa
    - tirar, adiar ou trocar um item não é divisão: é `choice`, e fica de lado
52. WHEN a onda escreve o ticket de uma parte THEN the system SHALL exigir de quem escreve, antes de qualquer código, três respostas com o motivo: a mudança é pequena? tem um escopo só? preserva o que já funciona?
    - três "sim" → segue
    - não é pequena, ou tem mais de um escopo → a resposta é `split` (critérios 32 a 35)
    - o ticket traz trabalho vizinho, refatoração de oportunidade ou algo novo que ninguém usa ainda → esse trabalho sai do ticket, nas mesmas voltas de escrita
    - mudar o que a spec manda mudar não fere "preserva"; mudar outra coisa que hoje funciona, sim → sai do ticket
    - não é pequena, mas tem um item só ou a issue já tem 4 partes → segue inteira, e o resumo diz o motivo
    - nenhum número de casos, linhas ou arquivos decide. O código confere só que as três respostas e os motivos vieram, e quem lê desconfiado (28) recebe as respostas e pode contestá-las
    - um ticket que a pessoa entregou não passa por aqui: ela já o leu
53. IF uma parte ficaria de lado por falta de avanço THEN the system SHALL fazer antes as três perguntas a quem planeja, uma vez por parte, com a evidência da falha
    - algum "não" que pede divisão → divide, e as partes partem da ponta de hoje, com tentativas próprias
    - três "sim", ou não dá para dividir → de lado, com as respostas junto da evidência
    - falta de avanço é tentativa esgotada, falha repetida ou o mesmo defeito duas vezes. Falha técnica, decisão da pessoa, risco não previsto e limite não passam por esta pergunta

### S6: Uma segunda revisão antes de entrar (P1)

Depende da S2. O papel novo se chama `auditor`.

**Acceptance Criteria**

36. WHEN a primeira revisão não acha defeito numa execução da onda THEN the system SHALL chamar o `auditor`, em conversa nova, antes de `deliver`
    - ele recebe o pedido, a mudança e a prova, sem o plano e sem o que o primeiro disse
    - o modelo dele é escolhido em `roles.auditor`; `wave start` recusa um projeto sem ele, ou cujo fluxo da onda chegue a `deliver` sem passar pelo `auditor`
37. WHEN o `auditor` aponta defeitos THEN the system SHALL rodar o programa de cada um, e só o que falhar diante do condutor volta ao planejador
    - o caso da issue 45: a primeira revisão passa, a segunda mostra dois defeitos → conserta, prova, as duas revisões de novo, e entra, sem nenhuma pergunta
38. WHEN um conserto termina THEN the system SHALL rodar de novo os programas dos defeitos já confirmados, antes de pagar outra revisão
39. IF o mesmo defeito volta duas vezes seguidas, ou acabam os três planos, THEN the system SHALL seguir o critério 53 e, se não divide, pôr a parte de lado, com o programa e o que ele imprimiu
    - notas e testes que faltam não voltam nem param: vão para o resumo

### S7: O fim da onda (P1)

Depende da S3 e da S6.

**Acceptance Criteria**

40. WHEN uma onda termina com mais de 3 entregas THEN the system SHALL rodar na ponta os casos de todos os tickets e os testes do projeto, e chamar o `auditor` sobre a mudança inteira
    - 3 entregas → não roda; 4 → roda
41. IF a auditoria mostra um defeito com programa THEN the system SHALL criar uma parte de conserto, uma vez por onda, em que o programa de cada defeito é o caso que falha hoje
    - depois do conserto → só os casos, os testes e os programas dos defeitos rodam de novo
    - ela não cobre itens, e por isso não passa pelo critério 27 nem se divide; os casos das entregas anteriores precisam continuar passando
    - continua → a primeira linha do resumo diz `ATENÇÃO: há defeito conhecido nesta onda`
42. WHEN a onda termina THEN the system SHALL gravar `resumo.md`, nesta ordem: defeito conhecido, o que entrou, o que ficou de lado e por quê, `escolhi por você`, riscos liberados, notas e testes que faltam, gasto e tempo
    - cada item aparece ao lado do critério e do caso que o provam
    - nenhuma entrega → `nada entrou nesta onda`
43. WHEN a onda termina, para ou falha THEN the system SHALL avisar uma vez na área de trabalho, e nunca por parte
44. WHILE a onda espera a pessoa `ovenbird pending` SHALL mostrar cada parte de lado ou parada no limite, com o motivo e os comandos que valem para ela, e a onda pronta para publicar
    - as execuções de dentro não aparecem soltas
45. WHEN a pessoa avalia com `wave review` THEN the system SHALL contar a onda como uma entrega só na sequência de dez
    - o que o próprio Ovenbird consertou não é ajuste manual; um commit da pessoa na branch da onda é
    - uma parte de lado não quebra a sequência; uma onda recusada, sim; uma onda sem entrega não conta
46. WHEN a pessoa roda `wave publish` sem destino THEN the system SHALL mostrar a branch, os commits, o texto e, se a branch de partida andou, `a main andou <n> commits depois da prova desta onda`
47. WHEN a pessoa roda `wave publish <onda> <dono/repositório>` THEN the system SHALL enviar só a branch da onda e abrir um PR
    - `Closes #N` só para a issue com todas as partes juntadas
    - o texto não leva caminho da máquina, como o de hoje
    - repetido → continua de onde parou, sem abrir outro PR
48. The system SHALL mostrar em `wave status` o gasto e o tempo por parte e da onda, sem nunca parar pela soma da onda

### S8: O limite de uso do plano para a onda uma vez só (P2)

Depende da issue 41 e da Q3. Este limite é do plano da pessoa, e não um orçamento.

**Acceptance Criteria**

49. IF uma execução da onda para em `usage_limit` THEN the system SHALL não começar outro agente daquela família de modelo, deixar provas e entregas terminarem, e mostrar `waiting (usage_limit)` com a hora da volta
50. WHEN a pessoa roda `wave resume` THEN the system SHALL retomar todas as partes paradas, com um comando
    - o limite não conta como tentativa nem como retomada técnica
51. IF o programa passa a usar crédito pago THEN the system SHALL encerrar os agentes e parar a onda, e só `wave resume` a continua

## Issues

| Ordem | Issue | Critérios | Precisa de |
| --- | --- | --- | --- |
| 1 | Limite de custo e de tempo opcional, e perceber a chamada parada | 1-10 | a issue 40 juntada, porque as duas mexem em `src/agent.ts`; nada da onda. A issue 108 espera por esta |
| 2 | Onda com tickets prontos, e o fluxo dela | 11-20 | 1 |
| 3 | Tabela de paradas e retomada sozinha | 21-26 | 2 |
| 4 | Segunda revisão | 36-39 | 2 |
| 5 | Ticket a partir da spec | 27-30 | 3, 4 |
| 6 | Divisão, e a pergunta sobre o tamanho | 31-35, 52, 53 | 5 |
| 7 | Auditoria, resumo, avaliação e publicação | 40-48 | 3, 4 |
| 8 | Limite de uso do plano | 49-51 | 2 e a issue 41 |

**A 1 pode sair primeiro e já resolve a parada da issue 40**, depois que a pessoa apagar `limits` do `claude.json` do projeto. Até a 4 existir, uma onda anda só com o revisor de hoje. O `auditor` é também quem aponta risco no critério 29, e por isso a 5 depende dela. Até a 6 existir, uma parte que travou vai direto para o lado. Até a 7 existir, a pessoa publica a branch da onda à mão.

Da terceira onda do Paralelo, só a issue 41 é necessária, e só para a 8. A 44 (`reprove`) não é, porque a segunda revisão vem antes da entrega. A 46 e a 47 também não, porque quem espera é o condutor da onda; elas continuam úteis fora dela.

## O que não dá para desfazer

- **O gasto.** Sem limite, o que uma issue ruim consumiu do plano não volta.
- **O PR aberto e o merge na `main`** são da pessoa. O merge se desfaz com outro commit, e a onda inteira sai junto. Use merge comum, e não squash: o squash junta tudo num commit só.
- **A mudança em si**, quando ela roda e mexe em dados de verdade. Por isso `allows`.

A branch da onda, os tickets e as execuções ficam na máquina e podem ser apagados.

## Out of scope

| Excluded | Why |
| --- | --- |
| Teto de gasto ou de tempo por onda | o dono do projeto o tirou |
| A tela que liga e desliga os limites | é a issue 108; aqui ficam só os campos |
| Juntar sozinho na `main` | depende da Q1; a visão pede dez entregas aceitas antes |
| Dividir fora da onda | fora dela não há quem conduza as partes; `split` não é oferecido |
| Caminho curto dentro da onda | a segunda revisão pede o completo; medir antes de abreviar |
| Onda em mais de um repositório, ou duas abertas no mesmo | começa pelo caso que existe |
| Trazer sozinho a `main` nova para dentro da onda | o critério 46 avisa. A pessoa pode juntá-la na branch da onda, e o critério 18 confere |
| Um agente resolver conflito de git | a parte recomeça da ponta de hoje |
| Escolher as issues ou escrever a spec | prioridade e produto são da pessoa |
| Mostrar a onda na janela | outra fatia; o `--json` já traz os dados |
| Transformar o que deu errado em regra | é a D8 do desenho |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Nada configurado | nenhum limite vale, dentro e fora da onda, e o `setup` não grava nenhum | leitura do Claude: ele disse que "nenhum" é uma opção, e não qual é o padrão (Q5) | y |
| Limite configurado, dentro da onda | a parte espera a pessoa, e as outras seguem | leitura do Claude: retomar sozinho anularia o limite que ela pôs (Q5) | y |
| Limite de `ovenbird ticket` | opcional do mesmo jeito, e o padrão é nenhum | ele não falou deste limite, e já tinha aprovado o de US$ 1,50. São no máximo 5 chamadas por comando (Q5) | y |
| Tetos novos | 15 min sem sinal, 400 usos de ferramenta, 3 retomadas, 1 ticket refeito, 4 partes, 1 recomeço | partem do que foi medido, com folga; mudam com os dados das primeiras ondas (Q5) | y |
| Segunda revisão só na onda | fora dela, nada muda | custa até US$ 1,96 por vez, e fora da onda a pessoa já olha cada entrega (Q5) | y |
| Item em exatamente uma parte | exigir, em vez de "ao menos uma" | com repetição, o fim não é garantido; o item fica na parte que o completa (Q5) | y |
| O que o condutor decide sem a pessoa | ticket dentro da spec e escolha fácil de desfazer | é a resposta da Q2 | y |
| Quem junta | a pessoa, uma vez por onda | é a resposta da Q1 | y |
| Quem retoma no limite do plano | a pessoa, uma vez por onda | é a resposta da Q3 | y |
| Como a onda conta | uma entrega | é a resposta da Q4 | y |
| Limite de custo e de tempo por execução | opcional: só custo, só tempo, os dois ou nenhum | decisão do dono do projeto | y |
| Quem decide dividir | o modelo forte, com a ordem das partes, sem perguntar | decisão do dono do projeto | y |

**Open questions:** none - as cinco foram respondidas; as opções que não foram escolhidas estão em Answers.

## Answers

As frases são do dono do projeto, em 30/12/2026. As quatro primeiras chegaram copiadas pelo servidor, e não são a aprovação desta spec. As cinco perguntas foram respondidas juntas, num cartão: "Aprovar e publicar a spec". Ao lado da opção, ele dizia: "Valem as cinco recomendações. Faço o PR só de documentos, o merge se o CI passar, e abro as 8 issues. Nenhum código ainda."

- Orçamento por onda: "Escreva a spec desta mudança por favor. Esquece orçamento por onda tira essa trava." - criteria 48 / Out of scope
- Dividir uma issue: "Se o modelo forte decide que precisa dividir uma issue em duas, não precisa de mim se não for uma decisão de produto. Ele pode dividir e priorizar ela trabalhando nela em sequência ou em paralelo. Da forma que achar melhor" - criteria 31, 32, 33, 35 / Assumptions
- Limite por execução, 3h13, **substituída pela seguinte**: "Sobre limite de custo e tempo. Pode remover. A gente vai bater nele o tempo todo na construção das telas." - Assumptions
- Limite por execução, 3h22, a que vale: "O limite de custo e tempo precisa ser opcional. Podemos ter. Só limite de custo, só limite de tempo, os dois ou nenhum" - criteria 1, 2, 3, 4, 8 / Assumptions
- Q1, onde as entregas se juntam: "Aprovar e publicar a spec" - numa branch da onda, e a pessoa publica uma vez; criteria 16, 17, 47. Não escolhidas: direto na `main`, com testes, revisões e CI verdes, em que um erro pode chegar lá antes de ela ver; um sim por merge
- Q2, o que a onda decide sozinha, dentro da spec aprovada: "Aprovar e publicar a spec" - aprova os tickets e faz as escolhas fáceis de desfazer; criteria 25, 30. Não escolhidas: pôr de lado toda escolha que muda o que a pessoa recebe; aprovar todos os tickets antes de começar
- Q3, quem retoma quando o limite de uso do plano volta: "Aprovar e publicar a spec" - a pessoa, com um comando para a onda; criterion 50. Não escolhida: a onda, na hora informada, porque os termos não dizem se isso é uso comum
- Q4, como a onda conta nas dez entregas: "Aprovar e publicar a spec" - uma onda, uma entrega; criterion 45. Não escolhida: cada entrega contar
- Q5, as leituras e os números novos: "Aprovar e publicar a spec" - valem, e mudam com os dados das primeiras ondas; criteria 1, 5, 6, 8, 21, 23, 34, 36. Não escolhida: no máximo 2 partes por issue, que baixaria o pior caso de 248 para 124 chamadas

- Tamanho de uma mudança, depois da aprovação: "Sobre a issue ruim eu penso que aqui cabem as regras de tamanho do Akita. Lembra disso? Ele usa nos projetos opensource dele" e "Quando me referi a tamanho não era tamanho fixo em si. Era exatamente o "Small, scoped, behavior-preserving changes"" - criteria 52, 53. Como aplicar a frase é leitura do Claude: perguntar antes do código, e de novo quando a issue trava

## Differences from the source

None - o pedido não traz tela nem desenho a seguir

## Sources

- Pedido do dono do projeto, 30/12/2026, repassado: "Uma fábrica que para a produto tempo todo é prejuízo. Pq tanta dificuldade em dar autonomia pra ferramenta decidir? Precisamos mudar este desenho." e "Manda para o Ovenbird" - binding - o objetivo; o detalhe dos cinco pontos foi aprovado com esta spec
- As frases de Answers - binding - sem orçamento por onda, limite por execução opcional, e o modelo forte divide
- Issue 108, a tela de ajustes, lida em 30/12/2026 - binding - vai ler e gravar os campos da door 1; os critérios 11 e 12 dela pedem o mesmo
- [visao.md](../../../docs/visao.md), [design.md](../../../docs/design.md) e [AGENTS.md](../../../AGENTS.md) - binding - decisões D1 a D9 e as regras do repositório
- Specs [Paralelo](../paralelo/plan.md), [Entrega](../entrega/plan.md), [Caminho curto](../caminho-curto/plan.md) e [Conversa](../conversa/plan.md) - binding - o que já foi aprovado e o que esta mudaria
- [AGENTS.md do ai-memory](https://github.com/akitaonrails/ai-memory/blob/main/AGENTS.md), lido em 2026-12-30 - binding - "Small, scoped, behavior-preserving changes. No adjacent feature work, no opportunistic refactors, no speculative abstractions or new public surface without a shipped caller, persisted data, or an explicit requirement."
- Registros de 24 execuções na máquina do dono do projeto, só leitura, em 30/12/2026 - binding - gastos, silêncios e paradas citados
