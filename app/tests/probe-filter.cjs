// Como o probe-controls.cjs, mas usa o filtro por projeto e o menu que recolhe, com o mouse e o teclado, sobre o quadro que o leitor de verdade mandou. Grava em PROBE_OUT o que a página mostrou depois de cada passo.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { app, nativeTheme } = require('electron');
require(path.join(__dirname, '../dist/main.cjs'));

const run = promisify(execFile);
/** @param {(string | number)[]} words */
const input = (...words) => run('xdotool', words.map(String));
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
  const contents = window.webContents;
  contents.once('did-finish-load', async () => {
    /** @type {Record<string, unknown>} */
    const seen = { followed: true };
    /** @param {string} code */
    const inPage = (code) => contents.executeJavaScript(code);
    const settle = async () => {
      if (!await until(async () => String(await inPage('[innerWidth, innerHeight]')) === String(window.getContentSize()))) seen.followed = false;
      await sleep(100);
    };
    const look = () => inPage(`(() => {
      const text = (e) => e.innerText.replace(/\\s+/g, ' ').trim();
      const all = (selector) => [...document.querySelectorAll(selector)].map(text);
      const box = (selector) => { const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect(); return [x, y, width, height].map(Math.round); };
      return {
        heading: text(document.querySelector('h1')), tabs: all('.tabs button'), pressed: all('[aria-pressed="true"]'), current: all('nav [aria-current="true"]'),
        lanes: [...document.querySelectorAll('section')].map((s) => [s.className, Number(s.querySelector('.count').textContent), s.querySelectorAll('article').length]),
        titles: all('h3').sort(), foot: all('.outside'), empty: all('.empty'), menu: text(document.querySelector('nav')),
        marked: getComputedStyle(document.querySelector('nav [aria-current]')).backgroundColor, focus: document.activeElement.getAttribute('aria-label') ?? text(document.activeElement), outline: getComputedStyle(document.activeElement).outlineStyle,
        nav: box('nav'), main: box('main'), strip: box('.tabs'), board: box('.board'), scrolled: document.querySelector('.scroll').scrollLeft,
      };
    })()`);
    /** A página conta os cliques e as teclas que recebeu: numa máquina ocupada, eles chegam bem depois de o `xdotool` terminar. */
    const listen = () => inPage(`window.heard = { click: 0, keyup: 0 }; for (const type of ['click', 'keyup']) addEventListener(type, () => { window.heard[type]++; }, true);`);
    /** Faz e espera a página receber. @param {'click' | 'keyup'} type @param {number} count @param {() => Promise<unknown>} act */
    const heard = async (type, count, act) => {
      const before = await inPage(`window.heard.${type}`);
      await act();
      if (!await until(async () => await inPage(`window.heard.${type}`) >= before + count)) seen.followed = false;
      await sleep(100);
    };
    /** Clica no meio de um elemento, com o mouse. @param {string} find O código que acha o elemento. */
    const click = async (find) => {
      await settle();
      const { x, y } = await inPage(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))((${find}).getBoundingClientRect())`);
      const place = window.getContentBounds();
      await heard('click', 1, () => input('mousemove', Math.round(place.x + x), Math.round(place.y + y), 'click', 1));
    };
    /** @param {string} area @param {string} name */
    const named = (area, name) => `[...document.querySelectorAll('${area} button')].find((b) => (b.querySelector('.label')?.textContent ?? b.getAttribute('aria-label')) === '${name}')`;
    /** @param {string[]} keys */
    const press = async (...keys) => {
      await heard('keyup', keys.length, () => input('key', ...keys));
    };
    /** Um quadro novo, como o processo principal manda. @param {unknown} board */
    const send = async (board) => {
      contents.send('reading', { board });
      await sleep(200);
    };
    /** @param {string} name */
    const shot = async (name) => {
      if (!process.env.PROBE_SHOTS) return;
      for (const theme of /** @type {const} */ (['dark', 'light'])) {
        nativeTheme.themeSource = theme;
        await sleep(300);
        fs.writeFileSync(path.join(process.env.PROBE_SHOTS, `${name}-${theme}.png`), (await contents.capturePage()).toPNG());
      }
    };

    const answered = () => until(() => inPage(`document.querySelector('section') !== null`));
    await answered();
    await until(() => window.isVisible());
    await sleep(500);
    await settle();
    await listen();
    /** @type {{ cards: { project: string }[], projects: { key: string, name: string }[] }} */
    const board = (await inPage(`new Promise((done) => window.ovenbird.onReading(done))`)).board;
    const loja = /** @type {{ key: string }} */ (board.projects.find(({ name }) => name === 'loja')).key;

    seen.opened = await look();
    await shot('todos');
    await click(named('.tabs', 'loja'));
    seen.byTab = await look();
    await shot('loja');
    await click(named('nav', 'blog'));
    seen.byMenu = await look();
    await shot('blog');
    await click(named('.tabs', 'Todos'));
    seen.allByTab = await look();
    await click(named('nav', 'loja'));
    await click(named('nav', 'Quadro'));
    seen.allByMenu = await look();

    // O projeto escolhido fica sem cartão, depois some da lista, e volta.
    await click(named('.tabs', 'loja'));
    const cards = board.cards.filter(({ project }) => project !== loja);
    await send({ ...board, cards });
    seen.emptied = await look();
    await send({ ...board, cards, projects: board.projects.filter(({ key }) => key !== loja) });
    seen.gone = await look();
    await send(board);
    seen.back = await look();

    // O menu recolhido não mexe no filtro, e o foco fica no botão.
    await click(named('header', 'Recolher o menu lateral'));
    seen.hidden = await look();
    await shot('recolhido');
    await click(named('header', 'Mostrar o menu lateral'));
    seen.shown = await look();

    // Só o teclado, a partir do botão que recolhe o menu.
    await press('Return');
    seen.keyHidden = await look();
    await press('space');
    seen.keyShown = await look();
    await inPage(`(${named('nav', 'Quadro')}).focus()`);
    await press('Tab');
    seen.tabbed = await look();
    await press('Return');
    seen.byEnter = await look();
    await inPage(`(${named('.tabs', 'Todos')}).focus()`);
    await press('Tab', 'Tab');
    await press('space');
    seen.bySpace = await look();

    // Numa janela estreita, Sua vez volta a todos e traz a coluna para a vista.
    window.setSize(960, 600);
    await settle();
    seen.narrow = await look();
    await click(named('nav', 'Sua vez'));
    seen.yours = await look();
    seen.yoursInView = await inPage(`(() => { const lane = document.querySelector('.you').getBoundingClientRect(), view = document.querySelector('.scroll').getBoundingClientRect(); return lane.left >= view.left && lane.right <= view.right; })()`);

    // Muitos projetos: a faixa das abas rola, e o quadro não sai do lugar.
    const many = Array.from({ length: 40 }, (_, i) => ({ key: `m${i}`, name: i === 0 ? 'nome comprido '.repeat(20) : `projeto ${i}`, cancelled: 0, old: 0 }));
    await send({ ...board, projects: [...board.projects, ...many], cards: [...board.cards, ...many.map(({ key }) => ({ run: key, project: key, title: key, column: 'queue' }))] });
    seen.many = await look();
    await shot('muitos');
    await click(named('.tabs', 'Todos'));
    await inPage(`(${named('nav', 'projeto 39')}).scrollIntoView()`);
    await click(named('nav', 'projeto 39'));
    seen.strip = await inPage(`(() => {
      const strip = document.querySelector('.tabs'), tab = strip.querySelector('[aria-pressed="true"]').getBoundingClientRect(), view = strip.getBoundingClientRect();
      const long = [...strip.querySelectorAll('.label')].find((l) => l.textContent.startsWith('nome comprido'));
      return { rolls: strip.scrollWidth > strip.clientWidth, vertical: strip.scrollHeight - strip.clientHeight, chosenInView: tab.left >= view.left && tab.right <= view.right, whole: tab.bottom <= view.top + strip.clientHeight, cut: long.scrollHeight > long.clientHeight, page: document.documentElement.scrollWidth - innerWidth };
    })()`);

    // Ao abrir de novo, o filtro é Todos.
    const loaded = new Promise((done) => contents.once('did-finish-load', () => done(undefined)));
    contents.reload();
    await loaded;
    await answered();
    seen.again = await look();
    fs.writeFileSync(/** @type {string} */ (process.env.PROBE_OUT), JSON.stringify(seen));
    window.close();
  });
});
