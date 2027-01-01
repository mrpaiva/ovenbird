# A documentação diz como usar o opencode para escrever o código

**Kind**: feature

## Problem

O opencode já escreve o código numa execução, mas nenhuma página diz isso a quem usa. Quem quer ligá-lo precisa ler a spec, e quem lê a visão ainda encontra que `O único programa de agente aceito é o Claude Code`. A tabela de arquivos também não fala de quatro módulos.

Quando este ticket estiver pronto, uma pessoa liga o opencode só com a documentação, e sabe o que sai do computador dela.

É o ticket J da issue #171, o último da parte 1. A spec `.specs/features/opencode/plan.md` vale no que este ticket não disser. Nenhum arquivo de `src/` muda.

## Criteria

### S1: Ligar o opencode (P1)

**Acceptance Criteria**

1. The system SHALL dizer em `docs/instalacao.md` o que o opencode pede
   - só quem o usa precisa dele: o programa de terminal, 2.6.7 ou mais novo, de `https://opencode.ai`; o aplicativo de janela tem o mesmo nome e não serve; `check` recusa a versão que rodar código do projeto
   - sem conta, sem login e sem chave
   - o Claude Code continua necessário, porque planeja, prova e revisa
2. The system SHALL mostrar em `docs/fluxo.md` como ligá-lo, na seção `## Escrever com o opencode`
   - um bloco `json` só, com um `RuntimePlan` inteiro que `checkRuntime` aceita: `planner`, `tester` e `reviewer` com o Claude Code, e `implementer` com `{ "program": "opencode", "model": "opencode/deepseek-v4.1-flash-free" }`
   - só o `implementer` aceita o opencode, em `roles` e em `short`, e ele não tem `effort`
   - o que sai do computador: o ticket, o plano e o que o modelo ler do projeto vão para `opencode.ai`; `check` e `run` avisam, com o nome do modelo; o que cada modelo faz com os dados está em `https://opencode.ai/docs/zen/`
3. The system SHALL dizer na mesma seção o que acontece quando ele para
   - a cota gratuita acabou: a execução espera, e as outras que usam o mesmo modelo também; o limite do plano do Claude é outro e não para o opencode; quem volta é `ovenbird resume`, que continua a mesma conversa quando ela foi guardada
   - terminou sem responder: até dois lembretes na mesma conversa, a cada abertura do passo; na terceira vez, `failed (invalid_verdict)`
   - 10 minutos sem nada do provedor, ou só com tentativas recusadas, sem comando rodando: `failed (agent_unavailable)`
   - o gasto dele é o que o opencode informa, zero num modelo gratuito; o tempo conta no limite de minutos
   - o parágrafo `Quanto gasta` diz que o login e o limite do plano são do Claude Code, e aponta para a Seção
   - trocar o modelo no `claude.json` vale para as execuções novas: uma que já começou segue com o que tinha
4. The system SHALL dizer que os 15 minutos sem escrever e os 400 usos de ferramenta são das chamadas do Claude Code, em `docs/fluxo.md` e na tabela da fatia Agente de `docs/design.md`, com o que vale para o opencode: os 10 minutos do critério 3, e nenhum teto de usos de ferramenta

### S2: O resto da documentação deixa de negar (P1)

**Acceptance Criteria**

5. The system SHALL ter em `docs/arquivos.md` uma linha para cada arquivo de `src/`
   - faltam hoje `src/opencode.ts`, `src/exit.ts`, `src/bridge.ts` e `src/errors.ts`
   - a página diz também que a conversa do opencode fica na pasta `opencode/` da execução
   - um arquivo novo em `src/` sem a linha dele faz um teste falhar, com o nome do arquivo
6. The system SHALL dizer em `docs/visao.md`, `docs/design.md` e `docs/situacao.md` o que vale agora
   - a visão: o opencode pode escrever o código, e os outros papéis são do Claude Code; a pergunta `Segundo agente` ganha o que já se sabe, sem ser respondida: o suporte foi construído, e falta medir com entregas de verdade
   - o design, em `**Contrato**` da fatia Agente: o segundo adaptador é o opencode, só para escrever, sem login e com uma única saída, para `opencode.ai`
   - a situação: o que já funciona e o que já foi visto com um modelo de verdade, sem dizer mais do que `docs/criterios-opencode.md` prova; `Nenhum modelo de verdade passou por uma execução ainda` deixa de valer: em 2026-12-31, o exemplo da Entrega foi até o fim com o DeepSeek gratuito, uma vez; a linha do F2 em `docs/criterios-opencode.md` que diz que isso não foi testado passa a dizer o mesmo, e que foi fora dos testes
   - o design, na linha `RuntimePlan.roles` e no item 1 do que foi confirmado em 2026-12-24: o esforço é só do Claude Code; o opencode já permite um modelo aberto na nuvem para escrever, e o modelo local fica para depois

## Decisões

- O README não muda: o Claude Code segue sendo o que o exemplo usa, e o opencode é opcional.
- Nada de preço, tamanho de cota ou promessa sobre os dados: isso muda fora daqui, e a página do opencode é a fonte.
- Os testes leem a documentação, e não repetem frases dela: conferem o exemplo, os números e os nomes contra o código.

## Como montar os casos

Cada caso é um programa Node que lê os arquivos do código em prova e grava JSON sem espaços. **Seção** é o texto de `docs/fluxo.md` depois da linha `## Escrever com o opencode`, até a próxima linha que começa por `## ` ou o fim.

## Cases

### o-exemplo-vale

- criterion: 2
- level: command
- action: achar na Seção os blocos entre a linha de abertura de código `json` e a de fechamento; gravar quantos são, `checkRuntime` do primeiro com os quatro papéis, e o `implementer` dele. Sem a Seção, gravar `"falta"`
- expected: `[1,[],{"program":"opencode","model":"opencode/deepseek-v4.1-flash-free"}]`
- uses: checkRuntime
- old_code: fails

### o-que-acontece

- criterion: 3
- level: command
- action: gravar a lista que diz se a Seção contém cada um destes textos - `ovenbird resume`, `invalid_verdict`, `agent_unavailable`, `10 minutos` e `dois lembretes`. Sem a Seção, gravar `"falta"`
- expected: `[true,true,true,true,true]`
- uses: docs/fluxo.md
- old_code: fails

### de-quem-sao-os-quinze

- criterion: 4
- level: command
- action: para `docs/fluxo.md` e `docs/design.md`, nessa ordem, gravar se há uma linha com `15 minutos` e `400 usos de ferramenta`, e se toda linha assim contém também `Claude Code` e `opencode`
- expected: `[[true,true],[true,true]]`
- uses: docs/fluxo.md, docs/design.md
- old_code: fails

### todo-arquivo-tem-linha

- criterion: 5
- level: command
- action: gravar a lista, em ordem, dos nomes em `src/` cujo caminho entre crases, como `` `src/agent.ts` ``, não aparece na primeira coluna de nenhuma linha de tabela de `docs/arquivos.md`
- expected: `[]`
- uses: docs/arquivos.md
- old_code: fails

### a-visao-nao-nega

- criterion: 6
- level: command
- action: gravar se `docs/visao.md` contém `O único programa de agente aceito é o Claude Code`, se contém `opencode`, e se `docs/situacao.md` contém `Nenhum modelo de verdade passou por uma execução ainda`
- expected: `[false,true,false]`
- uses: docs/visao.md, docs/situacao.md
- old_code: fails

### a-instalacao

- criterion: 1
- level: command
- action: gravar se `docs/instalacao.md` contém `2.6.7` e se contém `https://opencode.ai`
- expected: `[true,true]`
- uses: docs/instalacao.md
- old_code: fails

## Para quem escreve o código

- Confira cada frase no código antes de escrevê-la: `src/preflight.ts` (a versão), `src/runtime.ts` (o que a configuração aceita), `src/opencode.ts` (os lembretes, os 600 s e os motivos), `src/plan-limit.ts` (a cota) e `src/agent.ts` (a conversa que continua). Se o código diz outra coisa, vale o código, e anote a diferença no resumo.
- Os testes novos ficam em `tests/opencode-docs.test.ts`, com `issue 171, parte J, critério N` no nome. O do critério 5 lê a pasta `src/` e vale para qualquer arquivo. O número da versão é comparado com o de `src/preflight.ts`, lido como texto.
- Português curto e direto, como o resto de `docs/`. Cada coisa é dita num lugar só; as outras páginas apontam para a Seção.
- `docs/criterios-opencode.md` ganha a seção do ticket J, e a linha do J na tabela de tickets da spec passa a listar os arquivos que mudaram.

## Delivery

- title: docs(opencode): explain how to write code with opencode (#171)
- changes: A documentação passa a dizer como ligar o opencode para escrever o código, o que ele pede, o que sai do computador e o que acontece quando a cota acaba. Um teste exige uma linha em `docs/arquivos.md` para cada arquivo de `src/`. Refs #171.
- check: Siga `docs/fluxo.md`, seção "Escrever com o opencode", num projeto já configurado, e rode `ovenbird check`: ele diz `válido` e avisa o que sai do computador.
- branch: docs/opencode

## Scope

- files: docs/instalacao.md, docs/fluxo.md, docs/arquivos.md, docs/visao.md, docs/design.md, docs/situacao.md, docs/criterios-opencode.md, .specs/features/opencode/plan.md, tests/opencode-docs.test.ts
- risk: none
