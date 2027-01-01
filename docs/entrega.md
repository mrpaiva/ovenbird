# Receber e avaliar a entrega

A mudança provada vira uma branch, e você diz se ela serve.

## Receber a mudança numa branch

Com um passo `deliver` no fim do fluxo, a mudança provada vira uma branch nova no seu repositório. O fluxo inteiro está em [examples/entrega](../examples/entrega), e o que muda é isto:

```json
"deliver": { "kind": "script", "deliver": "branch",
  "next": { "done": "delivered", "base_changed": "prove_old", "conflict": "ask_base" } },
"ask_base": { "kind": "person", "accepts": "old_base", "question": "A base mudou, e a prova não vale para ela. Entrega na base em que a prova rodou?",
  "next": { "as_is": "deliver", "cancel": "cancelled" } }
```

**A branch** começa como as do repositório: `fix/` ou `bugfix/` num defeito, `feature/` ou `feat/` no resto, se ele já teve ao menos três assim. O nome vem do título e termina com a execução, como `fix/<título>-<execução>`. Sem esse costume, ela se chama `ovenbird/<execução>-<título>`, e o campo `branch` do ticket escolhe outro começo. Ela tem um commit só, com exatamente o que foi provado, no seu nome. A última linha dele, `Ovenbird-Run: <execução>`, diz de onde veio. O Ovenbird só cria: nunca move uma branch, não mexe na pasta aberta e não junta nada. Quem junta é você, e o `status` dá o comando.

**O ticket** ganha a seção [`## Delivery`](ticket.md#as-partes), com o título, o que muda para quem usa e como conferir à mão. Você a aprova junto com os critérios, e é ela que abre a mensagem do commit e o texto.

**O relatório** é seu, e fica em `entrega.md`, na pasta da execução. Ele começa pelo que mudou e por como conferir, e logo depois diz o que ficou sem prova: o que você aceitou, o que ninguém revisou e cada aviso do `status`. `Nada` só aparece quando não há nenhum.

**O texto do PR** é outro arquivo, o `pr.md`, ao lado do relatório. É curto, sai na língua em que você escreveu `changes` e `check`, no modelo de PR do repositório, e não leva custo, modelo de IA nem nota do revisor. O que ficou sem prova está sempre nele. O texto do Ovenbird termina com "Generated with [Ovenbird](https://github.com/mrpaiva/ovenbird)" e a execução, qualquer que seja o modelo de IA que escreveu a mudança. As caixas do modelo ficam vazias, porque só você pode marcá-las, e o `status` diz o que falta preencher.

**O que pede atenção.** O texto e o `status` marcam arquivo que mexe em dados, em login ou permissão, em atualização automática, que roda sozinho no CI ou na máquina de quem baixa, ou que é uma regra do repositório. A marca olha nomes de arquivo e algumas palavras, como `drop table`. Um arquivo com `session` ou `token` no nome só é marcado se também traz um sinal de acesso, como `cookie`, `jwt` ou `signIn`: um código de sessão que não traz nenhum passa sem marca. A falta dela não quer dizer que não há risco, e ela não impede nem libera nada.

**Se a base andou** enquanto a execução trabalhava, a mudança vai para a base nova e tudo é provado de novo ali: os casos, os testes do projeto e a revisão, que gasta mais uma chamada do modelo dela. Isso acontece até duas vezes. Na terceira, ou se há conflito, a execução pergunta. Para só receber um aviso, tire `base_changed`, `conflict` e o passo `ask_base`. A base é a branch como está no seu repositório: o Ovenbird não busca nada na rede.

**Se a base andou depois da entrega,** o `status` e o `publish` dizem quantos commits ela andou, se mexeu nos mesmos arquivos desta entrega, e se outras entregas não juntadas mudam os mesmos arquivos. É só aviso. A branch comparada é a deste computador: o que foi juntado no GitHub conta depois de atualizá-la com `git pull`. Apagar a branch de uma entrega tira os avisos dela. Logo abaixo, o aviso traz `para provar na main de hoje: ovenbird reprove <execução>`.

**`reprove` refaz a prova de uma entrega na base de hoje.** Ele junta a mudança com a base, prova de novo, chama o revisor e cria outra branch, com o nome da anterior seguido de `-2`, sem pagar de novo o plano nem a implementação. A entrega de antes continua no repositório, com a branch, os textos e a avaliação, até a nova sair. `cancel` numa nova prova volta a ela. O PR antigo continua aberto: quem o fecha é você. Se a mudança dá conflito com a base, ou a base já tem a mudança, `reprove` recusa e diz o que fazer; ele não resolve conflito.

**O PR** só existe se você pedir. Primeiro sem destino, para ver o que iria:

```
$ ovenbird publish p20xza
branch: fix/frete-gratis-a-partir-de-r-100-p20xza
título: Frete grátis a partir de R$ 100
texto da entrega: ~/.local/state/ovenbird/runs/p20xza/entrega.md
sem prova: nada
texto do PR: ~/.local/state/ovenbird/runs/p20xza/pr.md
para abrir o PR em dono/loja: ovenbird publish p20xza dono/loja
aviso: o repositório é público
```

O segundo comando envia só aquela branch, só para aquele repositório, e abre o PR com o `pr.md` no corpo. Edite o arquivo antes, se quiser: vai o que estiver nele. Enviar dispara o CI do repositório, com os segredos dele, sobre um código que talvez ninguém tenha lido: leia antes. O comando nunca força, e repeti-lo não abre outro PR.

## Avaliar uma entrega

`delivered` quer dizer que a fábrica terminou. Se a entrega serve, quem diz é você:

| Comando | Quando |
| --- | --- |
| `ovenbird review <execução> aceitaria [texto]` | você aceitaria sem mexer |
| `ovenbird review <execução> recusaria <motivo>` | não aceitaria |
| `ovenbird review <execução> defeito <o que aconteceu>` | aceitou, e depois achou um defeito |
| `ovenbird review <execução> caso <item> <arquivo>` | a recusa ou o defeito virou um caso novo no projeto, já com commit; o caminho parte do repositório |
| `ovenbird review <execução> sem-caso <item> <motivo>` | não cabe um caso, e por quê |
| `ovenbird review <execução> engano <número> <motivo>` | o registro foi um engano |

O número aparece ao registrar e no `status`. Nada é apagado: um engano ou um caso trocado fica em `events.jsonl`.

```
$ ovenbird stats
projeto: loja
sequência: 0 de 10, até registrar o caso de p20xza #14
entregas: 10 (7 aceitas, 1 com defeito, 1 recusada, 1 não avaliada)
defeitos depois do aceite: 1
paradas para perguntar: 3 das últimas 10 execuções; 2 das 4 anteriores
  falta um fato, acesso ou dependência que só outra pessoa tem: 2
  prove: mesma falha repetida: 1
sem avaliação: k3x9ab
sem caso:
  p20xza #14 (recusa): o botão voltou para a cor antiga
```

**A sequência** é quantas entregas você aceitou seguidas. Uma recusa ou um defeito zera, e dali em diante só contam entregas que terminaram depois dele, com o caso já registrado. Uma entrega sem avaliação no meio interrompe a conta; as mais novas, que você ainda não avaliou, só esperam. O número não dispara nada: serve para decidir, um dia, se o merge pode ser automático.

**A sequência geral** é a mesma conta com as entregas de todos os projetos juntas, na ordem em que terminaram; uma recusa ou um defeito em qualquer um a zera, até o caso ser registrado. Ela aparece no começo do `ovenbird stats` sem nome de projeto e no fim do `review`, quando há dois ou mais projetos, como `sequência geral: 4 de 10`. Ficam fora o projeto de nome `demo` e os de nome que começa por `exemplo`; cada projeto mantém a sua.

**O aceite e o que mudou depois da prova.** Ao aceitar, o Ovenbird compara a entrega com o que foi provado: junta a branch da entrega com a base de hoje e vê os arquivos que diferem, sem tocar no seu repositório e sem rede. Se algum deles não é documentação (README, CHANGELOG, e os textos `.md`, `.rst` e `.adoc` de `docs/` ou `.specs/`; um teste conta como código), o aceite fica como `com ajuste`, e a sequência para nele sem pedir caso: a próxima entrega aceita sem mexer conta 1.

```
$ ovenbird review poz120 aceitaria
avaliação gravada: aceitaria, com ajuste (#31)
comparação: difere do que foi provado: README.md, roles/writer.md, tests/c5-ticket.test.ts, tests/r5-rules.test.ts
sequência: 0 de 10, desde poz120, aceita com ajuste
```

Se a entrega partiu da branch de outro trabalho, e não da principal, o Ovenbird também procura o squash dela na principal, pela linha `Ovenbird-Run`. Achado o squash, e se a branch de partida não recebeu a entrega, é ele que se compara: o Ovenbird refaz o merge sobre o commit logo antes do squash, e o que ficou só na branch da entrega não conta. A principal é a que `origin/HEAD` aponta; sem isso, `main` ou `master`. Vale o que já está neste computador, sem rede.

Uma entrega empilhada pode desfazer algo que a branch de partida já levou para a principal por um squash: o merge sai sem conflito, e essa parte fica de fora. Nesse caso a linha `comparação:` diz `comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em <arquivos>`, ou, se algo mais difere, termina com `; o squash ficou sem uma mudança da entrega em <arquivos>`. O aviso não é ajuste: se nada mais do código difere, o aceite conta como sem ajuste, também na sequência. Um aceite já gravado só ganha o aviso se `aceitaria` for repetido.

Se a entrega não está nem na branch de partida nem na principal, e a branch dela não mostra ajuste fora da documentação, o Ovenbird diz `comparação: não deu para comparar: a entrega não foi achada na <branch de partida> nem na <principal>`. Vale também para a entrega que ainda não foi juntada; depois do merge, basta repetir `aceitaria` para comparar de novo.

Se não dá para comparar, o aceite conta do mesmo jeito, e o `stats` lista a entrega em `aceitas sem comparação:`. Um aceite de antes dessa comparação conta como antes, até alguém repetir `aceitaria` nele.

**Um projeto** é o nome mais a pasta do repositório. Mudar o repositório de lugar, ou chegar a ele por um link, começa outra conta.
