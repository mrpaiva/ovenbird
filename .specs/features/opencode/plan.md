# Opencode: o segundo programa de agente

**Approved**: 2026-12-30 - user: "Aprovo a spec da issue 171 com as cinco recomendações, e publicar a spec (push, PR e merge com o CI verde)." O ajuste do id da conversa (door 3, critérios 10 e 24) e a construção: 2026-12-30 - user: "Aprovo o ajuste da spec da issue 171 e a construção dos tickets A a J, com ovenbird run, answer approved e ovenbird resume, sem teto de custo e tempo. Aprovo o push, um PR por ticket e o merge na main, se os testes ligados, a revisão independente e o CI passarem sem falha."
**Settled mid-build:** none
**Review:** pendente
**Fix pass:** pendente
**Break the plan:** round 1 - critical: 0, high: 4, todos aceitos - um modelo que pensa por mais de 10 minutos seria encerrado como provedor fora do ar, e agora o que chega pela rede conta como avanço (critério 17); modelo retirado do ar no servidor cairia num erro sem dizer o que fazer (critério 23); os tickets não podiam ser provados na ordem escrita, o F era grande e ninguém ligava 19 e 20 em `agent` (Tickets); a proteção contra código do repositório tinha uma camada só, e nada a conferia na versão da pessoa (critério 4)

Issue [171](https://github.com/mrpaiva/ovenbird/issues/171), parte 1. Código lido em `dd360c9` e conferido de novo em `f708152`, já com a S1 da issue 30. O modelo local é a parte 2, em outra spec.

## Problem

O Ovenbird só sabe chamar o Claude Code: `src/runtime.ts` recusa qualquer outro `program`. Quem paga é a pessoa, de dois jeitos:

- **Quando o limite do plano acaba, tudo para.** Em 30/12/2026, execuções em andamento pararam por isso.
- **O projeto fica amarrado a um fornecedor.** A [visão](../../../docs/visao.md) diz: "o Ovenbird jamais deve ser amarrado a um agente".

A issue não traz medida de tempo ou de dinheiro perdido. Nas 9 primeiras execuções de verdade, o código foi 5% do gasto (issue 30). Então o ganho aqui é não depender de um só, e não economia.

Quando isto ficar pronto, a pessoa troca duas palavras na configuração do projeto, e o código passa a ser escrito pelo opencode, com um modelo gratuito na nuvem, sem conta e sem login. O Claude continua escrevendo a prova, planejando e revisando. Quem não mexer na configuração não percebe diferença.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Código sair do computador para esse provedor sem a pessoa saber | só acontece se ela escrever `opencode` no `claude.json`; `check` e `run` avisam antes de a execução existir | 1, 5 |
| O agente alcançar a pasta pessoal, o login do Claude ou a configuração do opencode da pessoa | caixa montada do zero, sem o login e com pastas do opencode só da execução (door 3) | 7 |
| O programa falar com outro endereço | caixa sem rede; a única saída é um socket do condutor, que só aceita `opencode.ai:443` | 8 |
| Um arquivo do repositório rodar código no programa do agente | `OPENCODE_DISABLE_PROJECT_CONFIG=1`, conferida em cada `check` e `run` na versão instalada, com um projeto que planta um plugin e um servidor; e um teste com o programa de verdade | 4, 9 |
| Cobrar da pessoa | nenhuma chave nem conta entra na caixa, e o `check` só aceita modelo que o programa oferece sem conta | 4, 7 |
| Uma resposta inválida valer como veredito | o condutor confere na hora da chamada e de novo ao ler a saída | 12, 13 |
| A cota de um programa parar os papéis do outro | motivo próprio, `free_limit`, comparado pelo nome exato do modelo (door 2) | 18, 19, 20 |
| Uma execução com só o Claude mudar de comportamento | sem `opencode` na configuração, nenhum caminho novo é usado, e os testes de hoje não mudam | 6 |

## External behavior

"Provedor falso" é o opencode 2.6.7 de verdade, numa caixa sem rede nenhuma, falando com um servidor local que imita a API: nenhum modelo foi chamado. "Na nuvem" são os testes de 2026-12-30 com a 2.7.0, relatados na issue; esta spec não os repetiu.

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| Sem conta, `opencode run --standalone --format json` abre e chega ao modelo gratuito | sandbox | na nuvem, 2.7.0, com o DeepSeek. Aqui, em 2026-12-30, a 2.6.7 chegou ao provedor e recebeu a recusa por cota |
| O programa funciona numa caixa sem rede, com uma ponte que só aceita `opencode.ai:443` | sandbox | 2026-12-30, 2.6.7: 2 conexões, as duas a `opencode.ai`, nenhum outro endereço pedido |
| O texto do pedido pode vir pela entrada padrão, sem nenhum no argumento | sandbox | 2026-12-30, provedor falso: 300 KB chegaram inteiros. Como argumento não serve: o Linux limita cada um a 128 KB. A página de comandos não diz isso; o código da 2.6.7 lê a entrada inteira quando não há argumento |
| Sem `--title`, cada conversa nova faz um pedido a mais ao modelo, só para o título | sandbox | 2026-12-30, provedor falso, sem `--session`: 2 pedidos sem a opção, 1 com ela. Com cota, isso conta. A opção está na ajuda da 2.6.7, e não na [página de comandos](https://opencode.ai/docs/cli/commands/) |
| `opencode.json` e plugin do repositório rodam código; com `OPENCODE_DISABLE_PROJECT_CONFIG=1`, não | sandbox | 2026-12-30, provedor falso, 2.6.7: sem a variável, os dois plugins e o servidor plantados rodaram; com ela, nenhum. Na nuvem, também na 2.7.0. A [doc](https://opencode.ai/docs/instructions/) da variável só promete que ela pula o `AGENTS.md` do projeto; que barra plugin e servidor, só o teste mostra. O `AGENTS.md` não faz falta: o texto do implementador já manda ler os arquivos de regras. As permissões em `/etc/opencode`, sozinhas, não barraram nada na 2.6.7: por isso o `check` confere a variável |
| `opencode models`, numa pasta com plugin e servidor plantados, mostra se eles rodam, sem rede e sem pedido ao modelo | sandbox | 2026-12-30, 2.6.7, sem rede: em 0,6 s, sem a variável rodaram os três plantados; com ela, nenhum |
| Enquanto o modelo escreve uma fala longa, a saída não traz evento nenhum, mas chegam bytes do provedor | sandbox | 2026-12-30, provedor falso: 25 s de texto chegando, e nenhum evento até o fim da fala |
| O que está em `/etc/opencode` vence a configuração do projeto | doc | [Config](https://opencode.ai/docs/config/): "The system config overrides all of them", lido em 2026-12-30 |
| As permissões tiram as ferramentas não listadas; sobra `opencode_worktree_remove` | sandbox | 2026-12-30, provedor falso: chamada, ela respondeu que `/work` não é uma worktree, e não apagou nada. A de criar também sobra: na 2.7.0, na nuvem, e num dos testes da 2.6.7 |
| As ferramentas de arquivo recusam caminho fora da pasta de trabalho | sandbox | 2026-12-30, provedor falso: ler `/etc/passwd` e escrever em `/tmp` deram `Permission denied: external_directory` |
| Uma ferramenta MCP que responde `isError` devolve o texto ao modelo, e ele pode chamar de novo | sandbox | 2026-12-30, provedor falso: evento com `status: error`; a chamada seguinte, aceita, veio com `completed` |
| O programa não confere a resposta contra o formato da ferramenta | sandbox | 2026-12-30, provedor falso: `{"verdict":"xyz"}` passou |
| Terminar sem chamar a ferramenta de resposta sai com 0 | sandbox | 2026-12-30, provedor falso |
| Sem `--session`, o opencode cria a conversa, e todo evento traz o id dela em `sessionID`, já no primeiro | sandbox | 2026-12-30, provedor falso, 2.6.7: o mesmo id nos 6 eventos, e também quando a conversa acabou em erro. No código da 2.6.7, um erro sem conversa sai com `sessionID` vazio |
| `--session` com esse id e a mesma pasta de dados continua a conversa, também depois de `kill -9` ou de um erro | sandbox | 2026-12-30, provedor falso: o pedido seguinte trouxe o histórico. Continuar é o único uso que a [página de comandos](https://opencode.ai/docs/cli/commands/) mostra |
| Um id inventado por quem chama também abre uma conversa, sem avisar | sandbox | 2026-12-30, provedor falso; a ajuda da 2.6.7 diz o mesmo. **Não se usa:** o id vai ao servidor em cabeçalho, e o nosso não tinha o formato dos que o opencode cria, com a hora embutida. As rodadas com ele foram recusadas por cota no primeiro pedido. Que a causa seja o id é plausível, e não está provado |
| `SIGINT` encerra na hora | sandbox | 2026-12-30, provedor falso: menos de 0,1 s, saída 130 |
| Cota esgotada: evento `error`, tipo `provider.free-limit`, com `retryAfterMs`, e saída 1 | production | 2026-12-30, 2.6.7: 1 s para sair, espera de 4.383.000 ms |
| Modelo que a versão instalada não conhece: `provider.no-route`, saída 1, sem pedido nenhum | sandbox | 2026-12-30, sem rede |
| Recusa do servidor não vira `provider.no-route`: um 401 vira `provider.auth`, saída 1 | sandbox | 2026-12-30, provedor falso. O que o servidor de verdade responde a um modelo retirado não foi visto; por isso o critério 23 dá o mesmo conselho para toda recusa |
| Erro 500: o programa tenta de novo sem parar, com um evento `retry` por vez | sandbox | 2026-12-30, provedor falso: ainda aberto em 25 s |
| Sem rede nenhuma, ele pode ficar aberto **sem escrever nada** | sandbox | 2026-12-30, 2.6.7: 25 s, nenhum evento. Por isso o critério 17 olha o silêncio, e não só o `retry` |
| `opencode models`, sem rede e sem conta, lista os modelos gratuitos que a versão conhece | sandbox | 2026-12-30, 2.6.7: 10 modelos, com o DeepSeek, em menos de 1 s. 2026-12-31, 2.7.0, na caixa: 9 modelos, em 1,3 s. A lista vem com o programa: não diz se o modelo ainda está no ar. O teste usou `OPENCODE_DISABLE_MODELS_FETCH=1`, que a 2.6.7 lê, mas que não está nas páginas citadas aqui. Nada depende dela: sem rede, a lista é a do programa |
| O provedor do DeepSeek gratuito não guarda os dados nem treina com eles; o do Big Pickle pode usá-los para melhorar o modelo | doc | [Zen](https://opencode.ai/docs/zen/), lido em 2026-12-30 por um resumo da página, e não pelo texto inteiro |
| A cota gratuita: tamanho, se é por modelo, por computador ou por rede | doc | a [página do Zen](https://opencode.ai/docs/zen/) não diz. A spec não conta com nenhum valor; ver "Sem prova" |
| A saída não diz que modelo respondeu nem que ferramentas abriram | sandbox | 2026-12-30, 2.6.7 e 2.7.0. O critério 16 diz o que entra no lugar |

## Shape

Reusa a caixa, a ferramenta de comando, a conferência da resposta (`readAnswer`), as vagas, a retomada e a conferência da cópia, que já não dependem do programa. As regras que mudam um resultado (ler a saída, decidir o desfecho, comparar cotas, conferir a configuração) são funções puras, que `tests/` alcança; processo, socket e relógio ficam em volta.

1. `ovenbird run` -> `intake` (exists) - confere o `claude.json` por `runtime` (exists, door 1) e a máquina por `preflight` (exists), e avisa que o código sai do computador
2. `agent` (exists) - no papel `implementer`, escolhe o programa pela configuração; antes, pergunta a `plan-limit` (exists) se a cota daquele modelo acabou em outra execução
3. `opencode-call` (new) - abre o programa na caixa de `sandbox` (exists, door 3), com o pedido na entrada padrão e a saída em arquivo
4. `bridge` (new), dentro da caixa - liga o programa ao socket de saída; `exit` (new), fora - só deixa passar `opencode.ai:443`
5. `commands` (exists) - atende `run`, como hoje, e a ferramenta nova `answer`, que confere o veredito na hora
6. `opencode` (new) - lê os eventos e decide: veredito, cota, falha ou lembrete
7. out: `agent` (exists) confere a cópia e grava `step_finished`, `paused` (door 2) ou `failed`, como hoje; `report` e `board` (exists) mostram

```mermaid
flowchart TD
  A["1. intake, runtime e preflight (exists)"] --> B["2. agent e plan-limit (exists)"]
  B -->|cota acabou em outra execução| P["7. paused free_limit (door 2); report e board mostram (exists)"]
  B --> C["3. opencode-call (new): caixa sem rede"]
  C <-->|HTTPS| D["4. bridge e exit (new): só opencode.ai"]
  C <-->|run e answer| E["5. commands (exists)"]
  C --> F["6. opencode (new): lê a saída"]
  F -->|cota| P
  F -->|falha| X["7. failed (exists)"]
  F -->|veredito| G["7. agent (exists): confere a cópia e grava"]
```

O que muda na caixa do programa, contra a tabela da fatia Agente:

| | Claude Code | opencode |
| --- | --- | --- |
| Rede | sim | não; só o socket de saída |
| Login | a pasta da pessoa, com o resto coberto | nenhum |
| Conversas | `sessions/` da execução | `opencode/` da execução |
| Configuração do programa | opções da linha de comando | `/etc/opencode/opencode.json`, escrito pelo Ovenbird, só para leitura |
| Cópia, arquivos protegidos, `.git` coberto | igual | igual |

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `RoleRuntime` era sempre Claude Code, com `effort`; passa a ser um de dois formatos. Quem lê `effort` hoje: `src/agent.ts`, `src/drafting.ts` |
| domain | "limite de uso" era só o do plano do Claude; `free_limit` é outro motivo. Quem decide por esses motivos: `state`, `plan-limit`, `report`, `board`, `agent` |
| stored data | nada a migrar. Um Ovenbird antigo lê mal uma execução nova que usou o opencode; o contrário funciona |
| readers | `status`, `stats`, `pending` e o quadro ganham o texto de `free_limit` (21, 22) |
| shared code | `planFacts`, `ended`, `activeStop` e `readPlanFacts`, em `src/plan-limit.ts` - `src/agent.ts` e `limitWarnings`, por `src/drafting.ts`: 18 a 20 |
| shared code | **três erros que apareceriam com um segundo programa**, em `src/plan-limit.ts`: `ended` dá por acabada a parada de um modelo sem família quando **qualquer** modelo responde; uma parada por `paid_credits` barra todo modelo, e a resposta de qualquer um a encerra; `readPlanFacts` só olha execuções do mesmo login: 18 a 20 |
| shared code | `probeModels`, em `src/agent.ts`, pede a todo modelo antes do primeiro agente; o do opencode fica de fora: 4, 18 |
| shared code | `hasSession`, em `src/agent.ts`, só procura conversa do Claude, em `sessions/`; para o opencode, valem a pasta `opencode/` e o id lido da saída: 24 |
| shared code | `state`, em `src/state.ts`: **não muda**. Ele usa `step_started.session` como chave da conversa, para somar o gasto e guardar a resposta recusada; no opencode, ela continua sendo um UUID do Ovenbird, gravado antes de o programa abrir: 24 |
| shared code | `src/planner-talk.ts` - `plannerTalk`, em `src/agent.ts`: **não muda**. Só o planejador passa por ele; implementador, testador e revisor abrem outra conversa a cada visita, e só continuam a da visita interrompida: 6 |
| shared code | `serveCommands`, em `src/commands.ts` - `src/agent.ts`; `programBox`, em `src/sandbox.ts` - `src/agent.ts`, `src/drafting.ts`, `src/preflight.ts`; `readAnswer`, em `src/claude.ts`, passa a ser exportada: 6, 7, 12 |
| docs | `docs/visao.md` ("O único programa de agente aceito é o Claude Code"), a fatia Agente em `docs/design.md`, e os requisitos em `docs/instalacao.md`, a configuração em `docs/fluxo.md` e a tabela de `docs/arquivos.md`: ticket J |

```mermaid
erDiagram
  RUN ||--|| RUNTIME_PLAN : "segue"
  RUNTIME_PLAN ||--|{ ROLE_RUNTIME : "diz quem faz"
  RUN ||--o{ CONVERSA : "guarda"
  RUN ||--|{ EVENT : "registra"
```

New: nothing - `RoleRuntime` ganha um formato, e a conversa continua ligada à visita por `step_started.session`. O id do opencode não é gravado: é calculado da saída do passo, que já fica guardada.

```mermaid
stateDiagram-v2
  [*] --> trabalhando
  trabalhando --> respondeu : answer aceita
  trabalhando --> lembrado : terminou sem resposta válida
  lembrado --> trabalhando : até 2 vezes por abertura do passo
  lembrado --> falhou : na terceira
  trabalhando --> pausada : cota ou tempo
  pausada --> trabalhando : resume, mesma conversa
  trabalhando --> falhou : 10 min sem avanço, modelo fora do ar
  falhou --> trabalhando : resume, mesma conversa
  respondeu --> [*]
```

## Surface

None - nenhuma rota de rede. Na linha de comando, `run` e `check` ganham um aviso (5) e recusas (2 a 4), com a mesma saída 1.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. O programa por papel, no `claude.json` que já existe | `"implementer": { "program": "opencode", "model": "opencode/deepseek-v4.1-flash-free" }`, sem `effort`, em `roles` ou em `short` | arquivo com outro nome, como `runtime.json`: quem já configurou teria dois lugares, e o `program` por papel já existe. O nome do arquivo é só um nome: o campo `runtime` do projeto aponta para qualquer um |
| 2. Motivo de pausa próprio | `{"type":"paused","step":"implement","reason":"free_limit","detail":"a cota gratuita do opencode acabou","model":"opencode/deepseek-v4.1-flash-free","resets_at":"2026-12-30T21:57:23.096Z"}` | reusar `usage_limit`: `stats` e o quadro diriam "limite do seu plano", que não é verdade, e a comparação entre execuções misturaria os dois |
| 3. Pasta e id da conversa | `opencode/` na pasta da execução; `step_started.session` é um UUID do Ovenbird, como hoje, e nunca vai ao opencode; o id do opencode é o `sessionID` do primeiro evento que traz um, na saída de um passo com essa mesma chave | a pasta do opencode da pessoa: misturaria as conversas dela com as do Ovenbird, e poderia trazer um login. Um id inventado por nós em `--session`: não é o uso documentado. Gravar o id num campo novo: dá para calculá-lo |

- Nothing else in this change is hard to reverse

## Criteria

"opencode de mentira" é um programa dos testes que escreve os mesmos eventos. O critério 9 usa também o de verdade, com o provedor falso, e é pulado, e dito, onde ele não está instalado.

### S1: A pessoa escolhe o opencode, e o que falta aparece antes (P1)

Uma linha no `claude.json`, e nenhum pedido gasto para conferir.

**Acceptance Criteria**

1. WHERE `roles.implementer` ou `short.implementer` tem `"program": "opencode"` the system SHALL aceitar a configuração com só `program` e `model`
   - `short` sem `implementer` → vale o de `roles`, como hoje; um caminho com Claude e o outro com opencode → cada um usa o seu
2. IF outro papel, ou `ticket.writer` ou `ticket.reader`, tem `"program": "opencode"` THEN `run`, `check` e `ticket` SHALL sair com 1: `roles.planner: program: o opencode só escreve o código; use "claude-code" neste papel`
   - `"program": "outro"` → `só pode ser "claude-code" ou "opencode"` no `implementer`
3. IF `model` não é `opencode/` e um nome, ou há `effort`, THEN the system SHALL sair com 1 e dizer o campo
   - `deepseek-v4.1-flash-free` → `roles.implementer: model: com o opencode, o nome começa por opencode/, como opencode/deepseek-v4.1-flash-free`
   - com `effort` → `roles.implementer: campo desconhecido: effort`, no texto de hoje
4. WHEN `run` ou `check` recebe um fluxo que usa o opencode THEN the system SHALL conferir o programa sem rede e sem gastar cota, e sair com 1 com uma linha por problema
   - não está no PATH → esta linha:
     ```text
     não achei o programa opencode no PATH; instale por https://opencode.ai
     ```
   - 2.6.6 → `o opencode é a versão 2.6.6, e a mínima é 2.6.7; atualize o opencode`; 2.6.7 → passa
   - não diz a versão, como o aplicativo de janela, que tem o mesmo nome → `o programa opencode não diz a versão dele: <o que ele disse, ou nenhuma resposta>; instale o de terminal por https://opencode.ai`
   - o modelo não está em `opencode models` → `o opencode 2.6.7 não oferece opencode/xyz sem conta; os que ele oferece: <lista>`
   - `opencode models` falha ou não termina → `o opencode 2.6.7 não listou os modelos: <o que ele disse, ou nenhuma resposta>`, e nenhuma linha de modelo
   - a caixa do opencode alcança a pasta pessoal ou a rede → recusa, com o texto de hoje e o nome `do opencode`
   - um plugin ou servidor plantado pelo Ovenbird numa pasta de teste roda → `o opencode 2.8.0 roda código que está dentro do projeto, e o Ovenbird não conseguiu impedir; use a versão 2.6.7 ou "claude-code"`
   - a lista de modelos e esse teste saem da mesma chamada, `opencode models`, numa caixa sem rede; nenhum pedido mínimo é feito ao modelo do opencode, em nenhum momento
5. WHEN `run` ou `check` termina a conferência com o opencode em uso THEN the system SHALL dizer uma vez, no stderr:
   ```text
   aviso: quem escreve o código é opencode/deepseek-v4.1-flash-free, na nuvem: o ticket, o plano e o que ele ler do projeto saem deste computador para opencode.ai; o que cada modelo faz com os dados está em https://opencode.ai/docs/zen/
   ```
   - `roles` e `short` com modelos diferentes do opencode → uma linha para cada modelo
   - `status`, `answer` e `resume` → não repetem; só Claude na configuração → nada aparece
6. The system SHALL manter igual uma execução sem opencode: mesmos argumentos, mesma caixa, mesmos eventos e nenhuma procura pelo programa `opencode`

### S2: O opencode escreve o código (P1)

O mesmo contrato do implementador de hoje, com outro programa.

**Acceptance Criteria**

7. WHILE o opencode roda the system SHALL dar a ele só a cópia de trabalho, o programa, a configuração do Ovenbird e a pasta `opencode/` da execução
   - programa de mentira que lista tudo → não acha a pasta pessoal, `~/.claude`, `~/.config/opencode`, outra execução nem variável da pessoa, também com `OPENCODE_API_KEY` exportada por ela
   - arquivo protegido e `.git` → como hoje
8. The system SHALL deixar o opencode falar só com `opencode.ai:443`
   - `CONNECT` para outro endereço, para `opencode.ai:80` ou `opencode.ai.outro.com:443`, ou outro método → `403`, e o endereço vai para o log do passo
   - conexão direta, sem passar pela ponte → não existe rede para ela
9. The system SHALL impedir que `opencode.json`, plugin, agente, comando ou servidor do repositório seja carregado
   - com o opencode de verdade e um projeto que planta um plugin e um servidor MCP → nenhum roda, e as ferramentas oferecidas ao modelo são `edit`, `glob`, `grep`, `read`, `write`, `ovenbird_run` e `ovenbird_answer`, mais as `opencode_worktree_*`
10. WHEN o passo do implementador abre uma conversa THEN the system SHALL chamar `opencode run --standalone --format json --archived --title ovenbird --model <modelo>`, sem `--session`, e entregar pela entrada padrão o texto que o implementador recebe hoje, com esta parte a mais
    ```text
    Para rodar comandos, use a ferramenta `ovenbird_run`. Para responder, chame a ferramenta `ovenbird_answer` uma vez, no fim: texto solto não conta como resposta.
    ```
    - pedido de 300 KB → chega inteiro; `--title` → nenhum pedido é gasto só com o título
    - para continuar a conversa, a mesma chamada com `--session <id lido>`; nenhum id criado pelo Ovenbird aparece nos argumentos
11. WHEN o implementador chama `ovenbird_run` THEN the system SHALL rodar o comando na mesma caixa de hoje, sem rede, um por vez, com o mesmo prazo de 600 s
12. WHEN o implementador chama `ovenbird_answer` THEN the system SHALL conferir a resposta na hora, com a mesma regra que confere a do Claude
    - `done` com `summary` → `Resposta recebida. Pode encerrar.`
    - `contradiction` sem motivo da lista, `blocked` sem `tried`, `reviewed`, `no_change` ou nada em `answer` → a ferramenta devolve erro, com o texto que hoje vai em `invalid_verdict`, e o modelo pode corrigir na mesma conversa
13. WHEN a saída mostra uma `ovenbird_answer` aceita THEN the system SHALL encerrar o programa com `SIGINT`, sem esperar outra fala do modelo, e seguir com a conferência da cópia que já existe
    - `done` sem mudança → `no_change`; arquivo protegido mudado → `blocked`; duas respostas aceitas → vale a última
14. IF o programa termina sem uma resposta aceita, e sem erro, THEN the system SHALL continuar a mesma conversa com um lembrete, no máximo 2 vezes por abertura do passo, e depois gravar `failed` com `invalid_verdict`: `o modelo terminou 3 vezes sem uma resposta válida`
    - o lembrete é o texto `Depois de uma resposta recusada`, com o motivo da recusa: `o modelo terminou sem chamar ovenbird_answer`, o último erro da ferramenta, ou o que `turnOutcome` diz de uma resposta que não serve
    - os três trechos ficam na mesma saída do passo; o tempo soma
15. WHEN um passo do opencode termina, para ou falha THEN the system SHALL somar o tempo dele, a soma dos custos que os eventos trazem, que é 0 num modelo gratuito, os ciclos e o modelo pedido, com `opencode/` no nome
    - `status` → o gasto continua o do Claude, sem "ao menos"; `agente em andamento: implementer, com opencode/deepseek-v4.1-flash-free`
    - o gasto de hoje, no quadro → soma 0, e o passo do opencode não liga o `at_least`
    - `limits.usd` e `limits.minutes` valem para a execução inteira, como hoje: US$ gastos pelo Claude até o limite → a execução para também antes do opencode
16. IF o opencode não abriu com o que foi pedido THEN the system SHALL encerrá-lo com `agent_broken`
    - o modelo respondeu, e o programa nunca pediu a lista de ferramentas ao Ovenbird → `o opencode abriu sem as ferramentas do Ovenbird`
    - uma ferramenta fora da lista do critério 9 terminou bem → `o opencode usou uma ferramenta que não devia ter: <nome>`; a mesma, recusada → segue
    - o modelo que respondeu não dá para conferir, porque a saída não diz: fica gravado o que foi pedido

### S3: Quando a cota acaba ou o provedor cai (P1)

A execução diz o motivo, a hora e o que fazer, e nada do trabalho se perde.

**Acceptance Criteria**

17. IF passam 10 minutos sem o programa avançar, e nenhum comando do agente roda ou espera, THEN the system SHALL encerrá-lo e gravar `failed` com `agent_unavailable`: `o opencode.ai não respondeu em 10 minutos`, com `: <motivo>` se a sequência de `retry` não tinha acabado
    - avança: um evento que não seja `retry`, bytes que chegam do provedor pela saída, e um comando do agente até ele terminar; bytes que o programa manda e conexão recusada não são avanço; um modelo que escreve por 15 minutos sem evento → continua
    - o tempo conta do último avanço, ou da abertura do programa se não houve nenhum
    - resposta aceita, cancelamento, desvio e um `error` já escrito valem mais que o silêncio; o silêncio vem antes do limite de tempo da execução
    - vale o que havia na hora de encerrar: o que o programa escreve depois do sinal não apaga o motivo nem vira outro, nem um desvio; uma resposta aceita ainda vale
    - a sequência de `retry` encerra no primeiro `retry` que chega 10 minutos depois do primeiro dela, mesmo com bytes no meio: só `retry` há 10 minutos, contados do primeiro da sequência → encerra no `retry` seguinte, mesmo que cada recusa traga bytes
    - 9 min 59 s → continua; comando de 600 s → não conta
18. IF o opencode termina com `provider.free-limit` THEN the system SHALL pausar em `free_limit`, com `a cota gratuita do opencode acabou` e a hora do evento mais `retryAfterMs` em `resets_at`
    - 4.383.000 ms às 17:44:20 → `o limite volta em: 30/12/2026, 18:57:23`; sem `retryAfterMs`, ou com um que não é número maior que 0 → pausa sem hora
    - a visita não conta como tentativa, e a cópia fica; `resume` → a mesma conversa, pela regra do 24; `resume` antes da hora → tenta, e pausa de novo se for o caso
    - a cota já tinha acabado quando a execução começou → a prova e o plano, do Claude, seguem, e a pausa vem só no implementador
19. WHILE a cota de um modelo do opencode está esgotada numa execução the system SHALL pausar as outras antes de chamar **esse** modelo, qualquer que seja o login do Claude delas: `a cota gratuita do opencode acabou na execução <id>`
    - passou a hora, ou o mesmo modelo respondeu depois → não pausa; `opencode/big-pickle` responde → não libera o DeepSeek, nem é barrado por ele
    - sem a hora de volta, a parada vale até o modelo responder, também se a execução que parou foi cancelada; a resposta de uma visita começada antes da parada não a encerra
20. The system SHALL não deixar o limite de um programa valer para o outro
    - `usage_limit` ou `paid_credits` do Claude → o implementador do opencode começa; `free_limit` → testador, planejador e revisor começam
    - o opencode responde depois de um `usage_limit` ou `paid_credits` → a parada do Claude continua valendo; o Claude responde depois de um `free_limit` → a do opencode também
21. WHEN uma execução está em `free_limit` THEN `status` SHALL mostrar `waiting (free_limit)`, o detalhe, `o limite volta em:` e o `resume`, e `stats` SHALL contar `cota gratuita do opencode`
22. WHEN uma execução está em `free_limit` THEN o quadro SHALL dizer `A cota gratuita do opencode acabou no meio de <etapa>. Continuo?`, e a linha da hora de hoje
    - antes de a etapa começar → `antes de <etapa>`, como nos outros limites
23. IF o opencode termina com outro erro THEN the system SHALL gravar `failed` com o motivo e o que fazer
    - `provider.no-route` → `agent_unavailable`: `o opencode não oferece mais opencode/xyz; troque o model do implementer em claude.json e rode o ticket de novo: esta execução segue com o modelo que tinha`
    - outro tipo que começa por `provider.`, como `provider.auth` → `agent_unavailable`: `o opencode.ai recusou o pedido (<tipo>: <mensagem>); tente ovenbird resume <id>. Se repetir, o modelo pode ter saído do ar: troque o model do implementer em claude.json e rode o ticket de novo`
    - qualquer outro → `agent_broken`: `<tipo>: <mensagem>`; saiu sem evento nenhum → `agent_broken`, com a última linha do log
24. WHEN uma visita do opencode é retomada THEN the system SHALL continuar a mesma conversa, com `--session` e o id lido da saída, se um trecho dela já terminou uma fala, o id serve e a pasta `opencode/` existe e não está vazia; senão, abrir outra com o texto inteiro, o aviso de que a conversa se perdeu e uma chave nova. Um evento com outro `sessionID` vale também contra o que a chamada com lembrete levou em `--session`
    - a resposta já lida no disco, com a visita parada por `copy_broken` ou `proof_altered`, vale de novo com gasto zero; uma resposta aceita no último trecho vale mesmo sem a pasta `opencode/`; se a execução parou antes de lê-la, por qualquer motivo, como `ticket_altered` ou `checks_broken`, e nenhum evento disse o gasto dela, ela vale com o gasto das chamadas dessa saída
    - uma conversa que parou por desvio ou por troca de conversa também continua, no id de antes
    - quem continua recebe só o texto curto de `writeContinue`, com o motivo do último trecho que falou, se havia recusa guardada
    - o id vem do trecho mais novo da conversa que tem um: a primeira retomada morreu sem evento nenhum → a segunda usa o id do trecho anterior
    - morreu antes do primeiro evento, ou a cota acabou no primeiro pedido → nenhuma fala terminou: outra conversa
    - `sessionID` vazio, ausente ou que não é `ses_` seguido só de letras e números → não vale como id; o lembrete do 14 sem id → outra conversa, com o texto inteiro
    - um id diferente no meio da mesma saída → `agent_broken`: `o opencode trocou de conversa no meio do trabalho`; um vazio não conta como diferente
    - condutor morto com a resposta aceita já na saída → usada sem chamar o programa; `kill -9` no meio → a mesma conversa
    - `cancel` no meio → acaba em até 5 s, com `changes.patch`, e nenhum processo da caixa ou da ponte fica vivo

### S4: Um ticket de verdade (P1)

O que nenhum programa de mentira mostra. Não é código, e só roda com um sim próprio do dono do projeto.

**Acceptance Criteria**

25. WHEN o dono do projeto roda um ticket pequeno e público do Ovenbird com o opencode THEN the system SHALL ir de `run` a `delivered`, ou parar com um motivo dos critérios 14, 17, 18 e 23
    - anotar: quantas vezes a cota parou o ticket, quantas voltas ao planejador, se a prova passou de primeira, e o tempo do implementador
    - **Serve se:** 3 de 5 tickets chegam a `delivered` com no máximo uma volta ao planejador e uma parada de cota cada um; senão, o dono do projeto decide

## Sem prova

O que esta spec **não** sabe, e que nenhum critério antes do 25 mostra:

- **A qualidade do código.** Nenhum modelo gratuito escreveu ainda uma mudança do Ovenbird. O ensaio de 2026-12-30 parou na cota antes da primeira resposta.
- **Se a cota aguenta um ticket.** O tamanho não é publicado. Neste computador ela barrou já no primeiro pedido do ensaio; na nuvem, na segunda conversa. Um ticket com três tentativas pode precisar de dezenas de pedidos: pode ser que quase todo ticket pare ao menos uma vez.
- **Se era o id inventado que fazia o servidor recusar.** As rodadas de 2026-12-30 com ele foram recusadas no primeiro pedido, e um pedido mínimo sem ele passou; mas o tamanho do pedido, a caixa e a cota também mudavam.
- **De quem é a cota.** Se for do endereço de rede, outra pessoa da mesma rede a gasta, e várias execuções a dividem. O critério 19 só vê o que o Ovenbird gastou.
- **Se o modelo segue o contrato:** chamar `ovenbird_answer`, usar o formato com alternativas (`anyOf`) e caber no contexto dele.
- **Se a versão seguinte do opencode continua assim.** O programa muda rápido, e a documentação da variável do critério 9 não promete que ela barra plugin e servidor. O critério 4 recusa a versão que deixar de respeitá-la; o resto só aparece no teste com o programa de verdade, que o CI não roda, como já acontece com o do Claude Code.
- **O que o servidor responde quando um modelo gratuito sai do ar**, e se ele manda bytes para manter a conexão aberta sem trabalhar. Nesse último caso o critério 17 não vê a parada, e quem segura é o limite de minutos da execução.

## O que muda para as issues 30, 114 e 121

Esta fatia parte da S1 da 30 e entra antes da 114.

| Issue | O que rever |
| --- | --- |
| 30 | nada a mudar; a S1 dela já está na `main`. **Limite:** o planejador não pode usar o opencode. Para continuar a conversa, `src/planner-talk.ts` precisa do tamanho do contexto, da janela do modelo, da duração do cache, do aviso de conversa resumida e da hora da última fala, lidos da saída do Claude Code. A do opencode traz os tokens de cada fala, mas nos testes não trouxe a janela, a duração do cache nem um aviso de resumo. Quem quiser o opencode nesse papel resolve isso antes |
| 114, critérios 1 a 4 | sem `limits`, nada segura o opencode além do 17 e das visitas do fluxo. O critério 5 dela, 15 minutos sem linha, não vê um `retry` sem fim, porque cada um é uma linha, e encerraria um modelo que escreve por 15 minutos: para o opencode, vale o 17 no lugar dele |
| 114, critério 6 | contar também os `tool_use` do opencode. O lembrete do 14 fica na mesma saída, então a conta é da visita |
| 121 e a tabela da spec da onda | `free_limit` é uma parada nova: a proposta é tratá-la como `usage_limit`, só para o modelo dela. Decide-se lá |

## Tickets

Uma mudança só em cada um, um PR por ticket.

- **A a D e o F1** não mudam o que a pessoa vê: cada um é provado pelo próprio módulo.
- **E1** aceita a configuração e diz o que está errado nela. Do E1 ao E2, `check`, `run` e `ticket` recusam, com 1, um fluxo em que o opencode escreveria o código: `o opencode ainda não escreve o código nesta versão do Ovenbird; use "claude-code"`.
- **E2** confere a máquina e avisa que o código sai do computador. Do E2 ao F2, o `check` confere de verdade, e o `run` ainda recusa com o mesmo texto. O F2 tira essa recusa. Assim os casos de cada ticket passam pelo programa de verdade, sem uma porta só para os testes.
- **De F2 a I**, o que ainda não foi construído para com `failed` e o erro como veio: nada é cobrado nem perdido. A documentação só fala do opencode no J.

| Ticket | Entrega | Critérios | Arquivos | Depende de |
| --- | --- | --- | --- | --- |
| A | entender a saída do opencode: eventos, ciclos, custo e desfecho; só funções puras | 13, 15, 16, 18, 23 e 24, a parte da decisão, com o id da conversa | `src/opencode.ts`, `src/claude.ts` (exporta `readAnswer`), `tests/opencode.test.ts` | nada |
| B | a ferramenta `answer`, atendida pelo condutor | 11, 12 | `src/commands.ts`, `tests/opencode-answer.test.ts` | nada |
| C1 | a ponte e a saída que só deixa passar um endereço | 8 | `src/bridge.ts`, `src/exit.ts`, `tests/opencode-exit.test.ts` | nada |
| C2 | a caixa sem rede, que usa a ponte e a saída | 7, 8, 9 | `src/sandbox.ts`, `tests/opencode-box.test.ts` | C1 |
| D | o motivo `free_limit` no registro e nas telas | 21, 22 | `src/journal.ts`, `src/report.ts`, `src/board.ts`, `tests/board.test.ts` | nada |
| E1 | aceitar a configuração e dizer o que está errado nela | 1, 2, 3 e 6 | `src/runtime.ts`, `src/intake.ts`, `src/agent.ts`, `tests/opencode-config.test.ts` | nada |
| E2 | conferir a máquina e avisar | 4, 5 e 6 | `src/preflight.ts`, `src/runtime.ts`, `src/intake.ts`, `src/cli.ts`, `tests/opencode-check.test.ts` | E1, C2 |
| F1 | uma chamada do opencode: abrir, entregar o pedido, acompanhar e encerrar | 10, 13 e 16, na parte de uma chamada só | `src/opencode.ts`, `src/opencode-call.ts`, `src/claude.ts`, `tests/opencode-call.test.ts` | A, C2 |
| F2 | o implementador pelo opencode, do pedido ao veredito | 10, 13, 15, 16, e a parte do 20 que trata do limite do Claude | `src/agent.ts`, `src/opencode.ts`, `src/prompt.ts`, `src/store.ts`, `src/intake.ts`, `src/cli.ts`, `src/runtime.ts`, `src/plan-limit.ts`, `tests/fake-opencode.mjs`, `tests/opencode-run.test.ts`, `tests/opencode-config.test.ts`, `tests/opencode-check.test.ts`, `tests/plan-limit.test.ts` | B, E2, F1 |
| G | a cota: pausar, ver a de outra execução e não misturar com a do Claude | 18 menos continuar a mesma conversa, 19, e o resto do 20 | `src/plan-limit.ts`, `src/agent.ts`, `tests/plan-limit.test.ts`, `tests/opencode-quota.test.ts` | D, F2 |
| H | provedor fora do ar e outros erros | 17, 23 | `src/agent.ts`, `src/opencode.ts`, `src/opencode-call.ts`, `src/exit.ts`, `tests/opencode-errors.test.ts`, `tests/opencode-call.test.ts` | F2 |
| I1 | o lembrete: continuar a mesma conversa até duas vezes, antes de chamar a pessoa | 14 | `src/opencode.ts`, `src/opencode-call.ts`, `src/claude.ts`, `src/prover.ts`, `src/agent.ts`, `tests/opencode-reminder.test.ts` | F2 |
| I2 | retomada: continuar a mesma conversa depois de um `resume`, com o id lido da saída | 24 e a conversa do 18 | `src/agent.ts`, `src/opencode.ts`, `src/claude.ts`, `src/opencode-call.ts`, `tests/opencode-resume.test.ts` | I1 |
| J | documentar | 5, o texto | `docs/instalacao.md`, `docs/fluxo.md`, `docs/arquivos.md`, `docs/visao.md`, `docs/design.md`, `docs/situacao.md`, `docs/projeto.md`, `docs/criterios-opencode.md`, `.specs/features/opencode/plan.md`, `tests/opencode-docs.test.ts` | G, H, I2 |

A, B, C, D e E1 podem andar ao mesmo tempo. G, H, I1 e I2 mexem em `src/agent.ts`: um depois do outro. O critério 25 não vira ticket: é a medida do dono do projeto, depois do J.

## Out of scope

| Excluded | Why |
| --- | --- |
| Modelo local | é a parte 2 da issue |
| opencode para planejar, provar ou revisar | decidido: esses papéis são do Claude. Para planejar, falta também o que `src/planner-talk.ts` precisa |
| Modelo pago, chave de API ou conta no opencode | fora da issue; sem conta, nada pode ser cobrado |
| Trocar de programa sozinho no meio de uma execução | fora da issue |
| Trocar o modelo de uma execução já começada | Q2 |
| Uma opção no `setup`, ou na janela, para escolher o opencode | uma linha no arquivo basta até o critério 25 dizer se vale a pena |
| Escolher `effort` | o implementador não precisa, e nem todo modelo gratuito aceita |
| Mostrar tokens do opencode no `status` | a pessoa não decide nada com isso |
| Retomar sozinho quando a cota volta | hoje só a pessoa retoma; na onda, é a issue 121 |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Quando a pessoa é avisada de que o código sai do computador | uma linha em cada `check` e em cada `run` (Q1) | não precisa gravar quem já viu, e quem copia a configuração de outra pessoa também vê | y |
| O que fazer quando a cota acaba | esperar; `resume` continua a conversa (Q2) | trocar o modelo no meio pede mais um ticket, e a configuração nova já vale para a próxima execução | y |
| Quando se descobre que a cota já acabou | só quando chega a vez do implementador (Q3) | um pedido de teste gastaria a cota que falta; em troca, a prova e o plano já foram pagos | y |
| O modelo termina sem responder | dois lembretes, e depois para (Q4) | sem isso, um modelo mais fraco chamaria a pessoa à toa; cada lembrete gasta ao menos um pedido da cota | y |
| O que nunca pode acontecer | a lista de `Must never` (Q5) | veio da issue e do que os testes mostraram | y |

**Open questions:** none

## Answers

- O que já estava decidido na issue, em 2026-12-30: "Quero usar o opencode"; "A ideia desde o começo era usar um modelo especialista em código, não precisa necessariamente ser um Qwen"; e "Sim, é isso", sobre as duas partes - criteria 1, 2 / Out of scope
- Q1 a Q5, em 2026-12-30: "Aprovo a spec da issue 171 com as cinco recomendações, e publicar a spec (push, PR e merge com o CI verde)." - criteria 4, 5, 14, 18 / Must never / Out of scope

As cinco, como recomendadas:

| Pergunta | Resposta | Onde |
| --- | --- | --- |
| Q1. Quando avisar que o código sai do computador | uma linha em cada `check` e em cada `run` | critério 5 |
| Q2. O que fazer quando a cota acaba | pausar e continuar com `resume`; trocar o modelo só vale para execuções novas | critério 18 e Out of scope |
| Q3. Testar a cota antes de começar | não | critérios 4 e 18 |
| Q4. O modelo termina sem responder | dois lembretes, e depois para | critério 14 |
| Q5. O que nunca pode acontecer | a lista como está | Must never |

## Differences from the source

None - nenhuma tela acompanha o pedido

## Sources

- [Issue 171](https://github.com/mrpaiva/ovenbird/issues/171) - binding - o problema, o que se espera da parte 1 e o que fica fora
- [Spec da Agente](../agente/plan.md) - binding - o contrato do implementador, as caixas e os limites
- [Spec da onda](../onda/plan.md), critérios 1 a 10 e 49 a 51 (issues 114 e 121), e [Plano mais barato](../plano-mais-barato/plan.md) - binding - o que vem antes e depois
- Documentação do opencode: [Zen](https://opencode.ai/docs/zen/), [configuração](https://opencode.ai/docs/config/), [comandos](https://opencode.ai/docs/cli/commands/), [instruções](https://opencode.ai/docs/instructions/) e [permissões](https://opencode.ai/docs/permissions/), lida em 2026-12-30 - binding - o que o programa promete. As de comandos e instruções, no texto da versão 2.6.7, no repositório do opencode
