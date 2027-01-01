# A janela sabe entregar um pedido ao motor e contar o que ele respondeu

**Kind**: feature

## Problem

O motor já tem um programa que recebe a resposta a uma execução pela entrada, `src/run-order.ts`, mas nada no aplicativo sabe abri-lo. Aberto do jeito comum, ele morreria junto com a janela, e herdaria o que o `npm` e o Electron mudaram no ambiente, que chegaria ao condutor e aos agentes.

É a primeira metade da parte 2-3 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 18, 20, 23 e 24 no que toca abrir o programa. A conferência do que a página pede e os estados da caixa ficam para a segunda metade. Nada na janela usa isto ainda.

## Criteria

### S1: Abrir o programa do pedido (P1)

**Acceptance Criteria**

1. WHEN `sendOrder`, de `app/src/order.ts`, é chamada com um pedido THEN the system SHALL abrir o programa do pedido com o Node que recebeu, mandar o pedido inteiro numa linha JSON pela entrada, fechá-la, e devolver uma promessa com o que ele respondeu
   - `{"v":1,"done":true}` → `{ done: true }`; `{"v":1,"refused":["<linha>"]}` → `{ refused: ["<linha>"] }`, com as linhas como vieram
   - a linha é `{"v":1, ...}`: `v` vem primeiro, e depois os campos do pedido, na ordem em que vieram
   - a resposta vale com ou sem a quebra de linha no fim
   - o pedido nunca vai num argumento do programa
2. IF o programa não abre, termina sem responder, ou responde o que a janela não entende, THEN the system SHALL devolver `{ unknown: "<motivo>" }`, e a promessa nunca é recusada
   - sem resposta, o motivo é o que ele disse no erro, pela mesma regra que `app/src/reader.ts` usa para o leitor; sem nada no erro, `o programa terminou com o código 3, sem dizer por quê`, com o código ou o sinal
   - uma resposta que não é exatamente uma das duas formas, com a lista de `refused` não vazia e só de textos: `a resposta do motor não pôde ser lida`
3. IF quem chamou `sendOrder` morre depois de o pedido ser mandado, mesmo com um sinal para o grupo de processos inteiro, THEN o programa SHALL continuar até o fim
4. The system SHALL dar ao programa o ambiente recebido, sem as variáveis `NODE_*`, `npm_*`, `INIT_CWD`, `ELECTRON_*`, `OVENBIRD_APP_*` e `CHROME_DESKTOP`, e sem as pastas do `PATH` que terminam em `node_modules/.bin` ou em `node-gyp-bin`
   - `NODE` e `COLOR`, que o `npm` também cria, saem só se há alguma variável `npm_*`
   - o resto passa como está, e a ordem das outras pastas do `PATH` também

## Como montar os casos

Cada caso roda numa pasta temporária. Nenhum muda a pasta do projeto. Um programa pequeno, escrito pelo caso nela e aberto com o `node`, importa `app/src/order.ts` pelo caminho inteiro e chama `sendOrder(process.execPath, <programa do pedido>, <ambiente>, <pedido>)`. Se o arquivo não existe, o caso grava `[]`. **O programa do pedido** é um `.mjs` que o caso escreve, diferente em cada um. **O pedido** é `{ run: 'aaaaaa', seen: 2, verb: 'answer', option: 'yes', text: '--seen 9' }`, e o ambiente é `process.env`, quando o caso não diz outro.

## Cases

### respostas

- criterion: 1
- level: command
- action: um programa do pedido que lê a entrada até o fim, grava num arquivo o que leu e `process.argv.length`, e escreve `{"v":1,"done":true}` numa linha; e outro que escreve `{"v":1,"refused":["a --b","c"]}` numa linha e sai com 1. Gravar uma lista JSON com o que `sendOrder` devolveu com cada um, o que o primeiro leu, passado por `JSON.parse`, e quantos argumentos ele viu
- expected: `[{"done":true},{"refused":["a --b","c"]},{"v":1,"run":"aaaaaa","seen":2,"verb":"answer","option":"yes","text":"--seen 9"},2]`
- uses: app/src/order.ts

### sem-resposta

- criterion: 2
- level: command
- action: chamar `sendOrder` com cinco programas do pedido, um de cada vez: um que só sai com o código 3; um que lança `new Error("EACCES: sem permissão.")`; um que escreve `oi`; um que escreve `{"v":1,"refused":[]}`; e um que não existe, com `/nao/existe/node` no lugar do Node. Gravar uma lista JSON com o `unknown` de cada um
- expected: `["o programa terminou com o código 3, sem dizer por quê","EACCES: sem permissão","a resposta do motor não pôde ser lida","a resposta do motor não pôde ser lida","spawn /nao/existe/node ENOENT"]`
- uses: app/src/order.ts

### quem-pediu-morre

- criterion: 3
- level: command
- action: um programa do pedido que lê a entrada até o fim, grava o arquivo `leu`, espera 1 s e grava o arquivo `fim`, e não escreve na saída. Abrir o programa que chama `sendOrder` como líder de um grupo de processos novo; quando `leu` existir, mandar `SIGKILL` ao grupo inteiro; e esperar `fim` por até 10 s. Gravar uma lista JSON com se quem chamou morreu por `SIGKILL` e se `fim` existe
- expected: `[true,true]`
- uses: app/src/order.ts

### ambiente

- criterion: 4
- level: command
- action: um programa do pedido que grava num arquivo o `process.env` dele e escreve `{"v":1,"done":true}`. Chamar `sendOrder` com o ambiente `{ PATH: '/a/node_modules/.bin:/b:/n/node-gyp-bin:/c/node_modules/.bin/d:/b2', NODE: '/n', COLOR: '0', NODE_OPTIONS: '', npm_command: 'start', INIT_CWD: '/a', ELECTRON_X: '1', OVENBIRD_APP_NODE: '/n', CHROME_DESKTOP: 'x', HOME: '/h', EDITOR: 'vi' }`, e de novo sem `npm_command`. Gravar uma lista JSON com os nomes que chegaram da primeira vez, em ordem alfabética, o `PATH` da primeira e os nomes da segunda, em ordem alfabética
- expected: `[["EDITOR","HOME","PATH"],"/b:/c/node_modules/.bin/d:/b2",["COLOR","EDITOR","HOME","NODE","PATH"]]`
- uses: app/src/order.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. `src/` não muda, e a página, o `main` e o `preload` também não.
- `app/src/order.ts` é novo e exporta `sendOrder`, `orderEnvironment`, que é a função pura do critério 4, e os tipos do pedido e do resultado. `v` é posto por `sendOrder`, e não por quem chama.
- O programa abre com `detached`, que lhe dá uma sessão e um grupo próprios, e com a entrada, a saída e o erro em canos. Um erro ao escrever na entrada de um programa que já terminou não derruba quem chamou.
- O resultado sai quando o programa termina e a saída dele fecha, e não na primeira linha. Da saída e do erro, guarde no máximo 64 KB cada; uma saída maior é uma resposta que não pôde ser lida.
- A regra do motivo é `reason`, de `app/src/reader.ts`, que hoje diz `o leitor`: exporte-a, com quem terminou num argumento, e mantenha o texto do leitor como está.
- O aplicativo importa do motor só com `import type`. O programa do pedido não é importado: quem chama passa o caminho dele.
- Os testes ficam em `app/tests/order.test.ts`, com `janela, critério 18`, `20`, `23` ou `24` no nome. Além do que os casos conferem, um usa o `src/run-order.ts` de verdade, com uma execução de verdade parada numa pergunta num `HOME` temporário, e confere que um número velho volta como `refused`, com as frases do motor, e que o pedido certo leva a execução a `delivered`. Ele não deixa processo nem pasta para trás, também quando falha. Nenhum lê o relógio.
- Nenhum teste que já existe muda.
- Acerte o critério 24 em `.specs/features/agir-na-janela/plan.md`, que não cita `CHROME_DESKTOP`, as pastas `node-gyp-bin`, nem `NODE` e `COLOR` quando há `npm_*`. Mude só a linha que diz o que sai do ambiente.
- Ponha `src/order.ts` na tabela de arquivos do `app/README.md`.
- Em `docs/criterios-agir-na-janela.md`, escreva o que ficou provado, e que falta ver o ambiente dentro do Electron de verdade, na parte 2-4.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz e `app/` com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Names

- app/src/order.ts: arquivo novo, que abre o programa do pedido
- sendOrder: função nova de `app/src/order.ts`
- orderEnvironment: função nova de `app/src/order.ts`

## Delivery

- title: feat(app): hand an order to the engine and report its answer (#247)
- changes: O aplicativo ganha a função que abre o programa do pedido, solto da janela e com o ambiente da pessoa, e diz se o motor aceitou, recusou ou não respondeu. Nada na janela a usa ainda. É a primeira metade da parte 2-3 da issue #247. Refs #247.
- check: rode `node --test app/tests/order.test.ts`: passa.
- branch: feature/app-send-order

## Scope

- files: app/src/order.ts, app/src/reader.ts, app/tests/order.test.ts, docs/criterios-agir-na-janela.md, app/README.md, .specs/features/agir-na-janela/plan.md
- risk: none
