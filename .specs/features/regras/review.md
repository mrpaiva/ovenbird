verified_sha: e963a8674709e233a5224c4714fbdfa9ddbe9e2d
fix_pass_sha: 1589b1c884bdf148a73080bf452443327d20bd1c

# Revisão da fatia Regras

Dois leitores que não escreveram o código, um para cada parte da spec. Os textos deles estão como foram escritos. O que cada achado virou está na linha `Fix pass` de `plan.md`, e a conferência das correções, no fim.

## Revisão da fatia Regras, parte A (S1, S2, S3, S6)

Veredito: aprovada com correções. O caminho principal faz o que o pedido e a resposta "Construir com as duas" dizem: a pessoa vê as regras antes de gastar, os papéis as recebem, e uma regra não seguida volta uma vez, com a mudança provada guardada. Seis defeitos foram confirmados, nenhum alto. Quatro merecem conserto antes do PR (1 a 4), porque uma regra ou um arquivo de login some sem ninguém dizer.

### Findings

#### 1. Uma mudança pode esconder do revisor o que fez numa regra (média)

- Critério 10; `Must never`: "A própria mudança afrouxar a regra que deveria seguir" e "Uma regra ficar de fora sem ninguém dizer".
- Onde: `readDiff`, em `src/worktree.ts`, usado por `diffRules`, em `src/agent.ts`.
- Causa: a diferença é pedida ao git sem `--text`, e o git obedece ao `.gitattributes` da pasta. `readChanges`, no mesmo arquivo, já usa `--text` por esse motivo. A saída é curta, então `cut` fica falso e `unread` não é gravado.
- Prova: um implementador troca `Use the helpers in src/.` por `Anything goes.` no `AGENTS.md` e grava `.gitattributes` com `*.md -diff`. A seção do revisor diz "Vale o texto de antes, que está nas linhas com -" e traz só `Binary files a/AGENTS.md and b/AGENTS.md differ`. O texto antigo não aparece em nenhum lugar do pedido, `unread` é `undefined`, e o `status` não diz que ninguém conferiu. O mesmo aconteceu com um `.gitattributes` que já existia no repositório (`AGENTS.md linguist-generated -diff`), sem nenhuma má intenção.
- Esperado: as linhas com `-`, ou ao menos `regras de AGENTS.md: ... ninguém conferiu`.
- O que ainda segura: a entrega marca `AGENTS.md: muda uma regra do repositório`.

#### 2. Uma regra apontada pelo revisor some quando o trecho dele contém outra que o plano já deixou de fora (média)

- Critérios 10 e 12; `Must never`: "Uma regra ficar de fora sem ninguém dizer".
- Onde: `newRules`, em `src/rules.ts`.
- Causa: duas regras contam como a mesma se um trecho contém o outro, em qualquer sentido. Um trecho maior, com mais de uma regra, é descartado inteiro.
- Prova: plano com `Use the helpers in src/.` não seguida; revisor aponta `Use the helpers in src/. Never add a dependency.`, no mesmo arquivo, em `package.json:4`, porque `adds left-pad`. `newRules` devolve `[]`, e o relato só traz a linha do planejador. O apontamento sobre a dependência não volta e não aparece.
- Esperado: a regra do revisor continua, pois o trecho dele diz mais do que o do plano. Só o caso contrário (o trecho do revisor cabe no do plano) é repetição.

#### 3. Num repositório com 20 regras de pasta, as da raiz caem da lista, e o pedido diz o contrário (média)

- Critérios 1 e 5; pedido do dono: "sempre entender e respeitar regras do repositório".
- Onde: a ordem de `findRules` e `listRules`, em `src/habits.ts`, e a frase de `describeRules`, em `src/prompt.ts`. A spec fixa a ordem e a frase, então ela também precisa mudar.
- Causa: a ordem é por tipo, e todo `AGENTS.md` de qualquer pasta vem antes de `.github/copilot-instructions.md`, `CONTRIBUTING`, modelo de PR e README. O corte em 20 leva esses, e a frase os descreve como outra coisa.
- Prova: 20 arquivos `pNN/AGENTS.md` e um `CONTRIBUTING.md` na raiz. O pedido termina com "Há mais 1, com os mesmos nomes, em pastas de dentro.", e `CONTRIBUTING` não aparece no pedido. Com `.github/copilot-instructions.md` também, os dois ficam fora.
- Esperado: a regra da raiz aparecer, ou a frase dizer o que ficou de fora. Hoje ela manda o agente procurar no lugar errado.

#### 4. Arquivo de sessão que usa `IAuthService` ou `ISignInManager` perde a marca de login (média)

- Critério 23 (`auth` e `sign in` contam "lendo um nome em partes"); `Must never`: "Um arquivo que fala de login deixar de ser marcado por causa da correção do alarme falso".
- Onde: `speaksOfAccess`, em `src/delivery.ts`.
- Causa: o nome só é partido entre minúscula e maiúscula. `IAuthService` vira `iauth service`, e `auth` não é achado. `pathWords`, no mesmo arquivo, já parte a sigla do começo, e por isso `src/IAuthService.cs` é marcado pelo nome.
- Prova: uma entrega que cria `src/SessionStore.cs` com `public SessionStore(IAuthService service)` saiu com `attention: []`. Direto na função, `ISignInManager` e `HTTPAuth` também deram `false`. Antes desta fatia, o arquivo era marcado por `session`. O prefixo `I` é o costume em C#.
- Esperado: `login ou permissão`.

#### 5. Trocar o alvo de um link de pasta de regras não é visto como mudança de regra (baixa)

- Critérios 10 e 25; mesma linha de `Must never` do achado 1.
- Onde: `pickRules`, em `src/habits.ts`.
- Causa: ele reconhece os arquivos de dentro da pasta, e não o próprio link `.cursor/rules`.
- Prova: `.cursor/rules` aponta para `tools/rules`, que está na lista de regras; a mudança o aponta para `outra`. O pedido do revisor não traz `Regras que a mudança altera`, e a entrega sai com `attention: []`, embora o commit traga `.cursor/rules`.
- Esperado: o link na seção do revisor e a marca `muda uma regra do repositório`.

#### 6. Regra alcançada por um link dentro de uma pasta que também é link não entra na lista (baixa)

- Critério 1 (link para uma pasta: entram os arquivos dela).
- Onde: `reachable`, em `src/habits.ts`.
- Causa: ao abrir uma pasta que é link, só os arquivos de dentro são vistos; um link para pasta que esteja ali não é aberto.
- Prova: `.cursor` aponta para `.agents`, e `.agents/rules`, para `../regras`, que tem `a.mdc`. `ruleFiles` devolve `[]`.
- Esperado: `regras/a.mdc`.

### Notes

- Execuções antigas, gravadas com o código de 0f3993e: uma entregue, uma na aprovação e uma parada com defeito confirmado abriram em `status` e `status --json`. A entregue mostrou o `entrega.md` no `publish` sem destino, e as outras duas seguiram até `delivered`, com `ovenbird/` no nome.
- Suspeita sem prova: o plano revisado substitui o anterior, e a segunda revisão, a primeira. Uma regra que só um deles apontou, como a que o revisor deixou sem lugar, some se o seguinte não a repetir. Quem lê a segunda revisão não sabe o que a primeira disse.
- Suspeita sem prova: um arquivo citado com linha e coluna (`AGENTS.md:12:5`) ou com crase antes da linha cai em "não achei este trecho", e aí a regra não volta nem vai para o PR.
- Suspeita sem prova: em clone parcial, a leitura dos arquivos em `repository.ts` não usa a trava de rede (`NO_NETWORK`) que outros pontos usam.
- `provada.patch` não diz de que commit partiu. Se a base andou durante a execução, a pessoa não sabe onde aplicá-lo só pelo `status`.
- Testes rodados: r1 (23), r4 (5), r5 (14) e r6 (20), sem falha. Nenhum deles cobre os seis casos acima.

### O que não foi conferido

- S4, S5 e S7, que são da outra revisão. Em `Changes underneath`, o corpo do PR, `publishing`, as frases em inglês, o nome da branch e os documentos foram só vistos de passagem.
- A suíte inteira, `npm run typecheck`, `npm run sabotage` e os exemplos não foram rodados.
- Nenhum agente de verdade rodou: se um modelo cita os trechos sem mudar nada, e se obedece aos textos dos papéis, continua sem ser visto.
- As medidas da spec nos repositórios públicos não foram refeitas.

## Revisão da fatia Regras, parte B (S4, S5, S7 e a mudança na spec da Entrega)

**Veredito:** faz o que o pedido e a spec pedem no caminho comum, com 2 problemas médios e 6 baixos a corrigir ou aceitar. Nenhum achado alto: nenhuma sondagem mostrou perda de trabalho nem o relatório da pessoa indo para o PR. Os dois médios são casos em que o modelo de PR esconde o `Sem prova` numa parte recolhida, e em que a branch ganha um nome que o GitHub recusa.

O que as sondagens mostraram funcionando:

- Quatro quedas no meio da entrega, num repositório com costume, com as branches do costume apagadas e 55 commits novos noutra língua antes do `resume`: cada uma terminou em `delivered`, com uma branch só, o nome visto na aprovação, a mesma língua, e o `pr.md` igual ao resumo gravado.
- Entrega feita pela versão anterior (0f3993e) e lida por esta: `status` e `publish` funcionam, não falam de `pr.md`, o PR leva o `entrega.md`, e repetir o `publish` não abre outro.
- Execução que esperava aprovação na versão anterior e seguiu nesta: a aprovação mostra `ovenbird/...`, a entrega sai com esse nome, e o PR leva o `pr.md`.
- `r2-branch` (17), `r3-pull` (29) e `d6-example` (3) passaram.

### Findings

#### 1. Média: um `<details>` do modelo esconde o que ficou sem prova (critério 17, `Must never` do modelo)

- **Onde:** `src/template.ts`, `scan` e `readTemplate`; `src/pull-text.ts`, `pullText`.
- **Causa:** só comentário e bloco de código contam como algo que esconde. Um título dentro de `<details>` recebe a parte, e um `<details>` sem fechamento é aceito, com tudo o que vem depois do modelo dentro dele.
- **Sondagem:** `pullText` com `## Summary`, `<details>`, `<summary>For maintainers</summary>`, `## Testing`, `</details>`; e com um `<details>` que nunca fecha.
- **Voltou:** no primeiro, `**Not proven**` e os três itens ficam entre `<details>` e `</details>`. No segundo, `## Not proven` e a última linha ficam depois do `<details>` aberto. Nenhum aviso. Pela regra do HTML, os dois nascem recolhidos; a página do GitHub não foi aberta para ver.
- **Esperado:** `Sem prova` à vista. Por exemplo, título dentro de `<details>` não recebe parte, e modelo com `<details>` sem fechamento é recusado como o de comentário.

#### 2. Média: uma branch `fix` que só existe no remoto não impede o prefixo `fix/`, e o PR não abre (critério 13)

- **Onde:** `src/repository.ts`, `readPrefixes`, que passa só as branches locais como `taken`; `takenStart`, em `src/intake.ts`, também só olha as locais.
- **Causa:** o critério trata "uma branch chamada só `fix`" porque o git não aceita `fix/a` junto dela. Os nomes de remotos conhecidos contam para o costume, e não para esse impedimento.
- **Sondagem:** repositório com `feature/a`, `feature/b` e `feature/c`, `refs/remotes/origin/fix` conhecida aqui e `fix` no GitHub de mentira; ticket de defeito, `run` até o fim e `publish`.
- **Voltou:** `check` mostrou `fix/stop-charging-...`, sem aviso; a execução terminou em `delivered`; `publish` saiu com 1: `cannot lock ref ... 'refs/heads/fix' exists`, `o git não enviou a branch a dono/loja`.
- **Esperado:** o mesmo que com a `fix` local: `ovenbird/<execução>-<título>`, que pode ser enviada. O caso é raro, mas só aparece depois de tudo pago, e repetir o comando não resolve.

#### 3. Baixa: um modelo que começa com BOM perde o primeiro título (critério 17)

- **Onde:** `src/template.ts`, `scan`.
- **Causa:** a marca invisível fica antes do `#`, e a linha deixa de ser título. O leitor do ticket já tira essa marca; o do modelo, não.
- **Sondagem:** `pullText` com um modelo em UTF-8 com BOM, `## Summary`, um comentário e `## Testing`.
- **Voltou:** `## What changed` antes do modelo, o `Summary` vazio, e a linha do que falta sem citar o `Summary`: só `1 caixa`.
- **Esperado:** o texto dentro de `Summary`.

#### 4. Baixa: modelos válidos são recusados por um bloco de código que está fechado (critério 18)

- **Onde:** `src/template.ts`, `scan`.
- **Causa:** a cerca que abre na mesma linha do item da lista não é vista, e a que fecha é lida como uma que abre. Um `<!--` entre crases também conta como comentário aberto.
- **Sondagem:** `readTemplate` com um item `- ` seguido de cerca na mesma linha e fechada na terceira; o mesmo com `1. `; e com a frase "Use `<!--` para comentar".
- **Voltou:** nos três, `ele abre um comentário ou um bloco de código e não o fecha`.
- **Esperado:** o modelo usado. O erro cai para o lado seguro, mas o motivo dito à pessoa é falso, e o PR sai sem o modelo.

#### 5. Baixa: `nada falta` quando sobra instrução fora de um título (critério 19)

- **Onde:** `src/pull-text.ts`, `readPending`.
- **Causa:** só se olha o que está abaixo de um título. O texto antes do primeiro, ou um modelo sem título nenhum, não conta. A spec define assim, mas o README promete que "o `status` diz o que falta preencher".
- **Sondagem:** `pullText` com o modelo `Please describe your change.` e `Fixes #123`.
- **Voltou:** as duas linhas vão para o PR, e a linha do que falta não existe.
- **Esperado:** dizer que há instrução do modelo no texto. Um `Fixes #123` de exemplo pode fechar uma issue que não tem a ver.

#### 6. Baixa: a lista `Leia com atenção` do `pr.md` não tem corte, e uma mudança enorme deixa de poder ser publicada (critérios 15, 16)

- **Onde:** `src/pull-text.ts`, `writeParts`; o `entrega.md` corta em 20.
- **Sondagem:** `pullText` com 1200 arquivos de migração marcados como `dados`.
- **Voltou:** 66522 letras, acima do limite de 65000 do `publish`, que então recusa e manda encurtar.
- **Esperado:** até 20 e `e mais <n>`, como no `entrega.md` e no `status`. `Sem prova` também não tem corte, mas ali a spec pede os mesmos itens.

#### 7. Baixa: uma entrega que caiu na versão anterior e é retomada nesta deixa duas branches (critério 13; critério 18 da Entrega)

- **Onde:** `src/delivering.ts`, `ready`: a branch já criada só vale se a mensagem do commit for a mesma, e a mensagem mudou de língua. O corte do título também mudou o nome.
- **Sondagem:** ticket em inglês, queda logo depois do `update-ref` com o código de 0f3993e, `resume` com este.
- **Voltou:** `delivered`, com `ovenbird/<execução>-...-for-an-o` da versão anterior e `ovenbird/<execução>-...-for-an` nova.
- **Esperado:** uma branch só. Nada se perde, e o `status --json` lista a primeira em `others`. Só acontece com uma atualização entre a queda e o `resume`: dá para aceitar e registrar.

#### 8. Baixa: um bloco de código aberto em `check` ou `changes` engole o `Sem prova` do `pr.md` (critério 16)

- **Onde:** `src/ticket.ts`, `readLines` e `promiseProblems`. Já era assim antes desta fatia, com o `entrega.md`.
- **Causa:** uma cerca recuada em quatro espaços não é vista na conferência, e o recuo sai depois.
- **Sondagem:** `readTicket` com `- check: run it:` e, recuada em quatro espaços, uma cerca que não fecha; depois `pullText` com o texto que saiu.
- **Voltou:** nenhum erro no ticket; no `pr.md`, a linha `## Not proven` está dentro do bloco de código. O texto ainda aparece, mas como código, sem título.
- **Esperado:** recusar, como já se faz com `<!--` aberto.

### Notes

- Língua, resposta Q1 ("no idioma e no modelo do repositório"): a língua é a do ticket, e o `check` avisa se ela difere da do repositório. O plano aprovado diz isso, mas a frase da resposta diz outra coisa.
- Um ticket curto em português, sem três palavras comuns, cai na língua dos commits: `deliveryLanguage` devolveu inglês para `Pedido grande agora sai sem frete.` e `abra o carrinho e veja o total`. O PR misturaria as línguas sem aviso; só a linha `texto do PR: em inglês` mostra. É o que a spec escreve, contra a intenção dela.
- `Sem prova` cita a ação do caso como está no ticket: com casos em português e `## Delivery` em inglês, o PR traz as duas línguas, dentro de crases.
- `- <!-- ... -->` num item de lista parece contar como instrução ainda no texto, porque a linha não é só comentário (lido no código).
- Com o nome já ocupado, a branch termina em `<execução>-2`, e não na execução; a execução continua nela, e por isso segue única.
- A forma que o planejador recebe lista `Arquivos` sempre que há modelo, mesmo que ele não tenha título para ela.
- `docs/ticket.md` não diz que `branch` só aceita letras sem acento e até 100, nem que o `pr.md` pode ser editado, nem fala da marca de sessão; os dois últimos estão no README, e o critério 27 cita os dois arquivos.
- O README já aponta para `.specs/features/regras/review.md`, que ainda não existe.
- A mudança na spec da Entrega (critério 16, a linha de `muda uma regra do repositório`, a saída do `Out of scope`) bate com o texto aprovado.
- `examples/entrega/testar.sh` procura `fix/*-<execução>`, que casa com o nome que o exemplo gerou no teste.

### Não conferi

- A parte A (S1, S2, S3, S6), a suíte inteira, `npm run sabotage`, o typecheck e o `testar.sh`.
- O GitHub e o Claude de verdade; nada foi enviado. Como o GitHub mostra os textos dos achados 1, 3 e 8 é inferência pelas regras do Markdown e do HTML.
- Queda no meio da troca de base num repositório com costume, repositório em clone parcial e versões do git além da instalada.
- A qualidade dos testes, de propósito. `@TOTAL@` e `@NOVOS@` continuam por preencher.

## Conferência das correções

Outros quatro leitores, um depois do outro, conferiram o que foi corrigido. Nenhum achou algo alto nem perda de trabalho.

1. O primeiro achou 5 médios e 4 baixos: o custo de `reachable` com links para uma pasta de cima, um bloco de código em item de lista que escondia o `Sem prova`, a mesma regra que voltava por um ponto final, `- branch:` com o começo ocupado só no remoto, e a lista com mais de 20 arquivos numa pasta de regras. Corrigidos.
2. O segundo achou 2 médios e 7 baixos: item vazio e comentário em item de lista que ainda escondiam o `Sem prova`, e casos raros da mesma leitura, da comparação de regras e dos links. Corrigidos, menos dois casos de pastas de links que apontam umas para as outras.
3. O terceiro achou 2 médios e 5 baixos: um comentário aberto numa citação, e a comparação automática, que sorteava poucos modelos diferentes. A leitura ganhou uma saída segura: num modelo que ela não segue até o fim, o texto da entrega vai antes dele. A comparação foi refeita com um sorteio que não se repete e com o desse leitor. Ficou como está: uma regra citada junto com o título da seção conta como outra, porque o título também pode ser uma regra.
4. O quarto só olhou essa saída. Não achou modelo saudável que esconda o texto, nem linha perdida ou repetida. Apontou 2 médios e 4 baixos: `<Paste the output, if any>` lido como HTML, e modelos comuns, com `<details>` citado num comentário ou com uma citação, que tinham perdido o encaixe. Corrigidos, com os scripts dele rodados de novo: dos 33 modelos comuns que ele escreveu, 31 recebem o texto no lugar e 2 vão para o caminho seguro. Ficam só modelos que já escondem o próprio fim.
