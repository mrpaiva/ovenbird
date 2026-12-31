# Testar o Ovenbird

Os comandos de quem muda o código. As regras estão no [AGENTS.md](../AGENTS.md).

O `npm test` roda a suíte inteira. Três comandos ajudam quem muda o código:

- `npm run test:rapido` roda só os testes de até 0,3 s e os que ainda não têm tempo guardado, para usar a cada mudança. No fim, diz quantos ficaram de fora. Ele não substitui os testes ligados à mudança, que rodam antes do PR ([AGENTS.md](../AGENTS.md)).
- `npm run test:tempos` atualiza os tempos guardados em `tests/tempos/tempos.json`, que dizem quais testes são curtos. Ele os lê das últimas rodadas do CI na `main`, com o `gh`.
- `npm run limitado -- <comando>` roda o comando com limite de memória: cada processo dele usa até um quarto da memória do computador. Use-o para rodar um arquivo de teste, porque um teste com defeito pode ocupar a memória toda. O `npm test` e os outros comandos daqui que rodam testes já têm esse limite.

Para saber se os testes ainda protegem o que as revisões da Fluxo e da Ticket acharam e o que a Prova, a Entrega, a Regras e o Caminho curto prometem que nunca acontece, `npm run sabotage` desfaz as correções numa cópia do projeto, uma por vez, e exige que o teste de cada uma falhe. Cada uma roda com até 2 GB de memória e 60 s, e passar de um deles não conta como pega ([CLAUDE.md](../CLAUDE.md)). Demora alguns minutos. `npm run sabotage -- ticket-7` faz só uma, e a lista está em `tests/sabotage/list.ts`. O CI faz todas em cada PR.

Seis testes procuram falhas que só aparecem às vezes. `npm run repeat -- 30` roda cada um 30 vezes, e o workflow `Noite` faz isso toda madrugada. Antes de lançar uma versão, rode-o à mão, em Actions, e espere passar.

No CI, cada parte da suíte termina com um resumo que lista os testes acima de 5 s. Ele não reprova nada. Se um teste precisa demorar, escreva o motivo em `tests/tempos/motivos.json`: arquivo, nome do teste e motivo. Os critérios estão em [criterios-teste-rapido.md](criterios-teste-rapido.md).

Para medir se o revisor pega defeitos, `npm run revisor` confere uma lista de defeitos plantados em entregas de verdade, sem gasto, e `npm run revisor -- rodar --teto 30` faz as revisões pagas. O resultado e os limites da medida estão em [criterios-revisor.md](criterios-revisor.md).
