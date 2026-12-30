// Deixa a janela aberta e faz o que o teste pede, um pedido por vez, pela pasta PROBE_DIR: o teste escreve `pedido-N.json`, e a resposta sai em `resposta-N.json`. Assim o teste muda as execuções com a janela aberta e olha a página no meio.
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');
require(path.join(__dirname, '../dist/main.cjs'));

const dir = /** @type {string} */ (process.env.PROBE_DIR);
/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

app.on('browser-window-created', (_, window) => {
  window.webContents.once('did-finish-load', async () => {
    for (let i = 0; !window.isDestroyed(); i++) {
      const file = path.join(dir, `pedido-${i}.json`);
      while (!fs.existsSync(file)) await sleep(10);
      /** @type {{ page?: string, size?: [number, number], close?: true }} */
      const { page, size, close } = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (size !== undefined) window.setSize(...size);
      const said = page === undefined ? null : await window.webContents.executeJavaScript(page).then((value) => ({ value }), (error) => ({ error: String(error) }));
      const answer = path.join(dir, `resposta-${i}.json`);
      fs.writeFileSync(`${answer}.novo`, JSON.stringify(said));
      fs.renameSync(`${answer}.novo`, answer);
      if (close) return window.close();
    }
  });
});
