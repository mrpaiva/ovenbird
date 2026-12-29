# Os agentes não sabem o que a caixa isolada permite, nem que testes cabem nela

**Kind**: defect

## Problem

Na caixa em que os comandos rodam não há internet, não dá para abrir outra caixa, e `/tmp` não continua de um comando para o outro. Os agentes não recebem isso por inteiro, nem a lista de `checks`, os testes do projeto que cabem ali.

- Issue #29: o implementador obedeceu à regra de rodar a suíte inteira e perdeu quase 10 minutos num comando que não podia passar. Aconteceu nas execuções `dh5og6` e `reebv1`.
- Issue #32: quem escreve o ticket propôs casos que abrem outra caixa. Num deles, 9 dos 11 casos não podiam rodar, e uma pessoa teve de refazê-lo.

Quando estiver pronto, todos os papéis recebem os limites da caixa, os da execução recebem também os `checks`, e quem escreve ou relê o ticket sabe o que fazer com um caso que não cabe.

## Criteria

### S1: Quem trabalha na execução sabe que testes rodar (P1)

**Acceptance Criteria**

1. WHEN o system monta o texto de um papel da execução (`tester`, `planner`, `implementer` ou `reviewer`) THEN the system SHALL incluir a seção `# Testes do projeto que rodam na caixa`, com uma linha `- <nome>: <comando>` para cada item de `checks`, na ordem do projeto, ou só `nenhum configurado` se não há itens
   - o comando sai como se escreve num terminal, com aspas no argumento que tem espaço
2. The system SHALL dizer ao implementador, uma vez: `Se uma regra do repositório pede a suíte inteira ou outro teste que não está nessa lista nem foi escrito por você, não rode: escreva em decisions o comando que falta rodar fora da caixa.`

### S2: Todos sabem o que a caixa não permite (P1)

**Acceptance Criteria**

3. The system SHALL dizer uma vez, no texto de cada um dos quatro papéis da execução, de quem escreve o ticket e de quem o relê: `A caixa dos comandos não tem internet, não deixa abrir outra caixa e não guarda /tmp de um comando para o outro.`
4. The system SHALL dizer, uma vez, a quem escreve o ticket: `Um caso que precisa de internet ou de outra caixa diz, em action, como montar só com arquivos o estado de que ele parte. Se não há como, não escreva o caso: diga em problem o que fica sem prova.` E, uma vez, a quem o relê: `Um caso que precisa do que a caixa não dá não pega conserto nenhum: leia o ticket como se ele não existisse.`

### S3: O que já começou continua (P1)

**Acceptance Criteria**

5. WHEN uma execução criada antes desta mudança é retomada THEN the system SHALL aceitar as instruções que ela guardou, sem pedir uma parte nem um arquivo novo

## Decisões

- O texto do critério 3 fica num lugar só no código ou em `roles/`, e os seis papéis o recebem de lá.
- `Briefing`, em `src/prompt.ts`, ganha o campo obrigatório `checks`, uma lista de `ProjectCheck`. Por ser obrigatório, o `typecheck` recusa a mudança se `src/agent.ts` não o preencher. Ele leva os `checks` do projeto, ou uma lista vazia.
- A lista vai numa cerca de dado, como as outras seções.
- `writePrompt`, `writerPrompt`, `readerPrompt`, `readInstructions` e `readRole` mantêm os argumentos de hoje. Os casos montam os textos por eles.
- Não entra um limite novo de tempo por comando: já existe um, de 10 minutos. Primeiro se mede se o aviso basta.
- O que o implementador escreve em `decisions` já aparece no `status` e no `entrega.md`. Nada muda ali.
- Fora daqui: conferir por programa se um caso cabe na caixa, e mudar o que o `setup` deduz.

## O que a prova não alcança

- Se o modelo obedece ao aviso. Isso se vê na próxima execução de verdade.
- A ligação entre `project.json` e o texto do agente numa execução inteira, porque ela abre outra caixa. Um teste novo em `tests/` a confere e roda fora da caixa, com a suíte, antes do PR.

## Cases

### lista-de-testes

- criterion: 1
- level: command
- action: montar com `writePrompt` e `readInstructions('roles', papel)` o texto de `tester`, `planner`, `implementer` e `reviewer`, com `checks` igual a `testes`, comando `node`, `--test`, `tests/a b.test.ts`, e `tipos`, comando `npm`, `run`, `typecheck`; em cada texto, pegar as linhas que começam por `- ` na seção `# Testes do projeto que rodam na caixa` e juntá-las com ` | `; gravar os resultados distintos, um por linha
- expected: uma linha só, `- testes: node --test 'tests/a b.test.ts' | - tipos: npm run typecheck`
- uses: writePrompt, readInstructions
- old_code: fails

### sem-testes

- criterion: 1
- level: command
- action: montar o texto dos mesmos quatro papéis com `checks` vazio e contar em quantos a seção `# Testes do projeto que rodam na caixa` existe e tem a linha `nenhum configurado`
- expected: `4`
- uses: writePrompt, readInstructions
- old_code: fails

### suite-inteira

- criterion: 2
- level: command
- action: contar no texto do `implementer` quantas vezes aparece a frase do critério 2
- expected: `1`
- uses: writePrompt, readInstructions
- old_code: fails

### limites-da-caixa

- criterion: 3
- level: command
- action: contar quantas vezes a frase do critério 3 aparece no texto de `tester`, `planner`, `implementer` e `reviewer`, no de `writerPrompt(readRole('writer'), ...)` e no de `readerPrompt(readRole('reader'), ...)`, nesta ordem, com um espaço entre os números
- expected: `1 1 1 1 1 1`
- uses: writePrompt, readInstructions, writerPrompt, readerPrompt, readRole
- old_code: fails

### caso-que-nao-cabe

- criterion: 4
- level: command
- action: contar a primeira frase do critério 4, inteira, no texto de `writerPrompt(readRole('writer'), ...)`, e a segunda no de `readerPrompt(readRole('reader'), ...)`, com um espaço entre os números
- expected: `1 1`
- uses: writerPrompt, readerPrompt, readRole
- old_code: fails

### execucao-antiga

- criterion: 5
- level: command
- action: numa pasta temporária, escrever `comum.md` só com as partes `Para todos`, `Ao continuar`, `Depois de uma resposta recusada`, `Quando a conversa se perdeu`, `Ao revisar o plano`, `Quando não há plano` e `Quando a mudança é grande demais`, com o texto `x` em cada uma, e `implementer.md` com o texto `antigo`; ler com `readInstructions` o papel `implementer` e gravar `aceitou`, ou o erro
- expected: `aceitou`
- uses: readInstructions

## Delivery

- title: fix(roles): tell every agent what the box allows and which project tests fit in it
- changes: Quem escreve o ticket, quem o relê e os agentes da execução passam a saber que a caixa não tem internet, não abre outra caixa e não guarda `/tmp`. Os da execução recebem também a lista de `checks`, e o implementador deixa de rodar a suíte inteira quando ela não cabe ali: ele anota o que falta rodar fora. Closes #29. Closes #32.
- check: Rode um ticket pequeno num projeto cujo `AGENTS.md` manda rodar a suíte inteira. No arquivo `.commands.log` do passo do implementador só aparecem os testes de `checks` e os que ele escreveu, e o `entrega.md` diz que comando falta rodar fora da caixa.

## Scope

- files: src/prompt.ts, src/agent.ts, src/roles.ts, src/draft.ts, roles/comum.md, roles/implementer.md, roles/writer.md, roles/reader.md, tests/r5-rules.test.ts, tests/c5-ticket.test.ts
- risk: none
