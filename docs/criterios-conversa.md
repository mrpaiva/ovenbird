# Os critérios da S1 da Conversa

Este arquivo cobre só a S1 de [.specs/features/conversa/plan.md](../.specs/features/conversa/plan.md), o `ovenbird pending` (critérios 1 a 6). O resto da fatia não está construído.

Rodado na caixa de trabalho, com Node 24.18.0, sem internet. Testes novos: 20, em `tests/pending.test.ts`, com o número do critério no nome. A parte pura (`src/pending.ts`) e a de comando (`src/report.ts`, `src/cli.ts`) foram testadas pelo mesmo arquivo. Também passaram os 4 testes de `tests/deadlines.test.ts`, com a exceção nova para `const NOW = Date.now();`, e a lista de testes do projeto que roda na caixa (9 arquivos, 76 casos). A suíte inteira (`npm test`) não rodou na caixa.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 1 | `pending` lista um item para cada linha de Quem entra, e nada mais | passou | 6 em `pending.test.ts`: "cada linha de Quem entra vira um item, e só ela", "uma recusa com dois itens sem caso", "uma avaliação retirada com engano", "uma entrega aceita com o caso já registrado", "uma execução sem ninguém na trava aparece como falha", "pending só lê; events.jsonl fica igual" |
| 2 | ordem: parados, casos, avaliações; do mais recente para o mais antigo, e o identificador no empate | passou | 1 em `pending.test.ts`: "parados antes, depois casos, depois avaliações" (só na parte pura) |
| 3 | entregas de exemplo sem avaliação são contadas, sem item | passou | 2 em `pending.test.ts`: "entrega de exemplo sem avaliação só conta; pergunta de exemplo entra", "uma entrega de exemplo sem avaliação diz 1, e duas dizem 2" |
| 4 | execução ilegível: as outras saem, saída 0, aviso no fim | passou | 1 em `pending.test.ts`: "uma execução ilegível sai no fim, com saída 0, e não conta na primeira linha" |
| 5 | a tela: cabeçalho, uma linha por texto, corte em 300, sem ESC, `approved_short` só quando vale | passou | 7 em `pending.test.ts`, entre elas "a tela é a do ticket, com as três execuções do exemplo", "um texto de 300 caracteres sai inteiro e um de 301 sai cortado", "approved_short só aparece quando o ticket tem ## Scope", "um limite de tempo diz quantos minutos", "um runtime.json ilegível não mostra a linha de retomada", "releases é o limite inteiro", "argumento que não é --json sai com saída 2" |
| 6 | `--json` com a forma fixada, sem corte | passou em parte | 3 em `pending.test.ts`: "--json vazio é a forma fixada", "--json tem as chaves fixadas, e a espera da pergunta cabe em 305 a 330 s", "waiting_seconds, since e seen vêm do último evento e do relógio dado" |

## O que não deu para testar

- Os casos `.ovenbird/*.mjs` da prova (`quem-entra`, `ordem`, `exemplos`, `ilegivel`, `tela`, `uma-linha`, `sem-curto`, `json`, `vazio`) não foram rodados aqui: são a prova de quem confere, fora da caixa.
- O critério 6 não tem um teste de comando com o JSON inteiro do caso `json` (`seen` e `item` de cada caso); `seen` tem teste na parte pura; o número do registro (`item`) e o JSON inteiro do caso ficam para a prova de fora.
- A ordem do critério 2 foi testada só na parte pura, não pelo comando.
- Como a tela aparece no terminal de uma pessoa (cores, quebras, largura) não foi visto por uma pessoa. O teste confere o texto e a ausência de sequências ESC.
- O aviso de ilegível e os limites com o `runtime.json` real de um projeto ainda não foram vistos num uso de verdade.
