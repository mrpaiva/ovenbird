# Revisão da fatia Fluxo

Feita em 2026-12-24 por um agente que não escreveu o código. Ele comparou o programa com os 32 critérios, com cada linha de `Must never` e com as formas de `Landing`. Só entrou como defeito o que ele reproduziu. Todos foram corrigidos em uma passada, e cada um virou teste.

## Defeitos confirmados

| # | Critério | O que acontecia | Correção | Teste |
| --- | --- | --- | --- | --- |
| 1 | 26 e "Rodar o mesmo passo duas vezes ao mesmo tempo" | Depois de um `kill -9` no condutor, o kernel solta a trava um pouco antes de encerrar o isolamento inteiro. Com um processo do passo preso gravando em disco, `resume` começava o passo de novo com o antigo ainda morrendo (4 de 6 tentativas). | O condutor anota no arquivo da trava qual é o processo 1 do passo, antes de o script começar. `resume`, `answer` e `cancel` só seguem quando ele está morto. | `26: com a trava livre e um processo do passo antigo ainda morrendo...` e `26: o condutor anota o processo 1...` |
| 2 | 28, 29, 24 e "Rodar para sempre sem uma pessoa saber" | Nos primeiros milissegundos de um passo, se só o `bwrap` de fora morresse, ou se vigia e condutor morressem juntos, sobrava um `bwrap` parado com a trava. O passo não tinha prazo e `cancel` não funcionava. | O condutor encerra o que sobrou quando o `bwrap` de fora sai. Quando não há condutor, `status` mostra `interrupted`, e `resume` e `cancel` encerram a sobra. | `28: se só o bwrap de fora morre...` e `24, 26, 29: vigia e condutor mortos...` |
| 3 | 1 | `run` levava 3,8 s com 60 mil arquivos pequenos na pasta do fluxo. | A cópia ficou cerca de três vezes mais rápida e o `run` não espera mais o disco: 20 mil arquivos em menos de 1,1 s. **Limite que continua:** com 60 mil arquivos leva de 2 a 5 s nesta máquina. | `1: run também cabe em 2 s com uma pasta de 3 mil arquivos` |
| 4 | 23 | Condutor morto enquanto avisava que terminou gerava um segundo aviso, dizendo que a execução tinha sido interrompida. | O aviso depois de uma queda sai do estado da execução, e não da morte do condutor. | `23: condutor morto enquanto avisa...` |
| 5 | 29 | Com o `notify-send` travado depois de uma queda, um processo ficava vivo por 5,85 s. | O aviso tem 2 s para terminar. | `29: com o aviso travado depois de uma queda...` |
| 6 | 10 | Com dois ciclos que dividem um passo, `check` mostrava só um. O fluxo já era recusado. | Cada ciclo ganha a sua linha. | `9: ciclos que dividem um passo...` |

## Depois da revisão

Repetir a suíte com a máquina sobrecarregada mostrou mais um defeito, no critério 22. Uma resposta chamada junto com outra, mas que demorava a começar, podia encontrar o fluxo já parado na pergunta seguinte e valer para ela. Agora `answer` e `resume` recusam quando foram chamados antes de a execução parar naquele ponto. Teste: `22: resposta chamada antes de a pergunta existir...`.

Outros três testes falhavam só por causa da carga ou da forma como liam arquivos, e foram corrigidos sem mudar o que conferem.

## Testes que não protegiam

O revisor alterou o código de propósito e a suíte continuou verde em alguns casos. Ganharam teste: a espera pela morte do processo 1, o prazo padrão aplicado de verdade pelo condutor, várias respostas em `answers`, `status` nunca pegar a trava, a segunda leitura do `status`, `cancel` numa execução que termina enquanto ele espera e nenhum aviso em `cancelled`. Repeti 12 alterações desse tipo depois da correção: 11 são pegas sempre, e a da espera pela morte do processo 1 é pega em cerca de metade das vezes, porque depende do disco. Depois, ela ganhou um teste que não depende do disco, e agora é pega sempre: `6: o passo seguinte só começa quando o processo 1 do anterior morreu, por mais que ele demore`.

## O que ficou como está

- Dentro de outro espaço de processos (um contêiner, ou um passo que chame `ovenbird status`), `/proc/locks` não mostra a trava, e uma execução viva aparece como `interrupted`.
- Depois de uma queda de energia logo após o `run`, as cópias do fluxo podem não ter chegado ao disco. O registro de eventos chega sempre.
- Passo com nome repetido no JSON do fluxo é aceito, e vale o último.
- `role` é texto livre: `"role":"claude-opus"` passa. O que é recusado é um campo como `model`.
