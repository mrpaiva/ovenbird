# Revisão da fatia Teste rápido

## S1, critérios 1 a 8

Feita em 2026-12-30 por um agente que não escreveu o código, com ensaios próprios: testes de brinquedo com os três reporters e as opções do `ci.yml`. Nenhum defeito.

| # | Passa? | O que ele viu |
| --- | --- | --- |
| 1 | sim, menos a página do GitHub, que não viu | testes de 5,2 s e 5,1 s de verdade saíram do mais lento para o mais rápido, com o mesmo texto no registro e na página |
| 2 | sim | 3.000 testes curtos: só as duas linhas |
| 3 | sim | com falha, prazo estourado, arquivo que não importa e `process.exit(3)`, o resumo saiu e a saída foi 1 |
| 4 | sim | saída 0 com `motivos.json` bom ou quebrado e com a página boa, inexistente ou que é uma pasta |
| 5 | sim | cada teste dentro de grupo saiu uma vez; o nome repetido foi conferido pelo teste e por alteração de propósito |
| 6 | sim | em 6 arquivos do projeto, 56 linhas `tempo` para 56 testes |
| 7 | sim | `tests/shards/` e `shards.test.ts` sem mudança, e uma linha a mais no `ci.yml` |
| 8 | sim | tirar a proteção do ajudante derruba o teste |

Também procurou, e não achou, saída misturada entre os reporters (3.012 linhas) e nome de teste que quebre o bloco de código da página.

## Testes que não protegiam

De 28 alterações de propósito no reporter, no `ci.yml` e no ajudante dos testes, os testes pegaram 26. As outras duas viraram teste:

- apagar a página em vez de acrescentar a ela;
- deixar passar `\r` e `\r\n` no nome de um teste.

## O que mudou depois

- O README dizia que o motivo já estava escrito em `motivos.json`, que ainda está vazio.
- O comentário do reporter prometia tratar todo erro. Ele trata dois: ler os motivos e escrever a página.
- O aviso novo do Node no registro está explicado em [criterios-teste-rapido.md](../../../docs/criterios-teste-rapido.md).

Quem revisou releu esses acertos, rodou `tests/tempos.test.ts` (20 de 20) e refez as duas alterações: agora os testes as pegam.

## O que a revisão não conferiu

A suíte inteira, o comando na máquina do GitHub e a página da rodada. O CI do PR cobre os dois primeiros; a página depende de uma pessoa.

## S2 a S4, critérios 9 a 25

Feita em 2026-12-30 por outro agente, que não escreveu o código, com ensaios próprios e um `gh` falso. Dos 17 critérios, 16 passaram; o 20 passou em parte. Ele refez `tempos.json` com os registros das três rodadas: 1.736 testes, nenhuma diferença.

### Defeitos confirmados, os dois corrigidos

| # | Critério | O que acontecia | Correção | Teste |
| --- | --- | --- | --- | --- |
| 1 | 20 | Um erro que chega depois do fim do teste, como uma promessa solta, saía só como `'test failed'`. O sinal e o código de saída também não apareciam. | O rápido mostra o aviso do Node, o sinal e o código, e o nome virou `o arquivo falhou fora de um teste`. | `critério 20: o que falha fora de um teste...` |
| 2 | 21 | Um teste `todo` que falha contava como passou. | O `todo` tem linha própria, e não conta como passou nem como falha. | `critério 21: um teste por fazer...` |

### Testes que não protegiam

De 46 alterações de propósito, 5 passaram. Três ganharam teste: o aviso de ouvintes, que só aparecia em máquina com 12 CPUs ou mais, a falha do próprio grupo e o `todo`. Ficaram duas:

- gravar direto em `tempos.json`, em vez de trocar o arquivo: só uma queda no meio mostraria a diferença;
- o desempate de duas rodadas com a mesma data, que não muda nada na prática.

### O que ficou como está

- `process.exit(0)` no meio de um arquivo esconde o que não rodou, até uma falha anterior. O `node --test` faz igual.
- Um teste que nunca termina segura o rápido, que não diz qual é.
- Encerrar só o processo do rápido com SIGINT pode deixar o arquivo de teste rodando.
- Teste novo dentro de um grupo roda, mas não entra na conta dos sem tempo.

### O que a revisão não conferiu

A suíte inteira, as sabotagens do projeto, a página da rodada no GitHub, os outros testes que leem `AGENTS.md`, README ou `package.json`, as medidas de tempo feitas em outra máquina e os 37 estragos contados em [criterios-teste-rapido.md](../../../docs/criterios-teste-rapido.md).

Quem revisou releu as correções e repetiu os ensaios: nada errado.
