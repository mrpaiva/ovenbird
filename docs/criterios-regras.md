# Os 27 critérios da fatia Regras

Resultado de 2026-12-27, com Node 24.24.0, bubblewrap 0.9.0, util-linux 2.39.3 e git 2.43.0, no Linux em uma máquina na nuvem. A suíte tem 1021 testes: os 899 que já estavam na `main` e 122 desta fatia. Alguns dos 899 foram ajustados, porque a spec mudou o que eles conferiam; a lista está [abaixo](#testes-que-mudaram). No nome dos testes, `R8` é o critério 8 desta spec: `node --test --test-name-pattern='R8\b' 'tests/*.test.ts'`.

Nenhum modelo foi chamado, nada foi gasto e nada foi enviado ao GitHub: o Claude e o `gh` são de mentira.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a lista de arquivos de regra, com links resolvidos e na ordem | passou | `r1-habits.test.ts`, como "a lista tem cada nome, sem diferenciar maiúsculas, na ordem da spec e da raiz para dentro" |
| 2 | `check` e a aprovação mostram as regras e como a entrega vai sair | passou | `r1-habits.test.ts`, como "check mostra as regras e como a entrega vai sair, antes de válido" |
| 3 | o formato dos commits, com o corte em 80% dos 50 últimos | passou | `r1-habits.test.ts`, como "só os 50 mais novos contam, e o exemplo é o mais novo que segue o formato" |
| 4 | os avisos de título, língua e modelo, que nunca recusam | passou | `r1-habits.test.ts`, como "run avisa do mesmo jeito e começa" |
| 5 | os quatro papéis recebem a mesma lista, como dado | passou | `r5-rules.test.ts`, como "a lista é a do commit de partida, e não a que um agente deixou" |
| 6 | uma regra não muda o que é protegido, a prova nem a aprovação | passou | `r5-rules.test.ts`, "uma regra que manda mexer no que é protegido não muda nada: a mudança é desfeita, e o veredito é blocked" |
| 7 | o planejador vê a forma da entrega, e sabe o que nunca vira pergunta | passou | `r5-rules.test.ts`, como "o planejador vê como a entrega vai sair, e mais ninguém" |
| 8 | o plano diz que regras valem, e o trecho é conferido no commit de partida | passou | `r5-rules.test.ts`, como "um trecho que só existe no que a mudança escreveu não vale, e um plano sem regra não mostra nada" |
| 9 | uma regra que contradiz o ticket para e pergunta | passou | `r5-rules.test.ts`, um para cada papel que pode parar |
| 10 | o revisor recebe as regras e o que a mudança fez nelas | passou | `r6-review.test.ts`, como "a mudança altera um arquivo de regra: quem revisa e quem é chamado de novo veem o texto de antes" |
| 11 | uma regra não seguida volta uma vez, com sobra para o caminho, e a mudança provada fica guardada | passou | `r6-review.test.ts`, 15 testes, 8 deles de quando ela não volta |
| 12 | o que ficou de fora aparece, com quem disse e o motivo | passou | `r6-review.test.ts`, como "o que conta, o que volta e o que cada linha diz" |
| 13 | a branch começa como as do repositório e termina com a execução | passou | `r2-branch.test.ts`, como "as junções, os remotos e as branches daqui contam, e a entrega sai com o nome mostrado na aprovação" |
| 14 | o campo `branch` do ticket, conferido antes de gastar | passou | `r2-branch.test.ts`, como "- branch: é opcional, e só aceita um nome que o git aceita e que não precisa de aspas" |
| 15 | o `pr.md` separado do relatório, e o `publish` que o usa | passou | `d7-publish.test.ts`, `r3-pull.test.ts`, como "o que a pessoa mudou no pr.md vai como ela deixou" |
| 16 | commit e PR numa língua só, com os mesmos itens sem prova do relatório | passou | `r2-branch.test.ts`, `r3-pull.test.ts`, como "o PR do repositório de referência, inteiro" |
| 17 | o modelo de PR fica letra por letra, e só entram linhas | passou | `r3-pull.test.ts`, como "num modelo que não dá para seguir até o fim, o nosso texto vai inteiro antes dele" |
| 18 | um modelo que não serve avisa, e o texto sai sem ele | passou | `r3-pull.test.ts`, como "por que um modelo não serve" |
| 19 | as caixas ficam vazias, e o `status` diz o que falta | passou | `r3-pull.test.ts`, como "a linha tem só o que houver" |
| 20 | a regra não seguida vai para o PR, se o trecho existe | passou | `r6-review.test.ts`, "na segunda revisão nada volta, nem a mesma regra nem outra, e as duas vão para a entrega e o PR" |
| 21 | a última linha diz que a mudança foi gerada com o Ovenbird, com link, e que agentes de IA a escreveram | passou | `r3-pull.test.ts`, "o PR do repositório de referência, inteiro" |
| 22 | todo agente sabe em que língua escrever o que vai para o PR | passou | `r5-rules.test.ts`, "num fluxo com deliver, todo agente sabe em que língua escrever o que vai para o PR" |
| 23 | `session` e `token` só marcam com um sinal de acesso | passou | `r4-access.test.ts`, como "vale o que o arquivo tem, antes ou depois da mudança; o que não dá para ler é marcado" |
| 24 | `auth`, `login`, `password` e `permission` marcam sozinhos | passou | `r4-access.test.ts`, `d4-notices.test.ts` |
| 25 | mudar uma regra pede atenção | passou | `r4-access.test.ts`, "mudar um arquivo de regra é marcado, também o que um link faz ser; o README não" |
| 26 | o exemplo inteiro, num repositório com costumes, e as sabotagens | passou | `d6-example.test.ts`, "o exemplo vai de run a delivered, e a branch faz passar o caso que falhava na main"; `npm run sabotage` |
| 27 | `docs/regras.md` e `docs/ticket.md` dizem o que a pessoa precisa saber | lido à mão | [Seguir as regras do repositório](regras.md) e [`## Delivery`](ticket.md#as-partes) |

## O que nunca pode acontecer

Cada linha de `Must never` da spec, na ordem dela, e a sabotagem que tira a proteção. `npm run sabotage` faz cada uma e exige que o teste caia.

| Nunca | Sabotagens |
| --- | --- |
| Um texto do repositório mudar os limites, a caixa, os arquivos protegidos, a prova ou a aprovação | `regras-1a`, `regras-1b` |
| A própria mudança afrouxar a regra que deveria seguir | `regras-2a`, `regras-2b` |
| Uma regra ficar de fora sem ninguém dizer | `regras-3a`, `regras-3b`, `regras-3c` |
| O trabalho girar em torno de uma regra | `regras-4a`, `regras-4b`, `regras-4c` |
| Um ajuste por causa de regra levar embora uma mudança que já tinha passado na prova | `regras-5` |
| O modelo do repositório esconder o que ficou sem prova | `regras-6a`, `regras-6b`, `regras-6c` |
| O Ovenbird afirmar pela pessoa o que só ela pode afirmar | `regras-7` |
| Uma branch nova disparar uma publicação ou ocupar o nome de outra | `regras-8` |
| O relatório da pessoa ir parar no PR por engano | `regras-9` |
| Um arquivo que fala de login deixar de ser marcado por causa da correção do alarme falso | `regras-10` |
| O Ovenbird ficar preso a um programa de agente | `regras-11` |

## Testes que mudaram

A spec aprovada mudou o que estes conferiam. Nenhum foi apagado.

- `a1`, `a3`: o plano ganhou `rules`.
- `a2`, `d2`: o `check` mostra a linha das regras antes de `válido`.
- `a11`: a lista de motivos para parar ganhou `rule_conflict`.
- `d3`: a entrega guarda também o resumo e o lugar do `pr.md`.
- `d4`: `session` e `token` no nome já não marcam sozinhos.
- `d6`: o exemplo ganhou regras, modelo de PR e branches `feature/`, e a branch da entrega passou a se chamar `fix/...`.
- `d7`: o corpo do PR é o `pr.md`.

## O que não deu para testar

- **O Claude de verdade.** Se um modelo acha as regras certas, copia o trecho sem mudar nada e aponta só o que importa, nenhum teste daqui mostra. O `examples/entrega/testar.sh` tem agora um repositório com regras, e ainda não rodou assim.
- **O GitHub de verdade.** O que ele faz com o `pr.md` foi conferido só pela documentação.

## O que se sabe que falta

- Uma regra escrita num lugar que o Ovenbird não procura, e que nenhum arquivo da lista cita, não chega aos agentes.
- Só há texto fixo em português e em inglês.
- Um modelo de PR que já esconde o próprio fim na página, com um HTML mal fechado, ainda pode esconder o nosso texto. Num sorteio com marcas estragadas de propósito, foram 13 de 181 mil modelos aceitos.
