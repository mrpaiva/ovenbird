// Como o probe.cjs, mas usa a janela com o mouse: o xdotool clica e arrasta numa tela virtual com um gerenciador de janelas.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { app, BrowserWindow } = require('electron');
require(path.join(__dirname, '../dist/main.cjs'));

const run = promisify(execFile);
/** @param {(string | number)[]} words */
const mouse = (...words) => run('xdotool', words.map(String));
/** @param {number} ms */
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** Espera até 5 s, e devolve se aconteceu. @param {() => unknown} happened */
async function until(happened) {
  for (let i = 0; i < 100; i++) {
    if (await happened()) return true;
    await sleep(50);
  }
  return false;
}

app.on('browser-window-created', (_, window) => {
  if (BrowserWindow.getAllWindows().length > 1) return;
  window.webContents.once('did-finish-load', async () => {
    /** @type {Record<string, unknown>} */
    const seen = { followed: true };
    /** @param {string} code */
    const inPage = (code) => window.webContents.executeJavaScript(code);
    /** @type {() => Promise<string[]>} */
    const names = () => inPage(`[...document.querySelectorAll('header button')].map((b) => b.getAttribute('aria-label'))`);
    /**
     * Espera a página ter o tamanho da janela. Ela só muda de tamanho depois que o processo que desenha responde, e no CI isso já
     * levou mais de 1 s: o clique caía fora do botão, e a medida era a da janela maximizada. Se ela não chega lá em 5 s,
     * `followed` conta ao teste.
     */
    const settle = async () => {
      if (!await until(async () => String(await inPage('[innerWidth, innerHeight]')) === String(window.getContentSize()))) seen.followed = false;
    };
    /** @param {string} name */
    const click = async (name) => {
      await settle();
      const { x, y } = await inPage(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.querySelector('button[aria-label="${name}"]').getBoundingClientRect())`);
      const place = window.getContentBounds();
      await mouse('mousemove', Math.round(place.x + x), Math.round(place.y + y), 'click', 1);
    };
    const layout = () => inPage(`(() => {
      const scroll = document.querySelector('.scroll');
      scroll.scrollLeft = 150;
      const at = (selector) => { const { x, y } = document.querySelector(selector).getBoundingClientRect(); return [x, y]; };
      return {
        board: document.querySelector('.board').getBoundingClientRect().width, scrolled: scroll.scrollLeft,
        header: at('header'), nav: at('nav'), page: document.documentElement.scrollWidth - innerWidth,
      };
    })()`);

    await until(() => window.isVisible());
    await sleep(500);
    await settle();
    seen.names = await names();
    seen.bar = await inPage(`(() => {
      const { width, height } = document.querySelector('header').getBoundingClientRect();
      const centers = [...document.querySelectorAll('header button')].map((b) => { const r = b.getBoundingClientRect(); return innerWidth - (r.x + r.width / 2); });
      return { full: width === innerWidth, height, centers };
    })()`);
    seen.exposed = await inPage(`({ api: Object.keys(window.ovenbird).sort(), require: typeof require, process: typeof process, ipc: typeof ipcRenderer })`);
    seen.wide = await layout();

    const before = window.getPosition();
    const place = window.getContentBounds();
    await mouse('mousemove', place.x + 300, place.y + 20, 'mousedown', 1);
    // O arrasto só vale a partir do ponto em que o gerenciador de janelas o pega. Sem a pausa, ele às vezes o pegava no segundo passo.
    for (const step of [20, 60, 100]) {
      await mouse('mousemove', '--sync', place.x + 300 + step, place.y + 20 + step / 2);
      await sleep(150);
    }
    await mouse('mouseup', 1);
    await sleep(300);
    seen.moved = window.getPosition().map((now, i) => now - /** @type {number} */ (before[i]));

    await click('Maximizar');
    seen.maximized = await until(() => window.isMaximized()) && await until(async () => (await names()).includes('Restaurar'));
    await click('Restaurar');
    seen.restored = await until(() => !window.isMaximized()) && await until(async () => (await names()).includes('Maximizar'));

    // Outra página, com o mesmo preload, não manda na janela.
    const stranger = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '../dist/preload.cjs') } });
    await stranger.loadURL(window.webContents.getURL());
    for (const order of ['toggleMaximize', 'minimize', 'close']) await stranger.webContents.executeJavaScript(`window.ovenbird.${order}()`);
    await sleep(500);
    seen.stranger = [window.isDestroyed(), window.isMaximized(), window.isMinimized()];
    stranger.destroy();

    await mouse('windowsize', window.getNativeWindowHandle().readUInt32LE(0), 300, 200);
    await sleep(500);
    seen.smallest = window.getSize();
    await settle();
    seen.narrow = await layout();

    await click('Minimizar');
    seen.minimized = await until(() => window.isMinimized());
    // A segunda abertura é um `npm start` como o da pessoa, só que com o Electron do teste.
    const second = await run(/** @type {string} */ (process.env.PROBE_NODE), [path.join(__dirname, 'open.ts'), path.dirname(process.execPath), path.join(__dirname, '..')], { timeout: 10_000 })
      .then(({ stdout }) => ({ code: 0, stdout }), ({ code, stdout }) => ({ code, stdout }));
    seen.second = { ...second, back: await until(() => !window.isMinimized() && window.isFocused()), windows: BrowserWindow.getAllWindows().length };

    fs.writeFileSync(/** @type {string} */ (process.env.PROBE_OUT), JSON.stringify(seen));
    // Se a segunda abertura não a trouxe de volta, o teste precisa dizer isso, e não esperar para sempre.
    window.restore();
    await until(() => !window.isMinimized());
    await sleep(300);
    // O último clique fecha a janela, e o aplicativo termina com ela.
    await click('Fechar');
  });
});
