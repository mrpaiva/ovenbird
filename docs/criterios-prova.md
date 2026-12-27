# Os 38 critérios da fatia Prova

Resultado de 2026-12-26, com Node 24.24.0, bubblewrap 0.9.0, util-linux 2.39.3 e git 2.43.0, no Linux em uma máquina na nuvem. A suíte tem 756 testes: os 558 que já estavam na `main`, dois deles ajustados porque os papéis `tester` e `reviewer` deixaram de ser recusados, e 198 desta fatia. No nome dos testes, `P8` é o critério 8 desta spec: `node --test --test-name-pattern='P8\b' 'tests/*.test.ts'`.

Nenhum modelo foi chamado e nada foi gasto: quem faz o papel de cada agente é o Claude de mentira da fatia Agente.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 1 | o testador vem antes de quem planeja e implementa | passou | 1 em `p1-proof.test.ts`, como "o testador vem antes de quem planeja e de quem implementa, com o modelo do papel dele" |
| 2 | a prova fica guardada, e uma prova quebrada volta com o motivo | passou | 19 em `p1-proof.test.ts`, `p10-review.test.ts`, `proof.test.ts`, como "a prova fica guardada na execução, e o que o testador mexeu fora dela some" |
| 3 | no código antigo, todos os casos rodam; o código que já existe é julgado | passou | 3 em `p1-proof.test.ts`, `proof.test.ts`, como "no código antigo todos os casos rodam, e o que não precisa falhar não impede de seguir" |
| 4 | no código novo, quem compara é o condutor, fora da caixa | passou | 9 em `p1-proof.test.ts`, `proof.test.ts`, como "no código novo, quebra de linha no fim: passed 0" |
| 5 | cada caso tem uma pasta limpa só dele | passou | 4 em `p1-proof.test.ts`, como "cada caso roda numa pasta só dele, escrita do git, com a prova só para leitura e /out vazia" |
| 6 | `check` recusa um fluxo que entrega sem prova | passou | 15 em `p10-review.test.ts`, `p2-check.test.ts`, como "um revisor antes da prova, ou que entrega sozinho com um defeito, é recusado" |
| 7 | projeto e fluxo com defeito são recusados antes de criar a execução | passou | 13 em `p2-check.test.ts`, como "lado sem um destino é recusado antes de criar a execução" |
| 8 | caso que nunca mostraria o defeito é recusado | passou | 3 em `p2-check.test.ts`, como "um nome que ainda não existe é recusado no run e no check" |
| 9 | aviso de caso de tela na aprovação | passou | 1 em `p2-check.test.ts`, como "na aprovação, o status avisa que um caso de tela não tem quem o execute" |
| 10 | planejador e implementador rodam a prova e não a mudam | passou | 2 em `p3-apart.test.ts`, `p6-accept.test.ts`, como "quem planeja e quem implementa leem e rodam a prova, e não conseguem mudá-la" |
| 11 | o testador nunca recebe nada do código novo | passou | 2 em `p3-apart.test.ts`, como "o testador que refaz a prova só vê o commit de partida, a prova dele e o que ela viu no código antigo" |
| 12 | prova alterada para a execução | passou | 3 em `p3-apart.test.ts`, `p6-accept.test.ts`, como "um arquivo da prova que mudou para a execução antes de rodar qualquer caso, e resume continua depois de restaurado" |
| 13 | caixa sem rede e sem login; o que o programa imprime não conta | passou | 2 em `p3-apart.test.ts`, como "o resultado sai do que o programa gravou, e nunca do que ele imprimiu; a caixa não tem rede nem login" |
| 14 | link, fila ou arquivo grande em `/out` não é lido | passou | 7 em `p10-review.test.ts`, `p3-apart.test.ts`, `p5-checks.test.ts`, como "tirar a permissão de /out não vira problema da máquina" |
| 15 | prova quebrada não passa por defeito | passou | 9 em `p10-review.test.ts`, `p4-routes.test.ts`, `proof.test.ts`, como "cada termo da resposta precisa estar entre crases, e não só um deles" |
| 16 | defeito que não aparece chama a pessoa antes de gastar | passou | 4 em `p4-routes.test.ts`, `proof.test.ts`, como "um defeito que não aparece chama a pessoa antes de pagar quem planeja; a prova refeita tem outro número" |
| 17 | falha vence o que não rodou, que nunca vira aprovação | passou | 2 em `p4-routes.test.ts`, `proof.test.ts`, como "no código novo, uma falha vence um caso que não rodou, que é sempre inconclusive e nunca roda" |
| 18 | no código novo, não responder é falha | passou | 6 em `p10-review.test.ts`, `p4-routes.test.ts`, como "um arquivo no lugar da pasta de um readonly é falha do código, e não da máquina" |
| 19 | máquina que não roda é repetida uma vez, e não é culpa do código | passou | 3 em `p10-review.test.ts`, `p4-routes.test.ts`, como "o disco cheio não derruba quem guarda a saída de um programa" |
| 20 | a mesma falha seguida chama a pessoa | passou | 4 em `p4-routes.test.ts`, `proof.test.ts`, como "programa que não responde no código novo é falha, vai ao planejador com o fim da saída, e na segunda vez igual a pessoa é chamada" |
| 21 | aviso de teste que falha às vezes | passou | 1 em `p4-routes.test.ts`, como "o mesmo código que falha e depois passa entrega, com o aviso até o fim" |
| 22 | os testes do projeto são comparados com os de antes | passou | 41 em `junit.test.ts`, `p10-review.test.ts`, `p5-checks.test.ts`, `proof.test.ts`, como "o relatório diz quem passou, falhou ou foi pulado, com o arquivo e os grupos no nome" |
| 23 | os testes do projeto rodam antes do primeiro modelo | passou | 6 em `p5-checks.test.ts`, como "os checks rodam antes do primeiro modelo, uma vez por versão do ticket, e a prova refeita não os repete" |
| 24 | `accept` grava o que ficou sem prova | passou | 2 em `p6-accept.test.ts`, como "accept grava os casos e os testes sem prova, segue para a revisão e fica no status até o fim" |
| 25 | código mudado derruba o aceite | passou | 1 em `p6-accept.test.ts`, como "o código muda depois do aceite, e a mesma pergunta volta" |
| 26 | os dois textos do `status`, e o `--json` | passou | 5 em `p10-review.test.ts`, `p6-accept.test.ts`, como "o caso que passou do prazo mostra a última linha do que imprimiu" |
| 27 | `stats` conta o que foi aceito sem prova | passou | 1 em `p6-accept.test.ts`, como "sem nada aceito, a linha não aparece" |
| 28 | só se entrega o que foi provado | passou | 6 em `p10-review.test.ts`, `p6-accept.test.ts`, como "o que a pessoa mudou à mão num arquivo protegido é desfeito, e ela fica sabendo" |
| 29 | queda no testador ou no revisor não paga de novo | passou | 5 em `p6-accept.test.ts`, `p8-review.test.ts`, como "morto com a resposta do tester já no disco, resume a usa sem chamar o modelo" |
| 30 | prova interrompida roda de novo; `cancel` encerra em 5 s | passou | 3 em `p6-accept.test.ts`, `p8-review.test.ts`, como "a prova interrompida roda inteira de novo, numa evidência nova" |
| 31 | ticket novo começa do zero | passou | 2 em `p10-review.test.ts`, `p6-accept.test.ts`, como "na aprovação de uma versão nova, a prova da anterior não aparece ao lado do ticket novo" |
| 32 | o revisor começa sem saber o que o implementador disse | passou | 2 em `p8-review.test.ts`, como "o revisor começa uma conversa nova, com ticket, mudança e resultados, e sem o plano nem o relato" |
| 33 | só bloqueia o achado que o Ovenbird repete | passou | 5 em `p10-review.test.ts`, `p8-review.test.ts`, como "um achado chamado por um shell também conta" |
| 34 | achado confirmado é rodado antes de chamar o modelo | passou | 5 em `p10-review.test.ts`, `p8-review.test.ts`, como "um script da pessoa que devolve um campo review não é uma revisão" |
| 35 | texto da revisão no `status` | passou | 5 em `p10-review.test.ts`, `p8-review.test.ts`, como "a revisão de um código que mudou depois diz isso" |
| 36 | instruções do testador e do revisor | passou | 1 em `p8-review.test.ts`, como "as instruções dos dois papéis são copiadas para a execução, e dizem o que a spec pede sem pedir economia" |
| 37 | o exemplo vai de `run` a `delivered` | passou | 2 em `p9-example.test.ts`, como "o exemplo vai de run a delivered por uma prova quebrada, um conserto errado e um certo" |
| 38 | uma sabotagem por linha de `Must never` | passou | `npm run sabotage`, na tabela abaixo |

## O que nunca pode acontecer

Cada linha de `Must never` da spec, onde está a proteção e o teste que cai quando ela é tirada. `npm run sabotage` tira cada uma e confere.

| Nunca pode | Protege | Sabotagem e teste que cai |
| --- | --- | --- |
| Entregar com um caso que falhou, ou com um que não rodou sem a pessoa aceitar | `src/cli.ts`, `src/flow.ts`, `src/proof.ts` | `prova-1a`: "P4, P17: falha vence tudo, depois a máquina, depois o que não rodou; só tudo certo é passed"; `prova-1b`: "P6: outro implementador depois da prova é recusado, com o passo"; `prova-1c`: "P28: mudou o código à mão enquanto esperava: accept é recusado, e recheck prova e entrega o que a pessoa fez"; `prova-1d`: "P6: falha que pode ser aceita é recusado, com o passo" |
| Quem implementa mudar a prova | `src/prover.ts`, `src/sandbox.ts` | `prova-2a`: "P10: quem planeja e quem implementa leem e rodam a prova, e não conseguem mudá-la"; `prova-2b`: "P12: um arquivo da prova que mudou para a execução antes de rodar qualquer caso, e resume continua depois de restaurado" |
| Quem escreve a prova se guiar pelo código novo | `src/agent.ts` | `prova-3`: "P11: o testador que refaz a prova só vê o commit de partida, a prova dele e o que ela viu no código antigo" |
| Um programa de prova quebrado passar por defeito reproduzido | `src/proof.ts` | `prova-4a`: "P15: um import quebrado e um nome que não existe voltam ao testador, com o motivo e o fim da saída; na segunda, a pessoa é chamada"; `prova-4b`: "P3, P15, P16: no código antigo, o defeito precisa aparecer em todos os que deviam mostrá-lo" |
| A prova esperar outra coisa que não o que a pessoa aprovou, sem ela ver | `src/proof-report.ts` | `prova-5`: "P2: o status avisa quando o valor entre crases do ticket não é o que a prova espera, e quando não há nenhum" |
| Um programa que rodou código do agente dizer que passou | `src/prover.ts` | `prova-6`: "P13: o resultado sai do que o programa gravou, e nunca do que ele imprimiu; a caixa não tem rede nem login" |
| Entregar um código diferente do que foi provado | `src/worktree.ts` | `prova-7`: "P28: uma mudança depois da prova para no fim, e resume prova de novo" |
| Um teste do projeto sumir, ou ser pulado, sem a pessoa saber | `src/junit.ts`, `src/proof.ts` | `prova-8a`: "P22: um teste que sumiu: inconclusive"; `prova-8b`: "P22: um teste que passava e agora falha: failed" |
| A opinião do revisor segurar uma entrega | `src/findings.ts` | `prova-9a`: "P33: cada achado roda nos dois códigos, e só o confirmado bloqueia"; `prova-9b`: "P34, P35: o mesmo achado pela segunda vez chama a pessoa sem pagar o modelo, qualquer que seja a resposta, e ela pode entregar assim" |
| A prova, a evidência ou um achado entrar na mudança ou no repositório da pessoa | `src/worktree.ts` | `prova-10`: "P10: o que aparecer em .ovenbird na cópia nunca vira mudança" |
| Código do agente alcançar a máquina por causa da prova | `src/prover.ts` | `prova-11`: "P14: um link em /out/observed conta como não ter respondido, e o resultado diz" |
| Pagar de novo por uma prova ou revisão que já tinha terminado, ou pagar a prova sem antes tentar rodar os testes do projeto | `src/agent.ts`, `src/prover.ts` | `prova-12a`: "P23: um item que não grava o relatório que promete para antes de qualquer modelo, e resume roda de novo"; `prova-12b`: "P29: morto com a resposta do reviewer já no disco, resume a usa sem chamar o modelo" |

## O que não deu para testar

- **Os modelos de verdade, fora do caminho feliz.** O `examples/prova/testar.sh` passou uma vez (veja abaixo). Prova refeita, conserto errado, achado do revisor e limite de gasto só foram vistos com o Claude de mentira. Um exemplo de uma linha também não diz se as provas e as revisões servem num projeto real, nem quanto custam nele.
- **As ferramentas do Claude Code de verdade com a prova só para leitura.** Foi conferido uma vez, à mão, antes da construção, com uma API de mentira. Os testes da suíte usam o Claude de mentira.
- **Disco cheio no meio de uma prova, na suíte.** Foi provocado à mão, num disco de 8 MiB, dos três jeitos de enchê-lo: os três viram problema da máquina, e não do código. Nenhum teste automático repete isso.
- **Relatório JUnit de outras ferramentas.** Foram lidos os do Node e do Vitest. Outra ferramenta que repita nomes de um jeito diferente pode juntar dois testes num só.

## Teste com o Claude de verdade

Em 2026-12-26, `examples/prova/testar.sh` rodou no commit `f2c60ea` e terminou em `TUDO CERTO`. A máquina era um Ubuntu 26.04 de mesa, com a restrição do AppArmor a isolamento sem privilégio ligada, o perfil `bwrap-userns-restrict` e o Claude Code 2.1.358. As caixas abriram, e a suíte passou inteira na mesma máquina, 756 de 756.

- Testador, planejador e revisor usaram o Opus 5.6, e o implementador, o Haiku 5.5. Cada um rodou uma vez, sem nenhuma pergunta à pessoa além da aprovação, que o roteiro responde.
- `case-1`, o defeito: `15` no código antigo e `0` no novo. `case-2`: `15` nos dois. Nenhum teste do projeto piorou.
- O revisor não apontou defeito e deixou uma observação, sobre somas em ponto flutuante.
- Gasto de US$ 0,31, estimado a preço de API, e 0,6 minuto de agentes.
- O dono do projeto avaliou a entrega como `aceitaria`.
