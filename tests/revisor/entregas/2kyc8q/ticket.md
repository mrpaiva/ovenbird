# Um comando válido, chamado logo depois de outro, às vezes é recusado

**Kind**: defect

## Problem

Issue 18 do Ovenbird. Um comando chamado logo depois de a execução gravar um evento às vezes sai com 1 e diz `a execução <id> mudou agora há pouco; veja o status`, sem nada ter mudado. O CI da `main` já falhou por isso, num `review` chamado depois de outro, e um script que encadeia comandos também pode ser recusado.

`takeOver()`, em `src/cli.ts`, recusa o comando chamado antes do último evento. A proteção está certa: uma resposta atrasada não pode valer para a pergunta seguinte. O erro está na hora da chamada. `calledAt()`, em `src/process.ts`, a calcula com dois números do Linux que só têm centésimos de segundo, `/proc/uptime` e o nascimento do processo. O arredondamento pode pôr essa hora até uns 10 ms antes da real, e o comando parece mais velho que o evento.

## Criteria

### S1: O arredondamento não recusa um comando válido (P1)

**Acceptance Criteria**

1. WHEN um comando é chamado depois do último evento da execução, mesmo no mesmo milissegundo, THEN the system SHALL aceitá-lo, sem recusar pela hora
1a. The system SHALL valer do mesmo jeito para o `answer` e para o `review`

### S2: A resposta atrasada continua recusada (P1)

**Acceptance Criteria**

2. WHEN um comando é chamado 50 ms ou mais antes do último evento, e só começa a rodar depois dele, THEN the system SHALL sair com 1, dizer `mudou agora há pouco` e não gravar evento
   - menos de 50 ms antes do evento, o comando pode ser aceito: a hora do Linux não separa os dois casos, e ninguém responde a uma pergunta nesse tempo
2a. The system SHALL valer do mesmo jeito para o `answer` e para o `review`
3. IF o último evento está no futuro, porque o relógio da máquina foi atrasado, THEN the system SHALL aceitar o comando, como hoje

## Como os casos preparam a execução

Nos casos, `ovenbird` é `node src/cli.ts` da cópia em teste. Cada caso cria, numa pasta temporária que também é o `HOME`, um projeto cujo fluxo só tem passos de pessoa, sem script e sem agente. Um fluxo assim roda dentro da caixa da prova:

- `flow/flow.json`: `{ "version": 1, "flow": "x", "start": "ask", "steps": { "ask": { "kind": "person", "question": "q?", "next": { "again": "ask", "ok": "delivered" } } } }`
- `project.json`: `{ "version": 1, "name": "d", "repository": "repo", "flow": "flow/flow.json" }`, com a pasta `repo` vazia
- `ticket.md`: `# T`

`ovenbird run project.json ticket.md` imprime o identificador, e `ovenbird status <id> --json` traz `state`. A execução fica em `waiting` quando faz a pergunta, e em `delivered` depois da resposta `ok`.

"Pôr o último evento na hora H" é reescrever só o campo `at` da última linha de `$HOME/.local/state/ovenbird/runs/<id>/events.jsonl`, com H em ISO e milissegundos, como `2026-12-27T10:00:00.123Z`. "Recusado pela hora" é sair com 1 e dizer `mudou agora há pouco` no stderr. Se um comando falhar de outro jeito, o caso grava essa mensagem no lugar da contagem.

## Cases

### case-1

- criterion: 1
- level: command
- action: levar a execução a `waiting`; 60 vezes, uma depois da outra: esperar `waiting`, pôr o último evento na hora de agora e, sem esperar, chamar `ovenbird answer <id> again`; gravar quantas das 60 foram recusadas pela hora
- expected: `0`
- uses: none
- old_code: fails

### case-1a

- criterion: 1a
- level: command
- action: levar a execução a `delivered`; 60 vezes, uma depois da outra: pôr o último evento na hora de agora e, sem esperar, chamar `ovenbird review <id> recusaria "motivo <i>"`, com i de 1 a 60; gravar quantas das 60 foram recusadas pela hora
- expected: `0`
- uses: none
- old_code: fails

### case-2

- criterion: 2
- level: command
- action: levar a execução a `waiting`; 10 vezes, uma depois da outra: abrir, sem esperar que termine, `sh -c 'sleep 0.3; exec node <caminho>/src/cli.ts answer <id> again'`, tomar a hora T logo depois de o processo ser criado, pôr já o último evento em T mais 50 ms, e esperar o processo terminar; gravar quantas das 10 foram recusadas pela hora e quantos eventos entraram no arquivo, no formato `recusadas=<n> eventos=<n>`
- expected: `recusadas=10 eventos=0`
- uses: none

### case-2a

- criterion: 2a
- level: command
- action: o mesmo do case-2, com a execução em `delivered` e o comando `review <id> recusaria "tarde <i>"` no lugar do `answer`, com i de 1 a 10
- expected: `recusadas=10 eventos=0`
- uses: none

### case-3

- criterion: 3
- level: command
- action: levar a execução a `waiting`, pôr o último evento uma hora à frente de agora, chamar `ovenbird answer <id> again` uma vez e gravar quantas chamadas foram recusadas pela hora
- expected: `0`
- uses: none

## Delivery

- title: fix(cli): accept a command called right after another
- changes: Um comando chamado logo depois de outro não é mais recusado com "mudou agora há pouco" sem nada ter mudado.
  O Linux só dá a hora em que um programa foi chamado com precisão de centésimo de segundo, e o arredondamento fazia o comando parecer mais velho que o último evento.
  Uma resposta chamada antes de a pergunta existir continua recusada. A exceção é a que foi chamada menos de 50 ms antes, que pode ser aceita.
  Closes #18
- check: Rode `npm test` e `npm run sabotage -- fluxo-7`. O teste do critério 22 da Fluxo, que chama uma resposta antes de a pergunta existir, continua passando, e a sabotagem que tira essa proteção continua pega.

## Fora do escopo

- Tirar a conferência da hora, repetir o comando sozinho ou pôr uma espera entre os comandos: o defeito é da hora calculada, e esperar não a corrige.
- Mudar o texto da recusa, os outros motivos de recusa ou a trava da execução.
- Dependência nova.

## Para quem escreve o código

- Isto é uma correção, e não uma fatia. Este ticket, aprovado pelo dono do projeto, é a spec dela. Não crie pasta em `.specs/` nem ative a skill `tlc-spec-lean`, e não há `review.md` nem tabela de critérios em `docs/` a atualizar: as correções anteriores do repositório também entraram sem isso. As outras regras do `AGENTS.md` valem.
- Crie `tests/called-at.test.ts`. Ele põe o último evento na hora de agora, chama o comando dezenas de vezes e exige zero recusas. No código antigo, ele precisa falhar pela recusa, e não por um import. Outro teste dele cobre a chamada atrasada. Os nomes começam por `issue 18, critério <n>`, com o número deste ticket.
- A conferência da hora continua valendo para todo comando que passa por `takeOver()`, como `resume` e `publish`, e não só para os dois dos casos.
- A prova roda numa caixa em que o `bwrap` não abre outro `bwrap`. Um teste com passo de script ou de agente falha ali, e por isso só parte da suíte está nas conferências. Um teste com um fluxo só de pessoas funciona.
- A linha da conferência em `src/cli.ts` está copiada letra por letra em `tests/sabotage/list.ts`, na sabotagem `fluxo-7`, e em `tests/deadlines.test.ts`. Se ela mudar, as duas cópias mudam junto.
- Antes de responder, rode as conferências do projeto que a caixa permite: `npm run typecheck` e `node --test` com o teste novo e com `tests/deadlines.test.ts`.
