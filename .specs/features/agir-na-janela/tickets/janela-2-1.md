# O leitor do painel diz o que a aprovação oferece

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, já diz o que o ticket pede. Falta a caixa de `Sua vez` numa aprovação: a pergunta, as respostas que o motor aceita e o caminho que ele sugere. Sem isso a janela não tem o que oferecer, e quem aprova volta ao terminal.

É a parte 2-1 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 13, 14 e 25 no que toca o leitor. O desenho e o clique são da parte 2-4.

## Criteria

### S1: A caixa de uma aprovação (P1)

**Acceptance Criteria**

1. WHEN a execução espera a resposta do passo que aprova o ticket THEN the system SHALL pôr na linha `heading`, igual a `Aprovar`, `intro`, igual a `Você confere o que tem que dar. Depois do sim, isso não muda sem você.`, e `stop`, com `act` igual a `approve`, `question`, `options` e, como no cartão do quadro, `since` e `ago`
   - `question` é `Aprova estes N casos?`; com 1, `Aprova este caso?`; sem nenhum, ou sem a cópia do ticket, `Aprova este ticket?`
   - em qualquer outro estado, nenhum dos três campos vem
2. The system SHALL dar em `options` só as respostas que a pessoa pode dar agora, cada uma com `verdict`, `title` e, quando há, `help`, nesta ordem: o caminho curto, o completo e a que lê o ticket de novo; a de cancelar não entra
   - sem `paths`, a única de aprovar é `approved`, com o título `Aprovar e começar`, sem `help`
   - com `paths`, `approved_short` é `Curto`, com `Modelos mais rápidos. A revisão olha só o que a mudança tocou e quem chama.`, e `approved` é `Completo`, com `Os modelos de sempre. A revisão olha o projeto.`; trancado, o curto não vem
   - a que lê o ticket de novo é a primeira de `ticketChanges`, qualquer que seja o nome dela, e vem sempre que o fluxo a tem, também com o arquivo igual, quando o motor ainda a recusaria: `Ler o ticket de novo`, com `Para mudar o ticket, edite <caminho> e clique aqui.`, com o caminho do arquivo de origem; num fluxo sem ela, não vem
3. WHEN o fluxo oferece o curto e a sugestão do motor pode ser lida THEN `stop` SHALL trazer `paths`, com `chosen`, igual a `short` ou `full`, `locked`, verdadeiro ou falso, `line` e `why`
   - `line` é `Sugiro o curto: <motivos>.`, `Sugiro o completo: <motivos>.` ou, trancado, `Só o completo: <motivos>.`
   - os motivos são os do motor, com vírgula entre eles e ` e ` antes do último; com mais de 5, os 5 primeiros com vírgula e ` e mais N`
   - `why` é `Os passos são os mesmos nos dois. Se a mudança sair maior que o previsto, eu passo para o completo e aviso.`; trancado, `Não ofereço quando há risco: login, permissão, dinheiro, dados ou dependência.`; trancado só por faltar `## Scope`, não vem
4. IF o ticket não pode ser aprovado como está THEN `stop` SHALL trazer `errors`, uma lista de textos, e nem `paths` nem resposta de aprovar
   - o ticket não passa mais na conferência → os erros que o motor gravou, um por item, como foram gravados
   - a cópia da versão atual sumiu ou foi alterada → um item, com a frase que o motor já usa
   - o arquivo de origem mudou → um item, `O arquivo do ticket mudou depois desta versão, e eu só aprovo a que está nele.`; com ele apagado, o motor deixa aprovar, e não há erro
   - com mais de um motivo, vale só o primeiro desta ordem

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. **O leitor** é `node src/run-feed.ts <id>`, com a entrada ligada a `/dev/null`; o que se compara é o campo `stop` da linha. Se ele não vem onde o caso o espera, o caso grava `[]`.

**O repositório** é `repo`, na pasta temporária, com um commit que tem só `src/a.js`, com `export const a = 1;`.

**Uma execução** é `.local/state/ovenbird/runs/<id>/`, escrita à mão, com um `lock` vazio, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual ao caminho de `repo` e `flow` igual a `flow.json`), `flow/flow.json`, igual a `examples/entrega/flow/flow.json`, `ticket.md`, `runtime.json`, igual a `{"version":1,"roles":{}}`, e `events.jsonl`. **O ticket** tem estas linhas, com uma vazia entre um bloco e outro: `# Lista em ordem`; `## Problem`; `A lista sai fora de ordem.`; `## Cases`; `### um`, e logo abaixo dele, depois de uma linha vazia, `- criterion: 1`, `- level: command`, `- action: pedir`, `- expected: ok` e `- uses: none`, sem linhas vazias entre si; `## Scope`; e, sem linha vazia entre si, `- files: src/a.js` e `- risk: none`. **O arquivo de origem** é `t.md`, na pasta temporária, com o mesmo texto.

Cada evento tem `v` 1, `seq` a partir de 1 e `at`, 2026-12-01 às 12:00:00 em UTC. O primeiro é `run_created`, com `project` igual a `loja`, `flow` igual a `f`, `base` igual ao commit inteiro do repositório e, em `ticket`, `version` 1, `sha256` do texto e `source` igual ao caminho inteiro de `t.md`. O segundo é `asked`, com `step` igual a `approve`, `question` igual a `Aprova?` e `options` igual a `["approved"]`.

## Cases

### a-pergunta

- criterion: 1
- level: command
- action: rodar o leitor com três execuções: a primeira como está; a segunda com outro caso, `### dois`, igual ao primeiro; e a terceira com um evento a mais, `answered`, com `step` igual a `approve`, `verdict` igual a `approved` e `text` vazio. Gravar uma lista JSON com `question` e `since` da primeira, `question` da segunda e se `stop` falta na terceira
- expected: `["Aprova este caso?","2026-12-01T12:00:00.000Z","Aprova estes 2 casos?",true]`
- uses: src/run-feed.ts

### as-respostas

- criterion: 2
- level: command
- action: rodar o leitor com três execuções: a primeira como está; a segunda com `- risk: money`; e a terceira sem `approved_short` no passo `approve` do fluxo. Gravar uma lista JSON com, para cada uma, a lista de `verdict` e `title` das respostas, e, no fim, se o `help` da última resposta da primeira é `Para mudar o ticket, edite `, o caminho de `t.md` e ` e clique aqui.`
- expected: `[[["approved_short","Curto"],["approved","Completo"],["change_ticket","Ler o ticket de novo"]],[["approved","Completo"],["change_ticket","Ler o ticket de novo"]],[["approved","Aprovar e começar"],["change_ticket","Ler o ticket de novo"]],true]`
- uses: src/run-feed.ts

### o-caminho

- criterion: 3
- level: command
- action: rodar o leitor com quatro execuções: a primeira como está; a segunda com `- files: src/a.js, src/b.js, src/c.js, src/d.js`; a terceira com `- risk: money`; e a quarta com o repositório apagado depois do commit. Gravar uma lista JSON com `chosen`, `locked` e `line` de cada uma das três primeiras e com se `paths` falta na quarta
- expected: `[["short",false,"Sugiro o curto: 1 arquivo previsto, 1 caso e nenhum risco."],["full",false,"Sugiro o completo: são 4 arquivos previstos, fora testes e documentação, e o curto é para até 3."],["full",true,"Só o completo: o ticket declara risco de dinheiro."],true]`
- uses: src/run-feed.ts

### nao-pode-aprovar

- criterion: 4
- level: command
- action: uma execução cuja cópia, `ticket.md`, ganhou uma linha a mais depois de o `sha256` ser gravado. Rodar o leitor e gravar uma lista JSON com `question`, a lista de `verdict` das respostas, se `paths` falta, quantos itens `errors` tem e se o primeiro começa com `a cópia da versão 1 do ticket foi alterada`
- expected: `["Aprova este ticket?",["change_ticket"],true,1,true]`
- uses: src/run-feed.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. O que o leitor já escreve fica igual, e o quadro também.
- A decisão é pura, em `src/panel.ts`. O que vem do disco, a sugestão e o problema da cópia, é lido em `src/run-feed.ts` e chega a `panel` como o estado do arquivo de origem e os limites já chegam.
- A sugestão é a de `suggest`, de `src/intake.ts`, a mesma que o `status` mostra. Leia-a só quando a execução espera a aprovação, tem `base` e o fluxo oferece o curto, porque ela abre o `git`. Com `--follow`, o leitor relê a cada segundo: guarde a última sugestão por execução, `base` e `sha256` do ticket, e não guarde um erro. Um erro ao ler tira só `paths`, e não a linha.
- Use `isApproval`, `offersShort` e `ticketChanges`, de `src/flow.ts`, e `copyProblem`, de `src/versions.ts`. Uma execução à espera de outra, ou parada por limite, não espera a resposta, também no passo de aprovar.
- `since` e `ago` saem da mesma conta do cartão, em `src/board.ts`: exporte-a, sem a copiar e sem mudar o que o quadro mostra.
- Todo texto que vem do ticket, do motor ou do caminho passa por `oneLine`.
- O leitor continua sem alcançar `src/control.ts`, `src/launch.ts` e `src/cli.ts`: um teste que já existe confere isso.
- Na porta 1 da tabela Landing da spec, acrescente `errors` a `stop`, e diga nos critérios 13 e 14 as frases que eles não traziam: `Aprova este ticket?` e a do arquivo de origem mudado.
- Os testes ficam em `tests/panel.test.ts` e em `tests/run-feed.test.ts`, com `janela, critério 13`, `14` ou `25` no nome. Todo critério deste ticket e toda linha dele ganham um, também quando um caso já os cobre. Um deles dá ao fluxo outro nome para `change_ticket`, outro confere uma execução à espera de outra no passo de aprovar, outro confere os erros gravados pelo motor, outro o arquivo de origem mudado e o apagado, e outro que a sugestão guardada não é lida de novo. Nenhum lê o relógio. Dois testes que já existem comparam a linha inteira de uma espera de aprovação, o primeiro de cada arquivo: acrescente neles só os campos novos, e no de `tests/run-feed.test.ts` confira `ago` à parte, porque ele depende da hora. Nenhum outro muda.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 13, 14 e 25, e que o desenho é da parte 2-4. Em `docs/arquivos.md`, a linha de `src/panel.ts` passa a citar a caixa da aprovação.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(window): tell what an approval offers in the panel (#247)
- changes: O leitor do painel passa a dizer, numa execução à espera da aprovação, a pergunta, as respostas que o motor aceita e o caminho que ele sugere, ou por que o ticket não pode ser aprovado como está. É a parte 2-1 da issue #247. Refs #247.
- check: rode `node src/run-feed.ts <execução>` com uma execução sua à espera da aprovação: a linha traz `stop`, com `Aprova` na pergunta.
- branch: feature/window-approval-stop

## Scope

- files: src/panel.ts, src/run-feed.ts, src/board.ts, tests/panel.test.ts, tests/run-feed.test.ts, docs/criterios-agir-na-janela.md, docs/arquivos.md, .specs/features/agir-na-janela/plan.md
- risk: none
