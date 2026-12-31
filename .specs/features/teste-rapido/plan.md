# Teste rápido: um ciclo curto a cada mudança, e o CI que aponta teste lento

**Approved**: 2026-12-30 - user: "Aprovar e construir a 1ª parte"
**Settled mid-build:** dois textos do `test:rapido`, depois da revisão: a linha `por fazer (todo), sem contar como passou` (19) e o nome `o arquivo falhou fora de um teste` (20)
**Review:** S1 e S2 a S4 revisadas em 2026-12-30 ([review.md](review.md))
**Fix pass:** S1: dois testes que faltavam e duas frases; S2 a S4: dois defeitos do `test:rapido` e três testes que faltavam
**Break the plan:** round 1 - cinco pontos impediam a aprovação, todos aceitos - uma revisão independente, repassada pela conversa do projeto, ensaiou o mecanismo no Node 24.24 e trouxe dez pontos; todos conferidos com testes de brinquedo ou no texto, e aceitos. Mudou: cada parte do CI escreve o próprio resumo, e o job `test` não muda (1 a 4); o filtro tira mais que o nome do arquivo de tempos, e o CI avisa (5, 16); pulados e lentos nesta máquina aparecem no fim do rápido (19); o número de fora é um máximo (19); grupo não conta como teste (6, 10); o texto dos dois blocos virou critério (15); tempo com fração sobe (1); atualização em PR próprio. Ao conferir, apareceu mais um: um reporter que quebra reprova a parte (4)

Código lido em `fe1199a`. Os números marcados **(conversa)** foram medidos na conversa do projeto, numa máquina na nuvem com 4 CPUs e Node 24.24 e nas rodadas 52653855252, 52656015154, 52663094588 e 52664644492 do CI. Quem escreveu esta spec não os viu rodar.

## Problem

Quem muda o Ovenbird não tem um teste curto para rodar a cada mudança. Há duas opções: a suíte inteira, ou os testes ligados, que a pessoa precisa procurar e que são poucos ou muitos conforme o arquivo.

A suíte tem 1.468 testes na rodada 52700357498, da `main`. Dos 1.429 medidos antes **(conversa)**, somados pelo menor tempo de cada um:

| Tempo do teste | Testes | Soma |
| --- | --- | --- |
| até 0,3 s | 595 | 38 s |
| de 0,3 a 1 s | 266 | 146 s |
| de 1 a 2 s | 203 | 305 s |
| de 2 a 5 s | 328 | 968 s |
| acima de 5 s | 37 | 295 s |

Os 595 mais curtos são 42% dos testes e 2% do tempo. E ninguém vê um teste lento entrar: o CI diz os segundos de cada parte, e não os de cada teste.

Quando isto ficar pronto, a pessoa roda `npm run test:rapido` a cada mudança e tem uma resposta em cerca de 25 s **(conversa)**, sabendo quantos testes ficaram de fora. E cada rodada do CI lista os testes acima de 5 s. Os 25 s são uma expectativa, e não um critério: dependem da máquina.

O rápido não basta sozinho: ele pegou 11 de 30 sabotagens sorteadas **(conversa)**.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Alguém ler o verde do rápido como suíte inteira | o fim do rápido diz quantos ficaram de fora e que não é a suíte inteira | 19 |
| O rápido dar verde sem ter rodado nada | conta só testes de verdade, e não o arquivo vazio que o Node conta como teste que passou; zero é falha | 21 |
| Um teste novo ficar de fora sem ninguém saber | só sai o que tem tempo guardado, e todo arquivo é aberto. **Não é garantia:** o filtro do Node também tira o teste de mesmo nome no mesmo arquivo e o que fica dentro de outro; hoje não há nenhum, e o resumo do CI avisa se aparecer | 5, 16, 17 |
| Um teste pulado passar por teste que rodou | o rápido conta os pulados à parte | 19, 21 |
| O aviso de lentidão reprovar o CI | o reporter trata os próprios erros e nunca quebra, e não muda a saída do `node --test` | 4 |
| Um teste desta fatia escrever um resumo de mentira na página do CI | o ajudante que abre o reporter troca `GITHUB_STEP_SUMMARY` por um arquivo do teste | 8 |
| O arquivo de tempos ficar pela metade ou com rodada incompleta | confere o total de cada rodada antes de gravar, e troca o arquivo de uma vez | 10, 12 |
| Um teste ser apagado ou afrouxado por causa desta fatia | nenhum teste que já existe muda; `npm test` e a divisão em 4 partes ficam como estão | 7, 23 |
| O CI mudar sem o sim do dono do projeto | a única mudança em `ci.yml` está escrita em [Shape](#shape), e só entra com a aprovação desta spec e o sim do merge | 7 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `run()` do `node:test`, chamado uma vez por arquivo e várias ao mesmo tempo no mesmo processo, aplica a cada arquivo só o filtro dele | sandbox | 2026-12-30, Node 24.18, testes de brinquedo: `igual` saiu do primeiro arquivo e rodou no segundo |
| O filtro aceita nome com quebra de linha, parênteses e `$`, se o nome for escapado e preso com `^` e `$` | sandbox | 2026-12-30, mesmo ensaio |
| Muitos filtros curtos não batem no limite de 128 KiB, que vale para cada argumento | sandbox | 2026-12-30: 2.001 filtros, 210.899 caracteres, num arquivo só, funcionaram; um argumento de 131.072 bytes deu `E2BIG` |
| O filtro tira mais que o teste de fora: com o nome `lento`, sai também o teste `lento` que fica dentro de `pai`; com `pai filho`, sai o teste `filho` de dentro de `pai`; com dois testes de mesmo nome no arquivo, saem os dois | sandbox | 2026-12-30, Node 24.18, três ensaios. Nenhum arquivo de `tests/` usa `t.test`, `describe`, `suite` ou `it` nos próprios testes, por busca no texto |
| Um arquivo em que o filtro tira tudo aparece como um teste que passou, com o caminho do arquivo no lugar do nome, e saída 0 | sandbox | 2026-12-30, pela linha de comando e por `run()` |
| O Node não conta os testes filtrados: nem `skipped`, nem evento | sandbox | 2026-12-30, mesmo ensaio. Por isso o número de fora vem do arquivo de tempos |
| Um arquivo que quebra ao ser importado vira um teste que falhou, e saída 1 | sandbox | 2026-12-30 |
| Um grupo, de `describe`, gera evento com o tipo `suite` e não entra em `counts.tests`; o teste dentro de outro gera evento e entra | sandbox | 2026-12-30: 8 testes e 1 grupo deram 9 eventos e `tests: 8` |
| Um reporter que quebra faz o `node --test` sair com 1, mesmo com todos os testes bons | sandbox | 2026-12-30 |
| `run()` aberto de dentro de um teste não roda nada e sai com 0, se `NODE_TEST_CONTEXT` ficar no ambiente | sandbox | 2026-12-30: 0 eventos com a variável, 5 sem ela |
| Um reporter recebe de cada teste o arquivo, o nome, o tempo e se foi pulado, e pode dividir o stdout com o `spec` | sandbox | 2026-12-30: as linhas dos dois saíram inteiras |
| `gh run view <id> --log` traz o registro de todas as partes, com job, passo e hora antes de cada linha | production | 2026-12-30, só leitura, rodada 52700357498: 2.901 linhas. A maior tinha 1.718 caracteres; não se sabe se o GitHub corta linhas muito maiores, e por isso cada teste tem a sua |
| O registro de uma rodada fica guardado por 90 dias neste repositório | production | 2026-12-30, só leitura: `artifact-and-log-retention` respondeu `days: 90` |
| O texto gravado no arquivo de `GITHUB_STEP_SUMMARY` aparece na página da rodada, como Markdown | doc | https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#adding-a-job-summary; lido em 2026-12-30, não testado. Os resumos de todos os jobs ficam na mesma página; cada passo pode gravar até 1 MiB, e passar disso não reprova o job. O critério 1 põe o mesmo texto no registro, que não depende disso |

## Shape

Reusa a divisão do CI em partes, que já dá a cada uma o número dela em `PARTE`, e o `run()` do Node. As regras que mudam um resultado são funções puras, em `tests/tempos/`, que `tests/*.test.ts` alcança: a faixa de cada teste, a junção das rodadas e a escolha do que sai. `tests/tempos/tempos.ts` (new) guarda o formato de `tempos.json` e o que os três programas têm em comum.

1. cada parte do CI roda os testes dela -> `tests/tempos/reporter.ts` (new) - escreve no registro uma linha por teste e o resumo da parte, com os motivos de `tests/tempos/motivos.json` (new); o resumo vai também para a página da rodada
2. `tests/tempos/atualizar.ts` (new), que é `npm run test:tempos` - lê o registro das rodadas com o `gh`, guarda o menor tempo de cada teste em `tests/tempos/tempos.json` (new)
3. `tests/tempos/rapido.ts` (new), que é `npm run test:rapido` - lê `tempos.json`, roda cada arquivo sem os testes que saem, e diz o que ficou de fora

```mermaid
flowchart LR
    M["tests/tempos/motivos.json (new)"] --> A["1. tests/tempos/reporter.ts (new)"]
    A -->|uma linha por teste no registro| B["2. tests/tempos/atualizar.ts (new)"]
    A --> P["resumo de cada parte, na página da rodada"]
    B --> E["tests/tempos/tempos.json (new)"]
    E -->|a partir da S2| A
    E --> C["3. tests/tempos/rapido.ts (new)"]
```

**Quatro listas, e não uma.** Cada parte escreve o próprio resumo, e os quatro aparecem na mesma página. O custo é este: a página não traz uma lista só, nem a soma das quatro. Em troca, `tests/shards/` e o job `test` não mudam, e nenhum tempo precisa passar de um job para outro.

**O que muda em `ci.yml`.** Só isto: o passo "Rodar os testes desta parte" ganha mais um reporter, antes de `'tests/*.test.ts'`. Nenhum job, passo, permissão, prazo ou action muda.

```yaml
          --test-reporter=./tests/tempos/reporter.ts --test-reporter-destination=stdout
```

**Os arquivos.** `tempos.json` é escrito só pelo comando. Tempo em milissegundos inteiros; `null` é um teste que o CI pula. Arquivos e nomes em ordem alfabética.

```json
{ "runs": [52700357498, 52699468431, 52698656689], "measured": "2026-12-30",
  "tests": { "a3-claude.test.ts": { "A15: ...": null }, "state.test.ts": { "...": 3 } } }
```

`motivos.json` é escrito à mão: `{ "s5-cancel.test.ts": { "<nome do teste>": "<por que ele precisa demorar>" } }`.

**As faixas.** A meta é até 2 s, e o aviso é acima de 5 s. No rápido entram os de até 0,3 s. O limite pertence à faixa de baixo: 300 ms entra no rápido, 2.000 ms cumpre a meta e 5.000 ms não é listado.

**Por que um filtro por arquivo.** Um filtro único para a suíte tinha 69.873 caracteres **(conversa)**, mais da metade do limite de um argumento, e tiraria também um teste novo com o nome de um lento de outro arquivo. Com um filtro por teste, aplicado só ao arquivo dele, os dois problemas somem. Todo arquivo é aberto, mesmo quando todos os testes conhecidos dele são lentos: sem abrir, um teste novo ali não seria visto.

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | nada muda de sentido: `npm test` continua sendo a suíte inteira |
| stored data | nada a migrar; `tempos.json` e `motivos.json` são novos |
| readers | quem abre a página de uma rodada vê quatro resumos de tempo |
| shared code | none - `tests/shards/`, `tests/shards.test.ts` e `tests/world.ts` não mudam; `package.json` ganha dois comandos |

Data: none - nenhum dado do Ovenbird é lido ou escrito; só arquivos de teste

States: none - nada aqui muda de estado; uma rodada do CI só é lida depois de terminar com sucesso

## Surface

None - nenhuma rota. Os dois comandos novos, `npm run test:rapido` e `npm run test:tempos`, são de quem muda este repositório, e estão nos critérios.

## Landing

None - tudo se desfaz num PR comum: o arquivo de tempos se refaz por comando, o formato das linhas do CI só tem um leitor, neste repositório, e nenhuma dependência entra

## Criteria

### S1: o CI mostra os testes lentos e registra o tempo de cada um (P1)

Quem abre uma rodada do CI vê quais testes passam de 5 s, parte por parte.

**Acceptance Criteria**

1. WHEN uma parte do CI termina THEN `tempos/reporter.ts` SHALL escrever no registro dela, e também no arquivo de `GITHUB_STEP_SUMMARY`, quando a variável existe, ali dentro de um bloco de código, o texto abaixo, com o número que está em `PARTE` e um bloco por teste acima de 5 s, do mais lento para o mais rápido
   ```
   Tempo dos testes, parte 2: meta de 2 s, aviso acima de 5 s. O aviso não reprova o CI.
   2 acima de 5 s, 80 entre 2 e 5 s, 281 até 2 s, 2 pulados
   12,3 s  s5-cancel.test.ts: <nome do teste>
           motivo: <texto de motivos.json>
   5,1 s  d8-moved.test.ts: <nome do teste>
           sem motivo escrito
   ```
   - o tempo é arredondado para cima, em milissegundos inteiros, antes de qualquer conta: 300,4 ms vira 301
   - 5.000 ms → conta entre 2 e 5 s; 5.000,2 ms → listado como `5,1 s`; 2.000 ms → até 2 s; 2.000,1 ms → entre 2 e 5 s
   - o tempo mostrado é arredondado para cima, em décimos, para nunca aparecer um "5,0 s" na lista
   - quebra de linha no nome vira um espaço; sem `PARTE`, a primeira linha começa com `Tempo dos testes: `
2. IF nenhum teste da parte passa de 5 s THEN o resumo SHALL trazer as duas primeiras linhas, com `0 acima de 5 s`, e nenhum bloco
3. IF um teste da parte falha THEN o resumo SHALL sair do mesmo jeito, com o teste que falhou contado pelo tempo dele
4. The reporter SHALL deixar a saída do `node --test` como seria sem ele: 0 com todos os testes bons e qualquer número de lentos
   - `motivos.json`, ou, a partir da S2, `tempos.json`, falta ou não é JSON válido → o resumo diz `não li <arquivo>: <erro>` e segue sem ele
   - sem `tempos.json`, os lentos aparecem num bloco só, como no critério 1
   - o arquivo de `GITHUB_STEP_SUMMARY` não pode ser escrito → o registro diz `não escrevi o resumo na página: <erro>`
5. IF um arquivo tem dois testes com o mesmo nome, ou um teste dentro de outro ou de um grupo THEN o resumo SHALL terminar com uma linha para cada nome, sem reprovar: `o rápido pode deixar de fora sem contar: <arquivo>: <nome>`
6. WHEN uma parte termina THEN o reporter SHALL ter escrito no registro uma linha por teste, `tempo {"file":"…","name":"…","ms":123}`, com `"ms":null` no pulado e `"inside":true` no teste que fica dentro de outro ou de um grupo; o grupo SHALL não ter linha nem entrar nas contagens
   - nome com quebra de linha → uma linha só, com `\n` do JSON
7. The `tests/shards/`, `tests/shards.test.ts`, `npm test`, `--test-shard`, o job `test` e o número de partes SHALL ficar como estão
8. WHEN um teste abre `tempos/reporter.ts` ou `rapido.ts` THEN o ajudante SHALL tirar `NODE_TEST_CONTEXT` do ambiente e trocar `GITHUB_STEP_SUMMARY` por um arquivo da pasta do teste
   - com `GITHUB_STEP_SUMMARY` do CI apontando para um arquivo, ele fica igual depois do teste

### S2: o tempo de cada teste fica no repositório (P1)

Um comando troca o arquivo de tempos pelo menor tempo de várias rodadas.

**Acceptance Criteria**

9. WHEN a pessoa roda `npm run test:tempos` THEN o comando SHALL ler as 5 últimas rodadas do CI na `main` que terminaram com sucesso; com números, `npm run test:tempos -- <rodada> <rodada> <rodada>`, SHALL ler só essas
10. The comando SHALL usar uma rodada só se ela terminou com sucesso e se o número de linhas `tempo`, incluídas as de teste dentro de outro, é igual ao de testes da linha `total:` do job `test`
    - no modo sem números, pula a que não serve, com `pulei a rodada <id>: <motivo>`; com números, recusa
    - rodada anterior a esta fatia, sem linha `tempo` → não serve
    - o mesmo número duas vezes conta uma; menos de 3 rodadas que servem → recusa, com `preciso de 3 rodadas com tempo, e só achei <n>`
11. WHEN junta as rodadas THEN o comando SHALL guardar os testes da rodada mais recente, cada um com o menor tempo entre todas
    - teste que saiu da rodada mais recente → sai do arquivo; teste que só existe nela → fica com o tempo dela; pulado em todas → `null`; pulado em algumas → o menor tempo das outras; teste dentro de outro ou de um grupo → não é guardado
12. WHEN o arquivo fica pronto THEN o comando SHALL trocá-lo de uma vez e imprimir `tempos de <n> testes, de <r> rodadas: <a> até 0,3 s, <b> acima de 5 s, <p> pulados`; IF algo é recusado, ou o `gh` falta ou falha THEN SHALL sair com 1, com o motivo, e `tempos.json` SHALL ficar byte a byte como estava
13. IF um arquivo de teste tem dois testes com o mesmo nome THEN o comando SHALL recusar com `nome repetido em <arquivo>: <nome>. Dê outro nome a um deles`
14. WHEN `motivos.json` cita um teste que não está nos tempos novos THEN o comando SHALL gravar os tempos e avisar `motivo de teste que não existe: <arquivo>: <nome>`, sem mexer em `motivos.json`; motivo vazio SHALL receber `motivo vazio: <arquivo>: <nome>`
15. WHERE `tempos.json` existe, o resumo do critério 1 SHALL separar os testes acima de 5 s em dois blocos, cada um do mais lento para o mais rápido: primeiro os que também passam de 5 s no menor tempo guardado, ou que não têm tempo; depois, sob `Só nesta rodada:`, os outros, sem linha de motivo
    ```
    Tempo dos testes, parte 2: meta de 2 s, aviso acima de 5 s. O aviso não reprova o CI.
    3 acima de 5 s, 79 entre 2 e 5 s, 281 até 2 s, 2 pulados
    12,3 s  s5-cancel.test.ts: <nome do teste> (menor guardado: 8,9 s)
            motivo: <texto de motivos.json>
    6,0 s  d8-moved.test.ts: <nome do teste> (sem tempo guardado)
            sem motivo escrito
    Só nesta rodada:
    5,1 s  a5-limits.test.ts: <nome do teste> (menor guardado: 3,1 s)
    ```
    - guardado 5.000 ms → segundo bloco; 5.001 ms → primeiro; `null` → `sem tempo guardado`
    - segundo bloco vazio → a linha `Só nesta rodada:` não aparece

### S3: `npm run test:rapido` (P1)

A cada mudança, a pessoa roda só os testes curtos e sabe o que não rodou.

**Acceptance Criteria**

16. WHEN a pessoa roda `npm run test:rapido` THEN o comando SHALL abrir todos os `tests/*.test.ts` e pedir ao Node que deixe de fora, em cada arquivo, os nomes inteiros que têm mais de 300 ms, ou `null`, em `tempos.json` para aquele arquivo
    - 300 ms → roda; 301 ms → fora; o nome de um lento é o começo do nome de outro teste → o outro roda; mesmo nome em dois arquivos, lento só em um → roda no outro
    - nome com quebra de linha, parênteses, `$`, `|` ou `/` → o filtro acha só esse nome
    - limite do filtro do Node: um teste novo com o nome de um lento do mesmo arquivo, ou dentro de outro teste e com esse nome, sai junto; o critério 5 avisa no CI
17. WHEN um teste não está em `tempos.json`, e não cai no limite acima, THEN o comando SHALL rodá-lo, mesmo num arquivo em que todos os outros são lentos, e contá-lo como sem tempo
18. The comando SHALL rodar no máximo `os.availableParallelism() - 1` arquivos ao mesmo tempo, e no mínimo 1, com a compilação guardada do Node ligada: a pasta de `NODE_COMPILE_CACHE`, se a variável existe, ou `~/.cache/ovenbird/compilacao`
    - o teste de prazo continua sem ela, porque `uncached()` tira a variável
19. WHEN todos os que rodaram passam THEN o comando SHALL sair com 0 e terminar com o texto abaixo; as linhas `pulados ao rodar`, `por fazer (todo)`, `rodaram sem tempo guardado` e `passaram de 2 s` só aparecem quando o número não é zero
    ```
    rápido: 603 testes passaram
    pulados ao rodar: 1
    por fazer (todo), sem contar como passou: 1
    ficaram de fora: até 834 acima de 0,3 s e até 8 que o CI pula, pelos tempos de 2026-12-30
    rodaram sem tempo guardado: 12. Para medir: npm run test:tempos
    passaram de 2 s nesta máquina: 3
    Isto não é a suíte inteira. Antes do PR, rode os testes ligados à mudança.
    ```
    - o tempo vem do evento do Node, arredondado como no critério 1: 2.000 ms → não conta; 2.000,1 ms → conta
20. IF um teste falha, ou um arquivo quebra ao ser importado THEN o comando SHALL mostrar o arquivo, o nome e o erro de cada um, rodar os outros até o fim, trocar a primeira linha por `rápido: <n> falharam, <m> passaram`, manter as outras e sair com 1
    - o arquivo falha fora de um teste (import, erro solto depois do fim, sinal, saída no meio) → o nome é `o arquivo falhou fora de um teste`, com a causa que o Node der
    - limite do Node: um arquivo que chama `process.exit(0)` no meio esconde o que não rodou, como no `node --test`
21. IF nenhum teste rodou de verdade THEN o comando SHALL sair com 1 e dizer `nenhum teste rodou`; o arquivo em que o filtro tirou tudo SHALL não contar como teste, e o teste pulado ao rodar SHALL não contar como passou
    - só pulados, ou só por fazer (`todo`) → `nenhum teste rodou`, saída 1; o por fazer não conta como passou nem como falha
22. IF `tempos.json` falta, não é JSON válido ou tem um valor que não é inteiro a partir de 0 nem `null` THEN o comando SHALL sair com 1, sem rodar teste, com `não li tests/tempos/tempos.json: <erro>. Para refazer: npm run test:tempos`; IF recebe um argumento THEN SHALL sair com 2, com `test:rapido não recebe argumentos; para rodar um arquivo: node --test <arquivo>`

### S4: a regra dos dois ciclos (P1)

Quem lê o `AGENTS.md` sabe o que rodar em cada momento, e por quê.

**Acceptance Criteria**

23. The `AGENTS.md` SHALL trazer, no começo de "Antes de entregar", este item, sem tirar nenhum dos que já existem:
    > - **São dois ciclos no computador, e um não substitui o outro.** A cada mudança, `npm run test:rapido`, que roda só os testes de até 0,3 s. Antes do PR, os testes ligados à mudança, como abaixo. A suíte inteira roda no CI. O que motivou: sem um teste curto, ou se esperava minutos a cada mudança, ou se testava só no fim. E o rápido não basta: ele pegou 11 de 30 sabotagens sorteadas.
24. The `AGENTS.md` SHALL trazer, em "Testes", este item:
    > - **A meta é até 2 s por teste.** Acima de 5 s, o resumo do CI o lista, sem reprovar. Primeiro conserte o teste, sem tirar o que ele prova. Se ele demora pelo que prova, escreva o motivo em `tests/tempos/motivos.json`. O que motivou: em 30/12/2026, 37 dos 1.429 testes medidos levavam 295 dos 1.752 s da suíte, e nada mostrava quais eram.
25. O `docs/desenvolvimento.md` SHALL dizer, ao lado de `npm test`, o que é cada um dos dois comandos novos, e `npm run test:rapido` SHALL ser o nome que `package.json`, `docs/desenvolvimento.md` e `AGENTS.md` usam

## Out of scope

| Excluded | Why |
| --- | --- |
| Consertar `settled`, em `tests/world.ts` | tem PR próprio, pela [issue 11](https://github.com/mrpaiva/ovenbird/issues/11) |
| Tirar testes do merge, ou rodar no CI só uma parte deles | o dono do projeto separou isso em outra conversa |
| Consertar os testes lentos de hoje e escrever os motivos deles | esta fatia os mostra; cada conserto é uma mudança própria |
| Reprovar o CI por lentidão | o pedido é um aviso, e a máquina do GitHub varia demais |
| Atualizar os tempos sozinho, num job agendado | pediria um robô com permissão de escrita no repositório |
| Uma lista única dos lentos, ou a soma das quatro partes | pediria passar os tempos de um job para outro; os quatro resumos ficam na mesma página |
| Escolher sozinho os testes ligados à mudança | é o outro ciclo, e as regras dele já estão no `AGENTS.md` |
| Os 2 testes "issue 50, critério 3" que falham como administrador **(conversa)** | falham igual na suíte inteira, e só nessa situação |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Um PR ou dois (Q1) | dois: S1, e depois S2 a S4 | `tempos.json` nasce de rodadas do CI que já tenham as linhas da S1; sem ele, o rápido não tem o que deixar de fora | y |
| Como o resumo trata os que só passaram de 5 s nesta rodada (Q2) | listados, num segundo bloco (critério 15) | numa rodada, os testes acima de 5 s vão de 39 a 217, conforme a máquina **(conversa)** | y |
| O que nunca pode acontecer (Q6) | a lista de [Must never](#must-never) | tirada dos limites do dono do projeto, da medição e da revisão | y |
| Testes que usam o Claude Code | fora do rápido, pelo `null` que o CI deixa | decisão pequena e reversível: já rodam sempre antes do PR, e o `null` dispensa uma lista à mão. Dentro, rodariam sempre, porque o CI nunca os mede | n |
| Motivos dos 37 lentos de hoje | `motivos.json` nasce vazio, e cada um recebe o motivo quando for examinado | decisão pequena e reversível: escrever o motivo sem tentar o conserto inverteria a ordem pedida | n |
| Quem atualiza os tempos | quem muda o repositório, à mão, num PR próprio, `chore/<nome>` | decisão pequena e reversível: o arquivo muda quase inteiro, e esconderia o resto do diff | n |
| O número de fora | dito como máximo, `até 834` | ele vem dos tempos guardados, porque o Node não conta o que o filtro tira: um teste apagado ou renomeado continua na conta até a próxima atualização. A exceção para mais é o limite do critério 16, que o CI avisa | n |
| Tempo guardado que ficou velho | aceito até a próxima atualização | renomeado roda, como teste sem tempo; lento que ficou rápido continua fora; rápido que ficou lento roda e atrasa, e a linha `passaram de 2 s nesta máquina` o conta | n |

**Open questions:** none. As linhas `n` são decisões pequenas e reversíveis, registradas como o `AGENTS.md` pede; o dono do projeto não as confirmou uma a uma, e pode trocar qualquer uma.

## Answers

As escolhas foram feitas em cartões, em 30/12/2026, na conversa do projeto. As duas primeiras pedem a spec, e não a aprovam. As três últimas foram respondidas juntas, no cartão "Aprovo a spec do test:rapido com as recomendações dela?", com a opção "Aprovar e construir a 1ª parte". Ao lado dela: "PR só da spec, com merge se o CI passar. Depois, código e PR do resumo dos lentos no CI. O merge do código pede outro sim."

- Q0a o que levar: "Levar as duas" - com o limite de que nenhum teste é apagado nem afrouxado, e nada muda no CI sem o sim dele; criteria 1, 4, 7, 16, 23
- Q0b o próximo passo: "Escrever a spec" - o cartão dizia: "Escrevo a spec do test:rapido, da meta de 2 s e do aviso acima de 5 s, e trago para você aprovar antes do código."; criteria 1, 16, 24
- Q1 um PR ou dois: dois, uma exceção à regra de um PR por fatia do `AGENTS.md` - o primeiro leva a S1; depois de 3 rodadas da `main` com ela, o segundo leva a S2, a S3 e a S4. Não escolhido: um PR só, que ficaria aberto enquanto o CI roda 3 vezes só para medir
- Q2 os que só passaram de 5 s nesta rodada: listados num segundo bloco; criterion 15. Não escolhido: só o primeiro bloco, que esconderia um teste que ficou lento agora até a próxima atualização dos tempos
- Q6 o que nunca pode acontecer: a lista de [Must never](#must-never), sem acréscimo

## Differences from the source

None - o pedido não traz tela nem desenho a seguir

## Sources

- Pedido do dono do projeto, 30/12/2026, repassado pela conversa do projeto - binding - as frases de Answers e o que fica fora
- Medição da conversa do projeto, 30/12/2026 - binding - os números marcados **(conversa)**
- Revisão independente desta spec, 30/12/2026, repassada pela conversa do projeto - binding - os pontos de "Break the plan". O primeiro troca o lugar do resumo: o repasse anterior o punha no job `test`, numa lista só
- Rodada 52700357498 do CI, lida em 30/12/2026 - binding - 85 arquivos, 1.468 testes, 8 pulados, e o formato do registro
- [AGENTS.md](../../../AGENTS.md), [ci.yml](../../../.github/workflows/ci.yml), `tests/shards/`, `tests/shards.test.ts`, `tests/deadlines.test.ts` e `tests/world.ts`, em `fe1199a` - binding - o que já existe. `deadlines.test.ts` recusa relógio em qualquer arquivo de `tests/`: os programas novos não leem a hora, e a data de `tempos.json` vem da rodada
