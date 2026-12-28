verified_sha: 4f4cfeec29e0b0185289f5fd200e3adfb97363a9

# Revisão da fatia Caminho curto

Dois leitores que não escreveram o código, um para cada parte da spec. Os textos deles estão como foram escritos, menos o caminho das sondas nesta máquina, que não ficaram no repositório. O que cada achado virou está na linha `Fix pass` de `plan.md`, e a conferência das correções, no fim.

## Revisão de S1 e S2 (critérios 1 a 12)

**Veredito: não está pronto.** Um defeito alto fere o critério 11 e a primeira linha de `## Must never`. Mais dois, um médio e um baixo, têm conserto pequeno. Fora eles, não achei nas partes que li outro ponto em que o construído contrarie a issue 25 ou as quatro respostas.

### Findings

#### 1. Um risco que aparece depois que a execução saiu do curto não refaz a prova

- **Critério:** 11, e `Must never` 1 ("se só a mudança pronta o mostra, a prova é refeita e a revisão é completa")
- **Severidade:** alta
- **Onde:** `src/proving.ts`, `proveNew` (`state.path !== 'short'` devolve `widened: []`), e `src/state.ts`, `apply`, em `step_finished` (`if (state.path === 'short') leaveShort(...)`)
- **Causa:** a mudança só é comparada com o previsto enquanto o caminho é `short`. Quando a execução passa ao completo por outro motivo (critério 10 ou 12), a prova em vigor continua sendo a do modelo do curto, e ninguém mais procura risco nas voltas seguintes.
- **Sonda:** `sondas-A/p1.test.ts`, com ticket sem risco, `approved_short` e dois caminhos:
  - A: a revisão curta confirma um defeito, e o conserto cria `src/acl.mjs`.
  - B: a primeira mudança toca `src/outro.mjs` e falha na prova; a segunda cria `src/acl.mjs`.
- **Devolveu:** nos dois, `delivered`, com `write_proof` uma vez só e o testador chamado só com `provador-curto`. Em A, o `status` e o `entrega.md` dizem `completo desde review: a revisão confirmou um defeito`, e em B o `status` diz `completo desde prove: src/outro.mjs, fora dos arquivos previstos`. Nenhum cita permissão. A revisão final foi a completa.
- **Esperado:** `write_proof` de novo, com o modelo `provador`, antes da revisão completa, e o motivo `src/acl.mjs fala de permissão (acl)` no `status` e no `entrega.md`. É o que já acontece quando o mesmo arquivo aparece na primeira prova.
- **Direção:** julgar o risco enquanto a prova em vigor tiver sido escrita no curto, e não enquanto o caminho for o curto.

#### 2. O plural de três palavras de dinheiro não trava o curto

- **Critério:** 5, 6 e 11, e `Must never` 1
- **Severidade:** média
- **Onde:** `src/short-path.ts`, `plural` e `WORDS.money`
- **Causa:** `plural` só acrescenta um `s`. `tax`, `currency` e `salary` viram `taxs`, `currencys` e `salarys`. As outras palavras de plural irregular, como `policy`, foram escritas à mão; estas não.
- **Sonda:** `sondas-A/p2.ts`, `suggestPath` com `risk: none` e um arquivo previsto.
- **Devolveu:** `src/tax.ts`, `src/currency.ts` e `src/salary.ts` dão completo, com o curto proibido. `src/taxes.ts`, `src/currencies.ts` e `src/salaries.ts` dão `curto (1 arquivo previsto, 2 casos, nenhum risco)`.
- **Esperado:** completo, com `o curto não vale para este ticket`, nos seis. A mudança pronta usa a mesma lista, então o critério 11 também não os pega.

#### 3. O tempo dos testes do projeto vai para `write_proof`, ou some, quando eles não terminam

- **Critério:** 1 e 2
- **Severidade:** baixa
- **Onde:** `src/times.ts`, `measureTimes` (`own` e `owner`)
- **Causa:** o intervalo é dado ao passo do segundo evento, e só o evento `baseline` diz que eram os testes do projeto. Se eles param por queda, falha ou cancelamento, o segundo evento é `resumed`, `failed` ou `ended`.
- **Sonda:** `sondas-A/p2.ts` e `p3.ts`, com eventos montados à mão e 8 minutos de testes do projeto depois da aprovação.
- **Devolveu:**
  - queda, antes do `resume`: `testes do projeto, antes de começar: ao menos 8 min`. Depois do `resume`, os mesmos 8 minutos aparecem em `write_proof: ao menos 8 min 30 s`, e o testador só trabalhou 30 s
  - falha `checks_broken`: `write_proof: 8 min`, sem o testador ter começado
  - cancelamento: nenhuma linha de tempo, e os 8 minutos somem
- **Esperado:** os 8 minutos em `testes do projeto, antes de começar` nos três casos. O `status` existe para medir o ganho, e aqui ele aponta o passo errado.

### Notes

- `roles/reviewer-curto.md` diz "só nos arquivos que a mudança tocou" e "Não leia o resto do projeto", e o mesmo prompt manda ler os arquivos de regra, dos quais só vai o caminho. Ao pé da letra, a revisão curta não abre o `AGENTS.md`, e o critério 9 pede "regra não seguida". Vi as duas ordens no prompt; o efeito num modelo real não foi testado. Uma exceção para os arquivos de regra resolve.
- A lista de palavras deixa passar textos comuns: "O cliente paga duas vezes", "A loja cobra em dobro", "O valor a pagar sai errado", "Limpar o banco de dados" e "Usuário sem acesso vê o relatório" sugerem o curto. O README avisa que há risco sem nenhuma das palavras, mas `paga`, `pagar`, `cobra`, `cobrar` e `banco de dados` são baratas de incluir.
- Dependência nova dita só no texto do ticket não é lida (`WORDS` não a tem). O critério 5 não pede, e o arquivo de dependência é pego na mudança; a linha de `Must never` é mais ampla.
- `isTest` conta como teste qualquer nome terminado em `Test.<ext>`, como `src/LabTest.tsx`: um arquivo de produção assim não entra nos 3 arquivos, nas 200 linhas nem em "fora dos previstos". Só li, não testei.
- Um teste novo com palavra de risco no nome, como `tests/price.test.mjs`, conta como risco e refaz a prova, embora o critério 10 diga que um teste fora dos previstos continua no curto. É alarme falso, do lado seguro. Só li.
- `DEPENDENCY` não tem `libs.versions.toml`, `setup.py`, `pnpm-workspace.yaml` nem `requirements/base.txt`. Só li.
- Um arquivo previsto que já traz `drop table` ou `delete from` não é marcado na sugestão (`readPlanned` fixa `erases: false`); só uma linha nova na mudança pronta marca. A spec aceita as duas leituras de "lendo também o que há nele".

### O que não foi conferido

- A suíte inteira, que roda em outro processo. Rodei só as minhas sondas.
- S3 e S4, que são do outro leitor, e a linha do preparo dentro de `tempo por etapa` com um ticket gerado de verdade.
- O caminho curto junto com base que mudou no meio (`base_changed`) ou com queda durante a prova refeita: li o código, sem sonda.
- O Claude de verdade, o tempo de 20 minutos e se a revisão curta se limita ao que mudou.


## Revisão de S3 e S4 (critérios 13 a 22), README.md e docs/ticket.md

**Veredito: corrigir antes do PR.** Não achei caminho para gastar além do teto numa chamada, para apagar um ticket ou uma configuração, nem para um ticket gerado levar texto que a aprovação esconda. Os nove problemas abaixo foram confirmados por teste. Os quatro primeiros são os que mais importam: gasto jogado fora, pedido cortado em silêncio e uma aprovação que afirma algo falso.

Sobre as respostas do dono ("Construir com as quatro"): a Q2 (teto de US$ 1,50 mostrado antes, uma segunda leitura) está cumprida, com a falha do achado 4 na soma do gasto. Q1 e Q3 são do outro leitor. A Q4 (20 minutos) não foi medida, e os documentos dizem isso.

### Findings

As sondas estão em `sondas-B/p.test.ts`, e a saída, em `out.txt`, na mesma pasta. Claude e `gh` de mentira.

#### 1. Um campo que começa com bloco de código estraga o ticket, e o comando gasta três chamadas nisso
- **Critério:** 18. **Severidade:** alta
- **Onde:** `src/draft.ts`, `item` (usada por `renderTicket`)
- **Causa:** o texto vai na mesma linha do campo: `- check: ```bash`. Ali a cerca de abertura não é reconhecida, e a de fechamento, recuada na linha dela, é lida como abertura. O resto do arquivo, com `## Scope`, vira bloco de código. O defeito é da montagem do Ovenbird, e não da resposta do modelo.
- **Sonda (P2):** `delivery.check` = "```bash\nnode x.mjs\n```", num ticket de resto válido. Devolveu saída 1, `linha 43: o bloco de código aberto aqui não foi fechado`, três chamadas pagas (US$ 0,90) e `25.rascunho.md`.
- **Esperado:** ticket gravado na primeira chamada. `check` ("como conferir à mão") é o campo em que isso é mais provável. Vale para todo campo que passa por `item`.

#### 2. Um impedimento que nenhum ticket resolve só aparece depois de gastar
- **Critério:** 18, e "Gastar" em Must never. **Severidade:** média
- **Onde:** `src/drafting.ts`, `converse` (`check`), com `takenStart` e `checkTicket` de `src/intake.ts`
- **Causa:** uma branch que ocupa o começo do nome da entrega é um problema do repositório ("troque o nome dela"), mas a recusa volta a quem escreve como se fosse erro do ticket. O `run` recusa isso de graça.
- **Sonda (P7):** repositório com uma branch `ovenbird`, e `ticket loja 25`. Devolveu saída 1, três chamadas pagas (US$ 0,90), um ticket correto gravado como rascunho e "corrija o arquivo", que não resolve.
- **Esperado:** recusar antes do gasto quando dá para saber, ou parar na primeira vez, sem devolver a quem escreve.

#### 3. Num fluxo sem `approved_short`, a aprovação diz que não há risco quando o ticket diz que há
- **Critério:** 7 e 19. **Severidade:** média
- **Onde:** `src/report.ts`, `withContents` e `printTicket`; `SHOWN` em `src/ticket.ts`
- **Causa:** nesse fluxo `## Scope` é texto livre e não é conferido, mas a tela mostra o que `readScope` conseguiu ler. O mesmo cuidado já existe para `## Delivery`, em fluxo sem entrega, e faltou aqui.
- **Sonda (P1):** fluxo sem `approved_short` e ticket com `## Scope`, "Não mexa no checkout de jeito nenhum. / risco: dinheiro". O `status` mostrou `arquivos previstos: nenhum` e `risco que o ticket declara: nenhum`, sem dizer que a seção vai aos agentes. O `--json` traz `"scope": {"files": [], "risk": []}`.
- **Esperado:** nada de arquivos nem de risco, e `também vai aos agentes, e está só no arquivo: ## Scope`.

#### 4. Se o terminal fecha no meio, o gasto e a resposta da pessoa somem
- **Critério:** 21 e 22. **Severidade:** média
- **Onde:** `src/drafting.ts`, `draftTicket` (o `finally` que chama `saveMemo`) e `Desk`, que só trata `SIGINT`
- **Causa:** o preparo só é gravado no fim. `SIGHUP`, `SIGTERM` ou queda pulam o `finally`. O ticket que já valia também só existe na memória.
- **Sonda (P8):** `ticket loja 25 "minha palavra"`, quem escreve terminou (US$ 0,30) e o terminal fechou (`SIGHUP`) durante a segunda leitura. A pasta `tickets` ficou vazia: sem ticket, sem `25.preparo.json`, sem a resposta. Nenhum processo ficou vivo, então o gasto para ali.
- **Esperado:** a chamada seguinte somar o que já foi pago e lembrar a resposta. Gravar o preparo antes da primeira chamada e depois de cada uma resolve.

#### 5. Um pedido em arquivo com mais de 100.000 letras é cortado sem aviso
- **Critério:** 16, e a regra do AGENTS.md "nunca ignorada em silêncio". **Severidade:** média (é raro, mas perde parte do pedido)
- **Onde:** `src/draft.ts`, `fitIssue`; `src/drafting.ts` só avisa de comentários (`dropped`)
- **Causa:** `text.slice(0, MAX_ISSUE)` sem registro. Quem escreve também não fica sabendo.
- **Sonda (P4):** arquivo com 100.000 letras e, no fim, "NUNCA mexa no checkout FIM". Saída 0, ticket gravado, nenhum aviso, e o fim não chegou ao modelo.
- **Esperado:** recusar, ou avisar na tela e no pedido. Numa issue do GitHub o limite de tamanho do próprio site deve impedir o caso (de memória, não conferi).

#### 6. Um nome sem configuração, igual a uma pasta do lugar em que se está, dá um erro que não ajuda
- **Critério:** 15. **Severidade:** média
- **Onde:** `src/configured.ts`, `findProject` (`fs.existsSync(given)`)
- **Causa:** qualquer coisa que exista com aquele nome é tomada como caminho. Quem está em `~/projetos` e esquece o `setup` cai aqui, porque a pasta `loja` está ali.
- **Sonda (P3):** pasta `site` no lugar atual, e `ticket site 25`. Devolveu `não consegui ler o projeto: site é uma pasta`. Sem a pasta, um nome que não existe lista os que existem.
- **Esperado:** `não há uma configuração com o nome site` e a lista. Aceitar só arquivo, e não pasta, resolve.

#### 7. O `setup` põe em `checks` um lint que conserta arquivos
- **Critério:** 13. **Severidade:** baixa
- **Onde:** `src/setup.ts`, `readChecks` (`/(^|\s)--(fix|write)\b/`)
- **Causa:** a trava só conhece `--fix` e `--write` por extenso.
- **Sonda (P9):** `prettier -w .`, `biome check --apply .` e `npm run lint:fix` entraram como `npm run lint`, sem aviso.
- **Esperado:** o mesmo aviso de `--fix`: um lint que conserta não confere nada.

#### 8. Um `25-2.md` que já existe não impede um gasto novo
- **Critério:** 18 ("já há ticket ou rascunho dessa issue"). **Severidade:** baixa
- **Onde:** `src/drafting.ts`, `draftTicket` (só olha `filesOf(dir, key)` com `copy` 1)
- **Sonda (P5):** só com `25-2.md` em `tickets`, `ticket loja 25` gastou US$ 0,40 e gravou `25.md`. Nada foi apagado.
- **Esperado:** recusar com o caminho do que existe, ou ao menos avisar.

#### 9. Um arquivo com o mesmo nome é tomado pela mesma issue
- **Critério:** 16 e 18. **Severidade:** baixa
- **Onde:** `src/issue.ts`, `findIssue` (`key` sai só do nome do arquivo)
- **Sonda (P6):** com o ticket da issue 25 gravado, `ticket loja a/25.md`, um pedido sem relação, devolveu `já há um ticket desta issue`. O mesmo vale para dois `pedido.md` em pastas diferentes.
- **Esperado:** nomes separados, ou uma recusa que diga que o pedido é outro. Pela leitura do código, o `preparo.json` também é o mesmo, então a conversa de um pedido entraria no outro. Isso não foi testado.

### Notes

- `src/drafting.ts`, `saveNew`: quando o ticket vai para `25-2.md`, o preparo também fica em `25.preparo.json`. Rodar o `25.md` que a pessoa escreveu mostraria um preparo que não é dele.
- `src/drafting.ts`: dois `ticket loja 25` ao mesmo tempo gastam os dois, e o último a terminar grava o preparo por cima do outro.
- `src/drafting.ts`: se um gasto não pôde ser medido, a tela diz `ao menos`, mas o `preparo.json` guarda o número sem essa marca.
- O `status` mostra o tempo do preparo e não o gasto, que está no evento. O critério 22 só pede o tempo.
- `src/draft.ts`, `writerPrompt`: a pergunta do modelo entra sem limpar as quebras de linha, ao lado da resposta. Uma issue mal-intencionada que influenciasse a pergunta poderia imitar uma linha `resposta:`. A pessoa vê a pergunta antes.
- `src/draft.ts`: um `problem` só com espaços passa pela conferência, e a aprovação sai sem `problema:`.
- `docs/ticket.md` diz que a aprovação mostra `## Problem` e o nome das outras seções. Num ticket escrito à mão, o texto entre o título e a primeira seção, e a prosa dentro de `## Criteria`, vão aos agentes e não são citados.
- `src/setup.ts`, `words`: um `*` sem aspas em `vitest run src/*.test.ts` deixa de ser trocado pelo shell e vai ao Vitest como filtro. Pode não achar teste nenhum. Não rodei o Vitest.
- `src/drafting.ts`: `limits.minutes` quebrado, como 7.5, aparece com ponto em `teto:`.
- README: `Para refazer, tire a pasta do lugar` leva junto os tickets e os preparos. Vale dizer.
- README: `vale para cada chamada` pode ser lido como cada chamada ao modelo. É cada `ovenbird ticket`, então uma dúvida respondida abre outro teto.

### O que não foi conferido

- Claude, `gh`, GitHub e Vitest de verdade.
- A suíte inteira, que outra sessão roda, e as sabotagens.
- S1 e S2, a não ser onde alimentam estes critérios.
- Os números de `docs/criterios-caminho-curto.md` (contagem de testes e palavras marcadas em pacotes).

