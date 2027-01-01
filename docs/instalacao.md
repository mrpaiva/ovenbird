# O que a máquina precisa ter

Linux, Node 24, `flock` (util-linux), `bwrap` (bubblewrap), `git`, quando um ticket cita nomes do código, e, para os avisos na área de trabalho, `notify-send`. Passos `agent` pedem também o Claude Code 2.1.354 ou mais novo, com o login do plano feito. O `ovenbird publish` e o `ovenbird ticket` com uma issue do GitHub pedem o [`gh`](https://cli.github.com), com o login feito, e refazer a prova quando a base anda pede o git 2.41 ou mais novo. Não há dependência em execução.

Só quem [escreve o código com o opencode](fluxo.md#escrever-com-o-opencode) precisa dele: é o programa de terminal, 2.6.7 ou mais novo, de https://opencode.ai. O aplicativo de janela tem o mesmo nome e não serve. Não pede conta, login nem chave. `ovenbird check` recusa a versão que rodar código do projeto. O Claude Code continua necessário, porque planeja, prova e revisa.

```bash
npm link            # deixa o comando `ovenbird` disponível a partir da pasta do Ovenbird
npm install && npm run typecheck && npm test
```

O `npm link` aponta para a pasta do Ovenbird, em que você o rodou. Um pacote instalado de verdade não funcionaria, porque o Node não executa `.ts` dentro de `node_modules`.
