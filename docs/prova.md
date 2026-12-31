# Provar a mudança

Sem prova no fluxo, quem confere o código é um script seu, como no exemplo de [Passos de agente](fluxo.md#passos-de-agente). Com ela, o Ovenbird roda os casos do ticket por conta própria. O fluxo inteiro está em [examples/prova](../examples/prova), e o miolo é este:

1. O `tester` escreve um programa para cada caso, antes de existir código novo. O programa faz a ação e grava em `/out/observed` o que viu.
2. Um passo `"prove": "old"` roda os programas no código antigo. O caso com `old_code: fails` precisa falhar ali, e pelo que ele observa: um import quebrado não conta como defeito.
3. O planejador e o implementador recebem os programas só para leitura.
4. Um passo `"prove": "new"` roda tudo no código novo, compara com o esperado fora da caixa, e confere se os testes do projeto pioraram.
5. O `reviewer` procura o que os casos não viram. O que ele aponta só segura a entrega se o Ovenbird consegue repetir.

```json
"prove_old": { "kind": "script", "prove": "old",
  "next": { "ready": "plan", "ready_changed": "prove", "not_reproduced": "ask_proof", "broken_proof": "write_proof", "environment": "ask_proof" } },
"prove": { "kind": "script", "prove": "new", "max_same_failure": 2,
  "next": { "passed": "review", "failed": "plan", "repeated": "ask_work", "inconclusive": "ask_unproven", "environment": "ask_unproven" } },
"ask_unproven": { "kind": "person", "accepts": "unproven", "question": "Isto ficou sem prova. Aceita assim?",
  "next": { "accept": "review", "recheck": "prove", "fix": "plan", "cancel": "cancelled" } }
```

`ovenbird check` recusa um fluxo em que dá para chegar a `delivered` sem passar pela prova ou pelo seu aceite.

**O que ficou sem prova** é um caso de tela, um que o testador não conseguiu escrever, um teste do projeto que sumiu ou uma máquina que não rodou. A execução para e pergunta, e `ovenbird answer <execução> accept` aceita tudo o que o `status` mostrou. Se o código mudar depois, a pergunta volta. O `stats` conta quantas vezes isso aconteceu.

**Os testes do projeto** vão em `checks`, no projeto. A lista é obrigatória e pode ser `[]`:

```json
"checks": [
  { "name": "testes", "command": ["node", "--test", "--test-reporter=junit", "--test-reporter-destination=/out/junit.xml"], "junit": true },
  { "name": "tipos", "command": ["npm", "run", "-s", "typecheck"] }
]
```

Com `junit`, o comando grava o relatório em `/out/junit.xml`, e a comparação é teste a teste: o que já falhava não atrapalha, e o que sumiu ou foi pulado aparece. Sem ele, só o código de saída é comparado. Eles rodam no código antigo antes do primeiro modelo, para um erro de configuração aparecer sem gastar.

Um item que já falha inteiro ali quase não mostra se algo piorou. Então a execução para uma vez, logo depois da aprovação e antes do primeiro modelo:

```
estado: failed (checks_failing)
detalhe: testes: já sai com 1 no código antigo, e não vai mostrar se algo piorou: bwrap: No permissions to create a new namespace
  a caixa não tem rede nem deixa abrir outra caixa. Se o comando não serve: ovenbird cancel p20xza, corrija checks e rode outra vez. Se a falha é esperada, ou é o que este ticket conserta: ovenbird resume p20xza
```

- **Vitest:** com `node_modules` em `readonly`, ele precisa de `--configLoader runner`: `["npx", "vitest", "run", "--configLoader", "runner", "--reporter=junit", "--outputFile=/out/junit.xml"]`.

**A evidência** fica em `evidence/`, na pasta da execução: o que cada programa imprimiu e respondeu, para cada vez que rodou.
