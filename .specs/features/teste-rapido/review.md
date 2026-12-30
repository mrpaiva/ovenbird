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
