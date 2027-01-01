# Os 24 critérios do Caminho curto

Resultado de 2026-12-28, com Node 24.24.0, no Linux em uma máquina na nuvem. A suíte tem 1.121 testes: os 1.026 que já estavam na `main` e 95 desta fatia. Depois do merge, a correção do texto da sugestão trouxe mais um, e a da issue 23, de fora desta fatia, cinco: 1.127. As correções seguintes trouxeram mais quatro, e a issue 33, sete: 1.138. A issue 55 acrescentou 10 testes em `c5-ticket.test.ts`, contados no arquivo: 4 de funções puras (`C24, função`) e 6 do comando (`C24:`). Em 2026-12-29, com ela, a suíte inteira tem 1.271 testes, sem falha. Depois, a issue 82 acrescentou três em `c5-ticket.test.ts`. No nome dos testes, `C8` é o critério 8 desta spec: `node --test --test-name-pattern='C8\b' 'tests/*.test.ts'`.

Na suíte, nenhum modelo é chamado, nada é gasto e nada é escrito no GitHub: o Claude e o `gh` dos testes são de mentira. O que rodou com o Claude de verdade está em [O primeiro ticket real](#o-primeiro-ticket-real) e em [A primeira execução pelo caminho curto](#a-primeira-execução-pelo-caminho-curto). **A meta de 20 minutos foi medida uma vez, com ressalva.**

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | o `status` mostra o tempo de cada etapa e o total | passou | `c1-times.test.ts`, como "uma linha por passo, na ordem em que começaram, com as visitas somadas, os testes do projeto e o total" |
| 2 | a espera pela pessoa e o tempo parado depois de uma queda não contam | passou | `c1-times.test.ts`, como "um condutor morto deixa o tempo parado, e resume e cancel guardam quando ele parou" |
| 3 | o mesmo em `--json`, em segundos | passou | `c1-times.test.ts`, "--json traz o mesmo em times, em segundos, e o status diz o mesmo em linhas" |
| 4 | o curto é sugerido até 3 arquivos, fora testes e documentação, 5 casos e nenhum risco | passou | `c2-suggest.test.ts`, `c3-short.test.ts`, como "um a mais leva ao completo, e a pessoa ainda pode escolher o curto; os testes não contam", e "C4: sem nenhum arquivo que conte no tamanho, o curto diz se são só testes, só documentação ou os dois" |
| 5 | um risco, ou a falta de `## Scope`, proíbe o curto e diz por quê | passou | `c2-suggest.test.ts`, como "dinheiro, permissão, login e dados no caminho de um arquivo travam o curto, mesmo com risk: none" |
| 6 | `approved_short` é recusado nesse caso, sem gravar nada | passou | `c3-short.test.ts`, "num ticket com risco o curto não é opção, e approved_short é recusado sem gravar nada" |
| 7 | um fluxo sem `approved_short` funciona como antes | passou | `c3-short.test.ts`, "um fluxo sem approved_short não fala de caminho, e ## Scope nele é texto livre", e os testes que já existiam |
| 8 | o curto troca só o modelo de cada papel; um modelo errado para antes do gasto | passou | `c3-short.test.ts`, como "um modelo que não existe, em qualquer dos dois caminhos, para antes do primeiro agente" |
| 9 | a revisão curta olha só o que mudou, procurando o mesmo de sempre | passou | `c3-short.test.ts`, que confere a instrução; se o modelo a segue, está em [O que não deu para testar](#o-que-não-deu-para-testar) |
| 10 | uma mudança maior que a prevista passa ao completo | passou | `c3-short.test.ts`, como "um arquivo de teste fora dos previstos e 200 linhas ficam no curto; 201 linhas, não" |
| 11 | um risco que só a mudança mostra refaz a prova | passou | `c3-short.test.ts`, como "a prova que não passou também é refeita, mesmo com as visitas do testador gastas" |
| 12 | um defeito confirmado passa ao completo | passou | `c3-short.test.ts`, "um defeito confirmado pela revisão curta passa ao completo, com a próxima revisão completa" |
| 13 | o `setup` grava a configuração que o repositório mostra | passou | `c4-setup.test.ts`, como "o Vitest e o node --test entram com relatório, e o resto só pelo código de saída" |
| 14 | ele diz o que deduziu, não roda nada e não troca uma configuração | passou | `c4-setup.test.ts`, como "setup não roda comando do repositório nem gancho dele" |
| 15 | `check`, `run` e `ticket` aceitam o nome do projeto | passou | `c4-setup.test.ts`, como "um nome que não existe sai com 1 e lista os que existem" |
| 16 | a issue e os comentários são lidos, sem escrever nada; um PR é recusado | passou | `c5-ticket.test.ts`, como "a issue e todos os comentários são lidos, só com GET, e um PR é recusado antes de gastar" |
| 17 | o teto aparece antes do gasto, e o comando para nele; desde a [issue #114](criterios-onda.md), ele é opcional | passou | `c5-ticket.test.ts`, como "cada chamada recebe só o que resta do teto", e os da issue 33 para as etapas e o tempo na saída de erro, e para uma interrupção na segunda leitura |
| 18 | o ticket passa pela conferência do `check` e nunca apaga um arquivo | passou | `c5-ticket.test.ts`, como "um arquivo que nasce no meio não é tocado, e o ticket vai para 25-2.md, com o preparo dele" |
| 19 | quem escreve só lê, e a aprovação mostra o que ele escreveu | passou | `c5-ticket.test.ts`, como "um campo do ticket gerado não consegue abrir outra seção, e uma em ## Problem é recusada" |
| 20 | a segunda leitura traz até 3 consertos errados, uma vez | passou | `c5-ticket.test.ts`, como "se a segunda leitura não termina, o ticket que valia é gravado com o aviso", "os consertos errados voltam a quem escreveu", "issue 33, critério 4" para as 80 letras, e "issue 82" para os espaços seguidos |
| 21 | uma dúvida para e guarda a conversa | passou | `c5-ticket.test.ts`, como "uma dúvida para sem ticket, com o comando da resposta, e a chamada seguinte leva todas as perguntas e respostas" |
| 22 | o preparo é a primeira linha do tempo | passou | `c5-ticket.test.ts`, "o status mostra o preparo como a primeira linha, com todas as chamadas somadas" |
| 23 | um item de `checks` que já falha inteiro para a execução uma vez, antes do primeiro modelo | passou | `c6-failing.test.ts`, como "itens que falham inteiros param a execução antes de qualquer modelo, uma linha para cada um, com o que fazer" |
| 24 | quem escreve pode recomendar que nada mude, e a pessoa decide: `concordo` não grava e `escreva` grava | passou | `c5-ticket.test.ts`, "C24, função" para as respostas, o porquê e a tela, e "C24:" para o comando: a tela inteira, `concordo` e a repetição, `escreva` com e sem motivo, as voltas sem arquivo, e a recomendação depois de `escreva` ou da segunda leitura |

## O que nunca pode acontecer

Cada linha de `Must never` da spec, na ordem dela, e a sabotagem que tira a proteção.

| Nunca | Sabotagens |
| --- | --- |
| Login, permissão, dinheiro, dados ou dependência nova pelo caminho curto | `curto-1a`, `curto-1b`, `curto-1c`, `curto-1d` |
| O curto pular a aprovação, o caso que falha no código antigo, os testes do projeto ou as regras do repositório | `curto-2a`, `curto-2b` |
| Uma mudança maior do que a prevista sair com a revisão leve | `curto-3`, `curto-3b` |
| Um texto da issue mandar no Ovenbird | `curto-4a`, `curto-4b`, `curto-4c`, `curto-4d` |
| Gastar sem a pessoa pedir, ou além do que ela viu | `curto-5a`, `curto-5b` |
| Apagar um ticket ou uma configuração que a pessoa editou | `curto-6a`, `curto-6b`, `curto-6c` |
| Começar a gastar numa versão do ticket em que um item de `checks` falha inteiro no código de partida, sem ter parado uma vez para a pessoa ver | `curto-8a`, `curto-8b` |
| O `setup` rodar algo porque o repositório mandou | `curto-7` |

## O primeiro ticket real

Em 2026-12-28, antes do critério 23 e da regra de documentação, no computador do dono do projeto, com o próprio Ovenbird e a issue 23:

| | Resultado |
| --- | --- |
| `setup` | 0,2 s, sem gastar |
| `ticket` | US$ 1,01 em 1 min 57 s, sem dúvida para a pessoa |
| Caminho sugerido | completo: 5 arquivos previstos, 3 deles de documentação, e 8 casos |
| Segunda leitura | achou um conserto errado que passaria, e o ticket ganhou um caso que o pega |

Quem leu o ticket depois achou outros dois consertos errados que ainda passariam, e que ele não diz como montar uma entrega pronta dentro da caixa. O ticket não foi aprovado, e nenhuma execução começou.

O `setup` gravou `npm test`, que abre outra caixa: 9 dos 10 testes de um arquivo falharam numa caixa parecida com a da prova, e nada avisava antes do gasto. Daí veio o critério 23. Os 3 arquivos de documentação levaram à regra nova dos critérios 4 e 10.

## A primeira execução pelo caminho curto

Em 2026-12-28, no mesmo computador e com o próprio Ovenbird, a execução `reebv1` corrigiu o texto que a sugestão mostra num ticket só de documentação ou de testes. Ela foi de `approved_short` a `delivered` sem perguntar nada e sem sair do curto. Os 5 casos passaram, e 4 deles falhavam no código antigo.

| Etapa | Tempo |
| --- | --- |
| preparo do ticket | 1 min 39 s |
| testes do projeto, antes de começar | 1 s |
| `write_proof` | 25 s |
| `prove_old` | 1 s |
| `plan` | 38 s |
| `implement` | 11 min 8 s |
| `prove` | 1 s |
| `review` | 13 s |
| `deliver` | 1 s |
| total | 14 min 7 s, fora a espera pela pessoa |

Gastou US$ 1,82, estimados a preço de API: 1,00 no preparo e 0,82 na execução.

- **A ressalva:** o `ticket` escreveu 11 casos e sugeriu o completo, e 9 deles abriam outra caixa. Eles foram reduzidos a 5 à mão, e esse tempo não está na conta. O pedido veio de um arquivo, e não de uma issue.
- **O que mais demorou:** 10 dos 11 minutos de `implement` foram um comando só, a suíte inteira, que não cabe na caixa e foi cortada pelo prazo. É a [issue 29](https://github.com/mrpaiva/ovenbird/issues/29).

## O que as palavras de risco marcam

O critério 5 pede o que a lista marca em código de verdade. Aqui está só o caminho dos arquivos, sem testes, em pacotes publicados no npm:

| Pacote | Marcados | O que mais marcou |
| --- | --- | --- |
| express 5.3.0, json-server 1.0.0-beta.15, prettier 3.10.3, vite 8.4.6 | 0 de 71 | |
| eslint 10.17.0 | 2 de 412 | `schema`, `guard` |
| next-auth 4.24.15 | 31 de 226 | `oauth`, `signin`, `jwt` |
| payload 3.97.0 | 187 de 686 | `auth`, `admin`, `database` |
| ghost 6.85.2 | 1.008 de 2.359 | `migrations`, `admin`, `stripe` |
| @medusajs/medusa 2.25.6 | 596 de 817 | `admin`, `auth`, `price` |
| @medusajs/dashboard 2.25.6 | 397 de 2.502 | `price`, `tax`, `roles` |

O maior alarme falso é `admin`: um projeto com uma pasta `admin/` vai quase sempre pelo caminho completo quando mexe nela. Ela ficou na lista porque ali costuma morar o que só alguns podem fazer. No próprio Ovenbird, 4 de 61 arquivos são marcados, 3 deles o `frete` dos exemplos; dos 16 commits que tocaram até 3 arquivos, 2 seriam barrados, por dependência.

## Testes que mudaram

Nenhum foi apagado nem afrouxado.

- `a7`: o `status --json` ganhou `times`, também numa execução sem agente.
- `P22` (dois), `P23` e `D13`: num projeto com um item de `checks` que já falha inteiro, a execução agora para uma vez, e o teste responde `resume`. O que eles conferem depois é o mesmo. A mudança é da spec da Prova, critério 23 e decisão Q3.
- `c1-times`, desta fatia: um teste de queda matava o script antes do condutor, e com a máquina cheia o condutor às vezes gravava uma falha do passo. Agora ele mata o condutor primeiro, como os outros testes de queda.
- `d6`: o fluxo do exemplo é o da Prova com as diferenças de antes, mais `approved_short`.
- `C20`, os consertos errados na tela: a issue 33 pôs uma linha em branco antes de cada um e depois do último. O resto do texto é o mesmo.
- `deadlines`: a lista de exceções ganhou `c1-times.test.ts`, que lê a hora dos eventos, e não mede um prazo.

## O que não deu para testar

- **O curto em mudanças variadas.** Ele só rodou com o Claude de verdade uma vez, numa mudança de uma função. Se a revisão curta se limita ao que mudou, e se o modelo mais rápido dá conta de uma prova ou de um plano mais difícil, isso não mostra.
- **A recomendação de não mudar nada (24).** Só o uso com issues de verdade mostra se o modelo recomenda bem, e se ele recomenda demais. A conta de quantas recomendações viraram `escreva` fica para o `stats`, na [issue 75](https://github.com/mrpaiva/ovenbird/issues/75).
- **O tempo e o gasto em geral.** Os 20 minutos e os modelos de `short` continuam palpites, com uma medida só. O teto de US$ 1,50 do `ticket` foi visto em dois pedidos.
- **O `setup` em outros projetos.** Ele só rodou no próprio Ovenbird. O comando do Vitest é o que a [documentação](prova.md) já recomendava, e não rodou aqui.
- **A linha do andamento num terminal de verdade (17, 20).** Os testes usam o `script`, que abre um terminal de verdade, mas não mostra a tela a ninguém. Em 2026-12-28 a linha foi vista no `screen`, com o Claude de mentira: ela se reescreve no lugar, e um Ctrl+C na segunda leitura a encerra antes do aviso. Falta ver com o Claude de verdade, num terminal muito estreito, no `tmux` e por `ssh`.

## O que se sabe que falta

- No `ticket`, Ctrl+C durante `lendo a issue` encerra o comando na hora e sem gastar, mas a linha da etapa fica sem quebra, e o terminal continua nela. A leitura prende o processo, e por isso o tempo dessa etapa também só aparece no fim.
- No `ticket`, Ctrl+S congela o terminal e também o processo, que fica preso ao escrever a linha do andamento. Até o Ctrl+Q, o teto de tempo não é aplicado. O teto em dólar continua com o Claude Code.
- Com `junit`, um item em que só parte dos testes falha por causa da caixa não para a execução. O que já falhava só aparece depois da prova do código novo.
- Uma instrução para agente guardada em `docs/` passa por documentação.
- Uma regra de dinheiro ou de acesso num arquivo sem nenhuma das palavras, e que ninguém declarou em `risk`, passa pelo curto.
- `node_modules` de pastas de dentro, num repositório com vários pacotes, não entram em `readonly`.
- Os tipos e o lint só entram se têm um script com um nome conhecido.
- O `setup` julga um lint pela forma do texto. Algumas formas raras de chamar um script que conserta arquivos ainda entram em `checks`, e algumas de só conferir ficam fora com aviso. Elas estão no fim da [revisão](../.specs/features/caminho-curto/review.md).
- **Depois de `escreva`, se o ticket não sai (24).** Um `concordo` dado depois é lido como texto comum e chama o modelo, e uma falha do `gh` logo após `escreva` perde a resposta. São raros, e estão na [issue 74](https://github.com/mrpaiva/ovenbird/issues/74).
