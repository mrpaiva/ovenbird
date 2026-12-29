verified_sha: 4f4cfeec29e0b0185289f5fd200e3adfb97363a9
fix_pass_sha: 5d8c0f0d0c083e89f0cec95a31e991b4889d4801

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

## Conferência das correções do Caminho curto (4f4cfee..47e3839)

**Veredito: falta pouco.** 9 dos 12 achados estão corrigidos, 3 em parte. Dois pontos pedem conserto antes do PR: fechar o terminal ainda perde o ticket que valia, e o `setup` voltou a aceitar alguns lints com `--fix` que antes recusava. O resto é baixo.

### Achados

#### Parte A (S1 e S2)

1. **corrigido**: a prova escrita no curto fica marcada, e um risco posterior a refaz uma vez, com o modelo `provador`. Sondei a saída por escopo seguida de base nova, defeito e risco (terminou `delivered`); o ticket trocado no meio e aprovado de novo pelo curto (refez uma vez); o risco que continua depois da prova refeita (não entrou em laço, parou em `ask_work`); e uma base nova em que o arquivo de risco é da pessoa (não acusou). Um diário gravado pelo código de 4f4cfee dá o mesmo estado nos dois códigos, nos 27 eventos.
2. **corrigido em parte**: `taxes`, `currencies` e `salaries` já contam. Ainda falta um plural: `src/autenticacoes.ts` não mostra risco, embora `autenticacao`, `permissoes`, `autorizacoes` e `migracoes` estejam na lista. Baixa.
3. **corrigido**: em 8 histórias montadas à mão (queda, duas quedas, falha, cancelamento, segunda versão do ticket, base nova que falha, cai ou é cancelada, e sondagem que falha), os testes do projeto ficaram na linha deles, e trabalho mais espera deu exatamente o tempo do relógio.

#### Parte B (S3 e S4)

1. **corrigido**: um campo que começa por cerca (crases, `~~~`, quatro crases, CRLF, com `## Scope` dentro) volta igual na leitura. Sobram dois casos vizinhos, nos problemas novos 5 e 6.
2. **corrigido**: com os dois tipos impedidos, recusa sem gastar; com um só, para na primeira vez. O rascunho que fica passa no `check` depois que a branch muda de nome.
3. **corrigido**: num fluxo sem o curto, a aprovação cita `## Scope` como texto livre e não fala de arquivos nem de risco. Conferido pela leitura e pelo teste C7, C19, que passou.
4. **corrigido em parte**: a resposta e o gasto ficam, também com `SIGKILL` no meio de quem escreve. O ticket que já valia ainda se perde quando o terminal fecha de verdade (problema novo 1).
5. **corrigido**: um pedido com mais de 100.000 letras é recusado antes de gastar, no arquivo e na issue. No arquivo, pelo teste C16, que passou; na issue, só pela leitura.
6. **corrigido**: uma pasta não passa mais por configuração, em `check`, `run` e `ticket` (teste C15, que passou).
7. **corrigido em parte**: `-w`, `--apply` e um script que chama outro já ficam fora, mas a troca de `\b` por espaço, `=` ou fim perdeu casos que antes eram pegos (problema novo 2). Também seguem entrando: `prelint` ou `postlint` que muda arquivos (o `npm run lint` os roda), `run-s lint:*`, `npm-run-all lint:js`, `node --run lint:js` e `npm --silent run lint:js`.
8. **corrigido**: um `25-2.md` impede o gasto. A busca pega um ticket alheio num caso raro (problema novo 4).
9. **corrigido**: o caminho do arquivo entra no nome, e dois arquivos com o mesmo nome, ou um `25.md`, são pedidos separados (teste C16, que passou).

### Problemas novos

1. **Média. Fechar o terminal ainda pode perder o ticket pago.**
   - Onde: `src/drafting.ts`, construtor de `Desk`, `process.once(signal, ...)`.
   - Causa: ao fechar, chegam dois `SIGHUP`, um do shell e um do kernel. O primeiro gasta o `once`, e o segundo mata o processo antes de gravar.
   - Sonda: `c.test.ts`, bash interativo num pty, fechado durante a segunda leitura. Em 2 de 4 vezes só sobrou `25.preparo.json`, com US$ 0,30 e sem `25.md`. Dois `SIGHUP` com 20 ms, ou dois Ctrl+C com 60 ms, deram o mesmo na única vez em que rodei cada um. O teste do repositório manda um sinal só, e por isso passa.
   - Esperado: `25.md` gravado, como diz a linha `Fix pass`. Numa cópia com `process.on` no lugar de `once`, foram 4 de 4. Com `on`, um segundo Ctrl+C deixa de matar na hora, e o que sobra é o prazo de cancelamento de `runClaude`. Outra saída é gravar o ticket antes da segunda leitura.
2. **Média. Regressão: o `setup` volta a pôr em `checks` lints com `--fix`.**
   - Onde: `src/setup.ts`, `fixes`, o `(?=\s|=|$)`.
   - Sonda: `b.ts`. `concurrently "eslint . --fix" "tsc"`, `run-p "lint:js -- --fix"`, `eslint --fix; true`, `(eslint --fix)` e `eslint --fix&&tsc` ficavam fora em 4f4cfee e agora entram, sem aviso.
   - Esperado: fora, com o aviso. Recusar só quando vem letra ou `-` depois, `(?![\w-])`, deve cobrir os dois lados; não testei.
3. **Baixa. `-w` do npm é tomado como "muda arquivos".**
   - Onde: a mesma expressão.
   - Sonda: `b.ts`. `npm run lint:js -w pkg`, com `lint:js` igual a `eslint .`, entrava e agora sai, com um aviso falso. Ali `-w` é o workspace.
   - Esperado: continuar em `checks`.
4. **Baixa. A busca por cópias numeradas confunde repositórios.**
   - Onde: `src/drafting.ts`, `findSaved`.
   - Sonda: `c.test.ts`. Com o ticket de `x/api-2#5` gravado (`x-api-2-5.md`), `ticket loja x/api#2` é recusado com `já há um ticket desta issue`.
   - Esperado: seguir, porque são issues diferentes. É raro, e não gasta nem apaga nada.
5. **Baixa. Um critério que começa por código na linha, com três crases, passou a ser recusado.**
   - Onde: `src/draft.ts`, `FENCE`, que não olha se há outra crase na linha, como `readLines` faz.
   - Sonda: `c.test.ts`. O critério "```frete(100)``` devolve 0" é recusado como bloco de código. Pela leitura, o mesmo vale para nomes, e antes o critério passava.
   - Esperado: aceitar. O custo é uma volta paga a quem escreve.
6. **Baixa, e já existia. Uma lista que começa por bloco de código é recusada com o motivo errado.**
   - Onde: `src/draft.ts`, `item`, com `check` igual a "1. ```bash", o comando e a cerca de fechamento, recuados.
   - Sonda: `c.test.ts`. Devolve `check abre um bloco de código e não o fecha`, embora ele feche. "Rode: ```bash" na primeira linha também quebra, mas aí o texto já vem malformado.
   - Esperado: aceitar, ou dizer para pôr uma frase antes. "Como conferir à mão" costuma ser uma lista.
7. **Baixa. Dois `ticket loja 25` ao mesmo tempo: o `25.md` perde o preparo.**
   - Onde: `src/drafting.ts`, `saveNew`, o `renameSync`.
   - Sonda: `c.test.ts`. O segundo a terminar leva `25.preparo.json` para `25-2.preparo.json`, e o `25.md`, que também foi gerado, fica sem ele. Antes o arquivo era copiado.
   - Esperado: cada ticket gerado com o seu. O gasto em dobro já estava nas notas da revisão.

### Não conferido

- A suíte inteira. Rodei `c1-times`, `c2-suggest` e `c4-setup` (39 testes) e, de `c5-ticket`, só os testes com C7, C16, C18 ou C21 no nome: passaram.
- `c3-short` e `a7-tickets` não foram rodados. A execução real da base que falha nos testes e volta (`checks_broken`) só foi vista com eventos montados.
- Queda do condutor no meio da prova refeita.
- Duas correções só por leitura: `roles/reviewer-curto.md`, que agora manda ler os arquivos de regra, e os textos do README e dos documentos. A contagem de 1.101 testes não foi conferida.
- Claude, `gh`, GitHub, npm e ESLint de verdade. O que cada comando de lint faz foi julgado pela forma do texto.
- Disco cheio ao gravar o preparo.

## Conferência do commit a307123

**Veredito: 7 dos 10 pontos estão corrigidos e 3 em parte.** O terminal, os sinais e a trava ficaram bons. Vale mexer antes do PR em dois lugares: o `setup` agora deixa de fora lints que só conferem, e `LATE_FENCE` recusa tickets que antes passavam sem defeito.

### Correções que estavam incompletas

1. **A2, plurais: corrigido.** `autenticacoes` mostra risco, e os outros 12 plurais que sondei e já mostravam continuam mostrando (`risk.ts`).
2. **B4, ticket pago perdido ao fechar o terminal: corrigido.** Num bash em pty, fechado durante a segunda leitura, o `25.md` ficou em 4 de 4 vezes (`desk.test.ts`).
3. **B7, scripts que mudam arquivos: corrigido em parte.** `prelint`, `postlint`, `run-s lint:*`, `npm-run-all`, `node --run` e `npm --silent run` ficam fora. Ainda entram `run-s "lint:{js,css}"`, `pnpm run "/^lint:.*/"` e `nr lint:js`, que já entravam antes. A busca nova também criou alarmes falsos (problema novo 1).

### Problemas novos da conferência anterior

1. **Dois sinais seguidos: corrigido.** Com um Claude que ignora o pedido de parar, o programa terminou em cerca de 3,2 s, com 1 ou com 12 Ctrl+C. Com quem lê, o `25.md` ficou; com quem escreve, saiu com `você interrompeu` (`deaf.test.ts`).
2. **`--fix` dentro de aspas, parênteses, `;` ou `&&`: corrigido.** Os cinco casos do relatório ficam fora, e também `--fix|cat`, `--fix>x` e `'--fix'` (`setup.ts`).
3. **`-w` do npm: corrigido em parte.** `npm run lint:js -w pkg` entra. `npm run prettier:check -w web` e `npx prettier --check . -w web` continuam fora, com o aviso falso, porque a expressão toma o nome `prettier` pelo programa (`setup.ts`).
4. **Repositórios confundidos: corrigido.** `x/api#2` e `x/api-2#5` geram cada um o seu ticket. A troca abriu um caso raro (problema novo 4).
5. **Critério que começa por código na linha: corrigido.** "```frete(100)``` devolve ```0```" é aceito e volta igual na leitura (`draft.ts`).
6. **Lista que começa por bloco de código: corrigido em parte.** "1. ```bash" agora é recusado com o motivo certo, em critério, nome, `action`, `expected` e nos campos de `delivery`. O motivo antigo, `o bloco de código aberto aqui não foi fechado`, ainda aparece em quatro casos: no campo `problem`; com linguagem fora de `[\w-]`, como "```c++" ou "```js title=..."; quando a linha começa por crase, como "`frete`: ```js"; e quando uma linha anterior termina num trecho fechado, porque só a primeira ocorrência é olhada. O ticket quebrado não passa, mas quem escreve recebe a dica errada.
7. **Dois ao mesmo tempo: corrigido.** O segundo sai na hora, com a mensagem da trava, e `25` e `dono/loja#25` disputam a mesma. A trava caiu depois do fim normal, dos sinais e do `SIGKILL`, e o comando seguinte rodou (`desk.test.ts`).

### Problemas novos

1. **Média. Regressão: o `setup` tira de `checks` lints que só conferem, com um aviso falso.**
   - Onde: `src/setup.ts`, `fixes`. Se o texto cita `npm`, `npx`, `concurrently` ou outro da lista, qualquer palavra igual ao nome de um script conta como chamada.
   - Sonda: `setup.ts`. Entravam em 47e3839 e agora ficam fora:
     - `npx eslint . && npx prettier --check .`, com um script `prettier` igual a `prettier --write .`. É uma combinação comum, e também falha com `npm run lint:js && prettier --check .` e com `concurrently`.
     - `npx eslint src format`, com um script `format`. A pasta é tomada pelo script.
     - `npx eslint *`, com qualquer script que conserte. O `*` sozinho vale por todos.
     - `run-s lint:*`, com `lint:js:fix`. No npm-run-all, até onde sei, um `*` não passa do `:`; não rodei o de verdade.
   - Esperado: contar só a palavra na posição de script: depois de `run`, `run-script` ou `--run`, logo depois de `yarn`, `pnpm` ou `bun`, os argumentos de `run-s`, `run-p` e `npm-run-all`, e `npm:` no concurrently.
2. **Média. Regressão: `LATE_FENCE` recusa texto que o leitor lê certo.**
   - Onde: `src/draft.ts`, `hasLateFence`. Ela olha linha por linha, sem saber o que está dentro de um bloco.
   - Sonda: `draft.ts`. Passavam em 47e3839, voltavam iguais na leitura e agora são recusados: um bloco bem aberto com uma linha que termina em `~~~`, como a saída de um compilador; um bloco de quatro crases com um exemplo de Markdown dentro; um bloco em citação, com `>`; "a linha é ~~~" e "o arquivo termina com ```"; e, fora dos critérios, uma lista com dois itens "```bash".
   - Custo: uma volta paga por recusa. Se o texto for insistente, as voltas acabam e sobra um rascunho.
   - Esperado: recusar só quando o ticket montado não volta igual na leitura. Pela lógica, isso também cobriria os quatro casos do ponto 6; não testei.
   - Do outro lado, 47.797 textos sorteados em critério, `expected`, nome e `check` não deram nenhum ticket aceito que voltasse diferente (`fuzz.ts`).
3. **Baixa. Regressão: alguns `-w` que gravam ou não terminam voltaram a entrar em `checks`.**
   - Onde: `src/setup.ts`, `FIXES`.
   - Sonda: `setup.ts`. `prettier "src/**/*.+(ts|js)" -w` entra, porque a busca para no `|` dentro das aspas. Entram também `gofmt -w .`, `shfmt -w .` e `tsc --noEmit -w`, que fica vigiando e só pararia no limite. Os quatro ficavam fora em 47e3839, mas já entravam em 4f4cfee.
4. **Baixa. Regressão: a cópia numerada de um pedido de outro repositório não impede mais o gasto.**
   - Onde: `src/drafting.ts`, `findSaved`.
   - Sonda: `desk.test.ts`. O nome `x-api-2.md` foi ocupado durante a escrita, e o ticket ficou em `x-api-2-2.md`. Depois de tirar o primeiro arquivo, o mesmo comando gastou de novo. Pela leitura, vale também para pedido em arquivo, em que não há nome a confundir.
5. **Baixa. Muitos sinais seguidos mostram um aviso do Node na tela.**
   - Onde: `src/drafting.ts`, `#stop`, que acrescenta um `on('error')` a cada sinal.
   - Sonda: `deaf.test.ts`. Com 12 Ctrl+C aparece `MaxListenersExceededWarning`, em inglês. Não muda o resultado.
6. **Baixa, caso extremo. `fixes` cresce sem controle quando muitos scripts se citam.**
   - Onde: `src/setup.ts`, `seen`, que vale por caminho e não por busca.
   - Sonda: `setup.ts`, com scripts que chamam todos os outros. Com 9, 0,2 s; com 10, 1,9 s; com 11, não terminou em 20 s. Um projeto real dificilmente chega nisso.

### Não conferido

- A suíte inteira. Passaram `c2-suggest` e `c4-setup` (28 testes) e, de `c5-ticket`, os que têm C16, C18 ou C21 no nome (15). As sabotagens `curto-6b` e `curto-1d` não foram rodadas, nem a contagem de 1.102 testes.
- Um sinal no meio dos comandos `git` da conferência do ticket. Num Ctrl+C de verdade, eles também o recebem.
- O efeito da frase nova de `roles/writer.md`, que pede um modelo de verdade.
- npm, npm-run-all, concurrently, Prettier e ESLint de verdade. O que cada script faz foi julgado pela forma do texto.
- A trava com a configuração vista por dois caminhos (link simbólico) ou numa pasta de rede.

## Conferência do commit ab39f16

**Veredito: não achei nada de gravidade alta ou média.** Os dois problemas médios do relatório anterior estão corrigidos. Sobram formas raras, todas baixas.

### (a) `src/setup.ts`

Sondei 81 scripts que deviam sair de `checks` e 41 que deviam ficar, e rodei os mesmos no commit anterior (`setup.ts`, `setup-old.ts`).

- **Lints que só conferem voltaram a entrar:** `npx eslint . && npx prettier --check .` com um script `prettier`, `npx eslint src format`, `npx eslint *`, `run-s lint:*` com `lint:js:fix`, `npm run prettier:check -w web` e `npx prettier --check . -w web`.
- **Os quatro `-w` do ponto 3 saem:** `prettier "src/**/*.+(ts|js)" -w`, `gofmt -w`, `shfmt -w` e `tsc --noEmit -w`.
- **Scripts que se citam em círculo:** 40 terminaram em 5 ms. Antes, 11 não terminavam em 20 s.

Baixas, que este commit criou:

- Mudam arquivos e agora entram:
  - `prettier --check . && prettier -w .`, e também `prettier -w . && black --check .`: um `--check` em qualquer ponto do texto libera o `-w`.
  - `node_modules/.bin/prettier -w .`: a `/` antes do nome não é aceita. Com `--write`, sai certo.
  - Opção com valor antes do nome do script: `npm --prefix . run lint:js`, `npm run -w pkg lint:js`, `pnpm --filter web lint:js` (com ou sem `run`), `bun run --filter web lint:js`, `yarn workspace web lint:js`. Em quase todas o script chamado é o de outro pacote, que o `setup` não lê.
  - Nome entre aspas: `yarn "lint:js"` e `node --run "lint:js"`.
  - `npm test`, com um script `test` que conserta: só `npm run test` é visto como chamada.
- Só conferem e agora saem, com o aviso falso: `npm run tsc -w web`, `npm exec tsc -w web`, `concurrently "tsc --noEmit" "npm run types2 -w web"`, `tsc --noEmit | npm run types2 -w web` e `npm run lint -w tsc -w web`. O `-w` do npm é tomado pelo do `tsc`.
- Um nome com muitos `**`, como `a**` repetido 12 vezes, trava a expressão montada em `calledIn`: não terminou até o limite da sonda. Só acontece com um nome feito para isso.

Baixas, que já existiam:

- Entram: `run-s "lint:{js,css}"`, `pnpm run "/^lint:.*/"`, `nr lint:js`, `concurrently "pnpm:lint:*"` e `"yarn:lint:js"`, `prettier -lw`, `tsc --watch`, `vue-tsc -w`, `cargo fmt`, `turbo run` e `lerna run`.
- Saem: `eslint . || (echo "Rode npm run lint:fix" && exit 1)` (o texto do `echo` conta como chamada) e `npm run prettier -w web`.

### (b) `src/draft.ts`

- **Nada quebrado passou no sorteio.** Em 20 s, 117.439 tickets foram aceitos, e em nenhum um dos campos de texto voltou diferente, fora o recuo (`fuzz2.ts`).
- **Nenhuma recusa à toa.** Fora o `problem` vazio, `draftProblems` nunca foi o único motivo de uma recusa: a leitura do ticket também acusava erro.
- **Os casos do relatório anterior passam:** bloco com linha que termina em `~~~`, quatro crases com Markdown dentro, bloco em citação, "a linha é ~~~", "o arquivo termina com ```" e lista de blocos.
- **Os abertos no meio da linha são recusados com a dica certa:** "x: ```c++", "```js title=..." e "`frete`: ```js", também no campo `problem`.

Baixas:

- O recuo comum das linhas seguintes some sem aviso: "SHALL\n    c1" volta como "SHALL\nc1". Só muda o sentido de código escrito fora de um bloco. É o que o comentário de `bare` já admite.
- `draftProblems` não compara `uses` nem `files`: `total(a, b)` vira dois nomes, e `src/a,b.ts` vira dois arquivos (`uses.ts`). A leitura já fazia isso antes. Não testei se a busca do nome no repositório o recusa depois.

### `src/drafting.ts`

- **Ordem dos erros: certa.** Os da leitura vêm primeiro, e a dica do campo, no fim. Com um bloco mal aberto, a pessoa vê antes vários erros que são só consequência dele.
- **`findSaved` com `arquivo-`: corrigido.** O ticket ficou em `arquivo-pedido-9416be-2.md`. Sem o primeiro arquivo, o mesmo comando recusou, com uma só chamada paga (`desk.test.ts`).
- **Pedido em `x/api#2`:** a cópia numerada continua sem impedir o gasto, pela leitura do código. É a escolha que evita confundir `x/api-2#5`.
- **12 sinais seguidos, com um Claude que ignora o pedido de parar:** terminou em cerca de 3,2 s, sem o aviso do Node. Com quem lê, o `25.md` ficou; com quem escreve, saiu com `você interrompeu` (`deaf.test.ts`).
- Baixa: quando o sinal vai ao grupo inteiro, como num Ctrl+C no terminal, o Claude falso morreu com ele, e a tela disse `o programa do agente terminou sem resultado: morreu com SIGINT`, e não `você interrompeu`. O preparo ficou guardado. Não conferi se já era assim antes, nem como o Claude real reage.

### Não conferido

- A suíte inteira. Passaram os 26 testes de `c4-setup` e `c5-ticket` com C13, C16, C18 ou C21 no nome.
- npm, pnpm, yarn, concurrently e Prettier de verdade. O que cada script faz foi julgado pela forma do texto.
- O fechamento do terminal e o `SIGKILL`, que este commit não muda.

## Revisão dos dois ajustes (critérios 4, 10 e 23), b8a2406..b2d00e1

Outro leitor, que também não escreveu o código. **Veredito:** nenhum defeito alto ou médio, e cinco achados baixos.

1. **Critério 23 e `Must never`: uma execução anterior a esta mudança podia gastar sem ter parado.** Em `prepareBaseline` (`src/proving.ts`), "há `baseline`" valia como "já houve um agente". Com o código de b8a2406, um item que sai com 1 e o modelo sem responder ao pedido mínimo, a execução ficou em `failed (agent_unavailable)`, com a base gravada e nenhum agente. O `resume` com o código novo chamou o modelo sem parar. Esperado: parar uma vez.
2. **Critério 10: `.Specs` escapava do aviso de spec.** `isDocs` ignorava maiúsculas, e `isSpec` não. `judgeChange` com 900 linhas em `.Specs/features/x/plan.md`, fora dos previstos, devolveu `widened: []`.
3. **Critério 4: a tela diz `curto (0 arquivos previstos, …)` num ticket só de documentação.** O texto segue o exemplo da spec, e o mesmo já valia para um ticket só de testes. Mudar o texto pede o sim do dono do projeto.
4. **README: "antes de gastar" não valia no caminho que ele ensina,** porque o `ticket` já foi pago quando a execução para.
5. **Spec e critérios:** faltavam no `plan.md` três frases do texto aprovado, sobre a documentação. E o documento dizia que os testes falham "dentro da caixa da prova", quando o teste de origem usou uma caixa parecida.

O que se sustentou nas sondas dele: nenhum pedido mínimo e nenhum agente antes da parada; depois do `resume`, a execução continua no curto; uma queda ou um `cancel` no meio dos itens; o aviso novo não leva a pasta pessoal à entrega; um arquivo de regra em `docs/` vence; e sete alterações feitas à mão no código foram pegas pelos testes novos.

Não conferiu: a suíte inteira, o `npm run sabotage`, o Claude de verdade, uma notificação na tela e o texto em inglês do aviso novo, que só leu.

## Conferência das correções dos dois ajustes, b2d00e1..5d8c0f0

Mais um leitor, que não escreveu o código. **Veredito:** os achados 1, 2, 4 e 5 estão corrigidos, com sonda nos de código, e o 3 ficou de propósito. Nenhum problema novo alto ou médio, e nada pendente que impeça seguir. Três notas baixas:

1. Numa execução de antes desta mudança que para agora em `checks_failing`, o `status` soma o tempo dos itens no passo do testador, e não em "testes do projeto, antes de começar". Numa execução nova, a linha é a certa. Fica assim.
2. O exemplo do critério 23 em que a evidência apagada não para a execução vale depois do primeiro agente. Antes dele, a execução para, como diz o começo do critério.
3. O teste "P22: a ferramenta continua saindo com erro, mas nenhum teste falha mais" falhava em b2d00e1, porque a execução passou a parar e ele não respondia `resume`. Quem o achou foi a suíte, e não a revisão. Está corrigido, com as mesmas conferências de antes.

O que se sustentou nas sondas dele: um script antes do agente, a base que anda na entrega, um risco tardio com a evidência apagada, o modelo fora do ar duas vezes e uma queda no meio dos itens. O primeiro caso não tem teste, só a sonda. Os testes mudados em `p10-review` e `c1-times` não foram afrouxados.

Não conferiu: a suíte inteira, o `npm run sabotage`, o Claude de verdade e a causa da falha que `c1-times` teve uma vez, com a máquina cheia, que ele não reproduziu.

## Revisão do texto da sugestão sem arquivo que conte (critério 4), execução `reebv1`

Outro agente, que não escreveu o código. **Veredito:** o código cumpre os três critérios do ticket, sem defeito. Os cinco achados são de texto e de processo.

1. **Média: `docs/design.md` contradizia o README** sobre o que já rodou com o Claude de verdade. Corrigido.
2. **Baixa: o README dizia que a fatia Regras nunca rodou com o Claude de verdade.** Na `reebv1`, o planejador apontou uma regra do `AGENTS.md` que não dava para seguir. Corrigido.
3. **Baixa: a contagem de testes levava a um total errado,** porque a `main` já tinha outros cinco. Corrigido.
4. **Baixa: "tickets pequenos" no README não tinha fonte.** Corrigido.
5. **Baixa: a spec e o código estão no mesmo commit.** É como o Ovenbird entrega, e fica dito no PR. O corpo do commit, que estava em português, foi traduzido.

O que se sustentou nas sondas dele: 20 listas de arquivos no código antigo e no novo, em que só mudaram as linhas que diziam `0 arquivos previstos`; os três textos no `ovenbird check`, com o Claude falso; o teste novo falha no código antigo pelo comportamento; e três alterações feitas à mão em `sizeText` foram pegas.

Não conferiu: a suíte inteira, o `npm run sabotage` e os registros da `reebv1`, cujos números vêm da máquina em que ela rodou.

## Revisão do andamento e da segunda leitura na tela (critérios 17 e 20), issue 33, execução `pctt0b`

Outro agente, que não escreveu o código. **Veredito:** pode virar PR com ressalvas. Os quatro critérios do ticket estão cumpridos, sem defeito grave.

1. **Média: a suíte não protegia o tempo nem o destino do andamento.** Os testes só conferiam o nome das etapas e o formato do tempo. Sem o relógio, com o tempo sempre em zero, com o tempo total, sem o `\r`, na saída normal ou com 81 letras, eles passavam. Corrigido, com testes.
2. **Baixa: com Ctrl+S, o teto de tempo deixa de valer.** Com teto de 3 s e a escrita presa por 60 s, o agente não foi encerrado em 40 s. Fica como limitação, em [O que se sabe que falta](../../../docs/criterios-caminho-curto.md#o-que-se-sabe-que-falta).
3. **Baixa: Ctrl+C durante `lendo a issue` não encerra a linha.** Fica como limitação, no mesmo lugar. O ajuste foi tentado e retirado, como conta a seção seguinte.
4. **Baixa: faltavam textos:** a contagem de testes, o `C20` em "Testes que mudaram", e o módulo e a aprovação na spec. Corrigido.
5. **Baixa: no exemplo do README, o preparo não era a soma das etapas.** Corrigido.

O que se sustentou nas sondas dele: todas as saídas do comando num terminal; Ctrl+C e o terminal fechado nas etapas que gastam; os testes novos falham no código antigo pelo comportamento; nenhum teste foi afrouxado.

Das sabotagens que passavam, duas ainda passam. Cortar a primeira palavra em 80 letras não muda nada, porque ela é sempre `1.`, `passaria` ou `o`. Abrir uma etapa depois da interrupção só apareceria se o agente terminasse sozinho logo depois do sinal, antes de o Ovenbird o encerrar, e um teste disso falharia às vezes.

Não conferiu: o `npm run sabotage` inteiro, o Claude e o `gh` de verdade, um terminal muito estreito, `tmux` e `ssh`.

## O ajuste do Ctrl+C na leitura da issue, tentado e retirado (issue 33)

Para encerrar a linha de `lendo a issue` num Ctrl+C, a leitura deixou de prender o processo, e o comando passou a tratar o sinal. Dois leitores, que não escreveram o código, acharam um defeito cada um, os dois confirmados por execução:

1. **Um sinal que chegava enquanto a issue era montada se perdia,** e o comando seguia e chamava o modelo. A correção trouxe um teste.
2. **Um sinal que chegava enquanto a última linha da etapa era escrita também se perdia.** Com o terminal congelado por Ctrl+S, bastava apertar Ctrl+C.

Sem o ajuste, o sistema mata o processo na hora, e nada é gasto. O ajuste só mudava a aparência de uma linha e punha em risco o que importa, que é parar antes do gasto. Por isso ele saiu. Os testes do andamento, feitos junto com ele, ficaram.

## Conferência dos testes e dos textos da issue 33

Outro leitor, que não escreveu os testes. **Veredito:** aprovado, com um achado baixo: dois testes não traziam o número do critério no nome. Corrigido.

O que se sustentou nas sondas dele: Ctrl+C durante `lendo a issue` mata o comando na hora, sem chamar o modelo; com Ctrl+S, o teto de tempo só age depois do Ctrl+Q; a contagem de testes; e 13 sabotagens dele foram pegas.

Não conferiu: a suíte inteira, o `npm run sabotage`, o Claude e o `gh` de verdade, um terminal muito estreito, `tmux` e `ssh`.

## Revisão da recomendação de não mudar nada (critério 24), issue 55, execução `q2v1qj`

Outro agente, que não escreveu o código, mas escreveu o ticket. **Veredito:** pode virar PR, sem defeito que impeça.

1. **Baixa: depois de `escreva`, se o ticket não sai, um `concordo` chama o modelo e gasta.** Confirmado por execução, com o Claude de mentira. Fica para a [issue 74](https://github.com/mrpaiva/ovenbird/issues/74).
2. **Baixa: se o `gh` falha logo depois de `escreva`, a resposta se perde.** Confirmado por execução. Com as dúvidas já era assim. Fica para a mesma issue.
3. **Baixa: a spec dizia que um só item sem arquivo devolve a recomendação,** e não trazia o texto da tela quando as voltas acabam. O código segue o ticket. Corrigido na spec.
4. **Baixa: a tabela de critérios ainda dizia que o comando faltava rodar fora da caixa.** Corrigido.

Antes disso, a primeira revisão do próprio Ovenbird achou um teste novo que falhava sempre, e a segunda volta o corrigiu. A segunda não confirmou nenhum defeito.

O que se sustentou nas sondas: os 8 casos do ticket; uma dúvida depois de `escreva`, respondida com `concordo`; um ticket com erros seguido de uma recomendação sem arquivo, que vira rascunho; e sete jeitos de escrever um caminho que não é o de um arquivo do projeto, todos devolvidos sem derrubar o comando. Entre eles estão `./src/total.mjs` e `src/total.mjs#L4`, que uma pessoa entenderia: eles custam uma volta.

Fora da caixa passaram `npm run typecheck` e os 1.271 testes. Das 121 sabotagens, 120 foram pegas: a `fluxo-t1` escapa também na base.

Não conferiu: o Claude e o `gh` de verdade, e se o modelo recomenda bem.
