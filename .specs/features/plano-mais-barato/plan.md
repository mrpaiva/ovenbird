# Plano mais barato

**Approved**: 2026-12-30 - user: "Aprovo a spec da issue 30 com as quatro recomendações, e publicar a spec."
**Settled mid-build:** 2026-12-30: nos critérios 4 e 7, a hora dos 55 minutos é a da última escrita na saída em que o modelo falou, e não a da resposta do planejador; o 4 ganha a espera que o planejador apontou, a saída de um trecho que falta, e diz que a janela pode vir de qualquer saída da conversa. Na S1, a árvore do começo de um trecho que falta ou não pode ser lida abre outra conversa, e não para a execução; numa visita interrompida cuja árvore do começo não pode ser lida, a conversa nova parte da pasta como está agora, e essa é a árvore que `step_started` grava; a pasta que não pode ser lida agora continua a parar uma visita nova com `copy_broken`; e um arquivo que a pessoa mudou durante uma parada, e que voltou ao que era antes do plano seguinte, não aparece na lista.
**Review:** [review.md](review.md)
**Fix pass:** pendente
**Break the plan:** round 1 - critical: 1, high: 4, todos aceitos - crítico: a lista de arquivos mudados olhava só o último plano, e no terceiro diria que um arquivo velho estava atual; agora ela junta tudo desde o começo da conversa, e o texto não afirma mais que o resto não mudou (2). Altos: uma resposta antiga da pessoa se perdia na conversa continuada (3); os critérios 4 e 7 se contradiziam depois de uma queda (7); a medida da S1 não contava as voltas nem os acertos (14); a medida da S2 não distingue um ganho de 13% do acaso (13, Q2). O primeiro resultado esperado da issue fica atendido só em parte, e isso passou para a Q2

Issue [30](https://github.com/mrpaiva/ovenbird/issues/30). Código lido em `1f3c671`. Medidas dos registros de 2026-12-30.

## Problem

O plano é a etapa mais cara. Em 24 execuções de verdade, sem os dois exemplos, os agentes gastaram cerca de US$ 118, e US$ 57,90 foram de plano: 40,99 no primeiro e 16,92 nos refeitos. Quem paga é o dono do projeto, em dinheiro ou em limite do plano de uso.

**O primeiro plano custa pelo que lê, e não pelo que muda.** A correlação do gasto com as linhas lidas é 0,98; com as linhas mudadas em `src/`, 0,39. Na `dh5og6`, 19 linhas mudadas em `src/` custaram 4.422 linhas lidas e US$ 1,58.

**O plano refeito começa do zero.** Na `0jhyk4`, o segundo plano leu 6.462 linhas; 4.282 eram iguais às que o primeiro tinha lido 4 minutos antes. Custou US$ 2,57.

Quando isto ficar pronto, o planejador que volta continua de onde estava e lê só o que mudou, e o primeiro plano segue como hoje, porque a S2 ficou para depois (Q2). A pessoa vê o gasto do planejador cair no `status`, sem mais voltas.

### Medidas

**Fato**, dos eventos e das saídas. O preço por token foi deduzido e refaz ao centavo todos os planos com Opus: por milhão, 8 para escrever no cache, 0,20 para reler, 20 para a saída.

| | Primeiros planos (24) | Refeitos (12) |
| --- | --- | --- |
| Gasto | US$ 40,99 | US$ 16,92 |
| Pôr texto novo na conversa (escrita de cache) | 71% | 71% |
| Reler a conversa a cada volta | 4% | 4% |
| Escrever, com o raciocínio | 25% | 25% |
| Voltas ao modelo | 3 a 7 | 1 a 6 por trecho |

| Execução | Plano | US$ | Escrita / leitura de cache / saída, em mil tokens | Voltas | Arquivos e linhas lidos | `src/` mudado |
| --- | --- | --- | --- | --- | --- | --- |
| `1989hp` | 1 | 0,65 | 57 / 141 / 8 | 5 | 13 e 921 | 12 |
| `2kyc8q` | 1 | 0,78 | 65 / 88 / 12 | 4 | 15 e 1.501 | 12 |
| `dh5og6` | 1 | 1,58 | 149 / 384 / 16 | 6 | 26 e 4.422 | 19 |
| `k3b63h` | 1 | 1,98 | 190 / 401 / 19 | 5 | 30 e 5.104 | 180 |
| `lpgbai` | 1 | 2,84 | 240 / 717 / 39 | 6 | 34 e 6.817 | 292 |
| `0jhyk4` | 1 | 3,11 | 297 / 557 / 31 | 5 | 45 e 8.585 | 177 |
| `0jhyk4` | 2 | 2,57 | 239 / 705 / 26 | 6 | 34 e 6.462 | |
| `0jhyk4` | 3 | 0,71 | 65 / 58 / 9 | 2 | 3 e 372 | |
| `q7vebd` | 1 | 3,68 | 329 / 564 / 47 | 5 | 41 e 9.584 | em andamento |
| `q7vebd` | 2 | 3,01 | 272 / 833 / 33 | 6 | 38 e 7.172 | |

- Quase tudo é lido inteiro: `src/`, testes, documentos e specs, sem `offset` nem `limit`, em 87% das leituras.
- O testador já tinha visto, na mediana, metade do texto que o planejador leu (de 13% a 83%).
- Nos tickets que preveem os arquivos, a mediana de 42% das linhas lidas estava neles (de 12% a 88%).
- 9 execuções refizeram o plano, 12 vezes: 7 por defeito da revisão e 5 porque o código parou no meio. Passaram de 0,4 a 16 minutos entre um plano e o começo do seguinte.

**Estimativa**, com os tokens e os preços acima, nos 11 planos refeitos que terminaram:

| | US$ |
| --- | --- |
| Do zero, como foi | 16,44 |
| Continuando, com o cache vivo | 11,92, ou 28% menos |
| Continuando, com o cache vencido | 29,91, e mais caro que recomeçar em todos os 11 |
| Só o plano 2 da `0jhyk4`: do zero, vivo, vencido | 2,57, 1,65 e 3,91 |

Os registros mostram os dois casos. Retomada 26 minutos depois, a `lpgbai` releu 105.678 tokens do cache. Retomada 2 h 37 min depois, a `q2v1qj` não achou nada no cache e pagou de novo os 84.301.

### As opções da issue, contra as medidas

| Opção | Decisão | Por quê |
| --- | --- | --- |
| aproveitar o que o testador leu | não | o caro é pôr o texto na conversa do planejador, e colado ele custa o mesmo que lido. Só pouparia voltas, que são 4% |
| aproveitar os arquivos previstos | em parte | o ticket já os cita, e o planejador já os lê; eles viram o começo da leitura |
| modelo mais barato em mudança pequena | já existe | o caminho curto usa Sonnet, à metade do preço, em dois planos medidos. Dois casos não bastam para alargar |
| plano mais curto, ou nenhum | não | o texto do plano é perto de 5% do gasto, e é o que faz o modelo barato acertar |
| limite só para o plano | não | seis chamadas de plano refeito foram cortadas por limite depois de US$ 0,37 a 1,24, sem entregar plano; e a issue 114 torna o limite opcional |
| **ler menos** | é a escolhida, e fica para depois (Q2) | metade do gasto do primeiro plano é ler arquivo. A parte que não é regra nem está no plano vale 26%: é o teto do ganho, e metade dele daria 13% |

O ganho esperado no primeiro plano é modesto: 13% são uns US$ 0,22 por execução. **O primeiro resultado que a issue espera, o gasto acompanhar o tamanho da mudança, fica atendido só em parte.** Nenhuma opção medida o atende sem risco para a qualidade.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Plano feito sobre código velho | a mensagem lista tudo o que mudou desde o começo da conversa e manda reler; a queda antes de o modelo responder manda a mensagem de novo; base, prova ou ticket novos abrem outra conversa | 2, 3, 4, 7, 9 |
| O planejador ver o que hoje não pode ver | só continua conversa do próprio planejador, e a mensagem sai do mesmo `brief` de hoje, só com partes a menos | 1, 3 |
| Perder uma regra do repositório | conversa que o programa resumiu, ou que pode chegar a isso, não continua; o resumo automático só vem perto de 967 mil tokens; regra se lê sempre inteira | 5, 6, 11 |
| O modelo barato acertar menos de primeira | não há garantia, só medida: voltas e acertos são contados nas duas fatias, e a pessoa decide com eles. As travas da S1 e o "leia mais" da S2 reduzem o risco | 11, 13, 14 |
| Somar o gasto de uma conversa duas vezes | `measure` desconta o já contado da conversa; numa visita nova, conversa com trecho sem gasto dito não continua | 4, 7, 8 |
| Pagar a conversa inteira de novo por espera | passados 55 minutos, abre outra | 4 |

## External behavior

"API de mentira" é o Claude Code 2.1.358 de verdade, sem rede e sem gasto, falando com um servidor local.

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `--resume` numa conversa que já terminou traz o histórico inteiro, com o conteúdo antigo dos arquivos | sandbox | 2026-12-30, API de mentira: as versões UM e DOIS do mesmo arquivo foram no pedido do quarto plano |
| Reler um arquivo traz o que está no disco agora | sandbox | 2026-12-30, API de mentira: arquivo igual, mudado, e mudado com data antiga; veio sempre o atual |
| `--max-budget-usd` conta só a chamada, e não o que a conversa já gastou | sandbox | 2026-12-30, API de mentira: conversa com 0,808 e limite 0,70; parou depois de gastar 0,808 na chamada, e não no começo. A [referência](https://code.claude.com/docs/en/cli-reference) diz o mesmo |
| `total_cost_usd` de uma conversa retomada inclui o que veio antes | production | 2026-12-30: em todas as 6 retomadas dos registros e nas 2 da escrita de ticket |
| Continuar uma conversa que terminou aproveita o cache dela | production | 2026-12-28, nas duas escritas de ticket com volta: leram do cache 48.793 e 51.599 tokens, tudo o que a conversa tinha |
| O cache dura 1 hora no login do plano, e 5 minutos com créditos pagos | production | 2026-12-30: toda escrita dos planos veio como `ephemeral_1h_input_tokens`; achado aos 26 min, perdido às 2 h 37 min. Os 5 minutos são da [doc](https://code.claude.com/docs/en/prompt-caching) |
| Sem opção, o programa resume a conversa perto de 367 mil tokens numa janela de 1 milhão; com 1M, perto de 967 mil | doc | [modelos](https://code.claude.com/docs/en/model-config#compaction-near-400k-on-a-1m-model), lido em 2026-12-30 |
| `--autocompact` muda esse ponto, também numa conversa retomada | sandbox | 2026-12-30, API de mentira, com 310 mil tokens: `300k` tentou resumir, e `1M` não |
| Um valor acima da janela do modelo é reduzido a ela | doc | [modelos](https://code.claude.com/docs/en/model-config): "caps that window at the model's context window". Não testado com um modelo de 200 mil |
| O programa diz a janela do modelo em `modelUsage.<modelo>.contextWindow` | production | 2026-12-30: 1.000.000 em todos os planos, com Opus e com Sonnet |

## Shape

Reusa a retomada que já existe (`--resume`, `hasSession`, o total por conversa em `state.sessions`) e o `brief` de hoje. A decisão de continuar ou abrir outra é função pura, que os testes alcançam; disco e relógio ficam em `agent`.

1. volta ao planejador -> `state` (exists) - calcula dos eventos a conversa da última resposta do planejador nesta versão do ticket, com base, prova, caminho e as árvores do começo de cada visita dela
2. `agent` (exists) - já com a vaga, lê a saída de cada trecho: a hora da última escrita em que o modelo falou, tamanho, janela, tipo de cache e se houve resumo
3. `planner-talk` (new) - decide: continuar, seguir de onde parou, ou abrir outra
4. `prompt` (exists) - escreve a mensagem de quem continua, ou o texto inteiro de hoje
5. `claude` (exists) - chama com `--resume` ou `--session-id`, e sempre com `--autocompact 1M` para o planejador
6. out: `step_started` com a conversa (door 1), e `measure`, em `agent`, desconta o já contado

```mermaid
flowchart TD
    A["1. state: última conversa do planejador (exists)"] --> B["2. agent: lê a saída dela (exists)"]
    B --> C{"3. planner-talk (new)"}
    C -->|continua| D["4. prompt: só o que mudou (exists)"]
    C -->|abre outra| E["4. prompt: texto inteiro de hoje (exists)"]
    D --> F["5. claude (exists)"]
    E --> F
    F --> G["6. evento e gasto"]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | uma conversa pertencia a uma visita; agora a do planejador pode passar de uma visita a outra. Quem decide por ela hoje: `runAgent` e `computeState` |
| stored data | nada a migrar. Execução antiga tem os eventos e as saídas de que a decisão precisa, e também continua |
| readers | `status` e `stats` somam `usage` por papel, sem olhar a conversa: não mudam (8) |
| shared code | `runAgent`, em `src/agent.ts`, chamado por `src/conductor.ts`: os outros três papéis ficam como hoje (10) |
| shared code | `agentArgs`, em `src/claude.ts`, chamado por `src/agent.ts` e `src/drafting.ts`, e por `tests/a3-claude.test.ts` e `tests/c5-ticket.test.ts`: só o planejador ganha a opção (6) |
| shared code | `readLine`, em `src/claude.ts`, passa a guardar o uso da última resposta e se houve resumo: 4 e 5 |
| shared code | `approve`, em `src/state.ts`, esquece a conversa guardada: 4 |
| shared code | `roles/comum.md` não muda: `readRoles` recusa uma parte nova que a cópia de uma execução antiga não tem. O texto novo fica em `src/prompt.ts`, como `BOX_LIMITS` |

```mermaid
erDiagram
    TICKET_VERSION ||--o{ PLANNER_VISIT : "pede"
    PLANNER_TALK ||--|{ PLANNER_VISIT : "atende"
    PLANNER_VISIT ||--o| PLAN : "entrega"
```

New: nothing - a relação entre conversa e visita já está em `step_started`.

```mermaid
stateDiagram-v2
    [*] --> Aberta : primeiro plano
    Aberta --> Parada : respondeu
    Parada --> Aberta : volta que passa no critério 4
    Parada --> Largada : volta que não passa
    Aberta --> Interrompida : queda ou limite
    Interrompida --> Aberta : retomada
    Interrompida --> Largada : retomada que não passa no critério 7
    Largada --> [*]
```

## Surface

None - nenhuma rota, comando ou opção muda para a pessoa.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. A mesma conversa em mais de uma visita | dois `step_started` de `plan`, com `visit` 1 e 2, e o mesmo `session`. Substitui, só para o planejador, "uma sessão pertence a uma visita" da door 4 da fatia Agente | campo novo, como `continues`: grava o que dá para calcular |

- Nothing else in this change is hard to reverse

## Criteria

### S1: O planejador que volta continua a conversa (P1)

O segundo plano de uma execução parte do que o primeiro já leu.

**Acceptance Criteria**

1. WHEN o planejador é chamado de novo na mesma versão do ticket THEN the system SHALL continuar a conversa da última resposta dele, se ela passa no critério 4
   - `blocked` 4 min depois do plano → `--resume` com a conversa do plano 1; defeito da revisão depois disso → a mesma, pela terceira vez
   - ele perguntou à pessoa, e ela respondeu → a mesma
   - a última conversa é a do implementador → nunca é a dele que continua
2. WHEN a conversa continua THEN the system SHALL começar a mensagem com este texto, e a lista de todo arquivo mudado, criado ou apagado desde o começo da conversa, também o que mudou e voltou a ser como era
   ```text
   Você volta a planejar, na mesma conversa. O ticket, os limites e as regras que recebeu continuam valendo.

   Os arquivos abaixo mudaram desde que esta conversa começou. O que você leu deles pode estar velho: leia de novo o que for usar, e não planeje de memória. Arquivos que o git ignora não aparecem na lista: leia de novo também esses.
   ```
   - o implementador mudou `src/a.ts` e criou `src/b.ts` → os dois, em `# Arquivos que mudaram desde o começo desta conversa`
   - parou sem mudar nada → `nenhum`
   - mudou `src/a.ts` depois do plano 1 e só `src/b.ts` depois do plano 2 → no plano 3, os dois: o planejador pode não ter relido `src/a.ts`
   - `src/a.ts` mudou depois do plano 1 e voltou ao que era depois do plano 2 → continua na lista
   - a pessoa mudou um arquivo durante uma parada, e ele voltou ao que era antes do plano seguinte → não aparece na lista
3. WHEN a conversa continua THEN the system SHALL mandar, com o texto de hoje, tudo o que o planejador recebe hoje e pode ter mudado, e a parte `Ao revisar o plano` se já há plano
   - vai: todas as respostas da pessoa, da mais antiga para a mais nova; o que aconteceu por último; decisões; regras que a mudança altera; a prova; a saída do que falhou; os programas dos defeitos; o que já mudou na pasta desde o commit de partida
   - não vai de novo: papel, `comum.md`, ticket, lista de regras, testes do projeto, forma da entrega, língua, arquivos protegidos e o plano anterior
   - a pessoa mandou conferir de novo e escreveu uma instrução, e a prova falhou → a instrução vai, mesmo não sendo do último passo
   - regra apontada pelo revisor → vai em "o que aconteceu por último", como hoje
   - mudança com mais de 100 KB → vai só a lista, como hoje
4. IF uma destas linhas vale THEN the system SHALL abrir outra conversa, com o texto inteiro de hoje
   | Quando | Exemplo |
   | --- | --- |
   | a conversa não está no disco, ou falta a saída de algum trecho dela | arquivo apagado → outra |
   | um trecho não tem a árvore do começo dele, ou ela não pode ser lida | outra, e a execução segue. Numa visita interrompida, a conversa nova parte da pasta como está agora, e essa é a árvore que `step_started` grava |
   | a pasta como está agora não pode ser lida | visita nova → a execução para com `copy_broken`, como hoje; visita interrompida → outra, a partir da árvore do começo dela, se essa ainda pode ser lida |
   | a última fala não diz o tamanho, ou nenhuma saída da conversa diz a janela do modelo que falou | a janela pode vir de qualquer saída da conversa; se nenhuma a diz → outra |
   | passaram 55 minutos da última escrita na saída do último trecho em que o modelo falou | 54 min 59 s → continua; 55 min → outra; 10 min mais 50 na fila → outra |
   | a última visita do planejador parou para esperar outra execução, que ele apontou | `waiting_on` de `planner` → outra |
   | a última visita do planejador terminou em `agent_idle` ou `agent_endless` | outra, nem a que travou nem a de antes; quando ele responde de novo, vale a conversa nova |
   | a última resposta escreveu no cache de 5 minutos | `ephemeral_5m_input_tokens` maior que 0 → outra |
   | o contexto da última resposta passa da metade da janela que o programa informou | janela de 1.000.000: 500.000 → continua, 500.001 → outra; janela de 200.000: 100.001 → outra |
   | o programa resumiu a conversa, ou tentou | outra |
   | um trecho dela terminou sem dizer o gasto | morto à força → outra |
   | mudou o caminho, a versão do ticket, a prova ou a base | curto que virou completo → outra; prova 2 no lugar da 1 → outra |
   - os 55 minutos são a hora do cache com 5 de folga; a metade da janela deixa livres 467 mil tokens até o resumo automático, e o plano refeito que mais cresceu somaria uns 196 mil
5. IF o programa resume a conversa no meio de um plano THEN the system SHALL aceitar a resposta, como hoje, e não continuar essa conversa depois
6. The system SHALL passar `--autocompact 1M` em toda chamada do planejador, e em nenhuma outra
   - primeiro plano, continuado e retomado → passa; testador, implementador, revisor, quem escreve e quem lê o ticket → não
7. WHEN uma visita que continuou uma conversa é interrompida e retomada THEN the system SHALL retomar assim, e a linha "terminou sem dizer o gasto" do critério 4 não vale para o trecho desta visita
   - o modelo já tinha respondido algo nesta visita → a mesma conversa, com o texto `Ao continuar`, como hoje
   - morto à força depois de o modelo responder → a mesma conversa; o total da execução vira "ao menos", como hoje, e a próxima visita do planejador abre outra
   - caiu antes de o modelo responder → a mesma conversa, com a mensagem dos critérios 2 e 3 inteira, e nunca só `Ao continuar`
   - a resposta estava completa no disco → usada sem chamar o modelo, como hoje
   - 55 minutos ou mais desde a última escrita na saída do último trecho em que o modelo falou, ou outra linha do critério 4 → outra conversa, com o texto inteiro e o aviso `Quando a conversa se perdeu`
   - a conversa interrompida ainda não tinha resposta, como na primeira visita do planejador → como hoje, sem o critério 4
8. WHEN uma conversa continuada termina THEN the system SHALL somar só o que ela gastou nesta chamada, e passar como limite da chamada o saldo de hoje, se há limite
   - conversa com US$ 3,10 contados e total novo de 4,75 → soma 1,65
   - saldo de US$ 1,00 e conversa que já custou 3,10 → `--max-budget-usd 1`, e a chamada não para no começo
9. WHEN a execução começou antes desta mudança THEN the system SHALL aplicar a ela os critérios 1 a 8, sem recusar as instruções guardadas nela
   - `comum.md` antigo → continua, e nada em `roles_broken`
10. The system SHALL manter as conversas do testador, do implementador e do revisor como hoje: outra a cada visita, e a mesma só na retomada

### S2: O primeiro plano lê o que precisa (P2)

**Adiada pela Q2:** nada desta fatia se constrói sem outro sim do dono do projeto.

O planejador procura antes de ler, e lê inteiro só o que vai mudar.

**Acceptance Criteria**

11. The system SHALL trazer em `roles/planner.md`, depois do parágrafo que manda procurar o que já existe, este texto
    ```text
    Ler é o que mais custa no seu trabalho. Comece pelos arquivos que o ticket cita. Leia inteiros só os que o plano vai mudar e as regras do repositório que valem para a mudança. Do resto, ache o trecho com `Grep` e leia só ele, com `offset` e `limit`. Se o trecho não basta para ter certeza, leia mais: um plano errado custa mais que a leitura.
    ```
    - execução antiga → segue com as instruções guardadas nela
12. The system SHALL manter iguais o formato do plano, o que ele precisa trazer e as instruções dos outros papéis

### S3: A medida (P2)

O dono do projeto sabe se compensou, com a régua escrita antes. Não é código. O critério 14 acompanha a S1; o 13 está adiado com a S2, e pede o sim dele para gastar.

**Acceptance Criteria**

13. WHEN a S2 estiver pronta THEN the system SHALL ser medido assim, com a S1 nos dois lados
    - **Tickets:** os das execuções `1989hp` (pequeno), `dh5og6` (pequeno, com muita leitura) e `nbszuq` (precisou de um segundo plano), no commit de partida de cada uma
    - **Execuções:** duas de cada ticket sem a S2 e duas com ela, na mesma versão do resto: 12. As antigas não servem de "antes", porque as instruções de outros papéis mudaram desde então
    - **Custo esperado:** US$ 40, pela soma do que as três custaram, vezes quatro
    - **O que se soma:** todos os planos, e todo código, prova e revisão depois do primeiro de cada
    - **Fica se:** a soma com a S2 é no máximo 90% da soma sem ela, sem mais voltas ao planejador e sem menos provas que passam de primeira
    - **Sai se:** a soma com a S2 é igual ou maior
    - **No meio:** o dono do projeto decide, com as voltas e as provas à vista: 95% → ele decide; 85% com uma volta a mais → ele decide
14. WHEN cinco planos continuados tiverem desfecho em execuções comuns THEN the system SHALL ser julgado por eles, sem execução paga a mais
    - **O que se soma em cada um:** o plano refeito, e o código, a prova e a revisão até a entrega ou até a próxima volta
    - **Acertou se:** a mudança foi à entrega sem outra volta ao planejador. Antes: 6 de 10 planos refeitos com desfecho
    - **Fica se:** a soma dos cinco planos é até US$ 5,92, que é 80% de cinco vezes a mediana do refeito do zero, 1,48; e ao menos 3 dos 5 acertaram
    - senão, ou se um plano citou código que já não existia → o dono do projeto decide se a S1 fica, com a soma inteira à vista
    - **Resultado, em 2027-01-01:** o custo passou (US$ 3,84) e os acertos não (2 de 5). Com os 25 planos continuados à vista, o dono do projeto decidiu: "Mantém ligada". Os números estão em [criterios-plano-mais-barato.md](../../../docs/criterios-plano-mais-barato.md#a-medida-dos-planos-continuados-critério-14)

**O que a medida não prova.**

- Na S2, um só plano refeito a mais, de US$ 1,48, pesa mais que o ganho esperado, que é de cerca de US$ 1,06 em seis execuções. O resultado pode sair do acaso, e mostra com segurança só uma diferença grande.
- Na S1, os tickets não são os mesmos, e a issue pede que sejam. Uma volta não acontece quando se quer. Repetir voltas antigas a partir dos registros talvez dê, por uns US$ 37 estimados, mas pediria uma ferramenta nova, e não conferi se funciona.

## O que a 30 e a 114 têm em comum

A 30 entra antes. As duas mexem em `runAgent` e `agentArgs`.

| Ponto | O que a 114 precisa rever |
| --- | --- |
| Critério 7 dela: depois de `agent_idle` ou `agent_endless`, tentar numa conversa nova | a nova visita do planejador continuaria a anterior, pelo critério 1 daqui. A 114 acrescenta uma linha à tabela do critério 4: a última visita do planejador terminou em um dos dois |
| Critério 6 dela: 400 usos de ferramenta | dizer que conta a chamada, e não a conversa. A saída de cada visita é um arquivo próprio, então a conta já sai certa |
| Critérios 1 a 4 dela: limite opcional | `closedArgs` perde `--max-budget-usd` quando não há limite de custo; `--autocompact 1M` continua. O critério 8 daqui já diz "se há limite" |
| Critério 5 dela: 15 minutos sem sinal | nada muda. A retomada dentro de 55 minutos ainda acha o cache |
| Pior caso da spec da onda, com plano a US$ 2,84 | o maior já visto é 3,68, na `q7vebd`: refazer a conta |
| Rodada de falhas | os critérios da 114 ainda não passaram por uma; convém fazê-la sobre o código com a 30 |

Sem conflito: `limitReached`, `hasRoom`, `balance`, `grants` e `src/drafting.ts`, que a 30 não muda.

## Tickets

| Ticket | Entrega | Critérios | Depende de |
| --- | --- | --- | --- |
| A | o planejador que volta continua a conversa, com todas as travas. Não se divide: continuar sem as travas permitiria plano sobre código velho | 1 a 10 | nada |
| B | a regra de leitura do planejador | 11 e 12 | A, para a medida comparar só a regra |

O B está adiado (Q2), e a issue 30 continua aberta até ele ser feito ou largado. Os critérios 13 e 14 não viram ticket: são medidas do dono do projeto. A 114 vem depois do A.

## Out of scope

| Excluded | Why |
| --- | --- |
| Fazer o gasto do primeiro plano acompanhar de perto o tamanho da mudança | é o que a issue espera primeiro, e as medidas não mostram um jeito seguro (Q2) |
| Continuar a conversa do revisor, do testador ou do implementador | a decisão é sobre o planejador, e o revisor precisa olhar sem o que já concluiu |
| Trocar modelo ou esforço do planejador | sem medida de qualidade que sustente; o caminho curto já faz isso |
| Mostrar no `status` se a conversa continuou | os eventos já dizem, e a pessoa não decide nada com isso |
| Evitar que o código pare no meio | foi a causa de 5 dos 12 planos refeitos, e o PR 130 já mudou a instrução do implementador |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Conversa parada há 55 minutos ou mais | abrir outra (Q1) | continuar sairia mais caro nos 11 casos | y |
| O que muda no primeiro plano | nada por enquanto: a S2 espera (Q2) | a medida custa US$ 40 para decidir um ganho de uns US$ 0,22 por execução | y |
| Como julgar a S1 | cinco planos continuados, em execuções comuns (Q3) | não custa a mais; os tickets não são os mesmos | y |
| O que nunca pode acontecer | a lista de `Must never` (Q4) | veio do pedido desta spec, e não de palavras do dono do projeto; ele a aprovou como está | y |

**Open questions:** none

## Answers

A decisão que esta spec segue foi registrada na issue em 2026-12-30: "ao refazer o plano, o planejador continua a conversa do plano anterior, em vez de abrir outra e reler o projeto". As quatro perguntas foram respondidas juntas, no mesmo dia: "Aprovo a spec da issue 30 com as quatro recomendações".

- Q1, conversa parada há 55 minutos ou mais: abre outra, como exceção à decisão acima - criteria 4, 7. Não escolhida: continuar sempre, que custaria quase o dobro de recomeçar
- Q2, o primeiro plano: a S1 vai sozinha, e a S2 fica para depois - criteria 11, 12, 13. Não escolhida: construir a S2 já, com a medida de US$ 40, que levaria umas 180 execuções para se pagar
- Q3, como julgar a S1: em cinco planos continuados de execuções comuns - criterion 14. Não escolhida: nos mesmos tickets, como a issue pedia
- Q4, o que nunca pode acontecer: a lista como está - Must never

## Differences from the source

None - nenhuma tela ou desenho acompanha o pedido

## Sources

- [Issue 30](https://github.com/mrpaiva/ovenbird/issues/30), com os dois comentários - binding - o problema, o que se espera e a decisão de continuar a conversa
- [Issue 114](https://github.com/mrpaiva/ovenbird/issues/114) e [spec da onda](../onda/plan.md), critérios 1 a 10 - binding - o que vem depois
