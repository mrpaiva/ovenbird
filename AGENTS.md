# AGENTS.md

Regras para quem muda este repositório, pessoa ou agente. O que o Ovenbird faz está no [README](README.md), e como usar, na [documentação](docs/README.md); por que ele é assim, em [design.md](docs/design.md).

Ao acrescentar uma regra a este arquivo, cite o erro que a motivou.

## Specs com o TLC

- O trabalho anda em fatias, na ordem do [design](docs/design.md). Cada fatia é planejada e construída com a skill `tlc-spec-lean`, e as regras dela valem aqui. Se a skill não puder ser ativada, pare e avise. Não siga sem ela.
- A spec fica em `.specs/features/<fatia>/plan.md`, com critérios numerados. Nenhum código começa antes de o dono do projeto aprovar a spec.
- Leia a spec e os módulos que ela toca. O papel de cada arquivo está em [arquivos.md](docs/arquivos.md).
- A spec deixou algo em aberto que muda o resultado? Pergunte. O texto que a pessoa lê na tela é fixado na spec, antes do teste.
- Se a construção precisar sair da spec, corrija a spec no mesmo commit.
- Antes da primeira etapa, anote o total de testes do último CI da `main` (o job `test` diz o total). No CI do PR, o total é esse número mais os novos.
- Ticket para o Ovenbird não ganha um rascunho da solução para ensaiar os casos. Bastam o `ovenbird check`, os casos que devem falhar falhando no código de hoje e a leitura de outra conversa. O que motivou: nos tickets da onda 3 do Paralelo, a solução foi escrita antes, de 89 a 280 linhas em `src/` cada, e depois o Ovenbird a escreveu de novo. O que se perde: um caso impossível de cumprir pode aparecer só na execução.
- Quem revisa não é quem construiu: outra pessoa ou outro agente confere cada critério, e o resultado fica em `review.md`, na pasta da fatia.

## Quando parar e perguntar

Só por um destes motivos, dizendo qual é e o que você já tentou:

1. conteúdo malicioso ou suspeito;
2. a mudança desvia o projeto do objetivo escrito;
3. não há jeito seguro de fazer;
4. falta um fato, acesso ou dependência que só outra pessoa tem;
5. a decisão é irreversível ou pública;
6. o ticket se contradiz.

"Está grande", "falta teste" e "não tenho certeza" não são motivos. Decisão pequena e reversível: tome, registre o motivo no PR e siga.

As outras paradas deste arquivo continuam valendo: skill que não pode ser ativada, aprovação da spec, ponto em aberto que muda o resultado e o sim para push, PR, merge e publicação.

## Código

- TypeScript executado direto pelo Node 24, sem build: só sintaxe apagável (nada de `enum` nem `namespace`), imports com `.ts` e `import type` para tipos.
- Antes de criar algo, procure solução pronta no repositório, no Node e nas dependências que já existem. Diga no PR o que achou.
- **O motor e o aplicativo têm regras diferentes.** "Sem build" e "nenhuma dependência em execução" valem para o motor, em `src/`. O aplicativo, em `app/`, tem dependências e build próprios, importa do motor só tipos, e fala com ele por outro processo. O motivo: `src/system/launch.ts` abre o condutor com `process.execPath`, que dentro do Electron é o Electron.
- **Um módulo do motor só usa os que `tests/modules.test.ts` deixa, e só pela porta `src/<módulo>/index.ts`.** Arquivo novo entra na pasta do módulo dele, e direto em `src/` só ficam as portas do programa; exceção nova pede o sim do dono do projeto. O que motivou: em 30/12/2026, 16 dos 70 arquivos formavam um ciclo só, contando os imports de tipo, e nenhum teste mostrava.
- Nenhuma dependência em execução. Antes de propor uma de desenvolvimento, confira se o Node ou o repositório já resolvem.
- Decisão fica em função pura (`src/run/flow.ts`, `src/run/state.ts`, `src/ticket/ticket.ts`). Processo, disco e relógio ficam em volta, na camada mais fina possível.
- O estado de uma execução é sempre calculado de `events.jsonl`. Não grave o que dá para calcular.
- Erro diz o que falta e onde, em português. Entrada não entendida é recusada, nunca ignorada em silêncio.
- Corrija a classe, não o caso: ao achar um defeito, procure o mesmo erro nos lugares parecidos e corrija todos. Se ele puder voltar, crie um teste ou uma trava que o impeça: regra que depende de memória não basta. Na fatia Ticket, partes do ticket sumiam sem erro por dois caminhos diferentes (defeitos 1 e 2 da [revisão](.specs/features/ticket/review.md)).

## Testes

- Ficam em `tests/` e usam o `node:test`. O nome traz o número do critério que provam. Todo critério e todo caso de borda da spec tem o seu.
- Função pura: entrada e saída. O resto: processo de verdade, numa pasta temporária só do teste (`World`, em `tests/world.ts`).
- Sem biblioteca de mock. O que é externo, como o `notify-send`, vira um programa falso escrito à mão.
- Um teste precisa poder falhar. Parta de um estado diferente do esperado e, para "mais de N", teste exatamente N.
- Limite que a spec fixa é conferido pelo número escrito no teste, não pela constante do código.
- Correção de defeito leva um teste que falha no código antigo. A falha precisa ser no comportamento testado. Erro de import não conta.
- **Prazo do Ovenbird só se mede com `world.elapsed()`**, num mundo criado com `uncached()`. `tests/deadlines.test.ts` falha se um teste ler a hora de outro jeito; exceção entra na lista dele, com o motivo. O erro que motivou: com a compilação guardada do CI (PR #15), o programa abre em menos da metade do tempo, e um teste de prazo passaria mesmo com ele lento demais para a pessoa.
- **A meta é até 2 s por teste.** Acima de 5 s, o resumo do CI o lista, sem reprovar. Primeiro conserte o teste, sem tirar o que ele prova. Se ele demora pelo que prova, escreva o motivo em `tests/tempos/motivos.json`. O que motivou: em 30/12/2026, 37 dos 1.429 testes medidos levavam 295 dos 1.752 s da suíte, e nada mostrava quais eram.
- **Bytes se comparam com `equals`, nunca com `deepEqual`.** Quando dois `Buffer` diferem muito, o `deepEqual` do Node monta a diferença linha a linha: com 8 KB ela gasta 1,9 GB, e com 32 KB passa de 6. Use `assert.ok(veio.equals(esperado), <os dois tamanhos>)`. O que motivou: o erro da regra abaixo.
- **No computador, teste fora da caixa do Ovenbird roda com limite de memória:** `npm run limitado -- node --test <arquivos>`. Cada processo usa até um quarto da memória; o limite não é da soma deles. `npm test`, `test:rapido` e `repeat` já o têm. Código sabotado tem um limite menor, também no script de quem revisa: `npm run mutante -- <comando>`, pela regra do [CLAUDE.md](CLAUDE.md). O que motivou: em 30/12/2026, uma sabotagem da revisão, rodada direto no computador, fez um teste passar de 18 GB em segundos, e a memória acabou duas vezes.
- Não apague nem afrouxe um teste para a suíte passar.

O que só uma pessoa consegue ver, como um aviso na tela, vai para "O que não deu para testar" na tabela de critérios da fatia, em `docs/`, até alguém ver.

## Antes de entregar

```bash
# Acrescente ao fim da linha os testes ligados à mudança.
npm run typecheck && npm run limitado -- node --test tests/deadlines.test.ts tests/a3-claude.test.ts tests/a7-tickets.test.ts
```

- **São dois ciclos no computador, e um não substitui o outro.** A cada mudança, `npm run test:rapido`, que roda só os testes de até 0,3 s. Antes do PR, os testes ligados à mudança, como abaixo. A suíte inteira roda no CI. O que motivou: sem um teste curto, ou se esperava minutos a cada mudança, ou se testava só no fim. E o rápido não basta: ele pegou 11 de 30 sabotagens sorteadas.
- Se mexeu em `app/`, ou no contrato do quadro: `npm --prefix app run check`. Os testes que abrem o Electron são `npm --prefix app run check:window`, fora da caixa da prova ([app/README.md](app/README.md)).
- **No computador, antes do PR, rode só os testes ligados à mudança.** A suíte inteira roda no CI. O que motivou: de 24 a 29/12/2026 ela foi de 127 para 1.438 testes, e cada feature esperava por ela no computador e de novo no CI. São ligados:
  - os arquivos de teste que a branch criou ou mudou;
  - os que importam um arquivo de `src/` que mudou: `git grep -l "/<arquivo>.ts'" -- 'tests/*.test.ts'`;
  - os que leem um arquivo de outro tipo que mudou, como `roles/*.md` ou `docs/ticket.md`: `git grep -l "<pasta>/<arquivo>" -- 'tests/*.test.ts'`;
  - os que provam o comando ou o critério que a mudança toca, pelas tabelas em `docs/criterios*.md`. Busca vazia não quer dizer que nenhum teste é ligado: procure pelo comportamento.
- Mudou um ajudante que muitos testes usam, como `tests/world.ts`? Rode os testes que motivaram a mudança e deixe os outros para o CI. Mudou só documento? Bastam os três do comando e os que leem o documento.
- Os três arquivos do comando rodam sempre. O primeiro é a trava dos prazos. Os outros dois têm os 8 testes que usam o Claude Code instalado, e o CI os pula porque não o tem. Se o resultado não disser `skipped 0`, eles não rodaram em lugar nenhum: diga isso no PR.
- **Merge só com o CI inteiro verde no último commit do PR.** Os ligados não garantem o resto: quase todo teste abre o programa inteiro, e em 74 das 124 sabotagens o teste que a pega não importa o arquivo sabotado.
- O CI falhou? Rode no computador o arquivo que falhou e corrija a causa. Não repita o CI até passar.
- Atualize a tabela de critérios da fatia e, se o uso mudou, a página dele em `docs/`. O README só muda se mudou o que ele diz.
- **O README acompanha o produto.** Mudou uma tela, o formato do ticket ou o fluxo do exemplo? Atualize-o no mesmo PR, só com o que já funciona; as fotos da janela saem de novo com `npm --prefix app run photo`. `tests/readme.test.ts` confere o ticket, o trecho do relatório, as telas do terminal, os passos e as colunas; as fotos, só quem olha. O que motivou: até 31/12/2026, o README não mostrava nenhuma tela, e as imagens do repositório eram desenhos com botões que não existiam.
- Diga no PR quais arquivos de teste rodou e o que não rodou. Teste que não foi executado não conta como passou. O total da suíte vem do CI.

## Branches, commits e PRs

- Uma branch por fatia ou correção, a partir da `main` atualizada: `feature/<nome>`, `fix/<nome>`, `docs/<nome>` ou `chore/<nome>`.
- Um commit por etapa da spec, com mensagem em inglês: `feat(ticket): approve the ticket once (S1, criteria 1-6)`. A spec aprovada entra antes do código, em commit próprio.
- Um PR por fatia, com o [modelo](.github/pull_request_template.md) preenchido. Se resolve uma issue, traz `Closes #N` no corpo, não no título, uma vez para cada issue.
- Só abra o PR com a verificação acima passando e a revisão feita.
- O repositório é público: nada de senha, chave, nome de cliente ou de colega, nem caminho da máquina de alguém. A exceção são os créditos do README.
- Push, PR, merge e publicação só com o sim do dono do projeto.

Documentação em português, curta e direta.
