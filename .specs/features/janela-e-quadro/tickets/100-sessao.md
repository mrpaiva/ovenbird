# 100: a janela diz quando o quadro está velho

Feita em sessão, e não pelo Ovenbird, porque a prova precisa do Electron. Branch `feature/app-stale-board`, a partir da `main` com a 99 inteira. Um PR só, `Closes #100`.

Critérios da spec: 43, 44 e 45. Nada em `src/` muda.

- A decisão fica numa função pura: do que chegou do leitor (quadro, sinal de vida, fim, linha estranha), com a hora de cada um, e da hora de agora, sai o que a janela mostra. O processo principal só junta os fatos; o relógio fica em volta. Teste sem Electron.
- Mais de 10 s sem notícia: o quadro fica, e no alto aparece "Sem notícias do Ovenbird desde HH:MM. O quadro pode estar velho.", na hora do computador. Com 10 s exatos, sem aviso. A primeira notícia tira o aviso. O tempo é medido por um relógio que não volta: mudar a hora do computador não cria nem esconde o aviso.
- O computador que dorme e acorda pode mostrar o aviso por um instante, até o próximo sinal.
- O leitor termina: o aviso aparece na hora, com a última notícia, e outro leitor é aberto a cada 5 s, até um responder. Nunca há dois: só se abre outro depois do fim do anterior. Um leitor que abre e morre logo não faz a janela tentar mais depressa.
- Um leitor preso, vivo e sem notícia: só o aviso. Ele não é morto nem trocado.
- Nenhum quadro chegou ainda, e o leitor falhou: "Não consegui ler as execuções: <erro>. Tentando de novo.", no lugar do quadro.
- Outra versão do contrato, ou uma linha que a janela não entende: "A janela e o motor são de versões diferentes. Feche, rode npm run build em app/ e abra de novo.", sem quadro e sem tentar outra vez. O leitor é encerrado. Um leitor que morre no meio de uma linha não conta como linha estranha.
- Fechar a janela cancela a tentativa marcada: nenhum leitor nasce depois.
- O aviso é lido pelo leitor de tela sem tirar o foco (`role="status"`), empurra o quadro sem cobrir nada e usa cores que o CSS já tem. As telas não o trazem: fica discreto, e o magenta continua só para "Sua vez".
- Testes no Electron de verdade, em `app/tests/window.ts`, com um leitor falso escrito à mão: preso, que termina, que volta, de outra versão. Conte os leitores vivos durante todo o teste. O que passa de 5 s pelo que prova ganha o motivo escrito, se a regra de tempo por teste valer em `app/`.
- `docs/criterios-janela-e-quadro.md` ganha a seção desta issue.
