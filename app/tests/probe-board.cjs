// Como o probe.cjs, mas olha o quadro que o leitor de verdade mandou. Grava em PROBE_FIRST o que a página mostra antes dele, e em PROBE_OUT, o resto.
const fs = require('node:fs');
const path = require('node:path');
const { app, nativeTheme } = require('electron');
require(path.join(__dirname, '../dist/main.cjs'));

/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** O teste espera o arquivo existir, e não pode lê-lo pela metade. @param {string | undefined} file @param {unknown} value */
function write(file, value) {
  if (file === undefined) return;
  fs.writeFileSync(`${file}.novo`, JSON.stringify(value));
  fs.renameSync(`${file}.novo`, file);
}

app.on('browser-window-created', (_, window) => {
  const start = performance.now();
  const contents = window.webContents;
  /** @param {string} code */
  const inPage = (code) => contents.executeJavaScript(code);
  const text = () => inPage(`document.body.innerText.replace(/\\s+/g, ' ').trim()`);
  /** Espera a resposta do leitor aparecer, por até 20 s. */
  const answered = async () => {
    for (let i = 0; i < 2000; i++) {
      if (await inPage(`document.querySelector('section') !== null || document.querySelector('.reading')?.textContent.startsWith('Não') === true`)) return;
      await sleep(10);
    }
  };
  contents.once('did-finish-load', async () => {
    write(process.env.PROBE_FIRST, await text());
    await answered();
    /** @type {Record<string, unknown>} */
    const seen = { ms: performance.now() - start, text: await text() };
    seen.lanes = await inPage(`[...document.querySelectorAll('section')].map((s) => [s.className, Number(s.querySelector('.count').textContent), s.querySelectorAll('article').length])`);
    seen.titles = await inPage(`[...document.querySelectorAll('h3')].map((h) => h.textContent)`);
    // Quem começa a ouvir depois da resposta também a recebe: a página pode demorar mais que o leitor.
    seen.late = await inPage(`Promise.race([new Promise((done) => window.ovenbird.onReading((reading) => done(Object.keys(reading)))), new Promise((done) => setTimeout(done, 1000, 'nada'))])`);
    /** @type {Record<string, unknown>} */
    const colors = {};
    for (const theme of /** @type {const} */ (['light', 'dark', 'light'])) {
      nativeTheme.themeSource = theme;
      await sleep(300);
      colors[theme] = await inPage(`['section', 'article', 'h3', '.you .count'].map((one) => { const e = document.querySelector(one); return e && getComputedStyle(e)[one === 'section' || one === 'article' ? 'backgroundColor' : 'color']; })`);
      if (process.env.PROBE_SHOTS) fs.writeFileSync(`${process.env.PROBE_SHOTS}/${theme}.png`, (await contents.capturePage()).toPNG());
    }
    seen.colors = colors;
    // Uma página que chega depois do quadro: a mesma janela, carregada outra vez.
    const loaded = new Promise((done) => contents.once('did-finish-load', () => done(undefined)));
    contents.reload();
    await loaded;
    await answered();
    seen.again = await text();
    write(process.env.PROBE_OUT, seen);
    window.close();
  });
});
