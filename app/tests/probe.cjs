// Roda dentro do Electron, no lugar da entrada do aplicativo: carrega a janela de verdade e a olha por dentro, sem porta de depuração.
// O teste lê o que ele grava em PROBE_OUT.
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, nativeTheme, session } = require('electron');
require(path.join(__dirname, '../dist/main.cjs'));
// O registro de rede do próprio Chromium: mostra também o que não parte da página nem da sessão.
app.commandLine.appendSwitch('log-net-log', /** @type {string} */ (process.env.PROBE_NET));

const url = /** @type {string} */ (process.env.PROBE_URL);
/** @param {Promise<unknown>} request */
const outcome = (request) => request.then(() => 'carregou', () => 'recusado');

/** Roda na página, no mesmo mundo do código dela. @param {string} url */
async function inPage(url) {
  /** @param {string} address */
  const get = (address) => fetch(address).then(() => 'carregou', () => 'recusado');
  /** @param {string} font */
  const font = async (font) => (await document.fonts.load(`13px "${font}"`, 'ação')).length > 0;
  const image = new Image();
  const remoteImage = new Promise((done) => {
    image.onload = () => done('carregou');
    image.onerror = () => done('recusado');
  });
  image.src = `${url}/imagem.png`;
  return {
    require: typeof require,
    process: typeof process,
    title: document.title,
    text: document.body.innerText.trim(),
    logo: document.querySelector('img')?.naturalWidth,
    fonts: [await font('Inter Variable'), await font('Space Grotesk Variable'), await font('JetBrains Mono Variable')],
    bodyFont: getComputedStyle(document.body).fontFamily,
    nameFont: getComputedStyle(/** @type {Element} */ (document.querySelector('.name'))).fontFamily,
    open: window.open(url),
    internet: await get(url),
    file: await get('file:///etc/passwd'),
    remoteImage: await remoteImage,
    notification: await Notification.requestPermission(),
    geolocation: (await navigator.permissions.query({ name: 'geolocation' })).state,
  };
}

/** @param {number} pid */
function isolation(pid) {
  const status = fs.readFileSync(`/proc/${pid}/status`, 'utf8');
  /** @param {string} name */
  const field = (name) => new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(status)?.[1];
  return { seccomp: field('Seccomp'), noNewPrivs: field('NoNewPrivs'), capabilities: field('CapEff'), pids: field('NSpid')?.split(/\s+/).length };
}

app.on('web-contents-created', (_, contents) => {
  /** @type {boolean[]} */
  const downloads = [];
  // Depois de o aplicativo pôr as recusas dele, para ver o que elas decidiram.
  contents.once('did-finish-load', async () => {
    contents.session.on('will-download', (event) => downloads.push(event.defaultPrevented));
    const window = /** @type {BrowserWindow} */ (BrowserWindow.fromWebContents(contents));
    /** @param {string} code */
    const run = (code) => contents.executeJavaScript(code, true);
    const page = await run(`(${inPage})(${JSON.stringify(url)})`);

    /** @type {Record<string, unknown>} */
    const colors = {};
    for (const theme of /** @type {const} */ (['light', 'dark'])) {
      nativeTheme.themeSource = theme;
      await new Promise((done) => setTimeout(done, 300));
      colors[theme] = await run('getComputedStyle(document.body).backgroundColor');
      if (process.env.PROBE_SHOTS) fs.writeFileSync(`${process.env.PROBE_SHOTS}/${theme}.png`, (await contents.capturePage()).toPNG());
    }

    await run(`{ const a = document.createElement('a'); a.href = 'logo.png'; a.download = 'logo.png'; document.body.append(a); a.click(); }`);
    await run(`location.href = ${JSON.stringify(url)}; undefined`);
    await run(`location.href = 'file:///etc/passwd'; undefined`);
    await run(`{ const f = document.createElement('iframe'); f.src = ${JSON.stringify(url)}; document.body.append(f); }`);
    await new Promise((done) => setTimeout(done, 1000));

    const report = {
      page, colors, downloads,
      address: contents.getURL(),
      size: window.getSize(),
      windows: BrowserWindow.getAllWindows().length,
      isolation: isolation(contents.getOSProcessId()),
      main: isolation(process.pid),
      // Sem a página no meio: o que a própria sessão deixa passar.
      session: {
        own: await outcome(session.defaultSession.fetch('ovenbird://app/index.html')),
        missing: (await session.defaultSession.fetch('ovenbird://app/../main.cjs')).status,
        internet: await outcome(session.defaultSession.fetch(url)),
        file: await outcome(session.defaultSession.fetch('file:///etc/passwd')),
      },
    };
    // Por último, sem a recusa do aplicativo: mostra que era ela que segurava o pedido, e que o registro de rede vê.
    session.defaultSession.webRequest.onBeforeRequest(null);
    await session.defaultSession.fetch(`${url}/registro`);
    fs.writeFileSync(/** @type {string} */ (process.env.PROBE_OUT), JSON.stringify(report));
    window.close();
  });
});
