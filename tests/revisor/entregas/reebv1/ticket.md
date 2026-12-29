# A sugestão do caminho curto diz "0 arquivos previstos" num ticket só de documentação ou de testes

**Kind**: defect

## Problem

Num ticket que só prevê documentação ou testes, `ovenbird check` e a aprovação mostram `caminho sugerido: curto (0 arquivos previstos, 2 casos, nenhum risco)`. O ticket prevê arquivos, então o zero parece um erro para quem vai aprovar. Ele aparece porque testes e documentação não contam no tamanho.

Quando estiver pronto, o primeiro item entre parênteses diz `só documentação`, `só testes` ou `só testes e documentação` se nenhum arquivo previsto conta. Só esse texto muda: a escolha do caminho, os limites e o que conta como teste ou documentação ficam como hoje.

## Criteria

**Acceptance Criteria**

1. WHEN o curto é sugerido e nenhum arquivo previsto conta no tamanho THEN the system SHALL escrever, no lugar do número de arquivos, `só documentação`, `só testes` ou, com ao menos um de cada e em qualquer ordem, `só testes e documentação`
   - um arquivo de documentação numa pasta de testes, como `tests/README.md`, vale aqui como documentação
2. WHEN ao menos um arquivo previsto conta no tamanho, ou o ticket tem mais de 5 casos, THEN the system SHALL manter o texto e a escolha de hoje
3. WHEN a mudança é entregue THEN the system SHALL trazer os três textos no critério 4 de `.specs/features/caminho-curto/plan.md`, e não listar mais essa limitação em `docs/criterios-caminho-curto.md`

## Cases

### so-documentacao

- criterion: 1
- level: command
- action: chamar `suggestionLine(suggestPath(...))` com 2 casos, nenhum risco e os arquivos `README.md, CHANGELOG.md, docs/uso.md, docs/guia.md`; depois, só com `tests/README.md`
- expected: as duas devolvem `caminho sugerido: curto (só documentação, 2 casos, nenhum risco)`
- uses: suggestPath, suggestionLine, src/short-path.ts
- old_code: fails

### so-testes

- criterion: 1
- level: command
- action: chamar `suggestionLine(suggestPath(...))` com 2 casos, nenhum risco e os arquivos `tests/a.test.ts, src/b.spec.ts`
- expected: devolve `caminho sugerido: curto (só testes, 2 casos, nenhum risco)`
- uses: suggestPath, suggestionLine, src/short-path.ts
- old_code: fails

### testes-e-documentacao

- criterion: 1
- level: command
- action: chamar `suggestionLine(suggestPath(...))` com 2 casos, nenhum risco e três listas de arquivos: `README.md, tests/a.test.ts`; `tests/a.test.ts, README.md`; e `tests/a.test.ts, tests/README.md`
- expected: as três devolvem `caminho sugerido: curto (só testes e documentação, 2 casos, nenhum risco)`
- uses: suggestPath, suggestionLine, src/short-path.ts
- old_code: fails

### o-que-nao-muda

- criterion: 2
- level: command
- action: chamar `suggestionLine(suggestPath(...))`, sem risco, com 2 casos e os arquivos `README.md, tests/a.test.ts, src/a.ts`; depois, com 6 casos e só `docs/uso.md`
- expected: a primeira devolve `caminho sugerido: curto (1 arquivo previsto, 2 casos, nenhum risco)`, e a segunda, `caminho sugerido: completo, porque são 6 casos, e o curto é para até 5`
- uses: suggestPath, suggestionLine, src/short-path.ts

### spec-e-limitacao

- criterion: 3
- level: command
- action: ler o critério 4 em `.specs/features/caminho-curto/plan.md`, da linha que começa por `4. WHEN` até a que começa por `5. IF`, e contar quais dos textos `só documentação`, `só testes` e `só testes e documentação` aparecem ali entre `curto (` e a vírgula; depois, contar as linhas de `docs/criterios-caminho-curto.md` que têm `0 arquivos previstos`
- expected: a primeira conta dá `3`, e a segunda, `0`
- uses: none
- old_code: fails

## Delivery

- title: fix(short-path): say docs only or tests only instead of 0 planned files (criterion 4)
- changes: Num ticket que só prevê documentação, só testes ou os dois, a sugestão do caminho curto agora diz isso, como em `curto (só documentação, 2 casos, nenhum risco)`, em vez de `0 arquivos previstos`. O caminho sugerido continua o mesmo em todos os casos.
- check: Rode `ovenbird check` com um ticket de 2 casos que só prevê o `README.md`: a sugestão diz `curto (só documentação, 2 casos, nenhum risco)`. Troque o arquivo por um de teste e ela diz `só testes`; com os dois, `só testes e documentação`. Acrescente um arquivo de código e ela volta a dizer `1 arquivo previsto`.

## Scope

- files: src/short-path.ts, tests/c2-suggest.test.ts, .specs/features/caminho-curto/plan.md, docs/criterios-caminho-curto.md
- risk: none
