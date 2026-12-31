// Como o probe.cjs, mas só espera o quadro, no tema escuro e com o dobro dos pontos, e grava a imagem dele em PROBE_OUT.
const fs = require('node:fs');
const path = require('node:path');
const { app, nativeTheme } = require('electron');
app.commandLine.appendSwitch('force-device-scale-factor', '2');
nativeTheme.themeSource = 'dark';
require(path.join(__dirname, '../dist/main.cjs'));

/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

app.on('browser-window-created', (_, window) => {
  const contents = window.webContents;
  // Mais baixa que a janela normal, para a foto não terminar em colunas vazias.
  window.setContentSize(1440, 780);
  contents.once('did-finish-load', async () => {
    try {
      const isReady = () => contents.executeJavaScript(`document.querySelector('section') !== null`);
      for (let i = 0; i < 200 && !(await isReady()); i++) await sleep(100);
      if (!(await isReady())) throw new Error('o quadro não apareceu em 20 s');
      await contents.executeJavaScript(`document.fonts.ready.then(() => true)`);
      await sleep(500);
      fs.writeFileSync(String(process.env.PROBE_OUT), (await contents.capturePage()).toPNG());
      window.close();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
