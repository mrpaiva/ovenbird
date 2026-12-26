verified_sha: e2558c549ae636eede44f8fb8cae146ab29ceaae
fix_pass_sha: 76ac9844a200e4b94a51a7f8245245bfccbfcb2f

# Revisão da fatia Prova

**Veredito: não aprovar ainda.** O caminho pedido funciona, e as seis respostas (Q1 a Q6) estão no código. Mas o achado 1 entrega uma regressão que um teste do projeto mostrou, o que quebra o critério 22 e uma linha de `Must never`. Os achados 2 e 3 derrubam o condutor. Os outros são pequenos.

As sondas ficaram numa pasta temporária, fora do repositório, com o Claude de mentira. A suíte inteira e o `npm run sabotage` não foram rodados nesta revisão.

## Findings

### 1. Alta: com nome repetido, um teste do projeto que quebra ou some não aparece, e a execução entrega

- **Critério:** 22; `Must never`, "um teste do projeto sumir, ou ser pulado, sem a pessoa saber".
- **Onde:** `readJunit` e `compareReports`, em `src/junit.ts`. Os testes com o mesmo arquivo, grupo e nome viram uma entrada só, sem a quantidade.
- **Sonda A, `dup breaks`:** `for (const [n, v] of [[10, 15], [99, 14], [250, 0]]) test('tabela', ...)`, com `node --test` de verdade. No código antigo, só a linha de 99 falha. O implementador conserta o caso do ticket e quebra `frete(250)`, que passa de 0 para 15.
  - Voltou: `prove passed`, `delivered`, `testes: nenhum piorou; 1 já falhavam antes: tests/t.test.mjs > tabela`.
  - Esperado: `failed`, porque há um teste falhando que não falhava antes.
- **Sonda B, `dup some`:** dois testes `abaixo de 100 paga`; o implementador apaga um.
  - Voltou: `prove passed`, `delivered`, `testes: nenhum piorou`.
  - Esperado: `inconclusive`, porque um teste que passava sumiu.
- `docs/criterios-prova.md` só avisa de outras ferramentas que repitam nomes. Aqui é o próprio Node, com testes em laço. Comparar quantos passaram, falharam e foram pulados por nome resolve os dois.

### 2. Média: disco cheio durante um programa mata o condutor ou vira falha do código

- **Critério:** 19 ("faltou disco": repetir o item uma vez e, se persistir, `environment`).
- **Onde:** `openLog`, em `src/commands.ts`, usado em `tryProgram`; e o teste de `isFull`, em `src/prover.ts`.
- **Sonda:** `runAnswer` direto, com a pasta da execução num disco de 8 MiB que o programa enche.
  - Se ele imprime algo: `ENOSPC` sem tratamento no evento de saída (`commands.ts:164`), e o processo do Ovenbird morre. O `try` de `tryProgram` não alcança esse evento.
  - Se não imprime: `{ state: 'silent' }`. O `observed` fica criado e vazio, e `isFull` só é olhado quando não há arquivo. No código novo isso é `failed` e volta ao planejador, que é pago.
  - Esperado nos dois: `not_started`, que vira `environment`.

### 3. Média: `check` aceita um fluxo com o revisor antes da prova, e o condutor morre nele sempre

- **Critério:** 6 e 7 (o que falta aparece antes de gastar).
- **Onde:** `checkProof`, em `src/flow.ts`; `prepareFolder` e `brief`, em `src/agent.ts`, que usam `proof!`.
- **Sonda:** `c.test.mjs`, com `approved` levando a um passo `reviewer`, e ele ao testador.
  - Voltou: `check` diz `válido`; depois de 4 pedidos mínimos pagos, `failed (interrupted): o condutor morreu`; `resume` dá o mesmo.
  - Esperado: recusado no `check`, com o nome do passo.

### 4. Média: o planejador recebe um comando que não existe para ele nem para o implementador

- **Critério:** 34.
- **Onde:** `findingLine`, em `src/findings.ts`; `prepareFolder` só monta `proof-<n>/`.
- **Sonda:** `finding not visible`.
  - Voltou: o planejador recebe `para ver: node .ovenbird/review/1.mjs`; `ls -R .ovenbird`, rodado pelo implementador, mostra só `case-1.mjs` e `case-2.mjs`.
  - Esperado: o programa do achado disponível só para leitura, ou o texto sem `para ver`. O esperado e o observado chegam certos.

### 5. Baixa: o conserto da pessoa num arquivo protegido some sem aviso

- **Critério:** 28 ("o que ela fez é provado e entregue").
- **Onde:** `freeze`, em `src/worktree.ts`, que chama `undoProtected` e ignora a lista do que desfez.
- **Sonda:** `hand edit protected`: à espera em `ask_unproven`, `package.json` da cópia é editado à mão, e depois vêm `recheck` e `accept`.
  - Voltou: `delivered`, sem `package.json` em `changes.patch` e sem nenhuma linha no `status`.
  - Esperado: ao menos um aviso. A Agente já desfazia isso no fim; agora a spec promete que o conserto à mão vale.

### 6. Baixa: caso que passou do prazo não mostra a última linha impressa

- **Critério:** 26 (`falhou: <...|passou de <s> segundos>: <última linha do que imprimiu>`).
- **Onde:** `Ran` com `timeout`, em `src/proof.ts`, não leva a última linha.
- **Sonda:** `timeout tail`: o programa imprime `ultima linha` e trava. Voltou `- case-2: falhou: passou de 1 segundos`. Esperado: `...: ultima linha`.

### 7. Baixa: um achado já consertado aparece com o motivo vazio

- **Critério:** 35.
- **Onde:** `judgeAgain`, em `src/findings.ts`, não preenche `reason`.
- **Sonda:** `finding not visible`, com dois achados e só um consertado. Voltou `- observação: negativo; não bloqueia: `. Esperado: um motivo, como `o código novo responde o esperado`.

### 8. Baixa: na aprovação da versão nova, o `status` compara a prova velha com o ticket novo

- **Critério:** 26 e 31.
- **Onde:** `toDetails`, em `src/report.ts`, usa os casos da versão que espera aprovação.
- **Sonda:** `v2 pending`: o ticket muda o esperado de `0` para `7`, e a pessoa responde `change_ticket`.
  - Voltou: `atenção: case-1: o ticket diz "devolve 7", e a prova espera 0; confira se é o mesmo`, ao lado de `Aprova o ticket e o roteiro?`.
  - Esperado: a prova da versão 1 comparada com o ticket 1, ou omitida. Aprovar a descarta.

### 9. Baixa: `/out` sem permissão vira problema da máquina

- **Critério:** 14 e 18.
- **Onde:** `readOut`, em `src/prover.ts`.
- **Sonda:** `runAnswer` com um usuário comum; o programa grava `15` e faz `chmod 000 /out`.
  - Voltou: `not_started`, com `EACCES`. Isso vira `environment`, que a pessoa pode aceitar.
  - Esperado: `silent`, que no código novo é `failed`. Nada é entregue sozinho.

## Notes

- `check` aceita `reviewer` com `max_visits` e `exhausted` levando a `delivered`. Rodado: o defeito confirmado não é conferido de novo, e o `status` diz `entregue assim por você`, sem ninguém ter respondido. O fluxo do exemplo não tem isso.
- Um achado chamado por `sh -c "node .ovenbird/review/a.mjs"` vira observação, porque `findingProblem` só olha cada argumento inteiro. `roles/reviewer.md` não avisa. Só lido.
- Com dois passos `reviewer`, o `status` mostra só o primeiro. Só lido.
- Um item com `junit` que já saía com erro, e agora sai com erro sem nenhum teste falhando, conta como `nenhum piorou`. É o que o critério 22 diz, mas esconde uma ferramenta que caiu no fim. Só lido.
- Um commit só para S1 a S8 foge de "um commit por etapa da spec", do AGENTS.md. O commit diz por quê.
- Conferido por sonda e certo: prova alterada enquanto o revisor respondia parou com `proof_altered`, e depois de restaurada entregou com uma chamada só e o mesmo gasto; a caixa não mostrou pasta nem descritor da máquina além dos previstos; `check` recusou `ask_work` levando a `delivered` e o testador levando a `ask_work`.
- As mudanças feitas na spec durante a construção só acrescentam detalhe aos critérios 2, 7, 12, 28, 33 e 35.

## Segundo revisor

Outro agente, que não viu a revisão acima, atacou o mesmo commit por outro caminho. Resumo escrito por quem corrigiu, a partir do relatório dele. Nada crítico. Em cerca de 158 mil execuções simuladas, sobre 31 mil fluxos sorteados que o `check` aceitou, nenhuma entregou sem `passed` ou `accept`. Em 16 execuções com seis `kill -9` cada, nenhuma resposta foi paga duas vezes.

- **Alta (critério 22):** com um teste já vermelho no projeto, a quebra de um teste do Node que tem outros dentro era entregue com "nenhum piorou": o relatório conta a falha no fim, e não a nomeia.
- **Média (critério 22, `Must never`):** um teste que já falhava podia ser apagado sem a pessoa saber.
- **Média (critérios 14, 17 a 19):** o código novo conseguia fazer a própria falha parecer problema da máquina, tirando a permissão de `/out` ou pondo um arquivo no lugar da pasta de um `readonly`.
- **Média (critério 35):** um fluxo com `defect` ou `exhausted` do revisor levando a `delivered` entregava sozinho, com a frase `entregue assim por você`.
- **Média (critérios 6 e 7):** o mesmo achado 3 acima.
- **Baixas:** arquivo chamado `__proto__` prendia a execução; caminho longo demais perdia a resposta paga; etiqueta com um milhão de atributos matava o condutor; sem limite de quantidade de arquivos; relatório sem nenhum teste passava por proteção; achado consertado sem motivo; um só termo entre crases perdoava todos; caractere nulo no comando virava problema da máquina.

## Correções

Os achados dos dois foram corrigidos em `fix_pass_sha`, com testes em `tests/p10-review.test.ts`. Rodados contra o código revisado, os 23 da primeira versão falham, menos um: o da permissão de `/out` só falha como usuário comum, e foi visto passando assim depois da correção. O do disco cheio foi repetido num disco de 8 MiB: os três jeitos de enchê-lo viram `environment`.

Das notas, também mudaram: um achado chamado por um shell agora conta, o `check` recusa `exhausted` do revisor levando a `delivered`, e uma ferramenta que sai com erro sem nenhum teste falhando pergunta à pessoa, quando antes o erro tinha explicação.

Um terceiro agente, que não escreveu nem o código nem as correções, conferiu a primeira versão delas (1ded01e) e achou:

- **Alta:** a correção do nome repetido não pegava a própria sonda do achado 1: um teste consertado e outro quebrado, com o mesmo nome, davam a mesma conta. Agora conta também a posição no relatório, e a dúvida vai à pessoa.
- **Alta, defeito novo:** um script da pessoa que devolvesse um campo `review` matava o condutor, também num fluxo sem prova.
- **Média:** um arquivo no lugar da própria pasta do `readonly`, ou o contrário, ainda virava problema da máquina.
- **Média:** o `check` só olhava o destino direto de `defect`; por um script no meio, o defeito ainda era entregue sozinho.
- **Baixas:** a edição da pessoa num arquivo protegido ainda sumia calada em duas respostas; o programa de um achado podia não chegar ao planejador; a revisão de um código já mudado só dizia isso depois da prova seguinte.

Um quarto agente conferiu essa segunda rodada (c30bbd4) e achou:

- **Alta:** com testes de mesmo nome, somar ou tirar uma linha ainda deixava um consertado esconder um quebrado. Agora só conta como igual o que está na mesma posição, com o mesmo total.
- **Média, defeito novo:** um relatório com muitos testes de mesmo nome, ou com um número enorme de falhas declaradas, prendia o condutor.
- **Média:** por um script entre a prova e a revisão, um defeito confirmado ainda era entregue sem nova revisão.
- **Média:** `readonly` escrito com barra no fim escapava da correção anterior.
- **Baixas:** a recusa de arquivo protegido podia se repetir para sempre se ele não pudesse ser desfeito; o campo `review` de um script ainda atrapalhava um fluxo com prova; o aviso de código mudado aparecia sem mudança.

Todos corrigidos, com testes no mesmo arquivo.

Um quinto agente conferiu a terceira rodada (e913eca). Nada crítico nem alto. Achou, e foi corrigido:

- **Média:** com testes de mesmo nome, um que passava e foi pulado sumia calado se outro deixasse de ser pulado.
- **Baixas:** um teste já vermelho que era pulado parava a execução sem precisar; um arquivo protegido era desfeito sem aviso se outro não pudesse ser; o aviso de código mudado faltava quando quem mexeu foi a pessoa; um relatório com milhares de grupos um dentro do outro prendia o condutor.

A regra da comparação foi reescrita, e um teste percorre todas as sequências de até quatro testes de mesmo nome.

Um sexto agente conferiu a quarta rodada (e68ec73). Só achou pontos baixos: um arquivo protegido desfeito na segunda tentativa ficava sem aviso, o limite de grupos valia 99 e não 100, um nome enorme ainda atrasava a leitura, e o texto não dizia que mais testes pulados com o mesmo nome também param. Os quatro foram ajustados.

Um sétimo agente leu esse ajuste (0694c04) e achou uma média e três baixas nele mesmo: o limite de grupos deixou lenta a leitura de outras etiquetas aninhadas, e o corte do nome juntava dois nomes que só mudam no fim e não valia para o grupo. Corrigido: a conta dos grupos é direta, e o nome cortado leva um resumo do nome inteiro.

Um oitavo agente leu essa correção (baa826f). Nada quebrado por ela, mas dois relatórios de menos de 1 MB, feitos para isso, ainda prendiam a leitura por 30 s. Agora só os grupos abertos são percorridos.

Um nono agente comparou a leitura nova (9fdfbba) com a anterior em 369 mil relatórios sorteados: só mudou o que devia. Mas 5 MB com cem grupos de nome comprido ainda esgotavam a memória. O caminho dos grupos passou a ser montado uma vez por grupo, com limite, e um relatório cujos nomes somam mais de 100 milhões de letras não é lido.

Um décimo agente repetiu a comparação (ff955bb) em 940 mil relatórios e achou duas baixas: um grupo dentro de outro de mesmo nome, e um arquivo com o nome de um grupo de dentro, faziam dois testes virarem um. Agora todo grupo entra no nome, e só é omitida a repetição do arquivo que o Vitest faz no grupo de fora.

Um décimo primeiro agente conferiu essa última versão (76ac984): em 368 mil relatórios sorteados, nenhum teste se juntou a outro, e o pior relatório de 5 MB levou 1,2 s.

Ficaram como estão:

- Com um defeito confirmado, qualquer resposta da pessoa vale para o `check`, e não só a que entrega. Num fluxo com uma triagem entre a prova e a revisão, responder `fix` e o implementador não mudar nada entrega com o defeito à vista. O fluxo do exemplo não tem isso, e o `status` mostra o defeito.
- O nome completo de um teste junta as partes com ` > `. Um grupo chamado `a > b` se confunde com um grupo `b` dentro de `a`.
- Com dois passos `reviewer`, o `status` mostra só o primeiro.
- Um commit só para as etapas S1 a S8: as regras, a caixa e o estado da prova são os mesmos para todas, e nenhum corte menor passava nos testes.
- `/work` e `/out` não têm limite de disco durante o prazo de um programa. Disco cheio para a prova e chama a pessoa.
- A falha de um gancho `after` de um grupo do Node não aparece no relatório dele. Se o projeto já tinha um teste vermelho, ela passa despercebida. Está nos limites do README.
