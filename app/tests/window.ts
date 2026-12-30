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
import { CODING, conduct, DELIVERED, isConducted, lines, REPOSITORY, runsOf, snapshot, writeRun } from './runs.ts';

const APP = path.join(import.meta.dirname, '..');
const OPEN = path.join(APP, 'tests/open.ts');
const PROBE = path.join(APP, 'tests/probe.cjs');
const CONTROLS = path.join(APP, 'tests/probe-controls.cjs');
const BOARD = path.join(APP, 'tests/probe-board.cjs');
const FILTER = path.join(APP, 'tests/probe-filter.cjs');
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
    assert.equal(page.title, 'Ovenbird');
    assert.deepEqual(report.colors, { light: 'rgb(240, 244, 255)', dark: 'rgb(6, 5, 18)' });
  });
  await t.test('door 4: na pasta de configuração, o Electron só grava em ovenbird-app', () => {
    assert.deepEqual(fs.readdirSync(path.join(home, '.config')), ['ovenbird-app']);
    assert.equal(fs.existsSync(path.join(home, '.local/state/ovenbird')), false);
  });
});

/**
 * O comando que abre a janela com um gerenciador de janelas já de pé, porque sem ele nada maximiza, minimiza nem se arrasta. No CI, a
 * janela já abriu antes dele, e o arrasto não a moveu. Só um gerenciador que já responde diz quantas áreas de trabalho há; em 10 s, desiste.
 */
const managed = (tool: string): string[] => {
  const wait = 'for i in {1..100}; do xdotool get_num_desktops > /dev/null 2>&1 && exec "$@"; sleep 0.1; done; echo "o openbox não respondeu em 10 s" >&2; exit 1';
  return ['bash', '-c', `openbox > /dev/null 2>&1 & ${wait}`, 'bash', process.execPath, OPEN, USED, tool];
};

test('critério 12: numa tela menor, a janela tem o tamanho dela', { timeout: 60_000 }, async (t) => {
  // No X11, o Chromium tira 1 pixel de uma janela do tamanho exato da tela, para o sistema não a tomar por tela cheia.
  assert.deepEqual((await probe(t, '1280x720')).report.size, [1279, 719]);
});

test('critérios 11, 12 e 13: a barra, os botões, o tamanho mínimo e a segunda abertura, com o mouse', { timeout: 60_000 }, async (t) => {
  const home = folder(t);
  const file = path.join(home, 'relato.json');
  const command = managed(CONTROLS);
  const { code, out, err } = await finish(onScreen('1920x1080', command, person(home, { PROBE_OUT: file, PROBE_NODE: process.execPath })));
  assert.ok(fs.existsSync(file), out + err);
  const seen = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;

  await t.test('critério 11: a barra tem 40 px e os botões, nos lugares das telas aprovadas', () => {
    assert.deepEqual(seen.names, ['Recolher o menu lateral', 'Minimizar', 'Maximizar', 'Fechar']);
    assert.deepEqual(seen.bar, { full: true, height: 40, centers: [1388, 115, 69, 23] });
  });
  await t.test('critério 11: maximizada, o botão vira Restaurar, e volta', () => {
    assert.deepEqual([seen.maximized, seen.restored], [true, true]);
  });
  await t.test('critério 11: arrastar a barra move a janela', () => {
    const [x, y] = seen.moved as [number, number];
    // O gerenciador de janelas só começa a mover depois dos primeiros pixels.
    assert.ok(x > 50 && x <= 100 && y > 20 && y <= 50, `moveu ${x} × ${y}`);
  });
  await t.test('critério 11: Minimizar minimiza, e Fechar fecha e termina o aplicativo', () => {
    assert.equal(seen.minimized, true);
    assert.equal(code, 0, err);
  });
  await t.test('critério 16: a página só ganha os botões, e outra página não manda na janela', () => {
    assert.deepEqual(seen.exposed, { api: ['close', 'minimize', 'onMaximized', 'onReading', 'toggleMaximize'], require: 'undefined', process: 'undefined', ipc: 'undefined' });
    assert.deepEqual(seen.stranger, [false, false, false]);
    assert.equal((out + err).match(/recusei uma ordem para a janela que não veio dos botões dela/g)?.length, 3, 'cada ordem recusada fica dita');
  });
  await t.test('critério 12: a janela não fica menor que 960 × 600', () => {
    assert.deepEqual(seen.smallest, [960, 600]);
  });
  await t.test('critério 12: o quadro para em 1160 px e rola, com a barra e o menu parados', () => {
    assert.equal(seen.followed, true, 'a página não chegou ao tamanho da janela em 5 s');
    // Em 1440 px sobra lugar, e ele tem a largura das telas aprovadas.
    assert.deepEqual(seen.wide, { board: 1162, scrolled: 0, header: [0, 0], nav: [0, 40], page: 0 });
    assert.deepEqual(seen.narrow, { board: 1160, scrolled: 150, header: [0, 0], nav: [0, 40], page: 0 });
  });
  await t.test('critério 13: a segunda abertura avisa, sai com 0 e traz a janela de volta, sem abrir outra', () => {
    assert.deepEqual(seen.second, { code: 0, stdout: 'O Ovenbird já está aberto.\n', back: true, windows: 1 });
    // O xvfb-run do Ubuntu 24.04 junta a saída de erro à saída padrão, e por isso as duas são lidas juntas.
    assert.doesNotMatch(out + err, /já está aberto/, 'quem diz isso é a segunda abertura, e não a primeira');
  });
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
async function opened(t: TestContext, command: string[], home = folder(t)): Promise<{ screen: ChildProcess; starter: Process; electron: Process[] }> {
  const screen = onScreen('1920x1080', command, person(home));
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

type Seen = { ms: number; text: string; lanes: [string, number, number][]; titles: string[]; colors: Record<'light' | 'dark', (string | null)[]>; again: string; late: string[] };

/** Abre a janela com as execuções de `home` e devolve o que ela mostrou. */
async function look(home: string): Promise<Seen> {
  const file = path.join(home, 'relato.json');
  const { code, err } = await finish(onScreen('1920x1080', [process.execPath, OPEN, USED, BOARD], person(home, { PROBE_OUT: file })));
  assert.equal(code, 0, err);
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Seen;
}

test('critérios 1, 10, 18 e 19: com 60 execuções, a janela mostra o quadro delas, e fechar não mexe em nenhuma', { timeout: 60_000 }, async (t) => {
  const home = folder(t);
  // Cada uma com 40 KB de eventos, a média das execuções de verdade em 2026-12-30.
  const padding = 'x'.repeat(40 * 1024);
  const dirs = Array.from({ length: 60 }, (_, i) => writeRun(home, `run${String(i).padStart(3, '0')}`, {
    title: `Pedido ${i}`, project: ['loja', 'blog', 'agenda'][i % 3]!,
    events: (i === 0 ? CODING : i < 20 ? DELIVERED : undefined)!,
  }));
  for (const dir of dirs) {
    const file = path.join(dir, 'events.jsonl');
    const [first, ...rest] = fs.readFileSync(file, 'utf8').split('\n');
    fs.writeFileSync(file, [JSON.stringify({ ...JSON.parse(first!) as object, padding }), ...rest].join('\n'));
  }
  await conduct(t, dirs[0]!);
  const before = snapshot(path.join(home, '.local'));
  const seen = await look(home);

  await t.test('critério 1: as 60 aparecem, cada uma na coluna dela', () => {
    assert.deepEqual(seen.lanes, [['queue', 0, 0], ['proof', 0, 0], ['code', 1, 1], ['check', 0, 0], ['you', 40, 40], ['delivered', 19, 19]]);
    assert.deepEqual(seen.titles.toSorted(), Array.from({ length: 60 }, (_, i) => `Pedido ${i}`).sort());
    for (const name of ['loja', 'blog', 'agenda']) assert.ok(seen.text.includes(name), name);
  });
  await t.test('critério 1: em até 2 s depois de a janela abrir', () => {
    t.diagnostic(`o quadro apareceu em ${Math.round(seen.ms)} ms`);
    assert.ok(seen.ms <= 2000, `${seen.ms} ms`);
  });
  await t.test('critério 1: uma página que chega depois do quadro também o mostra', () => {
    assert.equal(seen.again, seen.text);
    assert.deepEqual(seen.late, ['board']);
  });
  await t.test('critério 10: o quadro troca de cores com a janela aberta', () => {
    assert.deepEqual(seen.colors, {
      light: ['rgb(239, 242, 252)', 'rgb(255, 255, 255)', 'rgb(13, 11, 30)', 'rgb(195, 0, 95)'],
      dark: ['rgb(17, 15, 35)', 'rgb(22, 20, 42)', 'rgb(240, 244, 255)', 'rgb(255, 42, 133)'],
    });
  });
  await t.test('critérios 18 e 19: fechar a janela deixa o condutor vivo, e nenhum arquivo muda', () => {
    assert.equal(isConducted(dirs[0]!), true);
    assert.deepEqual(snapshot(path.join(home, '.local')), before);
    assert.deepEqual(fs.readdirSync(path.join(home, '.config')), ['ovenbird-app']);
  });
});

test('critério 8: sem execução nenhuma, as seis colunas vazias, o ninho e "Nenhum projeto ainda"', { timeout: 60_000 }, async (t) => {
  assert.equal((await look(folder(t))).text, 'ovenbird Sua vez 0 Quadro 0 Nenhum projeto ainda Quadro Todos os projetos Todos 0 Na fila 0 Prova 0 Código 0 Conferência 0 Sua vez 0 Nada espera você aqui Quando um ticket parar para perguntar, ele aparece nesta coluna. Entregue 0');
});

type Shown = {
  heading: string; tabs: string[]; pressed: string[]; current: string[]; lanes: [string, number, number][]; titles: string[]; foot: string[]; empty: string[];
  menu: string; marked: string; focus: string; outline: string; nav: number[]; main: number[]; strip: number[]; board: number[]; scrolled: number;
};
type Strip = { rolls: boolean; vertical: number; chosenInView: boolean; whole: boolean; cut: boolean; page: number };

test('critérios 18, 31, 34, 36 e 37: o filtro por projeto e o menu que recolhe, com o mouse e o teclado', { timeout: 60_000 }, async (t) => {
  const home = folder(t);
  const cancelled = [{ type: 'ended', state: 'cancelled' }];
  writeRun(home, 'aaaaa1', { project: 'loja', title: 'Loja espera' });
  writeRun(home, 'aaaaa2', { project: 'loja', title: 'Loja entregue', events: DELIVERED });
  writeRun(home, 'aaaaa3', { project: 'loja', events: cancelled });
  writeRun(home, 'bbbbb1', { project: 'blog', title: 'Blog 1', events: DELIVERED });
  writeRun(home, 'bbbbb2', { project: 'blog', title: 'Blog 2', events: DELIVERED });
  const before = snapshot(path.join(home, '.local'));
  const file = path.join(home, 'relato.json');
  const command = managed(FILTER);
  const { code, out, err } = await finish(onScreen('1920x1080', command, person(home, { PROBE_OUT: file })));
  assert.equal(code, 0, out + err);
  const seen = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Shown> & { followed: boolean; yoursInView: boolean; strip: Strip };
  assert.equal(seen.followed, true, 'a página não chegou ao tamanho da janela, ou não recebeu um clique ou uma tecla, em 5 s');

  /** O que muda com o filtro: o cabeçalho, a aba e o item marcados, os cartões, as contagens de `Sua vez` e `Entregue`, e o pé. */
  const filtered = ({ heading, pressed, current, titles, lanes, foot }: Shown) => [heading, pressed, current, titles, lanes[4]![1], lanes[5]![1], foot];
  const ALL = ['Quadro Todos os projetos', ['Todos 4'], ['Quadro 4'], ['Blog 1', 'Blog 2', 'Loja entregue', 'Loja espera'], 1, 3, ['Fora do quadro: 1 cancelada']];
  const LOJA = ['Quadro loja', ['loja 2'], ['loja 2'], ['Loja entregue', 'Loja espera'], 1, 1, ['Fora do quadro: 1 cancelada']];
  const BLOG = ['Quadro blog', ['blog 2'], ['blog 2'], ['Blog 1', 'Blog 2'], 0, 2, []];
  const MENU = 'ovenbird Sua vez 1 Quadro 4 Projetos blog 2 loja 2';

  await t.test('critério 34: ao abrir, e ao abrir de novo com um projeto escolhido, o filtro é Todos', () => {
    assert.deepEqual([filtered(seen.opened!), filtered(seen.again!)], [ALL, ALL]);
    assert.deepEqual(seen.opened!.tabs, ['Todos 4', 'blog 2', 'loja 2']);
  });
  await t.test('critério 34: o clique numa aba ou no menu mostra só o projeto, e o menu conta todos', () => {
    assert.deepEqual([filtered(seen.byTab!), filtered(seen.byMenu!)], [LOJA, BLOG]);
    assert.deepEqual([seen.byTab!.menu, seen.byMenu!.menu], [MENU, MENU]);
    // Depois do clique no menu, o ponteiro ainda está em cima do item: a cor de escolhido vale mais que a do ponteiro.
    assert.equal(seen.byMenu!.marked, seen.byTab!.marked);
  });
  await t.test('critério 34: Todos, nas abas, e Quadro, no menu, voltam a todos', () => {
    assert.deepEqual([filtered(seen.allByTab!), filtered(seen.allByMenu!)], [ALL, ALL]);
  });
  await t.test('critério 34: Sua vez, no menu, volta a todos e traz a coluna para a vista, com a janela estreita', () => {
    assert.deepEqual([filtered(seen.narrow!), seen.narrow!.scrolled], [LOJA, 0]);
    assert.deepEqual([filtered(seen.yours!), seen.yoursInView], [ALL, true]);
    assert.ok(seen.yours!.scrolled > 0);
  });
  await t.test('critério 31: com um projeto sem ninguém em Sua vez, o texto fala dele', () => {
    assert.deepEqual(seen.byMenu!.empty, ['Nada espera você aqui Quando um ticket deste projeto parar para perguntar, ele aparece nesta coluna.']);
  });
  await t.test('critério 37: sem cartão, ou fora da lista de um quadro novo, o projeto continua escolhido, e volta com os cartões', () => {
    const none = ['Quadro loja', ['loja 0'], ['loja 0'], [], 0, 0];
    assert.deepEqual(filtered(seen.emptied!), [...none, ['Fora do quadro: 1 cancelada']]);
    assert.deepEqual(filtered(seen.gone!), [...none, []]);
    assert.deepEqual(seen.gone!.lanes.map(([, count, cards]) => count + cards), [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(filtered(seen.back!), LOJA);
  });
  await t.test('critério 36: o botão esconde o menu, dá o espaço ao quadro e troca de nome, com o foco e o filtro no lugar', () => {
    const [hidden, shown] = [seen.hidden!, seen.shown!];
    assert.deepEqual([hidden.focus, hidden.nav, hidden.main.slice(0, 3)], ['Mostrar o menu lateral', [0, 0, 0, 0], [8, 40, 1424]]);
    assert.deepEqual([shown.focus, shown.nav, shown.main.slice(0, 3)], ['Recolher o menu lateral', [0, 40, 244, 860], [244, 40, 1188]]);
    assert.deepEqual([hidden.heading, hidden.pressed, hidden.titles], [LOJA[0], LOJA[1], LOJA[3]]);
    assert.deepEqual(filtered(shown), LOJA);
  });
  await t.test('critérios 34 e 36: tudo pelo teclado, com o foco visível', () => {
    assert.deepEqual([seen.keyHidden!.focus, seen.keyHidden!.nav[2], seen.keyShown!.focus, seen.keyShown!.nav[2]], ['Mostrar o menu lateral', 0, 'Recolher o menu lateral', 244]);
    assert.equal(seen.tabbed!.focus, 'blog 2');
    assert.deepEqual([filtered(seen.byEnter!), filtered(seen.bySpace!)], [BLOG, LOJA]);
    for (const name of ['keyHidden', 'keyShown', 'tabbed', 'byEnter', 'bySpace']) assert.equal(seen[name]!.outline, 'solid', name);
  });
  await t.test('critério 34: com 42 projetos, a faixa das abas rola sem crescer nem empurrar o quadro, e a aba escolhida fica à vista', () => {
    assert.equal(seen.many!.tabs.length, 43);
    assert.deepEqual([seen.many!.strip, seen.many!.board[1]], [seen.narrow!.strip, seen.narrow!.board[1]]);
    assert.deepEqual(seen.strip, { rolls: true, vertical: 0, chosenInView: true, whole: true, cut: true, page: 0 });
  });
  await t.test('critério 18: filtrar e recolher não mudam nenhum arquivo das execuções, nem gravam a escolha', () => {
    assert.deepEqual(snapshot(path.join(home, '.local')), before);
    assert.deepEqual(fs.readdirSync(path.join(home, '.config')), ['ovenbird-app']);
  });
});

test('critério 1: quando o leitor falha, a janela diz por quê, e não mostra um quadro vazio', { timeout: 60_000 }, async (t) => {
  const home = folder(t);
  // O lugar da pasta das execuções ocupado por um arquivo.
  fs.mkdirSync(path.dirname(runsOf(home)), { recursive: true });
  fs.writeFileSync(runsOf(home), '');
  const { text, lanes } = await look(home);
  assert.deepEqual([text, lanes], [`ovenbird Não consegui ler as execuções: ENOTDIR: not a directory, scandir '${runsOf(home)}'.`, []]);
});

/** Espera acontecer por até 20 s, e devolve o que `find` achou. */
async function until<T>(find: () => T | undefined, what: string): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const found = find();
    if (found !== undefined) return found;
    await sleep(50);
  }
  throw new Error(`em 20 s, não aconteceu: ${what}`);
}

const FEED = path.join(REPOSITORY, 'src/board-feed.ts');
const readerIn = (screen: ChildProcess): Process | undefined => descendants(screen.pid!).find(({ command }) => command[1] === FEED);

/** Uma execução cujos eventos só chegam quando o teste os escreve: até lá, o leitor fica vivo, esperando. */
function stalled(home: string): string {
  const file = path.join(writeRun(home, 'aaaaa1'), 'events.jsonl');
  fs.rmSync(file);
  assert.equal(spawnSync('mkfifo', [file]).status, 0);
  return file;
}

test('critérios 1, 8 e 16: enquanto o leitor lê, a janela diz isso, e ele é o Node da pessoa, sem rede', { timeout: 60_000 }, async (t) => {
  const home = folder(t);
  const events = stalled(home);
  const [first, file] = [path.join(home, 'antes.json'), path.join(home, 'relato.json')];
  // Uma variável da pessoa não troca o Node do leitor nem chega a ele.
  const env = person(home, { PROBE_FIRST: first, PROBE_OUT: file, OVENBIRD_APP_NODE: '/nao/existe', NODE_REDIRECT_WARNINGS: path.join(home, 'avisos') });
  const screen = onScreen('1920x1080', [process.execPath, OPEN, USED, BOARD], env);
  const ended = finish(screen);
  const shown = await until(() => fs.existsSync(first) ? JSON.parse(fs.readFileSync(first, 'utf8')) as string : undefined, 'a página carregar');
  assert.equal(shown, 'ovenbird Lendo as execuções…');

  const reader = readerIn(screen);
  assert.ok(reader, 'o leitor precisa estar vivo, ou o teste não prova nada');
  assert.equal(fs.readlinkSync(`/proc/${reader.pid}/exe`), fs.realpathSync(process.execPath));
  assert.deepEqual(connections(reader.pid), []);
  assert.doesNotMatch(fs.readFileSync(`/proc/${reader.pid}/environ`, 'utf8'), /(^|\0)NODE_/);

  fs.writeFileSync(events, lines([{ type: 'asked', step: 'approve', question: 'q', options: [] }]));
  const { code, err } = await ended;
  assert.equal(code, 0, err);
  assert.deepEqual((JSON.parse(fs.readFileSync(file, 'utf8')) as Seen).titles, ['T aaaaa1']);
});

test('critério 19: o aplicativo morto com kill -9 deixa o condutor vivo e as execuções como estavam', { timeout: 60_000 }, async (t) => {
  const home = folder(t);
  const dir = writeRun(home, 'aaaaa1', { events: CODING });
  const conductor = await conduct(t, dir);
  const before = snapshot(path.join(home, '.local'));
  const { screen, electron } = await opened(t, [process.execPath, OPEN, USED, APP], home);
  const ended = finish(screen);
  process.kill(electron[0]!.pid, 'SIGKILL');
  await ended;
  assert.deepEqual([conductor.exitCode, conductor.signalCode, isConducted(dir)], [null, null, true]);
  assert.deepEqual(snapshot(path.join(home, '.local')), before);
});

test('critério 19: fechar a janela com o leitor ainda lendo encerra o leitor', { timeout: 60_000 }, async (t) => {
  const home = folder(t);
  stalled(home);
  const { screen, starter } = await opened(t, [process.execPath, OPEN, USED, APP], home);
  const reader = readerIn(screen);
  assert.ok(reader, 'o leitor precisa estar vivo, ou o teste não prova nada');
  t.after(() => {
    try {
      process.kill(reader.pid, 'SIGKILL');
    } catch { /* Já terminou. */ }
  });
  const ended = finish(screen);
  process.kill(starter.pid, 'SIGTERM');
  await until(() => processes().some(({ pid }) => pid === reader.pid) ? undefined : true, 'o leitor terminar');
  assert.equal((await ended).code, 0);
});
