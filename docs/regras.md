# Seguir as regras do repositório

Todo repositório tem um jeito de trabalhar, e a mudança precisa segui-lo. Num fluxo com agente, o `check` e a aprovação mostram o que o Ovenbird achou, antes de gastar:

```
regras do repositório: AGENTS.md, .github/CONTRIBUTING.md, .github/pull_request_template.md, README.md
commits do repositório: em inglês, no formato tipo(escopo): assunto
branch da entrega: fix/keep-the-screen-of-a-session-p20xza
texto do PR: em inglês, no modelo .github/pull_request_template.md
```

**Onde ele procura,** no commit de partida (a lista mostra até 20, com os da raiz primeiro):

- `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.windsurfrules` e `.clinerules`, em qualquer pasta, e tudo o que estiver em `.cursor/rules/`;
- `.github/copilot-instructions.md` e `.github/instructions/`;
- `CONTRIBUTING`, o modelo de PR e o `README`, na raiz; os dois primeiros também em `.github/` e em `docs/`.

A lista é a mesma para qualquer programa de agente. Uma regra que está em outro lugar só é vista se um destes arquivos levar a ela.

**O que acontece com elas.** Cada agente recebe a lista e lê os arquivos na cópia. O planejador diz que regras valem para a mudança, e qual não dá para seguir, com o motivo. O revisor confere. Uma regra que ele aponta como não seguida volta uma vez ao planejador, se ela está mesmo escrita onde ele diz e se sobra ao menos metade do limite. A mudança que já tinha passado na prova fica em `provada.patch`, na pasta da execução. O que continuar de fora aparece no `status`, no `entrega.md` e no PR, com quem disse e por quê.

**O que uma regra não muda:** o ticket, os limites, os arquivos protegidos, a prova e a sua aprovação. Se a própria mudança altera um arquivo de regra, vale o texto de antes, e o arquivo aparece em `Leia com atenção`.

**O que continua com você.** Quem escreve o ticket lê as regras antes, porque os campos de [`## Delivery`](ticket.md#as-partes) vão como estão. E o que elas mandam rodar antes do PR vai em `checks`: o Ovenbird não roda um comando porque um arquivo do repositório mandou.
