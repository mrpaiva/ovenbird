# O comando ticket diz em que etapa está, e a segunda leitura cabe no terminal

**Kind**: feature

## Problem

`ovenbird ticket` fica quase 2 minutos sem dizer nada depois de mostrar o teto, e quem espera não sabe se ele travou. No fim, a segunda leitura sai em linhas longas, com um conserto errado colado no outro. Issue #33.

Quando estiver pronto, o terminal mostra a etapa atual com o tempo dela, numa linha só que se atualiza, e cada conserto errado sai separado, em linhas de até 80 letras:

```
lendo a issue: 1 s
teto: US$ 1,50 e 10 min
escrevendo o ticket: 1 min 2 s
conferindo o ticket: 0 s
segunda leitura: 34 s
a segunda leitura achou um conserto errado que passaria em todos os casos:

1. trocar só o valor do exemplo
   passaria porque: nenhum caso testa 99
   o que mudou: entrou o case-3, com 99

ticket gravado em ~/.config/ovenbird/loja/tickets/25.md
```

## Criteria

### S1: Quem espera vê que o comando trabalha (P1)

**Acceptance Criteria**

1. WHILE uma etapa anda e a saída de erro é um terminal the system SHALL mostrar nela uma linha só, `<etapa>: <tempo>`, reescrita no lugar, e deixar a linha com o tempo final quando a etapa termina
2. IF a saída de erro não é um terminal THEN the system SHALL não escrever nada do andamento

### S2: A segunda leitura fica legível (P1)

**Acceptance Criteria**

3. WHEN a segunda leitura acha consertos errados THEN the system SHALL mostrar cada um com o número, `passaria porque:` e `o que mudou:`, com uma linha em branco antes de cada conserto e uma depois do último
4. The system SHALL quebrar o texto de cada conserto em linhas de até 80 letras, entre palavras, com a continuação recuada em 3 espaços, sem perder nem cortar palavra
   - uma palavra que sozinha não cabe, como um caminho, fica inteira numa linha só dela, mais longa

## Decisões

- As etapas são cinco, com estes textos: `lendo a issue`, `escrevendo o ticket`, `conferindo o ticket`, `corrigindo o ticket` e `segunda leitura`. `corrigindo o ticket` vale para cada volta a quem escreve, pela conferência ou pela segunda leitura, e uma etapa que se repete ganha outra linha.
- O tempo usa `duration`, de `src/times.ts`, e é o da etapa, não o total. A linha se atualiza a cada segundo, por um relógio em `src/drafting.ts` que não segura o fim do processo. Enquanto a issue é lida, a linha pode ficar parada.
- O andamento sai só na saída de erro. A saída normal continua com o que já tem, na mesma ordem, e o teto continua antes do primeiro gasto.
- A linha do andamento é encerrada antes de qualquer outra linha ir à tela, inclusive um aviso, uma recusa ou a interrupção pela pessoa.
- As 80 letras são fixas, também quando a saída vai para um arquivo. A frase que abre a segunda leitura, os avisos e as outras linhas não mudam.
- A lista de `fixLines` é usada por `converse`, em `src/drafting.ts`, que continua a decidir o texto de `o que mudou`. Os testes de hoje que conferem essa lista ganham as linhas em branco, e nada mais neles afrouxa.
- O exemplo do README e o critério 20 da spec do caminho curto mostram o formato novo.
- Fora daqui: cores, barra de progresso e o andamento de `ovenbird run`.

## O que a prova não alcança

O comando inteiro, porque ele abre outra caixa. Os casos provam as duas funções. A ligação delas ao comando fica com testes novos em `tests/c5-ticket.test.ts`, que rodam fora da caixa, com a suíte, antes do PR: um com a saída de erro num terminal de mentira, aberto pelo `script` do util-linux, que confere as etapas na ordem e o teto antes de `escrevendo o ticket`; e os de hoje, que já exigem a saída de erro vazia fora de um terminal.

## Cases

### etapas

- criterion: 1
- level: command
- action: criar `startProgress` com uma saída que é terminal e guarda o que recebe, e um relógio de mentira; chamar `stage('escrevendo o ticket')`; avançar 1 segundo e chamar `tick()`; avançar mais 69 e chamar `stage('segunda leitura')`; avançar 5 e chamar `end()`; no texto guardado, trocar cada `\r\x1b[K` por `^` e cada quebra de linha por `|`
- expected: `^escrevendo o ticket: 0 s^escrevendo o ticket: 1 s^escrevendo o ticket: 1 min 10 s|^segunda leitura: 0 s^segunda leitura: 5 s|`
- uses: startProgress

### depois-do-fim

- criterion: 1
- level: command
- action: com a mesma saída de terminal, chamar `tick()` e `end()` antes de qualquer etapa; depois `stage('lendo a issue')`, `end()`, `end()` e `tick()`, sem avançar o relógio; trocar os sinais como no caso `etapas`
- expected: `^lendo a issue: 0 s^lendo a issue: 0 s|`
- uses: startProgress

### fora-do-terminal

- criterion: 2
- level: command
- action: repetir as chamadas do caso `etapas` com uma saída em que `isTTY` é `false` e com outra que não tem `isTTY`, e contar quantas vezes `write` foi chamada nas duas
- expected: `0`
- uses: startProgress

### consertos-separados

- criterion: 3
- level: command
- action: chamar `fixLines` com dois consertos, `{ fix: 'trocar o limite por 99', passes: 'nenhum caso\ntesta 99', changed: 'entrou o case-3' }` e `{ fix: 'só o valor 100', passes: 'só há um caso', changed: 'nada' }`, e juntar as linhas com `|`
- expected: `|1. trocar o limite por 99| passaria porque: nenhum caso testa 99| o que mudou: entrou o case-3||2. só o valor 100| passaria porque: só há um caso| o que mudou: nada|`, com espaços seguidos contando como um
- uses: fixLines

### linhas-de-80

- criterion: 4
- level: command
- action: chamar `fixLines` com um conserto em que `fix` são 30 vezes a palavra `tudo`, `passes` é `veja`, um caminho de 100 letras sem espaço e `fim`, e `changed` são 14 vezes a palavra `ação`, separadas por um espaço; gravar, separados por espaço, o tamanho em letras da maior linha sem o caminho, quantas linhas têm o caminho e mais nada além do recuo, quantas linhas não vazias depois da primeira não começam por exatamente 3 espaços, e quantas vezes aparecem `tudo` e `ação`
- expected: `80 1 0 30 14`
- uses: fixLines

## Names

- startProgress: função exportada em `src/progress.ts`; recebe a saída, um objeto com `write` e, num terminal, `isTTY` verdadeiro, e uma função que devolve a hora em milissegundos; devolve `stage(nome)`, que encerra a etapa aberta e abre outra, `tick()`, que reescreve a linha com o tempo de agora, e `end()`, que encerra a etapa aberta. Cada escrita da linha começa por `\r\x1b[K`; encerrar reescreve a linha e pula para a seguinte; sem etapa aberta, `tick()` e `end()` não escrevem nada
- fixLines: função exportada em `src/draft.ts`; recebe uma lista de `{ fix, passes, changed }`, na ordem, e devolve as linhas da tela, sem a frase de abertura

## Delivery

- title: feat(ticket): show the current stage and make the second reading readable
- changes: O `ovenbird ticket` mostra no terminal a etapa em que está e há quanto tempo, numa linha que se atualiza. A segunda leitura separa cada conserto errado do seguinte e cabe em 80 colunas. Com a saída de erro fora de um terminal, nada do andamento é escrito. Closes #33.
- check: Rode `ovenbird ticket` com uma issue, num terminal: depois do teto aparecem as etapas, e só a última linha muda. Rode de novo com `2> erros.txt`, para outra issue: o arquivo não traz nada do andamento.

## Scope

- files: src/progress.ts, src/draft.ts, src/drafting.ts, tests/c5-ticket.test.ts, README.md, .specs/features/caminho-curto/plan.md, docs/criterios-caminho-curto.md
- risk: none
