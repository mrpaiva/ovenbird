# Os 29 critérios da fatia Ticket

Resultado de 2026-12-24, com Node 24.24.0, bubblewrap 0.9.0, util-linux 2.39.3 e git 2.43.0, no Linux em uma máquina na nuvem. A suíte tem 235 testes: os 127 da Fluxo, sem nenhuma alteração, e 108 desta fatia. Passou inteira como administrador e como usuário comum. No nome dos testes, `T10` é o critério 10 desta spec: `node --test --test-name-pattern='T10\b' 'tests/*.test.ts'`.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 1 | `run` guarda a versão 1 e para na aprovação | passou | 1 em `t1-approval.test.ts`, como "run guarda a versão 1 com origem e resumo, e para na aprovação sem executar nada" |
| 2 | `status` mostra critérios, casos e nomes | passou | 5 em `t1-approval.test.ts`, `t3-names.test.ts`, `t4-change.test.ts`, `t5-status.test.ts`, como "status na aprovação mostra versão, tipo, critérios, casos, nomes e a cópia" |
| 3 | os passos recebem a versão aprovada | passou | 1 em `t1-approval.test.ts`, como "depois de approved, todo passo recebe o texto e os casos da versão aprovada" |
| 4 | só `ovenbird answer` aprova | passou | 1 em `t1-approval.test.ts`, como "só ovenbird answer aprova: nem a linha Approved do arquivo, nem o tempo" |
| 5 | cópia alterada ou apagada | passou | 4 em `t1-approval.test.ts`, como "com a cópia alterada, approved é recusado, status avisa e cancel funciona" |
| 6 | contradição vira pergunta | passou | 1 em `t1-approval.test.ts`, como "contradição achada por um passo vira pergunta, e nada roda até a resposta" |
| 7 | critério sem caso | passou | 1 em `t2-check.test.ts`, como "run recusa critério sem caso, uma linha para cada, e não cria pasta" |
| 8 | caso com defeito, com linha e campo | passou | 15 em `t2-check.test.ts`, como "critério que não existe é recusado com a linha e o caso" |
| 9 | parte do ticket que falta ou se repete | passou | 2 em `t2-check.test.ts`, como "cada parte que falta, está vazia ou se repete é dita pelo nome" |
| 10 | linha não entendida nunca é ignorada | passou | 29 em `t1-approval.test.ts`, `t2-check.test.ts`, como "os critérios da spec da Fluxo são lidos como estão" |
| 11 | defeito sem caso que falhe no código antigo | passou | 1 em `t2-check.test.ts`, como "defeito sem caso que falhe no código antigo é recusado; funcionalidade não" |
| 12 | `expected` vago | passou | 2 em `t2-check.test.ts`, como "expected vago é recusado com o caso e o termo; entre crases é texto literal" |
| 13 | `check` com projeto e ticket | passou | 4 em `t2-check.test.ts`, como "check com projeto e ticket confere tudo sem criar nada" |
| 14 | aprovação insegura no fluxo | passou | 1 em `t2-check.test.ts`, como "cada defeito da aprovação no fluxo vira uma linha com o nome do passo" |
| 15 | fluxo sem aprovação continua como era | passou | 1 em `t2-check.test.ts`, como "sem passo de aprovação, o ticket é texto livre e nada ganha campo novo" |
| 16 | nome que não existe | passou | 7 em `t3-names.test.ts`, como "nome que não está no ticket nem no último commit é recusado, com as duas saídas" |
| 17 | repositório sem git ou sem commit | passou | 2 em `t3-names.test.ts`, como "sem git ou sem commit, só é recusado o ticket que precisa procurar um nome" |
| 18 | 10 nomes em 20 mil arquivos, em até 2 s | passou | 1 em `t3-names.test.ts`, como "10 nomes em 20 mil arquivos cabem nos 2 s do run" |
| 19 | vale o destino da resposta, não o nome | passou | 1 em `t4-change.test.ts`, como "o que muda o ticket é o destino da resposta, e não o nome dela" |
| 20 | versão nova e nova pergunta | passou | 3 em `t4-change.test.ts`, como "com o original editado, a resposta guarda a versão 2 e pergunta de novo sem executar nada" |
| 21 | original que não serve é recusado | passou | 6 em `t4-change.test.ts`, como "com o original apagado, a resposta é recusada e a pergunta continua" |
| 22 | aprovar recomeça o trabalho | passou | 3 em `t4-change.test.ts`, como "aprovar recomeça visitas, falhas iguais, resultados e respostas" |
| 23 | versão em disco antes do evento, e intocada depois | passou | 4 em `t4-change.test.ts`, como "comando morto antes de gravar a resposta não muda nada, e repetir usa o mesmo número" |
| 24 | original mudado durante a aprovação | passou | 4 em `t4-change.test.ts`, como "approved é recusado quando o original mudou depois da pergunta" |
| 25 | aviso de ticket editado | passou | 5 em `t4-change.test.ts`, `t5-status.test.ts`, como "linha de andamento do TLC não conta como edição; decisão nova conta" |
| 26 | edição não para a execução | passou | 1 em `t5-status.test.ts`, como "ticket editado depois de aprovado: status avisa, e a execução segue sem perguntar nem gravar" |
| 27 | arquivo e comando para mudar o ticket | passou | 2 em `t5-status.test.ts`, como "a pergunta que aceita mudar o ticket mostra o arquivo e o comando" |
| 28 | título da versão atual | passou | 1 em `t5-status.test.ts`, como "status e aviso na tela usam o título da versão atual" |
| 29 | execuções da versão anterior | passou | 4 em `t5-status.test.ts`, como "execução da Fluxo em waiting aceita answer como antes, sem aviso sobre o ticket" |

## O que uma pessoa conferiu

- **Aviso na área de trabalho com o título novo (28).** Os testes conferem o que é passado ao `notify-send`. Na tela, os avisos foram vistos num Ubuntu em 2026-12-24.

## O que não deu para testar

- **Queda de energia.** Só foram simuladas mortes de processo.
- **Um ticket escrito de ponta a ponta com o TLC.** Os dois `plan.md` deste repositório são lidos, e o exemplo de `docs/ticket.md` é válido, mas nenhum ticket novo saiu de uma conversa com ele.
- **Agente lendo o ticket.** Scripts fazem esse papel até a fatia Agente.
