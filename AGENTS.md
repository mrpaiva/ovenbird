# AGENTS.md

Regras para quem muda este repositório, pessoa ou agente. O que o Ovenbird faz e como usar está no [README](README.md); por que ele é assim, em [design.md](docs/design.md).

## Specs com o TLC

- O trabalho anda em fatias, na ordem do [design](docs/design.md). Cada fatia é planejada e construída com a skill `tlc-spec-lean`, e as regras dela valem aqui. Se a skill não puder ser ativada, pare e avise. Não siga sem ela.
- A spec fica em `.specs/features/<fatia>/plan.md`, com critérios numerados. Nenhum código começa antes de o dono do projeto aprovar a spec.
- Leia a spec e os módulos que ela toca. O papel de cada arquivo está na tabela do README.
- A spec deixou algo em aberto que muda o resultado? Pergunte. O texto que a pessoa lê na tela é fixado na spec, antes do teste.
- Se a construção precisar sair da spec, corrija a spec no mesmo commit.
- Antes da primeira etapa, anote quantos testes passam. No fim, o total é esse número mais os novos.
- Quem revisa não é quem construiu: outra pessoa ou outro agente confere cada critério, e o resultado fica em `review.md`, na pasta da fatia.

## Código

- TypeScript executado direto pelo Node 24, sem build: só sintaxe apagável (nada de `enum` nem `namespace`), imports com `.ts` e `import type` para tipos.
- Nenhuma dependência em execução. Antes de propor uma de desenvolvimento, confira se o Node ou o repositório já resolvem.
- Decisão fica em função pura (`flow.ts`, `state.ts`, `ticket.ts`). Processo, disco e relógio ficam em volta, na camada mais fina possível.
- O estado de uma execução é sempre calculado de `events.jsonl`. Não grave o que dá para calcular.
- Erro diz o que falta e onde, em português. Entrada não entendida é recusada, nunca ignorada em silêncio.

## Testes

- Ficam em `tests/` e usam o `node:test`. O nome traz o número do critério que provam. Todo critério e todo caso de borda da spec tem o seu.
- Função pura: entrada e saída. O resto: processo de verdade, numa pasta temporária só do teste (`World`, em `tests/world.ts`).
- Sem biblioteca de mock. O que é externo, como o `notify-send`, vira um programa falso escrito à mão.
- Um teste precisa poder falhar. Parta de um estado diferente do esperado e, para "mais de N", teste exatamente N.
- Limite que a spec fixa é conferido pelo número escrito no teste, não pela constante do código.
- Correção de defeito leva um teste que falha no código antigo.
- Não apague nem afrouxe um teste para a suíte passar.

O que só uma pessoa consegue ver, como um aviso na tela, vai para "O que não deu para testar" na tabela de critérios da fatia, em `docs/`, até alguém ver.

## Antes de entregar

```bash
npm run typecheck && npm test
```

- Atualize a tabela de critérios da fatia e, se o uso mudou, o README.
- Diga o que rodou e o que não rodou. Teste que não foi executado não conta como passou.

## Branches, commits e PRs

- Uma branch por fatia ou correção, a partir da `main` atualizada: `feature/<nome>`, `fix/<nome>`, `docs/<nome>` ou `chore/<nome>`.
- Um commit por etapa da spec, com mensagem em inglês: `feat(ticket): approve the ticket once (S1, criteria 1-6)`. A spec aprovada entra antes do código, em commit próprio.
- Um PR por fatia, com o [modelo](.github/pull_request_template.md) preenchido. Se resolve uma issue, traz `Closes #N` no corpo, não no título, uma vez para cada issue.
- Só abra o PR com a verificação acima passando e a revisão feita.
- O repositório é público: nada de senha, chave, nome de cliente ou de colega, nem caminho da máquina de alguém. A exceção são os créditos do README.
- Push, PR, merge e publicação só com o sim do dono do projeto.

Documentação em português, curta e direta.
