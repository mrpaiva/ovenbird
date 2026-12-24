# Revisão da fatia Ticket

Feita em 2026-12-24 por um agente que não escreveu o código. Ele comparou o programa com os 29 critérios, com cada linha de `Must never` e com as formas de `Landing`. Só entrou como defeito o que ele reproduziu. Os 12 foram corrigidos em uma passada, e cada um virou teste.

## Defeitos confirmados

| # | Critério | O que acontecia | Correção | Teste |
| --- | --- | --- | --- | --- |
| 1 | 10 e "esconder uma linha que não foi entendida" | Um título recuado dentro de um critério ou caso fechava a seção. Os critérios e casos seguintes sumiam sem erro, e a pessoa aprovava um ticket menor. | Só um título sem recuo abre ou fecha seção. Caso ou critério fora da seção dele também é recusado. | `T10: título recuado é parte do item...` e `T10: caso ou critério que ficou fora da seção...` |
| 2 | 10 | Linha sem recuo colada à continuação de um critério sumia, se antes houvesse uma linha em branco. | A continuação também conta como texto colado. | `T10: em Criteria, linha colada à continuação...` |
| 3 | 5 | Com a cópia ilegível, ou trocada por uma pasta, `status` escondia a pergunta e `cancel` era recusado. | O título que não dá para ler não impede mais de ver nem de cancelar. | `T5: com a cópia trocada por uma pasta...` |
| 4 | 16 | O mesmo caminho escrito como `src/a.ts` num caso e `./src/a.ts` em outro era recusado. | Todas as formas do caminho são guardadas. | `T16: o mesmo caminho escrito de dois jeitos...` |
| 5 | 16 | Nome como `/api/users` ou `../shared/a` derrubava a busca inteira, com um erro do git. | Só vai à busca de caminhos o que pode ser um caminho dentro do repositório. | o mesmo teste |
| 6 | 16 | `forma` era achado dentro de `formação`, porque o git trata letra acentuada como fim de palavra. | A palavra é conferida de novo, com letras acentuadas. | `T16: parte de uma palavra acentuada...` |
| 7 | 12 | `_corretamente_`, em itálico, passava como esperado válido. | O sublinhado não conta mais como letra. | `T12: ênfase do Markdown...` |
| 8 | 24, 25 | Num ticket fora de UTF-8, uma edição podia passar sem aviso, e os passos recebiam letras trocadas. | O ticket que vai à aprovação precisa estar em UTF-8. | `T13: ticket que não é arquivo comum...` |
| 9 | 24, 27 | Com espaço no nome da resposta, o comando sugerido não funcionava. | O nome sai entre aspas. | `T27: resposta com espaço no nome...` |
| 10 | 2 | `status` perdia o recuo feito com tabulação. | O recuo é mantido. | `T2: status mantém o recuo...` |
| 11 | 25 | Um ticket lido de um cano, como `/dev/stdin`, travava o `status` de todas as execuções. | Só um arquivo comum é aceito, e o que virou outra coisa conta como ausente. | `T25: um cano no lugar do original...` |
| 12 | 9 | `**Kind**` dentro de um bloco de código valia como o verdadeiro. | Blocos de código são ignorados. | `T9: Kind só vale uma vez...` |

## Dúvidas que também mudaram

O revisor viu acontecer, sem ter certeza de que a spec proibia:

- Número em negrito, em citação ou depois de um caractere invisível passava como contexto. Agora é recusado.
- Com a cópia estragada, a resposta que cancela virava `ticket_altered`. Agora cancela, como o comando `cancel`.
- Caracteres que invertem a direção do texto saíam como estavam. Agora aparecem pelo código, como `<U+202E>`.

## Testes que não protegiam

O revisor alterou o código de propósito em 32 pontos, e a suíte não percebeu 17. Repeti 10 dessas alterações e fiz outras 9 depois da correção: 18 são pegas. A que sobra tira o `-I` do `git grep`, e não muda o resultado do teste, porque a resposta do git para um arquivo binário não tem o formato de um achado.

## O que ficou como está

- A busca de nomes entende palavras, não código. A aprovação mostra onde cada nome foi achado.
- Arquivo de texto marcado com `-diff` no `.gitattributes` fica fora da busca.
- Linha de tabela em `## Criteria`, e parágrafo sem `SHALL` nem número, são contexto: não viram critério, e o `status` não os mostra.
- Queda de energia não foi simulada. A gravação da versão em disco antes do evento foi conferida matando o comando.
- A busca de nomes não usa o `-o` do `git grep` que a spec mediu, porque precisa da linha inteira para o defeito 6. Dez nomes em 20 mil arquivos levaram 0,35 s, e 1,9 s quando um deles aparece 3 milhões de vezes e outro não existe.
