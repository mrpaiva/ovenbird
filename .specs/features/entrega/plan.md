# Entrega

**Approved**: 2026-12-26 - pelo dono do projeto: "Construir A e B", em resposta a "Devo construir A e B juntas, com as outras cinco sugestões?"
**Settled mid-build:** none; mudada depois pela fatia Regras, aprovada em 2026-12-27: o nome da branch, o idioma do commit, o corpo do PR e o critério 16 (a tabela `Contradictions found` de lá diz cada ponto)
**Review:** sent at dcee505
**Fix pass:** done - os 12 achados, cada um com um teste em `tests/d9-review.test.ts` ou `tests/d7-publish.test.ts`: a pasta da pessoa colada ou cortada no texto; nenhuma rede num clone parcial; a mudança conferida inteira na base nova antes de a cópia ser trocada; arquivo ignorado, `.ovenbird`, lugar protegido, conflito sem arquivo e mudança que já está na base; testes do projeto quebrados na base nova; `cancel` com o disco cheio; ticket trocado no meio; e dois ajustes no `publish`. As correções foram conferidas em quatro rodadas, por leitores novos, e o que elas acharam também foi corrigido; o que ficou está no fim de `review.md`
**Break the plan:** round 1 - critical: 1, high: 10 - o crítico: `publish` enviava pelo nome do remoto, e levava etiquetas e outros endereços junto; agora vai só a branch, para um endereço só (critério 25). Os altos, todos aceitos: uma queda seguida de `cancel` deixava uma branch que ninguém mostrava, e agora o nome vai para os eventos antes (door 4, critérios 18 e 20); procurar conflito podia rodar fora da caixa um programa sobre o código do agente (critério 6); arquivo cifrado ou do LFS iria cru para o commit; crases não protegem uma mensagem de commit, que agora só leva o que está no ticket (critério 12); `entregue assim por você` sumia do `status` (`Changes underneath`); o texto podia dizer `Nada` sem nenhum teste ter rodado (critério 11); a promessa do ticket parecia fato provado (texto do critério 13); faltava o porquê do que ficou em aberto; `para juntar` usava a branch que estivesse aberta (critério 14); a conta de provas refeitas dava três, e não duas (critério 33). Outro agente comparou a spec com o design, as specs aprovadas e o código, e achou cinco pontos altos, quatro deles os mesmos, e doze médios, todos tratados: textos fixos para o que ficou sem prova, o que a parte A recusa da B, a regra de `accepts`, a issue 1 que não fecha aqui, o critério 5 da Agente, e dois cortes: o campo de marcas do projeto e o corte do texto no PR, trocado por um limite no ticket. Um terceiro agente conferiu as correções: nada crítico, três pontos altos e sete médios, corrigidos: `Nada` ainda dizia demais de um teste sem relatório (critério 11); a pasta vazia não impedia o programa de juntar arquivos, e o resultado podia não ser o do projeto (critério 6); recusar o LFS no `run` barrava repositórios comuns e não pegava arquivo novo (critérios 7 e 19); e textos que faltavam para estados reais, o critério 9 da Fluxo, o `status` com o repositório fora do ar e os comandos à mão da parte A. Um quarto agente conferiu essas: nada crítico, um alto e cinco médios. O alto: tratar arquivo com filtro como protegido desfazia até arquivo ignorado de um build; a regra foi cortada, e agora o `run` avisa e a entrega para sem criar a branch, com a mudança guardada. Os médios, de texto, foram aplicados como ele sugeriu. Um quinto agente conferiu esse ajuste: nada crítico nem alto, e quatro médios, aplicados com o texto dele, sem nova conferência

## Problem

Quando a prova passa, o trabalho termina num arquivo, `changes.patch`. A pessoa cria a branch, aplica o arquivo, inventa a mensagem do commit e junta sozinha, a partir do `status`, o que dizer a quem vai ler: o que mudou, como conferir e o que ninguém provou. Entre a prova e o commit dela nada confere que os dois são o mesmo código. Se a `main` andou enquanto a execução esperava uma resposta, ninguém avisa. A issue 1 pede que a entrega diga essas três coisas no começo e sem jargão; ela não traz medida própria.

Quando isto ficar pronto, a execução termina numa branch do repositório da pessoa, com um commit que é exatamente o que foi provado, e num texto que começa pelo que mudou para quem usa, como conferir à mão e o que ficou sem prova. Com um comando, e só com ele, a branch vira um PR com esse texto. Juntar continua sendo da pessoa, em todos os projetos.

A fatia tem duas partes, que saem juntas num PR só. A **parte A** (S1 a S6) traz branch, texto e aviso. A **parte B** (S7 e S8) traz o comando do PR e refaz a prova quando a base andou, num fluxo que use `base_changed`.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Entregar um commit diferente do que foi provado | a árvore do commit é comparada com a da última prova antes de a branch existir (door 2) | 3, 21 |
| Mudar uma branch que já existe, a pasta aberta ou o que está preparado para commit no repositório da pessoa | a branch só é criada, com a condição de não existir, por um índice à parte e sem `checkout`; nome ocupado ganha outro nome | 4, 5 |
| Juntar na `main`, enviar ou publicar sem a pessoa pedir | nenhum passo do fluxo fala com a rede nem move outra branch; só `publish`, com o repositório de destino escrito no comando, envia, e envia só a branch, só para ele | 4, 24, 25 |
| Uma entrega sair sem dizer o que ficou sem prova, ou com um defeito confirmado sem dizer | o texto é calculado dos eventos, por função pura, e gravado antes de a branch existir; só diz `Nada` se nenhum aviso do `status` sobre prova e testes existir, e diz o que `Nada` não cobre | 11, 12 |
| O começo do texto afirmar como feito algo que ninguém aprovou nem provou | o que mudou e como conferir saem do ticket aprovado, com uma linha que diz isso; o que um agente ou programa disse vem marcado com quem disse | 8, 10, 13 |
| Rodar fora da caixa um programa que o agente escolheu | criar o commit, criar a branch e procurar conflito rodam sem ganchos, filtros, assinatura nem programa de juntar arquivos | 6 |
| Gravar no commit, sem dizer, o conteúdo cru de um arquivo que o projeto cifra ou guarda fora do git | se a mudança cria ou altera um arquivo com `filter`, pelos atributos do commit de partida, pelos da própria mudança ou pelo `.git/info/attributes`, a branch não é criada; se o filtro já existe quando a execução começa, o `run` avisa antes de gastar | 7, 19 |
| Sobrescrever uma branch no GitHub, ou abrir dois PRs da mesma entrega | o envio nunca força; antes de enviar, procura um PR da mesma branch | 27, 28 |
| Chamar, marcar ou fechar algo de outra pessoa por um texto que ninguém aprovou | na mensagem do commit só entra o que está no ticket; no texto, o que veio de agente, de programa ou de nome de teste entra como código | 12, 13 |
| Publicar um caminho da máquina da pessoa | o texto não leva pasta da execução, do repositório nem pessoal, e um ticket que traz uma em `## Delivery` é recusado | 8, 13 |
| Uma branch criada ficar sem ninguém dizer | nome e commit vão para os eventos antes de a branch existir, e o `status` mostra a que existir, em qualquer fim | 18, 20 |
| Dizer que a mudança foi provada na base de hoje quando foi na de ontem | o texto traz o commit em que a prova rodou e quanto a base andou desde então | 15, 31, 32 |
| Marcar uma mudança delicada como comum, ou a falta de marca passar por garantia | a marca só acrescenta aviso, nunca libera nada, e o README diz o que ela não vê | 16, 17 |
| Refazer a prova para sempre numa base que não para | o próprio passo conta: na terceira vez ele chama a pessoa, em vez de provar de novo | 30, 33 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| `git rev-parse --symbolic-full-name` diz a branch por trás de `HEAD`, de `main` e de `up/main`, e não diz nada para um commit ou `HEAD~1`; com `HEAD` solto, responde `HEAD` | sandbox | 2026-12-26, git 2.43.0: `refs/heads/main`, `refs/heads/main`, `refs/remotes/up/main`, vazio, vazio, `HEAD`; uma tag responde `refs/tags/v1` |
| Um commit feito numa pasta de objetos à parte pode ser levado ao repositório sem tocar no índice nem na pasta aberta | sandbox | 2026-12-26, git 2.43.0: `commit-tree` com `GIT_OBJECT_DIRECTORY` próprio, `pack-objects --revs` e `unpack-objects`; `.git/index` idêntico, um arquivo sujo continuou sujo, e a árvore do commit é a mesma |
| `git commit-tree` não assina, mesmo com `commit.gpgsign` ligado | sandbox | 2026-12-26: com `gpg.program` apontando para um programa que falha, o commit saiu |
| `git update-ref <branch> <commit> 0000...` só cria: com a branch no lugar, sai com 128 e não a muda | sandbox | 2026-12-26. Também sai com 128 se existe uma branch chamada só `ovenbird`, porque o nome dela ocupa a pasta (critério 7) |
| Criar uma branch chama o gancho `reference-transaction`, e com `core.hooksPath=/dev/null` não chama | sandbox | 2026-12-26: o gancho não rodou |
| Sem `user.name`, `git var GIT_AUTHOR_IDENT` com `user.useConfigOnly=true` sai com 128, em vez de inventar um nome | sandbox | 2026-12-26 |
| `git merge-tree --write-tree` diz se a mudança entra em outra base, sem mexer em branch nem na pasta aberta: 0 se entra, 1 com a lista de arquivos em conflito, outro código se não deu para saber; acompanha arquivo que mudou de nome. Ele grava objetos, que podem ir para uma pasta à parte | sandbox | 2026-12-26, git 2.43.0: os três casos, e nenhum objeto novo no repositório com `GIT_OBJECT_DIRECTORY` próprio |
| Ele roda o programa de juntar arquivos que a pessoa configurou, também quando é chamado de uma pasta vazia; com os atributos lidos do commit atual da branch de partida (`--attr-source`), o programa trocado por `false` e `merge.default=text`, não roda nenhum, e responde como o projeto manda | sandbox | 2026-12-26, git 2.43.0: com `merge.default`, `.git/info/attributes` e `attr.tree` apontando para um programa, a pasta vazia não bastou, e ele rodou. Com as três trocas não rodou: arquivo com `-merge` mudado nos dois lados foi conflito, com `merge=union` não foi, e o que tinha programa próprio apareceu como conflito. `--attr-source` existe desde o git 2.41 ([notas](https://www.kernel.org/pub/software/scm/git/docs/RelNotes/2.41.0.adoc)); um mais antigo só perde o aviso de conflito (critério 15) |
| `git check-attr --cached` diz quais arquivos de um commit passam por um filtro, também os que ainda não existem, sem abrir a pasta do projeto | sandbox | 2026-12-26: com `*.png filter=lfs` só no índice, `x.png` e `novo.png` responderam `lfs`, e `a.txt`, `unspecified` |
| `git push` de um commit para uma branch a cria, repetido não faz nada, e com outro commit no lugar é recusado; o gancho `pre-push` roda e pode impedir | sandbox | 2026-12-26, com um repositório local: 0, 0 com `Everything up-to-date`, 1 com `non-fast-forward`; com o gancho falhando, 1 e nada enviado |
| Pelo nome do remoto, o envio vai a todos os endereços dele, e com `push.followTags` leva também etiquetas que ninguém pediu; para um endereço só e com `--no-follow-tags`, vai só a branch | sandbox | 2026-12-26, com um remoto de dois endereços e uma etiqueta anotada: o segundo não recebeu nada e a etiqueta não foi; sem a opção, foi |
| `gh pr create` com `--head`, `--base`, `--title`, `--body-file` e `--repo` não pergunta nada, não envia nem cria cópia do repositório, e imprime o endereço do PR | doc | [manual do gh](https://cli.github.com/manual/gh_pr_create): "Use `--head` to explicitly skip any forking or pushing behavior", lido em 2026-12-26 |
| `Closes #N` no corpo de um PR fecha a issue quando ele entra | doc | mesmo manual: "the referenced issue will automatically get closed when the pull request gets merged". Numa mensagem de commit, crases não são código: há [relato](https://github.com/hivecommons/hive/issues/25586) de issue fechada assim. Por isso nela só entra o que está no ticket (critério 12) |
| Um PR ou envio dispara os fluxos do GitHub Actions, e quem escreve no repositório alcança os segredos dele | doc | [eventos](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) e [uso seguro](https://docs.github.com/en/actions/reference/security/secure-use): "Any user with write access to your repository has read access to all secrets configured in your repository". Por isso publicar é um comando da pessoa, e mudança em `.github/` é marcada |
| O caminho inteiro até `delivered` com os modelos de verdade | production | 2026-12-26, no Ubuntu do dono do projeto, `examples/prova/testar.sh` sobre a `main` f2c60ea: `delivered`, US$ 0,31, os dois casos certos e nenhum defeito confirmado, segundo o relato da sessão dele. Uma execução só, num exemplo mínimo: plano refeito, prova recusada e limite estourado não foram vistos com modelo de verdade |

## Shape

Reaproveita a mudança congelada e conferida de `worktree`, os resultados e avisos da prova e da revisão que `proof-report` já calcula, a trava e o registro; não há dependência nova, e o `gh` só é chamado por `publish`. As regras que mudam um resultado (o que ficou sem prova, o que é delicado, o texto, o nome da branch, se dá para publicar) ficam em `delivery`, funções puras que os testes alcançam sem abrir processo.

1. `ovenbird run <projeto> <ticket>` -> `intake` (exists) - confere fluxo, `## Delivery` do ticket, identidade do git e se a branch pode ser criada (doors 1 e 3); grava em `run_created` a branch de onde partiu
2. `conductor` (exists) - depois da prova e da revisão, chega ao passo `"deliver"` e chama `delivering` (new)
3. `worktree` (exists) - congela a mudança e a compara com a que foi provada; se a base andou, vê se a mudança entra nela
4. `delivery` (new) - calcula o texto, as marcas, a mensagem e o nome da branch, a partir do ticket, dos eventos e da diferença (door 4)
5. `delivering` (new) - grava `entrega.md`, cria o commit por `branch` (new), anuncia a branch nos eventos e só então a cria (door 2)
6. parte B: `delivering` (new) - se a base andou e a mudança entra, a cópia passa para a base nova e a prova roda de novo; se há conflito, a pessoa responde
7. `ending` (exists) - confere de novo, grava `changes.patch` e `ended`
8. out: `report` (exists) mostra branch, avisos e onde está o texto
9. parte B: `ovenbird publish` -> `cli` (exists) e `publishing` (new) - confere, envia a branch, abre o PR com o texto e grava o evento da publicação (door 5)

```mermaid
flowchart TD
  A["intake (exists): 1 confere"] -->|falta algo| X["out: erros, nada criado"]
  A --> P["conductor (exists): 2 prova e revisão, como hoje, até o passo deliver"]
  P --> W["worktree (exists): 3 congela e compara"]
  W -->|não é o que foi provado| F["out: changed_after_proof"]
  W -->|a base andou, parte B| R{"delivering (new): 6 entra na base nova?"}
  R -->|entra| P
  R -->|conflito| Q["out: pergunta à pessoa"]
  Q -->|entrega na base provada| T
  W --> T["delivery (new): 4 texto, marcas, mensagem"]
  T --> B["delivering (new): 5 entrega.md, commit, branch"]
  B --> E["ending (exists): 7 delivered"]
  E --> S["report (exists): 8 mostra"]
  S -->|a pessoa pede, parte B| G["cli (exists) e publishing (new): 9 envia e abre o PR"]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `script` ganha um terceiro tipo, além do comando da pessoa e do `prove`: o passo `deliver`, do próprio Ovenbird. Quem decide por tipo hoje: `checkStep`, `checkProof`, `usesCopy`, `isProve`, `exits` e `timeoutSeconds` em `flow.ts`, `checkRoles` em `runtime.ts`, `conductor.ts`, `noteWork` em `state.ts` |
| domain | o ticket ganha a seção `## Delivery`, lida só num fluxo com `deliver`; nos outros continua texto livre |
| domain | na parte B, `base` da execução deixa de ser sempre o commit do `run`: vale o da última prova. Quem a lê: `ending.ts`, `conductor.ts`, `proving.ts`, `prover.ts`, `agent.ts`, `cli.ts` (`caso` e respostas) |
| stored data | nada a migrar: fluxo, projeto e ticket de hoje seguem iguais e terminam em `changes.patch`. Uma versão antiga do Ovenbird não lê um fluxo com `deliver`, nem uma execução com `branching` ou `published` |
| readers | `status`, a lista do `status --json` e o aviso na área de trabalho ganham a branch; `stats` não muda |
| shared code | `readTicket` devolve também `delivery` e os erros dela à parte - `intake.ts`, `conductor.ts`, `report.ts`; `checkFlow` ganha as regras do critério 1, e `ask_review` de um fluxo com `deliver` leva a ele, e não a `delivered` |
| shared code | `toReviewerInfo`, em `proof-report.ts`, só diz `entregue assim por você` se o passo anterior ao fim foi da pessoa; com `deliver` no meio, passa a valer a resposta dada depois do último `defect` - `report.ts` e `delivery` |
| shared code | os avisos que listam nomes sem limite passam a mostrar até 5, no `status` e no texto - `readNotices`, em `proof-report.ts` |
| shared code | `failed` com `changed_after_proof` passa a vir também de dentro de um passo, e o fecha, para a prova contar como visita nova - `state.ts`; o `status` não aponta log de um passo `deliver`, que não tem um - `report.ts` |
| shared code | `endRun` continua comparando a cópia com a prova depois de a branch existir - `conductor.ts`, `cli.ts`; o critério 20 diz o que acontece se ela mudou nesse meio |
| shared code | na parte B, `published` entra em `TYPES` e `AFTER_END`, em `journal.ts`, sem mudar estado nem lugar na lista - `state.ts`, `cli.ts`; `checkProof` só aceita hoje um passo com `accepts`, e só vindo de `inconclusive` ou `environment`: isso passa a valer só para `"unproven"` |
| docs | o commit da spec muda o `docs/design.md`: a seção Entrega, o trecho do fluxo, o default que ela tinha em aberto e a frase de que falta o teste com o Claude de verdade. No fim, o README e a tabela de critérios em `docs/criterios-entrega.md`; `docs/ticket.md` ganha `## Delivery` |

```mermaid
erDiagram
  RUN ||--o{ DELIVERY : "produz"
  DELIVERY ||--|| COMMIT : "é"
  DELIVERY ||--|| TEXT : "traz"
  DELIVERY ||--o| PULL_REQUEST : "vira, se a pessoa pede"
  TICKET ||--|| PROMISE : "traz, em Delivery"
```

New: `Delivery`, no evento do passo; o texto, em `entrega.md`; o commit e a branch, no repositório da pessoa; `PullRequest`, no evento `published`. One-way constraints: um commit tem a árvore de uma prova (door 2); uma branch é anunciada antes, criada uma vez e nunca movida (doors 2 e 4).

```mermaid
stateDiagram-v2
  [*] --> provada : passed ou accept, e a revisão
  provada --> na_branch : deliver, base parada ou fluxo sem base_changed
  provada --> provada : base_changed, prova outra vez
  provada --> em_pergunta : conflict, ou a base andou pela terceira vez
  em_pergunta --> na_branch : as_is
  em_pergunta --> [*] : cancelada, sem branch
  na_branch --> entregue : ended
  na_branch --> provada : a cópia mudou antes do fim, prova e branch novas
  na_branch --> [*] : cancelada, e o status mostra a branch
  entregue --> publicada : publish
  entregue --> entregue : a pessoa apaga ou move a branch, e publish recusa
  publicada --> [*] : a pessoa junta ou fecha
```

## Surface

None - nenhuma rota de rede. Comandos:

- `ovenbird check` e `run`: conferem também as regras da entrega
- `ovenbird status`: mostra a branch, os avisos e o texto da entrega
- `ovenbird publish <execução> [<dono/repositório>] [--into <branch>]`: parte B; sem o repositório, só mostra o que iria

Saída 0: feito, ou já estava. Saída 1: recusado, com o motivo no stderr. Saída 2: argumentos errados.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Passo de entrega | `"deliver":{"kind":"script","deliver":"branch","next":{"done":"delivered"}}`; na parte B, um projeto que queira refazer a prova usa `"next":{"done":"delivered","base_changed":"prove_old","conflict":"ask_base"}`, com `"ask_base":{"kind":"person","accepts":"old_base","question":"...","next":{"as_is":"deliver","cancel":"cancelled"}}`; só `as_is` tem nome fixo | entregar sempre que o fluxo acaba, sem passo: um projeto que só quer o arquivo ganharia branches, e a base que andou não teria para onde ir. Um campo `delivery` no projeto, como dizia o design: o caminho até a entrega é do processo, e publicar virou comando (door 5) |
| 2. Branch e commit | um commit só, filho do commit em que a prova rodou, na branch `ovenbird/<execução>-<título em minúsculas, sem acento, com - entre as palavras, até 40 letras>`; nome ocupado ganha `-2`, `-3`; autor e quem grava são a identidade do git da pessoa naquele repositório; a última linha da mensagem é `Ovenbird-Run: <execução>` | mover a branch numa segunda entrega: se ela estiver aberta, a pasta da pessoa pareceria mudada. Um autor próprio, como `Ovenbird <...>`: pede um endereço que não existe, e quem responde pelo merge é a pessoa; a última linha já diz de onde veio |
| 3. O que o ticket promete | `## Delivery`, com `- title: <assunto do commit e do PR, numa linha>`, `- changes: <o que muda para quem usa>` e `- check: <como conferir à mão>`; os dois últimos podem ter mais linhas, recuadas | um modelo escrever isso no fim: ele descreveria o que acha que fez, e a pessoa só veria depois. Tirar tudo do título e dos casos: o título de um defeito diz o problema, e um caso como `chamar frete(100)` não é algo que se confira à mão |
| 4. Eventos e texto | antes de criar a branch, `{"type":"branching","step":"deliver","branch":"ovenbird/p20xza-frete-gratis","commit":"<sha>","base":"<sha>"}`; em `step_finished` com `done`, `data.delivery` é `{"branch":"...","commit":"<sha>","base":"<sha>","from":"refs/heads/main","moved":{"how":"ahead","commits":3,"conflicts":["src/frete.js"]},"attention":[{"file":"db/migrations/7.sql","why":"dados"}]}`, em que `moved` falta se a base não andou, `how` é `ahead`, `rewritten` ou `gone`, e `conflicts` falta se não deu para conferir; na parte B, com `base_changed`, `data.base` é o commit novo; `run_created` ganha `"from":"refs/heads/main"`, ausente quando não há branch por trás; o texto fica em `entrega.md`, na pasta da execução | o texto num arquivo do projeto: mudaria a árvore depois da prova. Só na mensagem do commit: não cabe a evidência. Só um evento no fim do passo: uma queda no meio deixaria uma branch que ninguém mostra |
| 5. PR | `ovenbird publish p20xza dono/loja`; grava `{"type":"published","repository":"dono/loja","into":"main","url":"https://github.com/dono/loja/pull/7"}` | o fluxo abrir o PR sozinho, como o design previa: o envio dispara o CI com os segredos do repositório sobre um código que ninguém leu, e num repositório público não tem volta |

- Nothing else in this change is hard to reverse

O fluxo de `examples/entrega` é o de `examples/prova` com estas diferenças. Quem não quer refazer a prova quando a base anda tira `base_changed`, `conflict` e o passo `ask_base`:

```json
{
  "review": { "next": { "clean": "deliver", "skipped": "deliver", "defect": "plan", "repeated": "ask_review" } },
  "ask_review": { "next": { "deliver": "deliver", "fix": "plan", "change_ticket": "approve", "cancel": "cancelled" } },
  "deliver": { "kind": "script", "deliver": "branch", "next": { "done": "delivered", "base_changed": "prove_old", "conflict": "ask_base" } },
  "ask_base": {
    "kind": "person", "accepts": "old_base",
    "question": "A base mudou, e a prova não vale para ela. Entrega na base em que a prova rodou?",
    "next": { "as_is": "deliver", "cancel": "cancelled" }
  }
}
```

## Criteria

No nome dos testes, o critério 4 desta spec é `D4`. "Agente" nos testes é o programa de mentira da Agente. "Base" é o commit em que a última prova rodou; "a base andou" quer dizer que a branch de onde a execução partiu aponta hoje para outro commit.

**Parte A**

### S1: A mudança provada vira uma branch (P1)

A pessoa volta e encontra a branch pronta no repositório dela.

**Acceptance Criteria**

1. IF um fluxo com `deliver` quebra uma das regras abaixo THEN `ovenbird check` SHALL recusá-lo com uma linha por erro e o nome do passo
   - há um só passo `deliver`, com o valor `"branch"`, sem nenhum outro campo além de `next`, num fluxo com prova; `next` só tem `done` e, juntos, `base_changed` e `conflict` (critério 29)
   - `next.done` leva a `delivered`, e nenhum outro passo ou veredito leva a `delivered`: um `ask_review` que ainda responde `deliver` → `delivered` é recusado
   - fluxo sem `deliver` → vale como hoje, e termina em `changes.patch`
2. WHEN a execução chega ao passo `deliver` THEN the system SHALL criar no repositório da pessoa uma branch nova com um commit só, filho da base, e terminar em `delivered` sem chamar nenhum modelo
   - `changes.patch` continua sendo gravado, e dá a mesma árvore
   - título `Frete grátis a partir de R$ 100` na execução `p20xza` → `ovenbird/p20xza-frete-gratis-a-partir-de-r-100`; título sem nenhuma letra comum, como `修正` → `ovenbird/p20xza`
3. IF a cópia não é a que foi provada quando o passo começa THEN the system SHALL marcar `failed` com `changed_after_proof`, sem criar commit nem branch, e `resume` SHALL voltar ao passo `"prove": "new"`
   - a árvore do commit é lida de volta e comparada antes de a branch existir; diferente → `delivery_failed`, e nenhuma branch
4. The system SHALL deixar como estavam as outras branches, a pasta aberta, o que está preparado para commit e o que a pessoa ainda não guardou, e não falar com a rede
   - arquivo mudado e não guardado, commit preparado, `main` aberta → iguais depois da entrega
5. IF já existe uma branch com o nome escolhido THEN the system SHALL usar o mesmo nome com `-2`, ou o primeiro número livre, e nunca mudar a que existe
   - a branch foi criada por esta execução, com a mesma árvore, a mesma base e a mesma mensagem → é ela a entrega, e nada novo é criado
6. WHEN the system cria o commit, cria a branch ou procura conflito com a base THEN it SHALL não rodar gancho, filtro, assinatura nem programa de juntar arquivos configurado pela pessoa, e gravar autor e data com a identidade do git daquele repositório
   - `commit.gpgsign` ligado → commit sem assinatura, sem esperar senha
   - o agente deixou um `.gitattributes` que escolhe um programa configurado pela pessoa, ou ela tem `merge.default`, `.git/info/attributes` ou `attr.tree` → nenhum roda
   - a procura de conflito segue os atributos do commit atual da branch de partida, e nunca os da cópia → arquivo com `-merge` mudado nos dois lados é conflito; com programa próprio, também
7. IF falta algo para entregar THEN `ovenbird run` SHALL sair com 1 antes de criar a execução, com uma linha por problema
   - sem nome ou email no git → `não sei em nome de quem gravar o commit em <repositório>; diga com: git -C <repositório> config user.name "<seu nome>"`, e o mesmo com `user.email`
   - há uma branch chamada `ovenbird` → `já existe uma branch chamada ovenbird em <repositório>, e o git não aceita outra que comece por ovenbird/; troque o nome dela`
   - algum `.gitattributes` do commit de partida, em qualquer pasta, ou o `.git/info/attributes` do repositório usa `filter`, como o do Git LFS → não impede o `run`, que avisa no stderr, assim como o `check`, `aviso: este projeto usa filtro do git (<nomes>); se a mudança criar ou alterar um arquivo assim, a entrega para sem criar a branch, e ovenbird cancel grava a mudança em changes.patch; se o ticket precisa disso, use um fluxo sem deliver`

### S2: O ticket diz o que vai mudar (P1)

A pessoa aprova a promessa junto com os critérios, numa parada só.

**Acceptance Criteria**

8. IF o fluxo tem `deliver` e o ticket não traz `## Delivery` completa THEN `ovenbird run`, `ovenbird check` e a resposta que muda o ticket SHALL recusá-lo com o que falta e o número da linha
   - falta a seção, falta ou repete um dos três campos, campo vazio ou desconhecido, `title` com mais de uma linha ou mais de 100 letras, `changes` com mais de mil, `check` com mais de duas mil, linha que não é campo nem continuação → um erro cada
   - um dos três traz a pasta pessoal ou a do repositório → recusado, porque o texto pode ser publicado
   - um deles abre um comentário com `<!--` e não o fecha → recusado, porque no GitHub ele esconderia o que vem depois, como o que ficou sem prova
   - `check` ou `changes` com um termo que não dá para observar, como `corretamente` → recusado, como em `expected`
   - fluxo sem `deliver` → a seção é texto livre, como hoje
9. WHILE a execução espera a aprovação THEN `ovenbird status` SHALL mostrar as três linhas antes dos critérios, e trazê-las em `ticket.delivery` no `--json`

```
o que você vai receber: <title>
o que muda para quem usa: <changes>
como conferir à mão: <check>
```

### S3: O texto que acompanha a entrega (P1)

Quem abre o texto sabe em três parágrafos se quer a mudança e onde olhar.

**Acceptance Criteria**

10. WHEN o passo `deliver` roda THEN the system SHALL gravar `entrega.md` na pasta da execução, já em disco, antes de criar a branch, com as partes abaixo nesta ordem, e omitir as vazias, menos as três primeiras
11. The system SHALL listar em `O que ficou sem prova` cada item que a pessoa aceitou ou mandou entregar assim, e cada aviso `atenção` que o `status` dá sobre prova e testes, com o texto abaixo, e escrever a linha `Nada` só quando não há nenhum
    - defeito que a revisão confirmou → vem primeiro; depois casos, testes do projeto, falta de revisão, projeto sem testes, prova escrita depois do código, e os avisos
    - item de `checks` que não rodou nenhum teste no código antigo → o aviso que o `status` já dá, então não é `Nada`
    - teste do projeto que já falhava e sumiu ou foi pulado → o `status` só o diz na linha do item, sem `atenção`; aqui ele entra com texto próprio, e não é `Nada`
    - item de `checks` sem relatório, que saiu sem erro → fica em `O que foi provado`, e a linha `Nada` usa a segunda forma, se há também itens com relatório, ou a terceira, se nenhum tem
12. IF a pessoa abre só o commit THEN ela SHALL achar na mensagem `title`, `changes`, `Como conferir:` com `check`, e `Sem prova: nada`, `Sem prova: nada; em <k> de <m> comandos de teste do projeto, só o código de saída foi comparado` ou `Sem prova: <n> itens, no texto da entrega <execução>`, uma linha vazia e a linha `Ovenbird-Run`, e nada escrito por agente, por programa ou por nome de teste
    - `<k>` e `<m>` contam itens de `checks`, e não testes: `<m>` são todos, e `<k>`, os sem relatório
    - linha do ticket que começa com `#` → continua na mensagem
13. The system SHALL escrever no texto o que veio de agente, de programa, de nome de teste ou de arquivo sempre como código, numa linha, com cada valor cortado em 200 letras, dizendo quem disse quando é relato, e no máximo 20 itens por lista, com `e mais <n>`
    - resposta de um programa com `@alguem`, `Closes #1`, crases, `</details>` ou quebra de linha → aparece dentro do código, e não sai dele
    - uma frase que o `status` já monta → entra inteira, num código só, com os cortes que o `status` faz; os dois avisos que hoje listam nomes sem limite, `isto mudou na cópia…` e `este mesmo código falhou…`, passam a mostrar até 5, cada um cortado em 200 letras, com `e mais <n>`
    - o que está em `## Delivery` → vai como a pessoa escreveu, inclusive `Closes #12`
    - pasta pessoal, da execução ou do repositório em qualquer outro texto → `~`, `<execução>` e `<repositório>`, também colada numa opção como `-I` ou numa cor do terminal; o pedaço de uma que chegou cortada some; o caminho da evidência só aparece no `status`

Conteúdo de `entrega.md`, com as partes variáveis entre `<>`. Com um só, as frases concordam: `o caso do ticket passou`, `1 tentativa`, `1 item`. No aviso do critério 15, os nomes também vêm como código:

```
# <title>

## O que mudou para quem usa

<changes>

Texto do ticket, aprovado antes do código. O que foi provado são os casos, mais abaixo.

## Como conferir à mão

<check>

## O que ficou sem prova

Nada: os <n> casos do ticket passaram, e <nenhum teste do projeto piorou|nenhum teste dos itens com relatório piorou; `<itens>` saiu sem erro, mas só o código de saída foi comparado, e um teste apagado ou pulado não aparece|os testes do projeto saíram sem erro, mas só o código de saída foi comparado, e um teste apagado ou pulado não aparece>.
- defeito conhecido, entregue assim mesmo em <data>: `<texto>`, disse o revisor; esperado `<esperado>`, <veio `<observado>`|não respondeu|a máquina não conseguiu rodar de novo>
- `<ação do caso>`: <ninguém executa um caso de tela ainda|`<motivo>`, disse quem escreveu a prova|a máquina não conseguiu rodar>; aceito assim em <data>
- testes do projeto, `<item>`: `<o que o status diz, sem a parte do aceite>`; aceito assim em <data>
- testes do projeto, `<item>`: <k> que já falhavam sumiram ou foram pulados: `<nome>`, `<nome>`
- ninguém revisou esta mudança: <a revisão está desligada no projeto|o fluxo não tem revisor|o caminho até a entrega não passou pelo revisor>
- a revisão viu um código que mudou depois dela
- nenhum teste do projeto rodou: não há nenhum configurado
- a prova foi escrita depois do código
- `<texto do aviso do status>`

## Leia com atenção

- `<arquivo>`: <motivo do critério 16>
- <aviso do critério 15>

## O que foi provado

- `<ação do caso>` (<caso>, critério <n>): esperado `<esperado>`; antes <veio `<observado>`|já passava|não respondia>, agora passa
- testes do projeto, `<item>`: `<o que o status diz>`
- revisão: <nenhum defeito confirmado|<k> defeitos confirmados>, quando houve uma

## O que ficou em aberto, e por quê

- `<texto>`, disse o revisor; não segurou a entrega: <motivo que o status dá, ou era só uma observação>
- `<linha do que nunca pode acontecer>`: nada no código a protege, disse o revisor
- `<texto>`, escolha de <passo>, que se desfaz com facilidade

## Como foi feito

- partiu de <`<nome da branch>`|um commit sem branch> (`<12 letras do commit>`), execução `<execução>`
- <n> tentativas, <minutos> min de agentes, [ao menos ]US$ <valor> estimados a preço de API
- modelos: `<modelo>`, `<modelo>`
```

### S4: A pessoa vê o que pede cuidado (P1)

O aviso diz onde olhar primeiro, e não decide por ela.

**Acceptance Criteria**

14. WHEN a execução tem uma entrega THEN `ovenbird status` SHALL mostrar as linhas abaixo depois do estado, e trazer o mesmo em `delivery` no `--json`, e o aviso na área de trabalho SHALL dizer `terminou (delivered): <branch>`, com o final do critério 22 da fatia Conversa
15. IF a base andou quando o passo `deliver` roda THEN the system SHALL avisar no texto e no `status` com uma destas frases, e entregar na base em que a prova rodou
    - `a <branch> andou <n> commits desde <12 letras>, e a prova não os viu; a mudança entra sem conflito`
    - no lugar do fim: `há conflito em <até 5 arquivos>`; ou `não deu para conferir se há conflito`, com um git mais antigo que o 2.41
    - a branch foi reescrita e não contém mais a base → `a <branch> foi reescrita desde <12 letras>, e a prova não viu o que mudou; <o mesmo fim>`; não existe mais → `a <branch>, de onde a execução partiu, não existe mais`
    - `base` do projeto é um commit ou uma tag, ou `HEAD` estava solto → não há aviso
    - `base` é `upstream/main` → vale o que o repositório já tem; the system não busca nada na rede, nem num clone parcial em que falta o conteúdo novo, e aí não deu para conferir
16. WHEN a mudança cria, altera ou apaga um arquivo desta lista THEN the system SHALL marcá-lo em `Leia com atenção` e no `status`, com o motivo, sem diferenciar maiúsculas de minúsculas
    - `dados`: pasta `migration` ou `migrations`, arquivo `.sql`, ou linha nova com `drop table`, `drop column`, `truncate table`, `delete from`, `droptable` ou `dropcolumn`
    - `login ou permissão`: palavra do caminho igual a `auth`, `oauth`, `login`, `password`, `senha`, `permission` ou `permissao`, no singular ou no plural; ou igual a `session` ou `token`, se o caminho ou o conteúdo do arquivo, antes ou depois da mudança, também traz um sinal de acesso (critério 23 da fatia Regras)
    - `atualização automática`: palavra do caminho igual a `updater`, `autoupdate` ou `autoupdater`, ou arquivo `electron-builder.*`
    - `roda sozinho no CI ou na máquina de quem baixa`: pasta `.github`, `.husky`, `.vscode` ou `.claude`, ou arquivo que começa com `.gitlab-ci` ou `azure-pipelines`
    - `muda uma regra do repositório`: um arquivo de regra do critério 1 da fatia Regras, menos o README
    - palavra do caminho: `src/AuthToken.cs` tem `auth` e `token`; `src/author.ts` não tem nenhuma
17. The system SHALL dizer no README que a marca olha nomes e palavras, que a falta dela não quer dizer que não há risco, e que ela não impede nem libera nada

Linhas do `status`, com as partes variáveis entre `<>`. Das marcas do critério 16 aparecem até 20, com `e mais <n>`. Com a cópia do ticket mexida, a conta sairia errada, e a linha vira `sem prova: veja o texto da entrega; a cópia do ticket mudou, e não dá para contar`. Se a execução não partiu de uma branch local, a terceira é `para juntar: na branch que vai receber a mudança, git merge <branch>`:

```
branch: <branch>, com 1 commit sobre <nome da branch|o commit> <12 letras>
para ver: git -C <repositório> show <branch>
para juntar: git -C <repositório> switch <branch de partida> && git -C <repositório> merge <branch>
texto da entrega: <pasta da execução>/entrega.md
sem prova: <nada|nada; em <k> de <m> comandos de teste do projeto, só o código de saída foi comparado|<n> itens, no texto da entrega>
atenção: <cada linha dos critérios 15 e 16>
```

### S5: Cair e cancelar (P1)

Nenhuma queda deixa uma branch perdida nem duas entregas.

**Acceptance Criteria**

18. IF o condutor morreu durante o passo `deliver` THEN `ovenbird resume` SHALL terminar a entrega com uma branch só, em qualquer ponto em que a queda tenha sido
    - morto depois de criar a branch e antes do fim do passo → a mesma branch; a pessoa já fez um commit em cima dela, ou a cópia mudou → outra, com `-2`, e a primeira aparece como no critério 20
19. IF o repositório não aceita a branch, por falta de disco, de permissão ou por uma trava do git, THEN the system SHALL marcar `failed` com `delivery_failed` e a mensagem do git, guardar a cópia, e `resume` SHALL tentar só a entrega outra vez, sem repetir prova nem revisão
    - a mudança cria ou altera um arquivo que passa por um filtro do git, pelos atributos do commit de partida, pelos da própria mudança ou pelo `.git/info/attributes` do repositório → o mesmo motivo, com o arquivo e `para ficar com a mudança: ovenbird cancel <execução>, depois git -C <repositório> apply <pasta da execução>/changes.patch, e só então git add e git commit; não use apply com --index nem --cached, que gravariam o conteúdo sem o filtro`; nenhuma branch, e a mudança provada não se perde
    - um arquivo assim que a mudança não toca, ou que o git ignora → não impede a entrega
20. IF a execução termina ou para depois de a branch existir THEN `ovenbird status` SHALL continuar mostrando a branch
    - cancelada nesse instante, ou morta nele e depois cancelada → `cancelled`, com `branch: <branch>, criada antes do cancelamento; para apagar: git -C <repositório> branch -D <branch>`; the system não apaga
    - parou no meio do passo, com a branch já criada → `branch: <branch>, criada antes da parada; para terminar: ovenbird resume <execução>`
    - a cópia mudou entre a branch e o fim → `failed (changed_after_proof)`; depois do `resume` e da prova, a entrega é outra branch, e a linha `branch anterior: <branch>` mostra a primeira
    - anunciada nos eventos e nunca criada, ou já apagada pela pessoa → não aparece; numa entrega, `branch: <branch>, que não existe mais no repositório`
    - o repositório não pode ser lido, como num disco desmontado → `branch: <branch>, e não deu para conferir se ela ainda existe em <repositório>`; a lista e as outras execuções aparecem como sempre
21. WHEN a execução termina em `delivered` num fluxo com `deliver` THEN `changes.patch`, o commit da branch mostrada e a última prova SHALL ter a mesma árvore

### S6: Pronto para usar num projeto de verdade (P1)

Um exemplo que roda, e o que falta escrever para o primeiro projeto.

**Acceptance Criteria**

22. WHEN o exemplo `examples/entrega` roda com o Claude de mentira THEN the system SHALL ir de `run` a `delivered`, e a branch SHALL fazer passar o caso que falhava na `main` do exemplo
    - `examples/entrega/testar.sh` faz o mesmo com o Claude de verdade, só quando a pessoa chama, pede Enter antes e diz o gasto máximo; `npm test` nunca gasta
    - `npm run sabotage` traz ao menos uma sabotagem para cada linha de `Must never`
23. The system SHALL trazer no README a seção `Usar num projeto seu`, com os arquivos a escrever, o que pôr em `protected`, `readonly`, `checks` e `review`, e o comando que confere tudo sem gastar, e dizer que o teste da Prova com o Claude de verdade passou uma vez, em 2026-12-26, e o que ele não mostrou
    - o commit não passa pelos ganchos do projeto, como `pre-commit` e `commit-msg` → o README manda pôr em `checks` o que eles conferem
    - o README explica `ovenbird publish`, e diz que, num fluxo sem `base_changed`, uma base que andou só gera aviso

**Parte B**

### S7: O PR só com o comando da pessoa (P2)

Ela lê o texto, escreve para onde vai, e o PR aparece com ele.

**Acceptance Criteria**

24. WHEN a pessoa executa `ovenbird publish <execução>` THEN the system SHALL mostrar branch, título, o que ficou sem prova, os avisos, onde está o texto e os repositórios do GitHub que são remotos do projeto, com o comando completo de cada um, e não enviar nada
    - com `aviso: o repositório é público` para cada um que o `gh` disser que é
25. WHEN a pessoa executa `ovenbird publish <execução> <dono/repositório>` THEN the system SHALL mostrar o mesmo que o critério 24, enviar só a branch e só a esse repositório, abrir nele um PR para a branch de mesmo nome da de partida, com `title` no título e `entrega.md` como está no corpo, gravar `published` e imprimir o endereço
    - o remoto tem mais de um endereço de envio, ou `push.followTags` está ligado com uma etiqueta que ainda não foi → nenhum outro repositório recebe nada, e a etiqueta não vai
    - execução que partiu de `upstream/main` → o PR vai para a `main` do repositório escrito, e não para o `upstream`; `--into <branch>` escolhe outra, e é obrigatório quando não há branch de partida
    - depois disso, `status` mostra `PR: <endereço>`, e avaliação, estado e `stats` ficam iguais
26. IF algo impede o PR THEN the system SHALL sair com 1, dizer o motivo e não enviar nada
    - execução que não é `delivered`, sem branch, já recusada em `review`, com a branch apagada ou com outro commit em cima, com `entrega.md` apagado
    - `<dono/repositório>` que não é um remoto do projeto → lista os que são; sem `gh`, ou sem login nele → o comando que resolve
    - `entrega.md` passa de 65 mil letras → `o texto passa do que o GitHub aceita; encurte <arquivo> e repita`
    - a branch de destino não existe lá → `a branch <branch> não existe em <dono/repositório>; escolha outra com --into`; não contém a base → `o PR levaria também <n> commits que não são desta entrega`; se não dá para contar, `atualize antes com: git -C <repositório> fetch <remoto>`
    - o gancho `pre-push` da pessoa recusa → a saída dele aparece
27. IF a branch já existe no GitHub com outro commit, e nenhum PR dela existe, THEN the system SHALL recusar sem forçar
28. IF um PR dessa branch já existe naquele repositório, aberto ou fechado, THEN the system SHALL imprimir o endereço dele, gravar `published` se faltava, sem enviar nada nem abrir outro
    - publicada em dois repositórios → `status` mostra os dois PRs
    - esta conferência vem antes das outras: a branch local já apagada, a entrega recusada em `review` ou um commit a mais feito no PR não a impedem
    - caiu a rede depois do envio e antes do PR → o mesmo comando, repetido, abre o PR
    - dois `publish` ao mesmo tempo → um faz, e o outro sai com 1

### S8: A prova roda de novo se a base andou (P2)

O que chega à pessoa foi provado no código que ela tem hoje.

**Acceptance Criteria**

29. IF um fluxo usa `base_changed`, `conflict`, `as_is` ou `"accepts": "old_base"` fora destas regras THEN `ovenbird check` SHALL recusá-lo com o nome do passo
    - `base_changed` e `conflict` vêm juntos ou nenhum; `base_changed` leva a `"prove": "old"`; `conflict` leva ao passo com `"accepts": "old_base"`, e só ele; `as_is` leva a `deliver`
    - a volta por `base_changed` não é uma repetição sem limite: o próprio passo a encerra (critério 33)
    - `run` com um git mais antigo que o 2.41 e um fluxo assim → recusado, com a versão que falta
30. WHEN a base andou e a mudança entra sem conflito THEN the system SHALL levá-la para a base nova e rodar de novo a prova no código antigo, os testes do projeto na base nova e a prova no código novo, sem chamar testador, planejador nem implementador se tudo passar
    - o revisor, se ligado, é chamado de novo, porque o código que ele viu mudou; o gasto entra no mesmo limite
    - o defeito não aparece mais na base nova → `not_reproduced`, e a pessoa é chamada; algo passou a falhar → `failed`, e volta ao planejador como sempre
    - um aceite sem prova dado antes → é perguntado de novo
    - a base nova passou a ignorar um arquivo da mudança → ele continua nela
    - os testes do projeto não rodam na base nova → `failed (checks_broken)`, com o commit; a mudança provada volta para a base anterior, e `resume` tenta a entrega outra vez, na branch como ela estiver; na segunda falha no mesmo commit, o `resume` seguinte pergunta, com `os testes do projeto não rodam na <branch>, no commit <12 letras>`
    - arquivo protegido que mudou na base → não conta como mudança do agente
31. WHEN a prova passa na base nova THEN the system SHALL criar o commit em cima dela, e o texto SHALL trazer o que os casos mostraram nela
32. IF o condutor morreu enquanto a mudança ia para a base nova THEN `ovenbird resume` SHALL terminar a mudança de base, sem perder o trabalho do implementador e sem entregar algo que a base nova ainda não provou
    - `cancel` nesse meio grava a mudança para a base nova; se nem isso dá, por falta de disco, a execução não é encerrada, e o motivo diz que a mudança continua guardada
    - o ticket mudou nesse meio → a mudança da versão antiga é guardada para a base nova, sem desfazer nada dela
33. IF há conflito, ou a base andou pela terceira vez na mesma versão do ticket, THEN the system SHALL perguntar à pessoa, sem provar de novo, e `as_is` SHALL entregar na última base provada, com o aviso do critério 15
    - a base voltou a ficar parada depois de duas provas refeitas → entrega sem perguntar
    - a base nova já tem a mudança → `a <branch> já tem esta mudança, e não sobrou nada para provar nela`; tem `.ovenbird` → `a <branch> agora tem .ovenbird, que é o lugar da prova`; levou um arquivo da mudança para um lugar protegido → `a mudança não entra inteira em <branch>: ela perderia <até 5 arquivos>`
    - um conflito sem arquivo, como uma pasta que a base dividiu em duas → é conflito, com o nome da pasta
    - a branch de partida não existe mais → não há onde provar: entrega na base provada, com o aviso do critério 15
    - `passo anterior:` diz `a mudança dá conflito com <branch> em <até 5 arquivos>`, `a <branch> andou de novo depois de duas provas refeitas`, `não deu para conferir se a mudança entra em <branch>`, quando o git não sabe juntar as duas ou, num clone parcial, falta aqui o conteúdo da base nova, ou uma das frases que estão acima, neste critério e no 30; as tentativas e a pergunta sobre a premissa do ticket não aparecem, porque não é um limite do trabalho
    - o código muda depois do `as_is` → a escolha cai

## Contradictions found

| Where | What does not match | What this spec does |
| --- | --- | --- |
| design, Entrega: `Project.delivery` é branch ou PR | o PR sai sozinho no fim da execução | o PR é um comando (Q3); o campo não existe, e o passo `deliver` diz que há branch |
| repasse, "O resultado da verificação é lido antes do push" | não diz por quem | pelos dois: `publish` só envia uma execução `delivered`, e mostra o que ficou sem prova e os avisos antes de enviar (critérios 24 a 26) |
| design, trecho do fluxo | `base_changed` leva à prova no código novo, e `conflict` a `ask_work`, cujo `continue` é o planejador | `base_changed` leva à prova no código antigo, porque os testes do projeto e o defeito precisam ser vistos na base nova; `conflict` oferece entregar na base provada, e nenhum agente resolve conflito (Q4) |
| design, `Texto da entrega` na branch ou no PR | na branch não cabe um arquivo sem mudar o que foi provado | as partes que decidem vão na mensagem do commit, e o texto inteiro fica na execução e no PR (critério 12) |
| issue 1, "Ordem", item 2 | põe `review` e as medidas em Entrega | já estão na `main`, pela Avaliação; daqui sai só o texto |
| issue 1 e Avaliação, `Out of scope` | o último critério de aceite da issue sai daqui, mas a Avaliação, aprovada, diz que ela só fecha com o banco de prova | o PR cita a issue sem `Closes`; falta nela a medida do gabarito, que é da fatia Banco de prova |
| Fluxo, critério 9 | recusa todo ciclo sem pessoa que `max_visits` não limita, e cita `deliver` → `prove` → `deliver` | vale para qualquer outro passo; só a saída `base_changed` conta como limitada, porque o próprio passo a encerra na terceira vez (critério 33) |
| Agente, critério 5 | o repositório da pessoa continua com "a mesma branch, os mesmos arquivos e os mesmos objetos" | vale até o passo `deliver`, que acrescenta um commit e uma branch, e nada mais |
| README e design | dizem que a Prova nunca rodou com o Claude de verdade | corrigido nesta fatia, com o que aquela execução não mostrou; o roteiro da Agente, `docs/teste-agente.md`, continua por rodar |
| repasse do dono do projeto, "migração sempre pede merge humano" | todo merge já é humano | a migração é marcada (critério 16), e código e migração saem no mesmo commit, porque a entrega é um commit só |

## Out of scope

| Excluded | Why |
| --- | --- |
| Merge automático | dez aceites seguidos abrem a conversa, e a marca do critério 16 já fica pronta para ela |
| Agente resolver conflito com a base | com uma execução por vez é raro; volta com a fatia Paralelo |
| PR de um repositório copiado para o original | é falar com outra pessoa; o texto fica pronto para ela mandar com `gh pr create --body-file` |
| GitLab, Azure DevOps e GitHub Enterprise | quando um projeto precisar; a branch e o texto já servem |
| Buscar a base na rede | a pessoa decide quando atualizar o repositório dela |
| Entregar arquivo do Git LFS ou cifrado por filtro | o filtro é um programa que rodaria sobre um arquivo do agente; a mudança sai em `changes.patch` depois do `cancel`, e a pessoa faz esse commit com o filtro dela |
| Marcar à mão outros arquivos delicados no projeto | a lista do critério 16 vem primeiro; vira campo do projeto se faltar |
| Conferir que `changes` promete só o que os casos provam | exigiria entender o texto; ele vai com a linha que diz de onde veio, e a pessoa o aprova ao lado dos casos |
| Assinar o commit | pediria senha a um programa sem terminal; quem quiser assina ao juntar |
| Rodar os ganchos de commit do projeto | seria código do repositório fora da caixa; o que eles conferem vai em `checks` |
| Apagar branches de entregas recusadas ou já juntadas | são da pessoa; o `status` dá o comando |
| Um comando que cria os arquivos de um projeto novo | o README ensina (critério 23); vira comando se incomodar |
| Avaliar de dentro do PR | `ovenbird review` continua sendo o registro |
| Issue 3, os testes fracos da Fluxo | correção própria, fora de fatia |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Dividir em duas partes (Q1) | não dividir: A e B saem juntas, num PR só, com a A construída primeiro | o dono do projeto não viu vantagem em separar; o custo é que o primeiro uso num projeto dele espera a B | y |
| Quem escreve o começo do texto (Q2) | o ticket, em três campos que a pessoa aprova junto com os critérios | não gasta, e ninguém afirma o que não foi aprovado; custa três linhas a mais por ticket, e um ticket antigo precisa delas para usar este fluxo | y |
| Quem abre o PR (Q3) | só a pessoa, com `ovenbird publish <execução> <dono/repositório>` | enviar dispara o CI sobre código que ninguém leu, e num repositório público não tem volta; custa um comando por entrega, e o CI só começa nele | y |
| O que fazer quando a base andou (Q4) | na parte B, refazer a prova até duas vezes e chamar o revisor de novo; na terceira, ou em conflito, a pessoa entrega na base provada ou cancela | é o que o design pede; custa mais uma chamada do modelo forte a cada vez, dentro do limite do ticket. Quem não quiser usa o fluxo da parte A | y |
| Em nome de quem fica o commit (Q5) | da pessoa, com a última linha `Ovenbird-Run: <execução>` | quem junta responde por ele, e a linha diz de onde veio; num repositório público, qualquer um vê essa linha | y |
| Até onde a fábrica vai sozinha, e o que nunca pode acontecer (Q6) | para na branch, com merge sempre humano, e as linhas de `Must never` | confirma o default que o design deixou em aberto | y |

**Open questions:** none

- Um texto do ticket com `@nome` ou `Closes #12` vai ao commit e ao PR como a pessoa escreveu, e pode avisar alguém ou fechar a issue: ela o aprova antes de tudo.

## Answers

O dono do projeto aprovou a spec em 2026-12-26. Antes de responder, ele disse: "Não vi vantagem em fazer apenas a parte A primeiro. Qual seria o problema em fazer A e B?"

- Q1 dividir a fatia: "Construir A e B" - criteria 1, 23 / Assumptions
- Q2 o começo do texto vem do ticket: "Construir A e B" - criteria 8, 9, 10, 12 / Assumptions
- Q3 o PR só sai com o comando da pessoa: "Construir A e B" - criteria 24, 25, 26, 27, 28 / Assumptions
- Q4 a base que andou refaz a prova até duas vezes, e depois chama a pessoa: "Construir A e B" - criteria 15, 29, 30, 31, 32, 33 / Assumptions
- Q5 o commit fica no nome da pessoa, com `Ovenbird-Run`: "Construir A e B" - criteria 6, 12 / Assumptions
- Q6 a fábrica para na branch, o merge é humano, e o que nunca pode acontecer são as linhas de `Must never`: "Construir A e B" - criteria 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 15, 16, 17, 18, 19, 20, 21, 24, 25, 27, 28, 30, 31, 32, 33

## Differences from the source

None - o design não traz tela

## Sources

- código lido para a spec: `main` f2c60ea, com as cinco fatias - binding - o que já existe e onde a Entrega encaixa
- `docs/design.md`, fatia Entrega, decisões D5 e D7, escopo e ordem das fatias - binding - comportamento e contratos
- [issue 1](https://github.com/mrpaiva/ovenbird/issues/1) - binding - o que a entrega diz no começo
- `.specs/features/prova/plan.md` e `.specs/features/avaliacao/plan.md`, `Out of scope` - binding - o que elas deixaram para cá
- repasse do dono do projeto de 2026-12-25, linha Entrega - binding - migração junto do código, lista do que ficou aberto, verificação lida antes do envio
- [issue 1838 do zeroshot](https://github.com/the-open-engine/zeroshot/issues/1838) - binding - um campo ruim do PR parava trabalho já revisado; por isso publicar fica fora da execução
