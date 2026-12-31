# Revisão da fatia Opencode

Quem revisou não construiu.

## Ticket A: ler a saída e decidir o desfecho

Revisado: `6bc4d88`, da execução `g22lnq`, sobre `5d5491f`, em 2026-12-30. Os critérios são os do ticket, e a coluna do meio diz de qual da spec cada um é parte.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 13 | passa | Vale a última resposta que terminou bem, também depois de erro, cota ou tempo esgotado |
| 2 | 16 | passa | `sessionID` ausente, vazio, nulo ou numérico não conta como outra conversa; `bash` recusado segue |
| 3 | 18 | passa | `retryAfterMs` negativo, nulo ou grande demais, e evento sem hora: sem `resets_at` e sem exceção |
| 4 | 23 | passa | Os textos são os do ticket, e o corte é em 1000 exatos |
| 5 | 14 e 23 | passa | Cancelado vem antes de tudo, e o tempo, antes dos erros |
| 6 | 15 | passa | Na maior saída real, 7 ciclos, iguais a uma contagem feita à parte |
| 7 | 24 | passa | Fala no trecho antigo e id no novo dá o novo; id com quebra de linha ou acento não vale |
| 8 | só do ticket | passa | Linha pela metade, sem `type` ou com `part` nulo: sem exceção |

37 saídas reais do opencode, guardadas do ensaio, passaram pelo código, e o desfecho, o gasto e o id fazem sentido em todas. De 36 sabotagens, os testes pegaram 33.

### Achados

- **Acertado.** Duas das três sabotagens que passaram quebravam regras do ticket: `provider` sem o ponto, e uma ferramenta apagar o erro. O código estava certo, e cada uma ganhou um teste.
- **Acertado.** `docs/criterios-opencode.md` falava de arquivos que só existem na caixa da execução.
- **Aceito.** Com duas ferramentas proibidas, o texto cita a primeira. O ticket não diz qual, e nenhum teste prende isso.
- **Aceito.** Um erro com tipo vazio dá `: boom`. O ticket só trata o tipo que não é texto.
- **Aceito.** O corte em 1000 pode partir um emoji ao meio, como já faz o do Claude Code.
