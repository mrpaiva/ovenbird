# Escrever um fluxo

O fluxo é o arquivo que diz os passos de uma execução e para onde cada resultado leva.

## Um exemplo pequeno

`projeto.json`, com caminhos que partem dele mesmo:

```json
{ "version": 1, "name": "demo", "repository": ".", "flow": "fluxo/flow.json" }
```

O campo opcional `wave`, como `"wave": { "flow": "onda/flow.json" }`, diz que fluxo as ondas do projeto usam; só `ovenbird wave check` o lê, e as execuções seguem o de `flow`.

`fluxo/flow.json`:

```json
{
  "version": 1,
  "flow": "demo",
  "start": "prove",
  "steps": {
    "prove": {
      "kind": "script",
      "command": ["node", "prove.mjs"],
      "timeout_seconds": 60,
      "max_same_failure": 2,
      "next": { "passed": "delivered", "failed": "ask", "repeated": "ask" }
    },
    "ask": {
      "kind": "person",
      "question": "Como seguir?",
      "next": { "continue": "prove", "cancel": "cancelled" }
    }
  }
}
```

`fluxo/prove.mjs`:

```js
import fs from 'node:fs';
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
console.error('isto vai para o log do passo');
const ok = input.answers.length > 0;
console.log(JSON.stringify(ok ? { verdict: 'passed' } : { verdict: 'failed', failure: 'case-1', summary: 'ainda não' }));
```

O script recebe a entrada em JSON no stdin, imprime um único objeto no stdout e sai com 0 sempre que houve veredito. Ele roda a partir da cópia da pasta do fluxo; o repositório chega só como caminho, em `project.repository`.

## Aprovar o ticket

Um passo de pessoa com `"approves": "ticket"` é a aprovação. Ele é o começo do fluxo, e nada roda antes de `approved`:

```json
"approve": {
  "kind": "person",
  "approves": "ticket",
  "question": "Aprova o ticket e o roteiro?",
  "next": { "approved": "prove", "change_ticket": "approve", "cancel": "cancelled" }
}
```

O ticket desse fluxo segue o formato de [ticket.md](ticket.md), com critérios e casos. O `status` mostra os dois na aprovação, e cada passo os recebe já lidos em `approved`, ao lado do texto.

Editar o arquivo depois não muda a execução em andamento, e o `status` avisa. Para mudar o ticket nela, edite o arquivo e dê uma resposta que leve à aprovação. O texto novo vira outra versão, e aprovar recomeça contagens, resultados e respostas. O que um script deixou em arquivo continua lá: ele sabe que o ticket mudou por `approved.version`.

Um fluxo sem esse passo aceita qualquer texto como ticket.

## Passos de agente

Um passo `agent` tem um papel, e não um modelo. O `planner` lê o código e escreve um plano; o `implementer` o executa. Num fluxo com prova há mais dois, o `tester` e o `reviewer`. O fluxo precisa começar pela aprovação do ticket. Há um exemplo inteiro em [examples/agente](../examples/agente).

```json
"plan": {
  "kind": "agent", "role": "planner",
  "next": { "planned": "implement", "product_question": "ask" }
},
"implement": {
  "kind": "agent", "role": "implementer", "max_visits": 3,
  "next": { "done": "prove", "contradiction": "ask", "blocked": "plan", "no_change": "plan", "exhausted": "ask" }
},
"prove": {
  "kind": "script", "isolated": true, "command": ["node", "steps/prove.mjs"],
  "next": { "passed": "delivered", "failed": "plan" }
}
```

O projeto ganha estes campos:

| Campo | O que diz |
| --- | --- |
| `runtime` | o arquivo com o modelo de cada papel, como [este](../examples/agente/claude.json), e, se você quiser, os limites, no campo `limits`; obrigatório |
| `protected` | o que o agente não pode mudar, como configuração de testes e de CI; obrigatório, e pode ser `[]`. Só `*`, `**` e `?` são especiais, e o nome de uma pasta vale para tudo dentro dela |
| `base` | de que commit a cópia parte; sem ele, `HEAD` |
| `readonly` | pastas prontas que os comandos enxergam dentro da cópia: `{ "node_modules": "/srv/deps/loja/node_modules" }` |
| `tools` | programas fora de `/usr` que os comandos usam: `["/opt/python-3.13"]` |
| `checks` | num fluxo com prova, os testes que o projeto já tem; veja [Provar a mudança](prova.md) |
| `review` | num fluxo com `reviewer`, obrigatório: `true` chama o revisor, `false` faz o passo responder `skipped` |

**O que o agente alcança.** Só uma cópia do último commit, dentro da pasta da execução. Ele não vê a pasta pessoal, o repositório de verdade, as variáveis de ambiente nem o seu `CLAUDE.md`. Os comandos que ele roda ficam sem rede, então as dependências precisam estar prontas em `readonly`. Um script do fluxo que roda código do agente deve ter `"isolated": true`: ele entra na mesma caixa e recebe a cópia em `worktree`.

**Quanta memória ele usa.** Cada comando do agente, programa da prova, item de `checks` e script isolado pode usar até um quarto da memória do computador, somando os processos dele e os arquivos que ele grava em `/tmp` e `/dev/shm`. Passou disso, só ele é encerrado, e o motivo aparece: `passou de 7680 MB de memória`. O comando do agente devolve isso como resposta, um caso da prova ou um item de `checks` falha (no código de partida, o item para a execução), e um script isolado para a execução. A conferência é a cada 0,2 s: um programa pode passar do limite por um instante, e um que termina antes dela não é encerrado. Memória compartilhada que não é arquivo não entra na conta. O programa do agente e os scripts comuns do fluxo não têm esse limite.

**Quando ele pergunta.** O agente só para por um motivo desta lista: conteúdo suspeito, desvio do objetivo escrito, falta de um jeito seguro, falta de um fato que só outra pessoa tem, decisão irreversível ou pública, ticket que se contradiz, ou uma regra do repositório que contradiz o ticket. O `status` mostra a dúvida, o motivo e o que ele já tentou. O que é pequeno e fácil de desfazer ele decide, e o `status` lista as decisões. Se foi um limite que parou a execução, o `status` lista as tentativas.

**O que ele recebe.** As instruções de cada papel ficam em [roles/](../roles), e cada execução usa até o fim a cópia que fez delas. Todos sabem o que a caixa dos comandos não permite; os papéis da execução recebem também a lista de `checks`: o implementador é instruído a não rodar a suíte inteira se ela não está ali, e a anotar nas decisões o que falta rodar fora, sem parar por isso; o revisor, a rodar só os testes ligados à mudança, e a anotar nas observações o que falta. O ticket, as respostas, o plano, a lista de [regras do repositório](regras.md#seguir-as-regras-do-repositório), os `checks`, a diferença e a saída dos comandos vão marcados como dado. A marca ajuda o modelo a não tomar aquilo por ordem, mas quem garante papel, limite e arquivo protegido é o Ovenbird.

**Quanto gasta.** O Claude Code usa o login que já existe na máquina e sai do limite do plano; o login e esse limite são só dele. O gasto e a cota do opencode estão em [Escrever com o opencode](#escrever-com-o-opencode). O valor em dólares é uma estimativa a preço de API. Os limites de gasto e de tempo em `limits` são opcionais e cada um vale sozinho: sem `limits`, a execução não para por custo nem por tempo; com eles, para ao chegar no que foi configurado. O `run` mostra o que vale na linha `limite:`. Ao chegar no limite de gasto ou de tempo configurado, no limite do plano, ou se o programa começar a usar créditos pagos, a execução espera, e `ovenbird resume` continua a mesma conversa. Quando um plano é refeito, o planejador também continua a conversa do plano anterior, com a lista dos arquivos que mudaram, em vez de reler o projeto; depois de 55 minutos parada, ou se a base, a prova ou o ticket mudaram, ou se a última chamada dele travou, ele abre outra. Isso vale também quando `ovenbird resume` retoma um plano que estava sendo refeito. Quando o limite do plano acaba numa execução, as outras do mesmo login e da mesma família de modelo pausam antes de chamar um modelo, sem gastar nem perder tentativa; se foi crédito pago em uso, pausam as de qualquer família. O `status` diz em que execução o limite acabou e, se o Claude informou, quando volta. Nenhuma volta sozinha: `ovenbird resume` sempre tenta uma vez, e `ovenbird ticket` avisa antes de tentar. O `status --json` separa o gasto, o tempo e os ciclos de editar e rodar por papel, em `usage.by_role`.

**Quando uma chamada trava.** Uma chamada do Claude Code que fica 15 minutos sem escrever nada, sem comando rodando nem na fila, ou que passa de 400 usos de ferramenta, é encerrada. Se a resposta já tinha chegado, ela vale. Senão, a visita conta, e o passo tenta de novo sozinho, uma vez, numa conversa nova, com o que já foi escrito na pasta. Se a segunda chamada seguida também trava, a execução para em `failed (agent_idle)` ou `failed (agent_endless)`, com o motivo em `detalhe`, e `ovenbird resume` tenta de novo, numa visita e conversa novas. Sem visita sobrando depois da primeira travada, vale o destino de `exhausted`. No pedido mínimo do começo, o motivo é `agent_unavailable`, e nada disso tenta de novo; o `ovenbird ticket` termina com o motivo na tela, e também não tenta de novo. Para o opencode valem [10 minutos sem nada do provedor](#escrever-com-o-opencode), e não há teto de usos de ferramenta: ali a primeira travada já para a execução, e `resume` continua a mesma conversa.

**O que sai.** No fim, a mudança fica em `changes.patch`, na pasta da execução, e o `status` mostra onde. Para usá-la: `git apply <arquivo>` no seu repositório. Um fluxo com prova pode também entregá-la numa branch, como está em [Receber a mudança numa branch](entrega.md#receber-a-mudança-numa-branch).

## Escrever com o opencode

O opencode pode escrever o código de uma execução, no lugar do Claude Code, com um modelo gratuito na nuvem. O que ele pede está em [Instalação](instalacao.md). Para ligá-lo, troque o `implementer` no arquivo de `runtime`, que o `setup` grava em `~/.config/ovenbird/<projeto>/claude.json`, e deixe o resto como está. O exemplo abaixo é um arquivo inteiro e curto, sem `short` nem `ticket`; num projeto já configurado, não apague o que já existe.

```json
{
  "version": 1,
  "roles": {
    "planner": { "program": "claude-code", "model": "claude-opus-5-6", "effort": "high" },
    "tester": { "program": "claude-code", "model": "claude-opus-5-6", "effort": "high" },
    "implementer": { "program": "opencode", "model": "opencode/deepseek-v4.1-flash-free" },
    "reviewer": { "program": "claude-code", "model": "claude-opus-5-6", "effort": "high" }
  }
}
```

Só o `implementer` aceita o opencode, em `roles` e em `short`, e ele não tem `effort`. Os outros papéis são do Claude Code.

**O que sai do computador.** O ticket, o plano e o que o modelo ler do projeto vão para `opencode.ai`. `check` e `run` avisam, com o nome do modelo. O que cada modelo faz com os dados está em https://opencode.ai/docs/zen/.

**Quando a cota gratuita acaba.** A execução espera, e as outras que usam o mesmo modelo também. O limite do plano do Claude é outro e não para o opencode. Nenhuma volta sozinha: `ovenbird resume` tenta de novo e continua a mesma conversa quando ela foi guardada; senão, abre outra.

**Quando ele termina sem responder.** Recebe até dois lembretes na mesma conversa, a cada abertura do passo. Na terceira vez, a execução para com `failed (invalid_verdict)`.

**Quando o provedor não responde.** 10 minutos sem nada do provedor, ou só com tentativas recusadas, sem comando rodando, dão `failed (agent_unavailable)`. Não há teto de usos de ferramenta.

**O gasto dele.** É o que o opencode informa: zero num modelo gratuito. O tempo conta no limite de minutos, quando houver.

**Trocar o modelo.** Mudar o `claude.json` vale para as execuções novas; uma que já começou segue com o que tinha.
