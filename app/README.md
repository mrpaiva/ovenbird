# A janela do Ovenbird

Por enquanto ela abre vazia: o quadro com as execuções vem nas próximas partes da [spec](../.specs/features/janela-e-quadro/plan.md). Só Linux, em x86_64.

## Abrir

Precisa do Node 24 e do passo de [Isolamento](#isolamento), uma vez. Depois, em `app/`:

```bash
npm ci && npm run build
```

```bash
npm start
```

O terminal fica preso à janela até ela fechar. Com a janela já aberta, um segundo `npm start` a traz para a frente e sai. Os dados do Electron ficam em `~/.config/ovenbird-app`.

## Isolamento

A janela vai mostrar texto de issues e de agentes. O Chromium isola a página do resto do computador, e o Ovenbird não abre sem isso. O Ubuntu, desde o 23.10, só deixa um programa se isolar assim se o administrador der a ele um perfil do AppArmor.

Num terminal comum, na pasta do repositório:

```bash
sudo bash app/instalar-electron.sh
```

O script baixa o Electron, confere a soma dele, põe em `/opt/ovenbird-electron/<versão>` e instala o perfil [ovenbird-electron](apparmor/ovenbird-electron), que vale só para esse programa. Serve para todos os clones. Rode de novo quando a versão do Electron mudar no `package.json`.

A pasta é do administrador para que nenhum agente troque o programa que tem a permissão.

Para desfazer:

```bash
sudo bash app/instalar-electron.sh desfazer
```

Se a mensagem continuar depois de instalar, confira se o perfil está ativo. Este comando precisa escrever `ovenbird-electron (unconfined)`:

```bash
sudo grep ovenbird-electron /sys/kernel/security/apparmor/profiles
```

Um terminal aberto de dentro de um programa que já tem essa permissão, como o aplicativo do Claude, passa mesmo sem o perfil. Teste num terminal comum.

## Mudar o aplicativo

`npm run check` confere os tipos, compila e roda os testes que não abrem janela.

`npm run check:window` abre o Electron de verdade numa tela virtual, e precisa do `xvfb-run`, do `openbox` e do `xdotool`, que clica nos botões. Usa o Electron de `/opt`. Sem ele, dá para usar o que o npm baixa, mas aí o perfil não é provado, e dois testes são pulados:

```bash
npx install-electron && OVENBIRD_APP_ELECTRON=node_modules/electron/dist npm run check:window
```

A variável só vale para os testes. O `npm start` abre sempre o de `/opt`, e nenhuma opção nem variável chega ao Electron para desligar o isolamento.

| Arquivo | Papel |
| --- | --- |
| `start.mjs` | confere o Node e chama `src/start.ts` |
| `src/start.ts` | abre o Electron e diz por que a janela não abriu |
| `src/main.ts` | roda no Electron: cria a janela e fecha tudo o que a página não usa |
| `src/preload.ts`, `src/controls.ts` | os botões da barra: o que a página pode pedir à janela |
| `src/package.ts` | que endereço é do pacote, e que arquivo sai dele |
| `src/page/` | a página |
| `instalar-electron.sh` | o passo do administrador |
