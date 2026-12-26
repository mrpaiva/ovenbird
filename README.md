# Ovenbird

Conduz um processo descrito num arquivo, passo a passo, e para quando precisa de uma pessoa. Você inicia, fecha o terminal e volta depois: encontra o trabalho terminado ou uma pergunta esperando, com tudo registrado.

Estão prontas as duas primeiras fatias do [desenho completo](docs/design.md):

- **Fluxo:** os passos são scripts e perguntas. [Spec](.specs/features/fluxo/plan.md), [resultado de cada critério](docs/criterios.md) e [revisão](.specs/features/fluxo/review.md).
- **Ticket:** critérios e roteiro entram juntos, são conferidos e aprovados numa parada só. [Spec](.specs/features/ticket/plan.md), [resultado de cada critério](docs/criterios-ticket.md) e [revisão](.specs/features/ticket/review.md).

Passos `agent` já são aceitos pelo `check`, mas o `run` ainda os recusa.

## O que a máquina precisa ter

Linux, Node 24, `flock` (util-linux), `bwrap` (bubblewrap), `git`, quando um ticket cita nomes do código, e, para os avisos na área de trabalho, `notify-send`. Não há dependência em execução.

```bash
npm link            # deixa o comando `ovenbird` disponível a partir desta pasta
npm install && npm run typecheck && npm test
```

Para saber se os testes ainda protegem o que as revisões acharam, `npm run sabotage` desfaz as correções numa cópia do projeto, uma por vez, e exige que o teste de cada uma falhe. Demora perto de dois minutos. `npm run sabotage -- ticket-7` faz só uma, e a lista está em `tests/sabotage/list.ts`.

O `npm link` aponta para esta pasta. Um pacote instalado de verdade não funcionaria, porque o Node não executa `.ts` dentro de `node_modules`.

## Uso

| Comando | O que faz |
| --- | --- |
| `ovenbird check <fluxo.json>` | imprime `válido`, ou um erro por linha |
| `ovenbird check <projeto.json> <ticket.md>` | o mesmo, para projeto, fluxo e ticket, sem começar nada |
| `ovenbird run <projeto.json> <ticket.md>` | começa e imprime o identificador da execução |
| `ovenbird status [execução] [--json]` | lista todas, ou detalha uma |
| `ovenbird answer <execução> <resposta> [texto]` | responde à pergunta pendente |
| `ovenbird resume <execução>` | retoma uma execução `failed` |
| `ovenbird cancel <execução>` | encerra uma execução que não terminou |

Saída 0: feito. Saída 1: recusado, com o motivo no stderr. Saída 2: argumentos errados.

## Um exemplo pequeno

`projeto.json`, com caminhos que partem dele mesmo:

```json
{ "version": 1, "name": "demo", "repository": ".", "flow": "fluxo/flow.json" }
```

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

O ticket desse fluxo segue o formato de [ticket.md](docs/ticket.md), com critérios e casos. O `status` mostra os dois na aprovação, e cada passo os recebe já lidos em `approved`, ao lado do texto.

Editar o arquivo depois não muda a execução em andamento, e o `status` avisa. Para mudar o ticket nela, edite o arquivo e dê uma resposta que leve à aprovação. O texto novo vira outra versão, e aprovar recomeça contagens, resultados e respostas. O que um script deixou em arquivo continua lá: ele sabe que o ticket mudou por `approved.version`.

Um fluxo sem esse passo aceita qualquer texto como ticket.

## Onde fica cada coisa

O estado mora em `~/.local/state/ovenbird/runs/<id>/`. `events.jsonl` é o registro, e o estado é sempre calculado a partir dele. `ticket.md` é a primeira versão do ticket, e as seguintes são `ticket-2.md`, `ticket-3.md`.

| Arquivo | Papel |
| --- | --- |
| `src/flow.ts` | formato do fluxo e do projeto, e a conferência; funções puras |
| `src/state.ts` | estado, contagens e próximo passo a partir dos eventos; funções puras |
| `src/ticket.ts` | formato do ticket e a conferência; funções puras |
| `src/names.ts` | procura no repositório os nomes que o ticket cita |
| `src/versions.ts` | grava e confere as versões do ticket |
| `src/cli.ts`, `src/report.ts` | comandos e o que eles imprimem |
| `src/intake.ts` | leitura, conferência e cópia do que uma execução recebe |
| `src/store.ts` | pasta da execução e leitura do estado atual |
| `src/journal.ts` | gravação e leitura de `events.jsonl` |
| `src/lock.ts` | trava da execução |
| `src/process.ts` | identificar e encerrar processos |
| `src/launch.ts`, `src/watch.sh`, `src/after-crash.ts` | lançam o condutor solto do terminal e avisam se ele morrer |
| `src/conductor.ts` | executa um passo por vez até terminar ou parar |
| `src/runner.ts` | executa um script no `bwrap` e lê o veredito |
| `src/notify.ts` | aviso na área de trabalho |

## Limites conhecidos

- Um contêiner Docker iniciado por um passo não morre com ele. O script limpa os seus quando recebe `interrupted: true`.
- Depois de reiniciar a máquina ninguém avisa: a execução aparece como `failed (interrupted)` no `status`, e a retomada é manual.
- `run` promete responder em 2 segundos. Com 60 mil arquivos na pasta do fluxo, ele demorou de 2 a 5.
- A procura de nomes é por palavra e não entende o código: uma palavra comum pode ser achada num comentário. O `status` mostra onde achou.
- Dentro de um contêiner, `/proc/locks` pode não mostrar a trava, e o `status` mostraria uma execução viva como interrompida. O programa foi feito para rodar direto na máquina.

## Créditos

O método `delivery-test`, usado aqui para provar as entregas, é do Saíde.

## Licença

[MIT](LICENSE).
