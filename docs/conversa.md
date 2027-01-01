# Conversar com um agente

Com a instrução ligada, você pergunta "o que precisa de mim?" na sessão de agente que já usa. Ele mostra a lista do `ovenbird pending`, explica cada item citando os arquivos da execução, responde com as suas palavras e mostra o comando exato. Só roda depois do seu sim. Você não precisa decorar comando nenhum.

A instrução está em [skills/ovenbird/SKILL.md](../skills/ovenbird/SKILL.md).

## Ligar ao seu agente

Primeiro, o `ovenbird` precisa estar no PATH. Na pasta do Ovenbird, rode `npm link`, como em [instalacao.md](instalacao.md).

Depois, ligue a pasta `skills/ovenbird` na pasta de skills do agente. Na pasta do Ovenbird, no Claude Code:

```bash
mkdir -p ~/.claude/skills && ln -s "$PWD/skills/ovenbird" ~/.claude/skills/ovenbird
```

No Codex:

```bash
mkdir -p ~/.agents/skills && ln -s "$PWD/skills/ovenbird" ~/.agents/skills/ovenbird
```

Rode cada linha uma vez só. De novo, o `ln -s` cria a ligação dentro da própria pasta `skills/ovenbird`.

O [roteiro à mão](teste-conversa.md) ainda não passou inteiro em nenhum dos dois. No Claude Code, a maior parte dele já foi [vista sem tela](teste-conversa.md#o-que-já-foi-visto-sem-tela). No Codex, ninguém viu a instrução ser lida.

## A regra de permissão

No Claude Code, o bloco abaixo é uma regra que faz o programa perguntar antes de cada resposta, e você vê o comando exato antes do sim. O Ovenbird não escreve na configuração do agente, então é a pessoa quem o cola:

```json
{ "permissions": { "ask": ["Bash(ovenbird answer *)", "Bash(ovenbird review *)", "Bash(ovenbird resume *)", "Bash(ovenbird cancel *)", "Bash(ovenbird publish *)"] } }
```

- Ela não é uma barreira de segurança: só pega o comando escrito assim. Um comando embrulhado de outro jeito passa.
- Em `~/.claude/settings.json` ela vale para todas as sessões. Uma sessão que trabalha sem ninguém por perto para e espera a sua resposta.
- Para valer só na sessão em que você conversa, o bloco vai em `.claude/settings.local.json`, na pasta em que ela é aberta.
- No modo `dontAsk`, o Claude Code nega o comando em vez de perguntar.
- Se o arquivo de configuração já existe, junte as chaves ao que há nele. Não cole um segundo objeto.

## Com o sandbox do Claude Code ligado

O sandbox vem desligado. Se você o liga, o `ovenbird` roda numa caixa que encerra tudo ao fechar, e uma execução continuada ali para no meio. Para deixar o Ovenbird fora dele, use `"sandbox": { "excludedCommands": ["ovenbird *"] }` na configuração. O `ovenbird` avisa quando roda numa caixa assim.

O sandbox pode não abrir. Num Ubuntu, ele parou com `apply-seccomp: … Permission denied`, provavelmente porque o sistema restringe esse tipo de caixa.

## Sem agente nenhum

Rode `ovenbird pending`. Ele mostra a mesma lista, no terminal. Os comandos que ele sugere estão em [comandos.md](comandos.md).
