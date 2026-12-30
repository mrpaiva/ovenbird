// Abre o Electron de verdade numa tela virtual. Fica fora do `npm test`, porque pede o Electron instalado e não roda dentro da caixa da prova.
import assert from 'node:assert/strict';
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { ELECTRON } from '../src/start.ts';

const APP = path.join(import.meta.dirname, '..');
const OPEN = path.join(APP, 'tests/open.ts');
const PROBE = path.join(APP, 'tests/probe.cjs');
/** Sem a variável, é o de /opt, com o perfil. No CI ela não existe, e nada é pulado. */
const OTHER = process.env.OVENBIRD_APP_ELECTRON;
const USED = OTHER === undefined ? ELECTRON : path.resolve(OTHER);
const installed = OTHER === undefined ? false : 'só com o Electron de /opt, que tem o perfil';
assert.ok(fs.existsSync(USED), `falta o Electron em ${USED}. Veja app/README.md`);
assert.ok(process.env.CI === undefined || OTHER === undefined, 'no CI, os testes usam o Electron de /opt');

function folder(t: TestContext): string {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-janela-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  return made;
}

/** O ambiente de uma pessoa sem nenhum arquivo, numa tela X11, sem alcançar a tela nem o D-Bus de verdade. */
function person(home: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const { WAYLAND_DISPLAY: _, XDG_CONFIG_HOME: __, XDG_STATE_HOME: ___, ...env } = process.env;
  return { ...env, HOME: home, XDG_SESSION_TYPE: 'x11', DBUS_SESSION_BUS_ADDRESS: 'disabled:', ...extra };
}

function onScreen(size: string, command: string[], env: NodeJS.ProcessEnv): ChildProcess {
  return spawn('xvfb-run', ['-a', '-s', `-screen 0 ${size}x24`, ...command], { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Espera o processo terminar e devolve o que ele disse. */
async function finish(child: ChildProcess): Promise<{ code: number | null; out: string; err: string }> {
  let [out, err] = ['', ''];
  child.stdout!.setEncoding('utf8').on('data', (text) => (out += text));
  child.stderr!.setEncoding('utf8').on('data', (text) => (err += text));
  const [code] = await once(child, 'close') as [number | null];
  return { code, out, err };
}

type Isolation = { seccomp: string; noNewPrivs: string; capabilities: string; pids: number };
type Report = {
  page: Record<string, unknown>; colors: { light: string; dark: string }; downloads: boolean[]; address: string;
  size: [number, number]; windows: number; isolation: Isolation; main: Isolation;
  session: { own: string; missing: number; internet: string; file: string };
};

async function probe(t: TestContext, size: string): Promise<{ report: Report; visits: string[]; home: string; hosts: string[] }> {
  const home = folder(t);
  const visits: string[] = [];
  const server = http.createServer((request, response) => {
    visits.push(request.url!);
    response.setHeader('Access-Control-Allow-Origin', '*').end('oi');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // O servidor responde a quem consegue chegar nele, ou a recusa da janela não provaria nada.
  assert.equal(await (await fetch(`${url}/teste`)).text(), 'oi');

  const file = path.join(home, 'relato.json');
  const { code, err } = await finish(onScreen(size, [process.execPath, OPEN, USED, PROBE], person(home, { PROBE_URL: url, PROBE_OUT: file, PROBE_NET: path.join(home, 'rede.json') })));
  assert.equal(code, 0, err);
  const net = fs.readFileSync(path.join(home, 'rede.json'), 'utf8');
  assert.ok(net.includes(`${url}/registro`), 'o registro de rede precisa ter o pedido que o teste fez, ou não prova nada');
  const hosts = [...new Set([...net.matchAll(/https?:\/\/([\w.-]+)/g)].map(([, host]) => host!))];
  return { report: JSON.parse(fs.readFileSync(file, 'utf8')) as Report, visits, home, hosts };
}

test('critérios 12, 15, 16 e 20: a janela abre isolada, sem Node, e recusa tudo o que não é do pacote', { timeout: 60_000 }, async (t) => {
  const { report, visits, home, hosts } = await probe(t, '1920x1080');
  const { page } = report;

  await t.test('critério 16: a página não tem acesso ao Node', () => {
    assert.deepEqual([page.require, page.process], ['undefined', 'undefined']);
  });
  await t.test('critério 15: o processo da página está isolado pelo Chromium', () => {
    // 2 é o filtro de chamadas do sistema. Mais de um número de processo quer dizer que ele vive numa árvore só dele.
    assert.deepEqual([report.isolation.seccomp, report.isolation.noNewPrivs, report.isolation.capabilities], ['2', '1', '0000000000000000']);
    assert.ok(report.isolation.pids > report.main.pids, `a página está na mesma árvore de processos: ${report.isolation.pids}`);
  });
  await t.test('critério 16: a página não alcança a internet nem os arquivos da máquina, e a sessão também não', () => {
    assert.deepEqual([page.internet, page.file, page.remoteImage], ['recusado', 'recusado', 'recusado']);
    assert.deepEqual(report.session, { own: 'carregou', missing: 404, internet: 'recusado', file: 'recusado' });
    assert.deepEqual(visits, ['/teste', '/registro']);
  });
  await t.test('critério 16: o Chromium também não procura nada na internet por conta própria', () => {
    // O defeito que motivou: ele baixava o dicionário do corretor ortográfico assim que a janela abria.
    assert.deepEqual(hosts.filter((host) => host !== '127.0.0.1'), []);
  });
  await t.test('critério 16: a página não navega nem abre outra janela', () => {
    assert.equal(page.open, null);
    assert.equal(report.windows, 1);
    assert.equal(report.address, 'ovenbird://app/index.html');
  });
  await t.test('critério 16: permissão e download são recusados', () => {
    assert.deepEqual([page.notification, page.geolocation], ['denied', 'denied']);
    assert.deepEqual(report.downloads, [true]);
  });
  await t.test('critério 20: as fontes e o logo vêm do pacote', () => {
    assert.deepEqual(page.fonts, [true, true, true]);
    assert.equal(page.logo, 512);
    assert.match(page.bodyFont as string, /^"Inter Variable"/);
    assert.match(page.nameFont as string, /^"Space Grotesk Variable"/);
  });
  await t.test('critério 12: 1440 × 900, com o título e o fundo de cada tema', () => {
    assert.deepEqual(report.size, [1440, 900]);
    assert.deepEqual([page.title, page.text], ['Ovenbird', 'ovenbird']);
    assert.deepEqual(report.colors, { light: 'rgb(240, 244, 255)', dark: 'rgb(6, 5, 18)' });
  });
  await t.test('door 4: na pasta de configuração, o Electron só grava em ovenbird-app', () => {
    assert.deepEqual(fs.readdirSync(path.join(home, '.config')), ['ovenbird-app']);
    assert.equal(fs.existsSync(path.join(home, '.local/state/ovenbird')), false);
  });
});

test('critério 12: numa tela menor, a janela tem o tamanho dela', { timeout: 60_000 }, async (t) => {
  // No X11, o Chromium tira 1 pixel de uma janela do tamanho exato da tela, para o sistema não a tomar por tela cheia.
  assert.deepEqual((await probe(t, '1280x720')).report.size, [1279, 719]);
});

type Process = { pid: number; parent: number; command: string[] };

function processes(): Process[] {
  return fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((name) => {
    try {
      const status = fs.readFileSync(`/proc/${name}/status`, 'utf8');
      return [{ pid: Number(name), parent: Number(/^PPid:\s*(\d+)/m.exec(status)![1]), command: fs.readFileSync(`/proc/${name}/cmdline`, 'utf8').split('\0') }];
    } catch {
      return []; // Terminou no meio da leitura.
    }
  });
}

function descendants(root: number): Process[] {
  const all = processes();
  const from = (pid: number): Process[] => all.filter(({ parent }) => parent === pid).flatMap((child) => [child, ...from(child.pid)]);
  return from(root);
}

/** As conexões de rede de um processo, abertas ou à espera de alguém. */
function connections(pid: number): string[] {
  const sockets = new Set(fs.readdirSync(`/proc/${pid}/fd`).flatMap((fd) => {
    try {
      return /^socket:\[(\d+)\]$/.exec(fs.readlinkSync(`/proc/${pid}/fd/${fd}`))?.[1] ?? [];
    } catch {
      return []; // Fechado no meio da leitura.
    }
  }));
  return ['tcp', 'tcp6', 'udp', 'udp6'].flatMap((kind) => fs.readFileSync(`/proc/${pid}/net/${kind}`, 'utf8').trim().split('\n').slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter((fields) => sockets.has(fields[9]!)).map((fields) => `${kind} ${fields[1]} ${fields[2]}`));
}

/** Abre a janela e espera a página dela existir. */
async function opened(t: TestContext, command: string[]): Promise<{ screen: ChildProcess; starter: Process; electron: Process[] }> {
  const screen = onScreen('1920x1080', command, person(folder(t)));
  t.after(() => descendants(screen.pid!).concat({ pid: screen.pid!, parent: 0, command: [] }).forEach(({ pid }) => {
    try {
      process.kill(pid, 'SIGKILL');
    } catch { /* Já terminou. */ }
  }));
  for (let i = 0; i < 100; i++) {
    const tree = descendants(screen.pid!);
    // O Chromium junta os argumentos dos processos filhos num texto só.
    const electron = tree.filter(({ command: [program] }) => program?.startsWith(`${USED}/`));
    if (electron.some(({ command: words }) => words.join(' ').includes('--type=renderer'))) {
      await sleep(1000);
      return { screen, electron, starter: tree.find(({ pid }) => pid === electron[0]!.parent)! };
    }
    await sleep(200);
  }
  throw new Error('a janela não abriu em 20 s');
}

test('critério 16: com a janela aberta, nenhum processo escuta numa porta nem está ligado à rede, e ela fecha quando pedem', { timeout: 60_000 }, async (t) => {
  // A busca precisa achar uma porta que existe.
  const server = http.createServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port.toString(16).toUpperCase().padStart(4, '0');
  assert.ok(connections(process.pid).includes(`tcp 0100007F:${port} 00000000:0000`));

  const { screen, starter, electron } = await opened(t, [process.execPath, OPEN, USED, APP]);
  const [main, ...others] = electron;
  assert.deepEqual(connections(main!.pid), []);
  assert.ok(others.length > 1, 'o Chromium abre outros processos');
  for (const { pid, command } of others) {
    let isolated = false;
    try {
      assert.deepEqual(connections(pid), [], command.join(' '));
    } catch (error) {
      // O Linux não deixa olhar o processo isolado. Ele tem uma rede só dele, vazia.
      if ((error as NodeJS.ErrnoException).code !== 'EACCES') throw error;
      isolated = true;
    }
    if (isolated) assert.match(fs.readFileSync(`/proc/${pid}/status`, 'utf8'), /^NSpid:\s*\d+\s+\d+/m, command.join(' '));
  }

  const ended = finish(screen);
  process.kill(starter.pid, 'SIGTERM');
  assert.equal((await ended).code, 0);
  assert.deepEqual(processes().filter(({ pid }) => electron.some((one) => one.pid === pid)), []);
});

test('critério 15: o npm start abre o Electron de /opt com o nome do perfil', { skip: installed, timeout: 60_000 }, async (t) => {
  const { electron } = await opened(t, ['npm', 'start']);
  // O nome prova que foi este perfil que deu a permissão, e não outro herdado de quem abriu o teste.
  assert.equal(fs.readFileSync(`/proc/${electron[0]!.pid}/attr/current`, 'utf8').trim(), 'ovenbird-electron (unconfined)');
});

test('critério 15: ninguém além do administrador escreve no Electron de /opt', { skip: installed }, () => {
  for (const name of ['', 'electron', 'resources/default_app.asar']) {
    const { uid, mode } = fs.statSync(path.join(ELECTRON, name));
    assert.deepEqual([uid, mode & 0o022], [0, 0], name);
  }
});

test('critério 15: o mesmo Electron, fora de /opt e sem perfil, não abre, e o npm start diz onde está o conserto', { timeout: 60_000 }, (t) => {
  let electron = USED;
  if (OTHER === undefined) {
    electron = path.join(folder(t), 'electron');
    fs.cpSync(ELECTRON, electron, { recursive: true });
  }
  // Quem abre o teste pode ter a permissão e passá-la adiante, como o aplicativo do Claude faz. Um serviço da pessoa começa sem ela, como um terminal comum.
  const allowed = spawnSync('unshare', ['-Ur', 'true']).status === 0;
  const outside = allowed ? ['systemd-run', '--user', '--pipe', '--wait', '--quiet', '--collect'] : [];
  if (allowed) assert.notEqual(spawnSync(outside[0]!, [...outside.slice(1), 'unshare', '-Ur', 'true']).status, 0, 'este Linux deixa qualquer programa se isolar, e o teste não prova nada nele');
  const [program, ...args] = [...outside, process.execPath, OPEN, electron, APP];
  const { status, stderr } = spawnSync(program!, args, { encoding: 'utf8', timeout: 30_000 });
  assert.deepEqual([status, stderr], [1, 'O Linux não deixou isolar a janela, e o Ovenbird não abre sem isso. O conserto está em app/README.md, em Isolamento.\n']);
});
