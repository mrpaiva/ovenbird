import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, Menu, nativeTheme, protocol, screen, session } from 'electron';
import { find, HEADERS, isOurs, PAGE, type PackageFile, SCHEME, typeOf } from './package.ts';
import { initialSize } from './size.ts';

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

async function openWindow(): Promise<void> {
  closeSession(readPackage());
  const window = new BrowserWindow({
    ...initialSize(screen.getPrimaryDisplay().size),
    title: 'Ovenbird',
    icon: path.join(__dirname, 'page', 'logo.png'),
    // A cor do fundo da página, para a janela não piscar antes de ela carregar.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#060512' : '#f0f4ff',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, devTools: false },
  });
  await window.loadURL(PAGE);
  process.send?.('opened');
}

void app.whenReady().then(openWindow);
