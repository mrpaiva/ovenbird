# 95, segunda parte: a janela lê as execuções e mostra o quadro

Feita em sessão, e não pelo Ovenbird, porque a prova precisa do Electron. Branch `feature/app-board`, a partir da `main` com a 95-1 e a 94-2. Um PR só, `Closes #95`.

Critérios da spec: 1, 8 (enquanto lê), 10 (a troca com a janela aberta), 19 e, do 16, "nenhum processo ligado à rede" com o leitor vivo.

- O processo principal abre `src/board-feed.ts` com o Node que rodou o `npm start`, e nunca com o do Electron. Ele não herda variável que mude o Node.
- O leitor escreve uma linha e sai. O processo principal confere a linha (`v` 1, `type` `board`, listas), e a manda à página por um aviso novo do preload, só de ida. A página não ganha nenhuma ordem nova.
- A página pode chegar depois do quadro, ou o quadro depois da página: nos dois casos ela o mostra.
- O leitor não abre, a linha não é entendida, ou ele sai com erro: por enquanto, a janela mostra "Não consegui ler as execuções: <erro>." e não inventa um quadro vazio. Tentar de novo e avisar que o quadro está velho são da #99 e da #100.
- Fechar a janela, ou matar o aplicativo com `kill -9`, não mexe em execução nenhuma: teste com um `flock` vivo no lugar do condutor.
- Tempo: com 60 execuções gravadas, o quadro aparece em até 2 s depois de a janela abrir. O número fica escrito no teste.
- Os dois README deixam de dizer que a janela abre vazia. `docs/criterios-janela-e-quadro.md` ganha a seção desta parte.
- Comparar com `captures/quadro-escuro.png` e `quadro-claro.png` o que já existe: colunas, cores, letras e medidas.
