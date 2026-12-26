verified_sha: dcee505440a457f68e58fc562540d1ae95cd2b70
fix_pass_sha: 0e056399038bbe02cfefa4681b32af576e0d40ad

# Revisão da fatia Entrega

Dois leitores que não escreveram o código, um para cada parte da spec. Os textos deles estão como foram escritos. As correções foram conferidas por outros quatro leitores, um depois do outro, e o que eles acharam está no fim.

## Revisão da Entrega, parte A

Escopo: S1 a S6 (critérios 1 a 23), as linhas de `Must never` que eles servem, README, `docs/ticket.md`, `docs/design.md` e `examples/entrega`. A parte B (S7, S8, `src/publishing.ts`, `base_changed`) ficou com outro leitor.

### Veredito

**Corrigir antes de juntar.** Dois problemas confirmados: um alto e um médio.

O alto quebra uma linha de `Must never`: a pasta pessoal da pessoa pode sair em `entrega.md`, que é o corpo do PR. O médio só aparece num clone parcial.

No resto da parte A não achei comportamento errado: branch, commit, queda, cancelamento, o que ficou sem prova e as respostas citadas em `## Answers` batem com o código que li. Rodei cinco arquivos de teste, um por vez, e passaram: `d1-branch`, `d2-ticket`, `d3-text`, `d5-crash` e `d6-example`. Não rodei `d4-notices`, a suíte inteira, `npm run sabotage` nem `testar.sh`.

### Findings

#### 1. A pasta pessoal escapa para o texto da entrega

- **Severidade:** alta
- **Critério:** 13, 8 e a linha `Publicar um caminho da máquina da pessoa`
- **Onde:** `pathPattern` em `src/errors.ts`, usada por `hide` em `src/delivery.ts` e por `mentions` em `src/ticket.ts`; e `readNotices` em `src/proof-report.ts`
- **Causa 1:** a pasta não é reconhecida se vem logo depois de uma letra ou número. Isso acontece com um código de cor do terminal, que termina em `m`, e com uma opção como `-I/home/ana/inc`.
- **Causa 2:** `readNotices` corta o aviso em 200 letras antes de `hide` trocar as pastas. Um caminho cortado no meio já não casa, e o começo dele fica. O comentário de `toFacts` promete o contrário.
- **Sonda:** uma execução inteira com o Claude de mentira e um SDK dentro da pasta pessoal, posto em `tools`. A caixa monta `tools` no mesmo caminho, então uma ferramenta comum imprime esse caminho. Quatro `checks` já falhavam no código antigo, cada um com uma mensagem diferente. A execução terminou em `delivered`, e `entrega.md` trouxe:
  - mensagem simples: `~/sdk/bin/limpo: erro` (certo)
  - mensagem colorida: `[31m/tmp/ovenbird-9EkJ5i/sdk/bin/cor: erro [0m`
  - opção de compilador: `gcc -I/tmp/ovenbird-9EkJ5i/sdk/bin/include: erro`
  - mensagem longa: `... /tmp/ovenbird-9Ek [cortado]`

  (`/tmp/ovenbird-9EkJ5i` era a pasta pessoal do teste.)
- **Mesma causa, no ticket:** `readTicket` com `check: rode gcc /home/ana/x.c` devolveu o erro certo. Com `check: rode gcc -I/home/ana/inc x.c` devolveu nenhum erro.
- **Esperado:** `~` no lugar da pasta nos quatro casos, e o ticket recusado.

#### 2. Num clone parcial, o passo `deliver` fala com a rede

- **Severidade:** média
- **Critério:** 4 (`não falar com a rede`), 15 (`the system não busca nada na rede`) e a linha `Juntar na main, enviar ou publicar sem a pessoa pedir` (`nenhum passo do fluxo fala com a rede`)
- **Onde:** `tryMerge`, chamada por `findMove`, em `src/branch.ts`; o ambiente vem de `runGit` em `src/worktree.ts`
- **Causa:** num clone feito com `--filter=blob:none`, faltam conteúdos do commit novo da base. O `git merge-tree` os busca sozinho no remoto.
- **Sonda:** repositório clonado com `--filter=blob:none`, projeto com `base: origin/main`. A origem andou um commit e a pessoa rodou `git fetch` antes de aprovar. `remote.origin.uploadpack` apontava para um programa que anota quem o chamou. A execução terminou em `delivered`, e a anotação mostrou `conductor.ts`, depois `git --attr-source=... merge-tree --write-tree ...`, depois `git ... fetch origin ... --filter=blob:none --stdin`, depois o programa configurado.
- **Efeito:** há acesso à rede sem a pessoa pedir, e um programa configurado por ela roda fora da caixa. O programa é dela, e não escolhido pelo agente.
- **Esperado:** nenhum contato. O aviso seria `não deu para conferir se há conflito`.

### Notes

- `src/delivery-report.ts`, `deliveryLines`: numa entrega, só se confere que a branch existe. Se a pessoa fez commits em cima dela, o `status` ainda diz `com 1 commit sobre main`. Lido no código, sem sonda.
- `src/delivery-report.ts`: depois de um cancelamento, a linha sugere `git branch -D` mesmo que a pessoa já tenha feito commits naquela branch. O texto é o da spec, mas segui-lo apagaria o trabalho dela.
- `src/delivery-report.ts`, `seen`: uma branch anunciada que não chegou a nascer aparece como criada pela execução se outra com o mesmo nome surgir depois. O commit anunciado não é comparado. É muito raro, porque o nome leva a execução.
- `## Delivery` vai como a pessoa escreveu, como a spec pede. Um `<!--` sem fim em `changes` ou `check` esconderia no GitHub as partes de baixo, inclusive `O que ficou sem prova`. Uma cerca de código recuada com quatro espaços e não fechada também passa pela conferência e viraria bloco de código até o fim do texto.
- Só três pastas são trocadas no texto: a da execução, a do repositório e a pessoal. Uma ferramenta em outro disco, posta em `tools`, aparece com o caminho inteiro. A spec lista só essas três, e o README não avisa.
- No ticket, a pasta do repositório é comparada só como está no projeto. Se ela é um link, o caminho verdadeiro não é recusado. No texto da entrega os dois são trocados.
- O teste D13 das pastas usa frases sem cor, sem opção colada e sem aviso já cortado. Por isso o achado 1 não aparece nele.
- As 14 linhas de `Must never` têm sabotagem na lista. A de caminhos, `entrega-10`, não cobre o achado 1.
- `package.json` não mudou, então não há dependência nova. O crédito ao Saíde continua no README, só com o nome.
- `docs/criterios-entrega.md` ainda não existe, como combinado.

## Revisão da Entrega: parte B

Escopo: S7 e S8, critérios 24 a 33, portas 1, 4 e 5 no que servem a eles, e as linhas de `Must never` que eles atendem. A parte A é de outro revisor.

### Veredito

**Não está pronta para juntar.** O `publish` cumpre o que foi pedido nos pontos que importam: só envia com o comando da pessoa, só a branch, só a um repositório, sem forçar e sem abrir dois PRs. O problema está em levar a mudança para a base nova. Ninguém confere que a cópia escrita na base nova é a mudança que foi juntada. Por isso uma entrega pode sair sem parte do trabalho, ou apagar um arquivo que a pessoa acabou de pôr na `main`, sem nenhum aviso.

Os achados 1, 2 e 3 têm a mesma raiz, e um conserto só pode resolver os três: depois de escrever a cópia, comparar a árvore congelada com a árvore juntada (`state.carried`). Se diferem, parar ou perguntar, dizendo os arquivos.

Respostas do dono do projeto, uma a uma:

- "PR (B): só abre quando você roda `ovenbird publish`": cumprida. `publish` é o único código que chama o `gh` ou o `git push`.
- "refaz a prova até duas vezes": cumprida. Na terceira vez, pergunta.
- "dentro do limite de gasto": o revisor chamado de novo passa pelo mesmo limite. O achado 7 mostra gasto que o critério 30 não queria.
- "Merge: sempre seu": cumprida. Nenhum comando junta nem liga merge automático.
- "Construir A e B": as duas partes existem, e o exemplo já usa `base_changed`.

### Findings

As sondas ficaram fora do repositório. Cada uma roda o programa inteiro, com o Claude, o git e o `gh` de mentira dos testes. As sondas de base movem a `main` enquanto o ticket espera aprovação.

#### 1. Alta: um arquivo do implementador some sem aviso, se a base nova passou a ignorá-lo

- **Critérios:** 30, 32; `Must never` "Uma entrega sair sem dizer o que ficou sem prova".
- **Onde:** `prepareCopy` (`src/ending.ts`), `layTree` e `snapshot` (`src/worktree.ts`).
- **Sonda:** o implementador corrige `src/total.mjs` e cria `docs/manual.log`. A `main` ganha `*.log` no `.gitignore`.
- **Voltou:** `delivered`, com `deliver base_changed` e `prove passed`. A branch só tem `M src/total.mjs`. O `docs/manual.log` sumiu. Nem o `status` nem o `entrega.md` dizem nada.
- **Esperado:** o arquivo na entrega, como o `git merge` faria, ou uma parada que diga o arquivo.
- **Por quê:** a árvore juntada tem o arquivo, mas o `git add --all` seguinte parte da base nova e pula o que ela ignora.

#### 2. Alta: a entrega apaga `.ovenbird` da base nova

- **Critérios:** 30, 31.
- **Onde:** `deliver` (`src/delivering.ts`), que não repete a conferência de `prepareWork` (`src/intake.ts`); `clean` (`src/worktree.ts`) apaga a pasta.
- **Sonda:** a `main` ganha `.ovenbird/project.json` durante a execução. O `run` recusa uma base assim. A troca de base não.
- **Voltou:** `delivered`. A diferença entre a `main` e a branch é `D .ovenbird/project.json` e `M src/total.mjs`. Nenhum aviso.
- **Esperado:** a branch sem essa exclusão, ou uma parada com o mesmo motivo que o `run` dá.
- **Efeito:** ao juntar, a pessoa perde um arquivo dela que a mudança nunca tocou.

#### 3. Alta: parte da mudança é desfeita em silêncio, se a base levou o arquivo para um lugar protegido

- **Critérios:** 30, 32.
- **Onde:** `proveOld` (`src/proving.ts`) chama `freeze` sem ouvir o que foi desfeito, e a prova no código novo já não acha nada a dizer.
- **Sonda:** `protected` tem `oficial/**`. O implementador muda uma linha de `notas.txt` e corrige `src/total.mjs`. A `main` move `notas.txt` para `oficial/notas.txt`.
- **Voltou:** `delivered`, só com `M src/total.mjs`. A linha mudada sumiu. `notices` vazio, e nada no texto.
- **Esperado:** pergunta à pessoa, ou ao menos o aviso de que algo foi desfeito.

#### 4. Alta: com o disco cheio na troca de base, `cancel` diz que o trabalho está numa pasta que não existe

- **Critérios:** 32; critério 19, no espírito ("a mudança provada não se perde").
- **Onde:** `createCopy` (`src/worktree.ts`) apaga a cópia antiga antes de a nova existir; `endRun` (`src/ending.ts`) e `toChanges` (`src/report.ts`).
- **Sonda:** depois do `merge-tree`, todo `git worktree add` falha com `No space left on device`. A execução para em `failed (copy_broken)`. Depois, `ovenbird cancel`.
- **Voltou:** `cancel` sai com 0. O `status` diz `mudança: não foi salva (...); o trabalho continua em <execução>/worktree-1`. Essa pasta não existe, e não há `changes.patch`. `resume` é recusado: `só dá para retomar uma execução failed ou parada num limite`.
- **Esperado:** guardar a cópia antiga até a nova estar pronta, ou recusar o `cancel`, ou dizer onde a mudança está. Ela ainda existe só como objetos do git em `objects/`, e nada diz isso.
- `resume` depois de liberar o disco, sem `cancel`, não foi sondado.

#### 5. Média: um conflito sem arquivo é lido como "entra sem conflito"

- **Critérios:** 15, 30, 33.
- **Onde:** `tryMerge` (`src/branch.ts`): aceita as saídas 0 e 1 e decide só pela lista de arquivos.
- **Sonda:** a `main` divide a pasta `velha/` em `um/` e `dois/`, metade em cada uma. A mudança cria `velha/novo.txt`.
- **Voltou:** no fluxo da parte A, o texto e o `status` dizem `a mudança entra sem conflito`. O mesmo `git merge-tree` entre a `main` e a branch sai com 1 e diz `CONFLICT (directory rename split): Unclear where to rename velha to`. No fluxo com `base_changed`, não há pergunta: prova de novo e entrega `velha/novo.txt` numa pasta que a base já não tem.
- **Esperado:** saída 1 é conflito, também com a lista vazia. O fluxo pergunta, e o aviso não diz que entra.

#### 6. Média: se a base nova chega quebrada, a execução fica presa nela mesmo depois do conserto

- **Critérios:** 30, 33; a promessa da S8: "provado no código que ela tem hoje".
- **Onde:** `noteDelivery` (`src/state.ts`) e `prepareBaseline` (`src/proving.ts`).
- **Sonda:** um item de `checks` com `junit`. A `main` recebe um commit em que ele não grava o relatório. A execução para em `failed (checks_broken)`. A pessoa conserta a `main` com outro commit e usa `resume`.
- **Voltou:** `checks_broken` de novo, igual. `resume` insiste no commit quebrado e não olha a `main` de hoje. Não há resposta `as_is`. A única saída é `cancel`, com a mudança já provada e paga na base anterior.
- **Esperado:** seguir para a base consertada, ou perguntar se entrega na última base provada. O texto do erro também não serve aqui: ele fala de conserto "fora do projeto" ou em `checks`.

#### 7. Média: se a base nova já tem a mudança, planejador e implementador são chamados à toa

- **Critério:** 30 ("sem chamar testador, planejador nem implementador se tudo passar").
- **Onde:** `deliver` (`src/delivering.ts`) não vê que a árvore juntada é a da própria base; `judgeOld` (`src/proof.ts`) responde `ready`, que leva ao planejador.
- **Sonda:** ticket `feature`, sem `old_code: fails`. A pessoa põe a mesma correção na `main` durante a execução.
- **Voltou:** `base_changed`, `prove_old ready`, `plan`, `implement no_change`, `prove failed`, `plan`, `implement no_change`, `prove failed`, e para em `ask_work`. O planejador e o implementador rodaram 3 vezes cada, em vez de 1.
- **Esperado:** dizer que a base já tem a mudança e chamar a pessoa, sem gastar. Num ticket `defect` isso já acontece, por `not_reproduced`.

#### 8. Baixa: a mudança guardada da versão anterior pode desfazer commits da base nova

- **Critério:** 30; regra da Ticket de guardar o trabalho da versão trocada.
- **Onde:** `approve` (`src/state.ts`) apaga `carried`; `retireCopies` (`src/ending.ts`) abre a cópia antiga com a base nova.
- **Sonda:** `prove_old` com `max_visits: 1` e `exhausted` para `ask_proof`. A base anda, a execução para em `ask_proof` antes de escrever a cópia, e a pessoa muda e aprova o ticket.
- **Voltou:** `changes-1.patch` traz, além da correção, `deleted file mode` de `andou.txt`, o arquivo que a pessoa acabou de pôr na `main`.
- **Esperado:** só a correção. O exemplo do repositório não tem `max_visits` nesse passo, então só atinge um fluxo mudado.

#### 9. Baixa: com o PR já aberto, `publish` recusa uma entrega recusada em `review`, em vez de mostrar o endereço

- **Critério:** 28 ("esta conferência vem antes das outras").
- **Onde:** `checkDelivered` (`src/publishing.ts`), chamado por `publishDelivery` antes de `findPull`.
- **Sonda:** `publish`, depois `review recusaria`, depois o mesmo `publish`.
- **Voltou:** saída 1, `você recusou esta entrega; ...`. Nada foi enviado.
- **Esperado:** pela letra do critério 28, o endereço do PR. Se a recusa deve valer mais, a spec precisa dizer.

#### 10. Baixa: `published` é gravado de novo a cada troca de repositório

- **Critério:** 28 ("gravar `published` se faltava").
- **Onde:** `publishDelivery` (`src/cli.ts`) compara só com o último PR, e `RunState.published` (`src/state.ts`) guarda um só.
- **Sonda:** `publish` em `dono/loja`, em `dono/copia`, e os dois outra vez.
- **Voltou:** quatro eventos para dois PRs. O `status` mostra só o último, e o outro PR some da tela.
- **Esperado:** dois eventos, e os dois endereços no `status`.

### Notes

- `gh auth status --hostname github.com` sai com 1 se qualquer conta daquele endereço tem problema, diz o `gh --help`. Quem tem duas contas e uma vencida é recusado com `o gh ainda não entrou no GitHub`, mesmo com a ativa boa. `--active` parece resolver. Não rodado.
- O destino vai ao `gh` como `dono/repositório`, sem `github.com/` na frente. Com `GH_HOST` no ambiente, a ajuda do `gh` diz que ele usa outro servidor. Não rodado.
- `listRemotes` confia no endereço escrito antes do trocado. Se a pessoa tem um `insteadOf` que leva `github.com` a outro servidor, a branch vai para lá, e a tela diz `dono/loja`. Lido no código, sem sonda.
- `publish <execução>` sem destino recusa quando a branch local foi apagada, mesmo com PR aberto e gravado. Visto numa sonda. O critério 28 fala de um repositório escrito, então fica como nota.
- Com destino, o comando não repete a lista de repositórios do critério 24. É o razoável, mas não é "o mesmo".
- Se a pessoa edita `entrega.md`, o PR leva o texto editado. É o que o README diz.
- O endereço do remoto vai como argumento do `git push`. Se ele guarda uma senha, ela aparece na lista de processos enquanto o envio roda.
- `checks` com programa de caminho relativo é conferido só no `run`. Se a base nova o apagou, o erro aparece na prova.
- O texto de `checks_broken` não diz que a base mudou nem em que commit ele rodou.
- Os testes `d7-publish` e `d8-moved` passaram aqui, sozinhos: 30 de 30. A suíte inteira, o typecheck e a sabotagem não foram rodados nesta revisão.
- Nada foi visto com o GitHub nem com o `gh` de verdade. O que se diz deles vem da ajuda do `gh` 2.89.0 desta máquina.
- O achado 5 também atinge o critério 15, da parte A. Do resto da parte A, só foi lido o código que a parte B usa.

## Conferência das correções

Cada rodada foi feita por um leitor novo, que não escreveu nem a fatia nem a correção. Os achados dele viraram teste e foram corrigidos antes da rodada seguinte.

| Rodada | Conferiu | Achou |
| --- | --- | --- |
| 1 | `c59e5f8` | 8 dos 12 achados resolvidos e 4 em parte. Dois altos: uma prova refeita no meio da troca de base fazia a entrega apagar um arquivo novo da `main`, e a cor do gcc escondia a pasta pessoal. Um médio, a rede num clone parcial, e dois baixos |
| 2 | `adf6a56` | Dois altos: a pasta pessoal ainda saía depois de `\u0027`, como o .NET escreve, e no meio de uma linha longa. Um médio, um clone sem as pastas, e dois baixos |
| 3 | `e26abe2` | Nada crítico nem alto. Um médio: voltar para a base antiga podia levar junto arquivos da nova, num fluxo com script isolado. Três baixos |
| 4 | `0e05639` | Nada crítico, alto nem médio. Dois baixos, que ficam: um caminho sem a primeira barra e cortado no meio ainda aparece; e, só num fluxo com script isolado antes de uma pergunta, uma mudança à mão na cópia some se os testes do projeto falham na base nova |

A pasta pessoal deixou de depender de uma lista do que pode vir antes dela: no texto da entrega, ela é trocada em qualquer lugar em que apareça.
