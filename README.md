# Ovenbird

Conduz um processo descrito num arquivo, passo a passo, e para quando precisa de uma pessoa. Você inicia, fecha o terminal e volta depois: encontra o trabalho terminado ou uma pergunta esperando, com tudo registrado.

Esta é a primeira fatia, a **Fluxo**: os passos são scripts e perguntas. Passos `agent` já são aceitos pelo `check`, mas o `run` ainda os recusa. O que precisa ser verdade está em [plan.md](.specs/features/fluxo/plan.md), e o desenho completo, em [design.md](docs/design.md). O resultado de cada critério está em [criterios.md](docs/criterios.md), e a revisão, em [review.md](.specs/features/fluxo/review.md).

## O que a máquina precisa ter

Linux, Node 24, `flock` (util-linux), `bwrap` (bubblewrap) e, para os avisos na área de trabalho, `notify-send`. Não há dependência em execução.

```bash
npm link            # deixa o comando `ovenbird` disponível a partir desta pasta
npm install && npm run typecheck && npm test
```

O `npm link` aponta para esta pasta. Um pacote instalado de verdade não funcionaria, porque o Node não executa `.ts` dentro de `node_modules`.

## Uso

| Comando | O que faz |
| --- | --- |
| `ovenbird check <fluxo.json>` | imprime `válido`, ou um erro por linha |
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

## Onde fica cada coisa

O estado mora em `~/.local/state/ovenbird/runs/<id>/`. `events.jsonl` é o registro, e o estado é sempre calculado a partir dele.

| Arquivo | Papel |
| --- | --- |
| `src/flow.ts` | formato do fluxo e do projeto, e a conferência; funções puras |
| `src/state.ts` | estado, contagens e próximo passo a partir dos eventos; funções puras |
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
- Dentro de um contêiner, `/proc/locks` pode não mostrar a trava, e o `status` mostraria uma execução viva como interrompida. O programa foi feito para rodar direto na máquina.

## Créditos

O método `delivery-test`, usado aqui para provar as entregas, é do Saíde.

## Licença

[MIT](LICENSE).
