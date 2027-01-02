// Deixa a janela aberta e faz o que o teste pede, um pedido por vez, pela pasta PROBE_DIR: o teste escreve `pedido-N.json`, e a resposta sai em `resposta-N.json`. Assim o teste muda as execuções com a janela aberta e olha a página no meio.
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
require(path.join(__dirname, '../dist/main.cjs'));

const dir = /** @type {string} */ (process.env.PROBE_DIR);
/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

let isServed = false;
app.on('browser-window-created', (_, window) => {
  // Só a primeira janela atende: a outra página do pedido `stranger` também passa por aqui.
  if (isServed) return;
  isServed = true;
  window.webContents.once('did-finish-load', async () => {
    for (let i = 0; !window.isDestroyed(); i++) {
      const file = path.join(dir, `pedido-${i}.json`);
      while (!fs.existsSync(file)) await sleep(10);
      /** @type {{ page?: string, size?: [number, number], press?: string[], write?: string, click?: string, drag?: string, send?: unknown, stranger?: string, close?: true }} */
      const { page, size, press, write, click, drag, send, stranger, close } = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (size !== undefined) window.setSize(...size);
      // O teclado e o mouse passam pelo Chromium, como os da pessoa, e não por um evento que a página cria.
      if (press !== undefined || click !== undefined || drag !== undefined) window.webContents.focus();
      for (const keys of press ?? []) {
        // `Control+Enter` aperta as duas juntas.
        const keyCode = keys.replace('Control+', '');
        const modifiers = keys === keyCode ? [] : [/** @type {const} */ ('control')];
        for (const type of /** @type {const} */ (['rawKeyDown', 'char', 'keyUp'])) if (type !== 'char' || keyCode === 'Enter') window.webContents.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : keyCode, modifiers });
      }
      // No campo que tem o foco, como quem escreve.
      if (write !== undefined) await window.webContents.insertText(write);
      if (click !== undefined) {
        // Uma caixa recém-aberta começa desligada, e a pessoa espera o botão.
        await window.webContents.executeJavaScript(`new Promise((done) => { const end = Date.now() + 2000; const look = () => (${click})?.disabled !== true || Date.now() > end ? done(true) : setTimeout(look, 10); look(); })`);
        // No canto de cima do elemento, e não no meio: outro elemento pode estar por cima dele.
        const { x, y } = await window.webContents.executeJavaScript(`(() => { const { x, y } = (${click}).getBoundingClientRect(); return { x: Math.round(x + 5), y: Math.round(y + 5) }; })()`);
        for (const type of /** @type {const} */ (['mouseDown', 'mouseUp'])) window.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
      }
      if (drag !== undefined) {
        // Aperta no começo do elemento, anda 60 px e solta: é como se seleciona um texto.
        const { x, y } = await window.webContents.executeJavaScript(`(() => { const { x, y } = (${drag}).getBoundingClientRect(); return { x: Math.round(x + 2), y: Math.round(y + 8) }; })()`);
        window.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
        for (const step of [20, 40, 60]) window.webContents.sendInputEvent({ type: 'mouseMove', x: x + step, y, button: 'left', modifiers: ['leftbuttondown'] });
        window.webContents.sendInputEvent({ type: 'mouseUp', x: x + 60, y, button: 'left', clickCount: 1 });
      }
      // O que o processo principal mandaria ao painel.
      if (send !== undefined) window.webContents.send('run-reading', send);
      if (stranger !== undefined) {
        // Outra página, com o mesmo preload.
        const other = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '../dist/preload.cjs') } });
        await other.loadURL(window.webContents.getURL());
        await other.webContents.executeJavaScript(stranger);
        await sleep(300);
        other.destroy();
      }
      const said = page === undefined ? null : await window.webContents.executeJavaScript(page).then((value) => ({ value }), (error) => ({ error: String(error) }));
      const answer = path.join(dir, `resposta-${i}.json`);
      fs.writeFileSync(`${answer}.novo`, JSON.stringify(said));
      fs.renameSync(`${answer}.novo`, answer);
      if (close) return window.close();
    }
  });
});
