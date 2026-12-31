# Os 33 critérios da fatia Entrega

Resultado de 2026-12-26, com Node 24.24.0, bubblewrap 0.9.0, util-linux 2.39.3 e git 2.43.0, no Linux em uma máquina na nuvem. A suíte tem 894 testes: os 757 que já estavam na `main`, um deles ajustado porque `accepts` ganhou um segundo valor, e 137 desta fatia. No nome dos testes, `D8` é o critério 8 desta spec: `node --test --test-name-pattern='D8\b' 'tests/*.test.ts'`.

Nenhum modelo foi chamado, nada foi gasto e nada foi enviado ao GitHub: o Claude e o `gh` são de mentira, e os repositórios do GitHub são pastas.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 1 | `check` recusa um passo de entrega mal ligado, com o nome dele | passou | 9 em `d1-branch.test.ts`, como "um fluxo com deliver é aceito, e um sem ele vale como antes" |
| 2 | a mudança provada vira uma branch com um commit só, sem chamar modelo | passou | 3 em `d1-branch.test.ts`, como "o nome da branch vem da execução e do título" |
| 3 | a cópia que mudou depois da prova não é entregue | passou | 1 em `d1-branch.test.ts`, como "a cópia que mudou depois da prova não vira branch, e resume volta à prova" |
| 4 | nada mais muda no repositório, e nada fala com a rede | passou | 4 em `d1-branch.test.ts`, `d9-review.test.ts`, como "a mudança provada vira uma branch com um commit só, e nada mais muda no repositório" |
| 5 | um nome ocupado ganha outro, e a branch que existe não muda | passou | 1 em `d1-branch.test.ts`, como "um nome ocupado ganha o primeiro número livre, e a branch que existia não muda" |
| 6 | nenhum programa da pessoa roda, e o commit fica no nome dela | passou | 2 em `d1-branch.test.ts`, `d4-notices.test.ts`, como "nenhum programa da pessoa roda, e o commit sai com a identidade dela naquele repositório" |
| 7 | o que falta para entregar aparece no `run` | passou | 3 em `d1-branch.test.ts`, `d5-crash.test.ts`, como "sem saber em nome de quem gravar, run recusa antes de criar a execução" |
| 8 | ticket sem a promessa completa é recusado, com a linha | passou | 19 em `d2-ticket.test.ts`, `d9-review.test.ts`, como "a seção inteira é lida, com as linhas que continuam um campo" |
| 9 | a promessa aparece na aprovação | passou | 1 em `d2-ticket.test.ts`, como "na aprovação, o status mostra a promessa antes dos critérios" |
| 10 | o texto da entrega, com as partes na ordem | passou | 3 em `d3-text.test.ts`, como "o texto inteiro, quando nada ficou de fora" |
| 11 | o que ficou sem prova é dito, e `Nada` só quando não há nada | passou | 17 em `d3-text.test.ts`, como "com um caso só, a frase concorda" |
| 12 | a mensagem do commit basta sozinha | passou | 4 em `d3-text.test.ts`, como "a mensagem do commit só tem o que está no ticket, e contas" |
| 13 | o que veio de fora é código, e nenhuma pasta da máquina aparece | passou | 5 em `d3-text.test.ts`, `d9-review.test.ts`, como "o que veio de fora vira código numa linha, e não sai dele" |
| 14 | o `status` e o aviso mostram a entrega | passou | 3 em `d3-text.test.ts`, `d4-notices.test.ts`, como "uma entrega de ponta a ponta, com o texto, o commit, o status e o aviso" |
| 15 | a base que andou gera aviso, com o conflito | passou | 12 em `d4-notices.test.ts`, `d9-review.test.ts`, como "a branch parada não dá aviso, e a que andou diz quanto e se há conflito" |
| 16 | arquivo delicado é marcado, com o motivo | passou | 7 em `d4-notices.test.ts`, como "dados: marca pelo caminho, e não marca o que só parece" |
| 17 | a documentação diz o que a marca não vê | passou | lido por um revisor, em [Receber a mudança numa branch](entrega.md#receber-a-mudança-numa-branch) |
| 18 | uma queda no meio termina em uma branch só | passou | 5 em `d5-crash.test.ts`, como "se a pessoa já fez um commit em cima da branch, a entrega é outra, e a primeira continua à vista" |
| 19 | o repositório não aceita a branch: a mudança não se perde | passou | 4 em `d4-notices.test.ts`, `d5-crash.test.ts`, como "o filtro vale pelos atributos da base, da mudança ou do repositório, e só para o que a mudança escreve" |
| 20 | uma branch que existe nunca some do `status` | passou | 7 em `d5-crash.test.ts`, como "morta com a branch criada e depois cancelada, o status mostra a branch e como apagar" |
| 21 | arquivo, commit e prova têm a mesma árvore | passou | 2 em `d1-branch.test.ts`, `d5-crash.test.ts`, como "changes.patch, o commit e a prova têm a mesma árvore" |
| 22 | o exemplo vai de `run` a `delivered` | passou | 3 em `d6-example.test.ts`, como "o exemplo vai de run a delivered, e a branch faz passar o caso que falhava na main" |
| 23 | a documentação ensina a usar num projeto seu | passou | lido por um revisor, em [Usar num projeto seu](projeto.md#usar-num-projeto-seu) |
| 24 | `publish` sem destino só mostra | passou | 2 em `d7-publish.test.ts`, como "o dono e o repositório saem do endereço, e só do GitHub" |
| 25 | com destino, só a branch vai, só para ele, e o PR abre | passou | 2 em `d7-publish.test.ts`, como "sem destino só mostra; com ele, só a branch vai, só para lá, e o PR abre com o texto" |
| 26 | o que impede o PR é dito, e nada é enviado | passou | 4 em `d7-publish.test.ts`, como "cada coisa que impede o PR é dita, sai com 1 e não envia nada" |
| 27 | uma branch de lá com outro commit não é sobrescrita | passou | 1 em `d7-publish.test.ts`, como "uma branch que já está lá com outro commit nunca é sobrescrita, e a recusa do gancho da pessoa aparece" |
| 28 | repetir não abre outro PR | passou | 1 em `d7-publish.test.ts`, como "se o PR não abriu depois do envio, o mesmo comando repetido abre um só; dois ao mesmo tempo também" |
| 29 | `check` recusa a troca de base mal ligada | passou | 11 em `d8-moved.test.ts`, como "o fluxo que refaz a prova é aceito, e a volta por base_changed não é repetição sem limite" |
| 30 | a prova é refeita na base nova, sem outro agente | passou | 11 em `d8-moved.test.ts`, `d9-review.test.ts`, como "se o defeito já não existe na base nova, a pessoa é chamada" |
| 31 | o commit fica em cima da base nova | passou | 1 em `d8-moved.test.ts`, como "a mudança vai para a base nova, tudo é provado de novo nela, e nenhum outro agente é chamado" |
| 32 | uma queda ou um cancelamento na troca de base não perde nada | passou | 5 em `d8-moved.test.ts`, `d9-review.test.ts`, como "morto na troca de base, antes de a cópia ser escrita, resume termina a troca e prova na base nova" |
| 33 | conflito ou terceira vez chama a pessoa | passou | 7 em `d8-moved.test.ts`, `d9-review.test.ts`, como "a base que anda pela terceira vez chama a pessoa, sem provar de novo" |

## O que nunca pode acontecer

Cada linha de `Must never` da spec, onde está a proteção e o teste que cai quando ela é tirada. `npm run sabotage` tira cada uma e confere.

| Nunca pode | Protege | Sabotagem e teste que cai |
| --- | --- | --- |
| Entregar um commit diferente do que foi provado | `src/delivering.ts` | `entrega-1`: "D3: a cópia que mudou depois da prova não vira branch, e resume volta à prova" |
| Mudar uma branch que já existe, a pasta aberta ou o que está preparado para commit no repositório da pessoa | `src/branch.ts`, `src/delivering.ts` | `entrega-2`: "D5: um nome ocupado ganha o primeiro número livre, e a branch que existia não muda" |
| Juntar na `main`, enviar ou publicar sem a pessoa pedir | `src/publishing.ts` | `entrega-3a`: "D24, D25: sem destino só mostra; com ele, só a branch vai, só para lá, e o PR abre com o texto"; `entrega-3b`: "D24, D25: sem destino só mostra; com ele, só a branch vai, só para lá, e o PR abre com o texto" |
| Uma entrega sair sem dizer o que ficou sem prova, ou com um defeito confirmado sem dizer | `src/delivery.ts` | `entrega-4a`: "D11: nenhuma revisão não é Nada"; `entrega-4b`: "D11: um defeito que a pessoa mandou entregar e um caso aceito sem prova aparecem no texto e no status" |
| O começo do texto afirmar como feito algo que ninguém aprovou nem provou | `src/delivery.ts` | `entrega-5`: "D10: o texto inteiro, quando nada ficou de fora" |
| Rodar fora da caixa um programa que o agente escolheu | `src/worktree.ts` | `entrega-6a`: "D6: nenhum programa da pessoa roda, e o commit sai com a identidade dela naquele repositório"; `entrega-6b`: "D6, D15: procurar conflito não roda programa nenhum, e segue os atributos da base, e não os da mudança" |
| Gravar no commit, sem dizer, o conteúdo cru de um arquivo que o projeto cifra ou guarda fora do git | `src/delivering.ts` | `entrega-7`: "D19: um arquivo com filtro não vira commit, e a mudança provada não se perde" |
| Sobrescrever uma branch no GitHub, ou abrir dois PRs da mesma entrega | `src/publishing.ts` | `entrega-8a`: "D27: uma branch que já está lá com outro commit nunca é sobrescrita, e a recusa do gancho da pessoa aparece"; `entrega-8b`: "D24, D25: sem destino só mostra; com ele, só a branch vai, só para lá, e o PR abre com o texto" |
| Chamar, marcar ou fechar algo de outra pessoa por um texto que ninguém aprovou | `src/delivery.ts` | `entrega-9`: "D13: o que veio de fora vira código numa linha, e não sai dele" |
| Publicar um caminho da máquina da pessoa | `src/delivery.ts` | `entrega-10`: "D13: as pastas da máquina viram nomes antes de qualquer corte, menos no que a pessoa escreveu" |
| Uma branch criada ficar sem ninguém dizer | `src/delivering.ts` | `entrega-11`: "D18, D20: morto com a branch criada, e o passo aberto, resume termina com uma branch só" |
| Dizer que a mudança foi provada na base de hoje quando foi na de ontem | `src/delivery.ts`, `src/state.ts` | `entrega-12a`: "D14, D15, D16: com a main adiante, a entrega sai na base provada e avisa no texto e no status"; `entrega-12b`: "D30, D31: a mudança vai para a base nova, tudo é provado de novo nela, e nenhum outro agente é chamado" |
| Marcar uma mudança delicada como comum, ou a falta de marca passar por garantia | `src/delivery.ts` | `entrega-13`: "D16: login ou permissão: marca pelo caminho, e não marca o que só parece" |
| Refazer a prova para sempre numa base que não para | `src/delivering.ts` | `entrega-14`: "D33: a base que anda pela terceira vez chama a pessoa, sem provar de novo" |

As que desfazem uma correção da revisão: `entrega-r1`: "D30: um arquivo da mudança que a base nova passou a ignorar continua nela, até o fim"; `entrega-r2`: "D33: se a base levou para um lugar protegido um arquivo que a mudança edita, a pessoa é chamada, com o nome dele"; `entrega-r3`: "D4, D15: num clone parcial, conferir se a mudança entra não busca nada na rede"; `entrega-r4`: "D30: se os testes do projeto não rodam na base nova, retomar depois do conserto entrega nela, sem pagar de novo"; `entrega-r5`: "D32: com o disco cheio na troca de base, cancel não perde a mudança: grava para a base nova, ou diz que não encerrou"; `entrega-r6`: "D30: uma prova refeita no meio da troca de base não entrega a cópia antiga como se fosse da base nova".

## O que não deu para testar

- **O GitHub e o `gh` de verdade.** O `publish` nunca abriu um PR real. O que se sabe deles vem da documentação e da ajuda do programa.
- **O Claude de verdade, fora do caminho feliz.** O `examples/entrega/testar.sh` passou uma vez, até a branch ([veja abaixo](#teste-com-o-claude-de-verdade)). Base que anda, conflito, queda no meio da entrega e arquivo delicado só foram vistos com o Claude de mentira.
- **Um remoto no GitHub Enterprise.** O `publish` só conhece o github.com.
- **Falta de energia com o commit a caminho.** O condutor foi morto em cada ponto, mas a máquina não foi desligada.

## O que se sabe que falta

- Um caminho da máquina sem a primeira barra **e** cortado no meio pode aparecer no texto. Também não são reconhecidas formas raras, como a barra escapada duas vezes num HTML. Leia o texto antes de publicar.
- Num fluxo próprio com um script `isolated` entre a troca de base e uma pergunta, o que você mudar à mão na cópia some sem aviso se os testes do projeto falharem na base nova. O fluxo de `examples/entrega` não chega aí.

## Teste com o Claude de verdade

Em 2026-12-26, `examples/entrega/testar.sh` rodou uma vez e terminou em `TUDO CERTO`. O código, os papéis e o exemplo eram os do commit `70124c9`. A máquina era um Ubuntu 26.04 de mesa, com Node 24.18.0, git 2.53.0, bubblewrap 0.11.1 e Claude Code 2.1.358.

- Testador, planejador e revisor usaram o Opus 5.6, e o implementador, o Haiku 5.5. Cada passo rodou uma vez, sem nenhuma pergunta à pessoa além da aprovação, que o roteiro responde.
- `case-1`, o defeito: `15` no código antigo e `0` no novo. `case-2`: `15` nos dois. Nenhum teste do projeto piorou.
- A entrega criou a branch `ovenbird/4brh0e-frete-gratis-a-partir-de-r-100`, com um commit só. O roteiro conferiu à parte: `frete(100)` dá `15` na `main` e `0` na branch.
- A mudança trocou `>` por `>=` em `src/frete.js` e acrescentou um teste do limite em `src/frete.test.js`.
- O `entrega.md` disse `Nada` em `O que ficou sem prova`. O revisor não apontou defeito e deixou duas observações: o exemplo não tem `AGENTS.md`, e o ticket não tem `## Must never`.
- Gasto de US$ 0,31, estimado a preço de API, e 0,6 minuto de agentes. O roteiro inteiro levou 38 segundos.

Não foram vistos nesta execução: o `publish`, a base que anda, o conflito, a retomada depois de uma queda, a prova refeita, um defeito achado pelo revisor e o limite de gasto. A suíte do Ovenbird não foi repetida nessa máquina.
