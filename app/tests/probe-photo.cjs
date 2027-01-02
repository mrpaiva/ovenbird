// Como o probe.cjs, mas só espera o quadro e grava, na pasta PROBE_OUT, as imagens que o README mostra, com o dobro dos pontos.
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
  /** @param {string} code */
  const inPage = (code) => contents.executeJavaScript(code);
  // Mais baixa que a janela normal, para a foto não terminar em colunas vazias.
  window.setContentSize(1440, 780);
  /** Só vão para o disco no fim, para uma falha não deixar fotos novas ao lado de antigas. @type {[string, Buffer][]} */
  const photos = [];
  /** Quem escreve o WebP é a própria página: o Electron só sabe PNG e JPEG. @param {string} name @param {Electron.Rectangle} [part] */
  const shoot = async (name, part) => {
    await sleep(500);
    const png = (await contents.capturePage(part)).toPNG().toString('base64');
    const webp = await inPage(`(async () => {
      const image = await createImageBitmap(new Blob([Uint8Array.fromBase64('${png}')]));
      const canvas = new OffscreenCanvas(image.width, image.height);
      canvas.getContext('2d').drawImage(image, 0, 0);
      return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.92 })).arrayBuffer()).toBase64();
    })()`);
    photos.push([name, Buffer.from(webp, 'base64')]);
  };
  contents.once('did-finish-load', async () => {
    try {
      const isReady = () => inPage(`document.querySelector('section') !== null`);
      for (let i = 0; i < 200 && !(await isReady()); i++) await sleep(100);
      if (!(await isReady())) throw new Error('o quadro não apareceu em 20 s');
      await inPage(`document.fonts.ready.then(() => true)`);
      await shoot('quadro.webp');
      // De perto: as colunas Conferência e Sua vez, até o fim do cartão mais baixo.
      await shoot('cartoes.webp', await inPage(`(() => {
        const [check, you] = ['check', 'you'].map((name) => document.querySelector('section.' + name).getBoundingClientRect());
        const end = Math.max(...[...document.querySelectorAll('.check article, .you article')].map((card) => card.getBoundingClientRect().bottom));
        return { x: Math.floor(check.left), y: Math.floor(check.top), width: Math.ceil(you.right - check.left), height: Math.ceil(end - check.top) + 12 };
      })()`));
      await inPage(`[...document.querySelectorAll('article')].find((card) => card.textContent.includes('Botão some')).click()`);
      const isOpen = () => inPage(`document.querySelector('.run-cases') !== null`);
      for (let i = 0; i < 100 && !(await isOpen()); i++) await sleep(100);
      if (!(await isOpen())) throw new Error('o painel não apareceu em 10 s');
      await shoot('painel.webp');
      await inPage(`document.querySelector('[aria-label="Fechar o painel"]').click()`);
      await inPage(`[...document.querySelectorAll('article')].find((card) => card.textContent.includes('Repetir um evento')).click()`);
      const isAsking = () => inPage(`document.querySelector('.run-turn') !== null`);
      for (let i = 0; i < 100 && !(await isAsking()); i++) await sleep(100);
      if (!(await isAsking())) throw new Error('a caixa de aprovar não apareceu em 10 s');
      await shoot('aprovar.webp');
      await inPage(`document.querySelector('[aria-label="Fechar o painel"]').click()`);
      await inPage(`[...document.querySelectorAll('article')].find((card) => card.textContent.includes('Juntar canecas')).click()`);
      const isQuestion = () => inPage(`document.querySelector('.run-options') !== null`);
      for (let i = 0; i < 100 && !(await isQuestion()); i++) await sleep(100);
      if (!(await isQuestion())) throw new Error('a caixa da pergunta não apareceu em 10 s');
      // A altura da janela normal: nela a caixa cabe inteira.
      window.setContentSize(1440, 900);
      await shoot('responder.webp');
      await inPage(`document.querySelector('[aria-label="Fechar o painel"]').click()`);
      await inPage(`[...document.querySelectorAll('article')].find((card) => card.textContent.includes('Avisar quando')).click()`);
      const isHalted = () => inPage(`document.querySelector('.run-usage') !== null`);
      for (let i = 0; i < 100 && !(await isHalted()); i++) await sleep(100);
      if (!(await isHalted())) throw new Error('a parada por limite não apareceu em 10 s');
      // Até a caixa nova ligar o botão.
      await sleep(600);
      await shoot('retomar.webp');
      await inPage(`[...document.querySelectorAll('.run-turn button')].find((button) => button.textContent === 'Cancelar a execução').click()`);
      // Até a confirmação ligar o botão dela.
      await sleep(600);
      await shoot('cancelar.webp');
      await inPage(`document.querySelector('dialog').close()`);
      window.setContentSize(1440, 780);
      await inPage(`document.querySelector('[aria-label="Fechar o painel"]').click()`);
      await inPage(`[...document.querySelectorAll('.tabs button')].find((tab) => tab.textContent.startsWith('loja')).click()`);
      nativeTheme.themeSource = 'light';
      await shoot('projeto.webp');
      for (const [name, bytes] of photos) fs.writeFileSync(path.join(String(process.env.PROBE_OUT), name), bytes);
      window.close();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
