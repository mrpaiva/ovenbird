import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, Menu, nativeTheme, protocol, screen, session } from 'electron';
import type { Board } from '../../src/board/index.ts';
import type { PanelProblem, RunPanel } from '../../src/window/index.ts';
import { ASK_CHANNEL, isOrder, MAXIMIZED_CHANNEL, OPEN_CHANNEL, ORDER_CHANNEL, type Reading, READING_CHANNEL, RUN_CHANNEL, type RunReading } from './controls.ts';
import { RUN_WORDS } from './news.ts';
import { orderFrom, type Outcome, sendOrder } from './order.ts';
import { find, HEADERS, isOurs, PAGE, type PackageFile, SCHEME, typeOf } from './package.ts';
import { followBoard, followRun, NODE_VARIABLE } from './reader.ts';
import { initialSize, MINIMUM } from './size.ts';
import type { Notice } from './start.ts';
import { watch } from './watch.ts';

// Antes de tudo: com outro nome, o cache do Chromium cairia na pasta de configuração do motor.
app.setPath('userData', path.join(app.getPath('appData'), 'ovenbird-app'));

/** Sem isto, o Electron mostraria uma caixa de erro e ficaria aberto. Quem lê a última linha é `start`. */
function fail(error: unknown): void {
  process.stderr.write(`${(error instanceof Error ? error.message : String(error)).replaceAll('\n', ' ')}\n`);
  app.exit(1);
}
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);

app.enableSandbox();
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true } }]);
// O menu padrão traz atalhos para recarregar e para abrir as ferramentas de desenvolvimento.
Menu.setApplicationMenu(null);

app.on('web-contents-created', (_, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.on('will-frame-navigate', (event) => event.preventDefault());
  contents.on('will-redirect', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

app.on('window-all-closed', () => app.quit());

function readPackage(): Map<string, PackageFile> {
  const folder = path.join(__dirname, 'page');
  return new Map(fs.readdirSync(folder).map((name) => [name, { body: new Uint8Array(fs.readFileSync(path.join(folder, name))), type: typeOf(name) }]));
}

function closeSession(files: ReadonlyMap<string, PackageFile>): void {
  const { defaultSession } = session;
  // Desligar o corretor só na janela não basta: a sessão baixa o dicionário da internet do mesmo jeito.
  defaultSession.setSpellCheckerEnabled(false);
  defaultSession.setSpellCheckerLanguages([]);
  defaultSession.protocol.handle(SCHEME, ({ url }) => {
    const file = find(files, url);
    return file === undefined ? new Response(null, { status: 404 }) : new Response(file.body, { headers: { ...HEADERS, 'Content-Type': file.type } });
  });
  defaultSession.webRequest.onBeforeRequest(({ url }, answer) => answer({ cancel: !isOurs(url) }));
  defaultSession.setPermissionRequestHandler((_, __, answer) => answer(false));
  defaultSession.setPermissionCheckHandler(() => false);
  defaultSession.setDevicePermissionHandler(() => false);
  defaultSession.on('will-download', (event) => event.preventDefault());
}

/** Só a página desta janela, no quadro principal dela, manda. */
function isFromPage(window: BrowserWindow, { sender, senderFrame }: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return sender === window.webContents && senderFrame !== null && senderFrame.parent === null && isOurs(senderFrame.url);
}

/** Atende os botões da barra. */
function obey(window: BrowserWindow): void {
  ipcMain.on(ORDER_CHANNEL, (event, order: unknown) => {
    if (!isFromPage(window, event) || !isOrder(order)) {
      process.stderr.write('recusei uma ordem para a janela que não veio dos botões dela\n');
      return;
    }
    if (order === 'minimize') window.minimize();
    else if (order === 'close') window.close();
    else if (window.isMaximized()) window.unmaximize();
    else window.maximize();
  });
  const tell = (): void => window.webContents.send(MAXIMIZED_CHANNEL, window.isMaximized());
  window.on('maximize', tell);
  window.on('unmaximize', tell);
  // O sistema pode maximizar a janela antes de a página existir.
  window.webContents.on('did-finish-load', tell);
}

/** O Node da pessoa, com que os leitores abrem. */
function nodeOfPerson(): string {
  const node = process.env[NODE_VARIABLE];
  if (node === undefined) throw new Error('falta saber qual é o Node da pessoa. Abra com npm start, em app/');
  return node;
}

/** Um arquivo do motor, na pasta ao lado de `app/`. */
const engine = (name: string): string => path.join(__dirname, '../../src', name);

/** Acompanha as execuções e manda à página o que ela mostra. Uma página que fica pronta depois recebe o último estado. Cada execução mostrada entra em `given`. */
function showBoard(window: BrowserWindow, given: Set<string>): void {
  const node = nodeOfPerson();
  let reading: Reading | undefined;
  let loaded = false;
  const tell = (): void => {
    if (loaded && reading !== undefined && !window.isDestroyed()) window.webContents.send(READING_CHANNEL, reading);
  };
  window.webContents.on('did-finish-load', () => {
    loaded = true;
    tell();
  });
  const stop = watch<{ board: Board }>((hear) => followBoard(node, engine('board-feed.ts'), process.env, hear), (next) => {
    reading = next;
    if ('board' in next) for (const { run } of next.board.cards) given.add(run);
    tell();
  });
  window.on('closed', stop);
}

/**
 * Lê a execução que a página pede e manda à página o que ela mostra. Só vale uma das que o quadro já mostrou: uma que sumiu depois ganha a
 * resposta do leitor. Há um leitor por vez, e ele termina quando o painel fecha, quando a página recomeça e com a janela. Um pedido da
 * página só vale se cabe na última mensagem entregue a ela: o resto é recusado sem abrir programa nenhum, e a página sempre tem resposta.
 */
function showRun(window: BrowserWindow, given: ReadonlySet<string>): void {
  const node = nodeOfPerson();
  let stop = (): void => {};
  let delivered: RunPanel | PanelProblem | undefined;
  const close = (): void => {
    stop();
    stop = () => {};
    delivered = undefined;
  };
  /** As execuções com um pedido a caminho: um segundo não abre outro programa. */
  const asking = new Set<string>();
  ipcMain.handle(ASK_CHANNEL, async (event, asked: unknown): Promise<Outcome> => {
    const order = isFromPage(window, event) ? orderFrom(asked, delivered) : undefined;
    if (order === undefined || asking.has(order.run)) {
      process.stderr.write('recusei um pedido que não cabe no painel aberto\n');
      return { refused: [order === undefined ? 'o pedido não é um dos que o painel oferece; nada foi gravado' : 'já há um pedido a caminho para esta execução'] };
    }
    asking.add(order.run);
    try {
      return await sendOrder(node, engine('run-order.ts'), process.env, order);
    } finally {
      asking.delete(order.run);
    }
  });
  ipcMain.on(OPEN_CHANNEL, (event, id: unknown) => {
    if (!isFromPage(window, event) || (id !== null && (typeof id !== 'string' || !given.has(id)))) {
      process.stderr.write('recusei um pedido de abrir uma execução que não está no quadro\n');
      return;
    }
    close();
    if (id === null) return;
    stop = watch<{ run: RunPanel | PanelProblem }>((hear) => followRun(node, engine('run-feed.ts'), id, process.env, hear), (reading) => {
      if (window.isDestroyed()) return;
      delivered = 'run' in reading ? reading.run : undefined;
      window.webContents.send(RUN_CHANNEL, { id, reading } satisfies RunReading);
    }, RUN_WORDS);
  });
  window.webContents.on('did-start-loading', close);
  window.on('closed', close);
}

async function openWindow(): Promise<void> {
  closeSession(readPackage());
  const window = new BrowserWindow({
    ...initialSize(screen.getPrimaryDisplay().size),
    ...MINIMUM,
    title: 'Ovenbird',
    // A barra é da página, com os botões das telas aprovadas.
    frame: false,
    icon: path.join(__dirname, 'page', 'logo.png'),
    // A cor do fundo da página, para a janela não piscar antes de ela carregar.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#060512' : '#f0f4ff',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, devTools: false },
  });
  obey(window);
  const given = new Set<string>();
  showBoard(window, given);
  showRun(window, given);
  app.on('second-instance', () => {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  await window.loadURL(PAGE);
  process.send?.('opened' satisfies Notice);
}

// A trava fica na pasta de dados, trocada lá em cima. Quem não a consegue já fez a outra janela receber `second-instance`.
if (app.requestSingleInstanceLock()) void app.whenReady().then(openWindow);
else if (process.send === undefined) app.exit(0);
else process.send('already-open' satisfies Notice, () => app.exit(0));
