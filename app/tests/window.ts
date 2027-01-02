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
import { agentSteps, AgentWorld, EDIT, RUNTIME } from '../../tests/agents.ts';
import { ticket } from '../../tests/tickets.ts';
import { person as personStep } from '../../tests/world.ts';
import { ASKED, CODING, conduct, DELIVERED, isConducted, lines, REPOSITORY, runsOf, snapshot, writeRun } from './runs.ts';

const APP = path.join(import.meta.dirname, '..');
const OPEN = path.join(APP, 'tests/open.ts');
const PROBE = path.join(APP, 'tests/probe.cjs');
const CONTROLS = path.join(APP, 'tests/probe-controls.cjs');
const BOARD = path.join(APP, 'tests/probe-board.cjs');
const FILTER = path.join(APP, 'tests/probe-filter.cjs');
const FOLLOW = path.join(APP, 'tests/probe-follow.cjs');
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
  await t.test('critério 16: a página só ganha os botões, os avisos, o pedido de abrir uma execução e a resposta da pessoa, e outra página não manda na janela', () => {
    assert.deepEqual(seen.exposed, { api: ['ask', 'close', 'closeRun', 'minimize', 'onMaximized', 'onReading', 'onRun', 'openRun', 'toggleMaximize'], require: 'undefined', process: 'undefined', ipc: 'undefined' });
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
      // Já terminou, e só falta alguém recolher: num contêiner, o processo 1 pode nunca fazer isso.
      if (/^State:\s*Z/m.test(status)) return [];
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
async function opened(t: TestContext, command: string[], home = folder(t), extra: Record<string, string> = {}): Promise<{ screen: ChildProcess; starter: Process; electron: Process[] }> {
  const screen = onScreen('1920x1080', command, person(home, extra));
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
  assert.equal((await look(folder(t))).text, 'Ovenbird ovenbird Sua vez 0 Quadro 0 Nenhum projeto ainda Agentes: 0 de 3 vagas Provas: 0 de 2 vagas US$ 0,00 hoje Quadro Todos os projetos Todos 0 Na fila 0 Prova 0 Código 0 Conferência 0 Sua vez 0 Nada espera você aqui Quando um ticket parar para perguntar, ele aparece nesta coluna. Entregue 0');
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
  const MENU = 'ovenbird Sua vez 1 Quadro 4 Projetos blog 2 loja 2 Agentes: 0 de 3 vagas Provas: 0 de 2 vagas US$ 0,00 hoje';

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
  assert.deepEqual([text, lanes], [`Ovenbird ovenbird Não consegui ler as execuções: ENOTDIR: not a directory, scandir '${runsOf(home)}'. Tentando de novo.`, []]);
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
  assert.equal(shown, 'Ovenbird ovenbird Lendo as execuções…');

  const reader = readerIn(screen);
  assert.ok(reader, 'o leitor precisa estar vivo, ou o teste não prova nada');
  assert.equal(fs.readlinkSync(`/proc/${reader.pid}/exe`), fs.realpathSync(process.execPath));
  assert.deepEqual(connections(reader.pid), []);
  assert.doesNotMatch(fs.readFileSync(`/proc/${reader.pid}/environ`, 'utf8'), /(^|\0)NODE_/);

  // Quem já abriu a fila recebe os eventos por ela. Daí em diante há um arquivo comum no lugar, porque o leitor abre os eventos de novo.
  const asked = lines([{ type: 'asked', step: 'approve', question: 'q', options: [] }]);
  const queue = fs.openSync(events, 'w');
  fs.writeFileSync(`${events}.novo`, asked);
  fs.renameSync(`${events}.novo`, events);
  fs.writeSync(queue, asked);
  fs.closeSync(queue);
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

/** Os leitores vivos de uma pasta pessoal, de quem quer que sejam filhos. */
function readersOf(home: string): number[] {
  return processes().filter(({ command }) => command[1] === FEED).map(({ pid }) => pid).filter((pid) => {
    try {
      return fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`HOME=${home}`);
    } catch {
      return false; // Terminou no meio da leitura.
    }
  });
}

/** `click` é o código que acha o elemento na página, e `press`, os nomes das teclas. */
type Request = { page?: string; size?: [number, number]; press?: string[]; write?: string; click?: string; drag?: string; send?: unknown; stranger?: string; close?: true };
/** Como pedir algo à janela aberta com `probe-follow.cjs`, um pedido por vez. */
function asker(dir: string): (request: Request) => Promise<unknown> {
  let asked = 0;
  return async (request) => {
    const answer = path.join(dir, `resposta-${asked}.json`);
    fs.writeFileSync(path.join(dir, `novo-${asked}`), JSON.stringify(request));
    fs.renameSync(path.join(dir, `novo-${asked}`), path.join(dir, `pedido-${asked++}.json`));
    await until(() => fs.existsSync(answer) || undefined, 'a janela responder');
    const said = JSON.parse(fs.readFileSync(answer, 'utf8')) as { value?: unknown; error?: string } | null;
    assert.equal(said?.error, undefined);
    return said?.value;
  };
}

/** O prazo da spec, e o que a janela pode levar para desenhar, em milissegundos. */
const [CHANGE, DRAW] = [2000, 500];

test('critérios 13, 39, 40 e 46: com a janela aberta, o quadro acompanha as execuções sem perder o que a pessoa fez, e nenhum leitor sobra', { timeout: 90_000 }, async (t) => {
  const home = folder(t);
  const dir = folder(t);
  // O bastante para rolar o quadro, a coluna, o menu e as abas numa janela de 960 × 600.
  for (let i = 0; i < 12; i++) writeRun(home, `loja${String(i).padStart(2, '0')}`, { project: 'loja', title: `Loja ${i}` });
  for (let i = 0; i < 25; i++) writeRun(home, `outr${String(i).padStart(2, '0')}`, { project: `outro ${String(i).padStart(2, '0')}` });
  const [moving, dying, still] = ['andaa1', 'morre1', 'ficaa1'].map((id) => writeRun(home, id, { project: 'loja', title: id, events: CODING })) as [string, string, string];
  await conduct(t, moving);
  const dead = await conduct(t, dying);
  const alive = await conduct(t, still);

  const { screen, starter, electron } = await opened(t, [process.execPath, OPEN, USED, FOLLOW], home, { PROBE_DIR: dir });
  const ask = asker(dir);
  const inPage = (page: string): Promise<unknown> => ask({ page });
  /** Quanto a página levou, desde `since`, para mostrar o que `code` diz. Quem olha a hora é a página. */
  const shows = async (code: string, since: number): Promise<number> =>
    await inPage(`new Promise((done) => { const look = () => (${code}) ? done(Date.now()) : Date.now() > ${since + 10_000} ? done(Infinity) : setTimeout(look, 10); look(); })`) as number - since;
  /** A coluna em que está o cartão com este título, ou nada. */
  const laneOf = (title: string): string => `[...document.querySelectorAll('h3')].find((h) => h.textContent === '${title}')?.closest('section').className`;
  const inTime = (ms: number, what: string): void => {
    t.diagnostic(`${what}: ${ms} ms`);
    assert.ok(ms <= CHANGE + DRAW, `${what}: ${ms} ms`);
  };

  await ask({ size: [960, 600] });
  assert.ok(await shows(`innerWidth === 960 && ${laneOf('ficaa1')} === 'code'`, Date.now()) < 10_000, 'o primeiro quadro não veio');
  // O que a pessoa fez: escolheu um projeto, rolou tudo, pôs o foco num item do menu e selecionou o título de um cartão.
  await inPage(`(() => {
    const at = (selector) => document.querySelector(selector);
    [...document.querySelectorAll('nav .list button')].find((b) => b.textContent.startsWith('loja')).click();
    return new Promise((done) => setTimeout(() => {
      at('.scroll').scrollLeft = 200; at('.you .cards').scrollTop = 300; at('nav .list').scrollTop = 120; at('.tabs').scrollLeft = 90;
      at('nav .list button').focus({ preventScroll: true });
      const lane = at('.you .cards').getBoundingClientRect();
      window.card = [...document.querySelectorAll('.you article')].find((one) => one.getBoundingClientRect().top >= lane.top);
      getSelection().selectAllChildren(window.card.querySelector('h3'));
      window.kept = [window.card, ...document.querySelectorAll('section, nav, nav .list button, .tabs button, .code article')].filter((one) => !one.textContent.includes('andaa1') && !one.textContent.includes('morre1') || one.tagName !== 'ARTICLE');
      setTimeout(done, 200);
    }, 200));
  })()`);
  const look = (): Promise<unknown> => inPage(`(() => {
    const at = (selector) => document.querySelector(selector);
    return {
      chosen: at('[aria-pressed="true"] .label').textContent, heading: at('h1').textContent,
      scrolls: [at('.scroll').scrollLeft, at('nav .list').scrollTop, at('.tabs').scrollLeft], cardTop: Math.round(window.card.getBoundingClientRect().top),
      isColumnScrolled: at('.you .cards').scrollTop > 0,
      focus: document.activeElement.textContent, selected: String(getSelection()), recreated: window.kept.filter((one) => !one.isConnected).length, kept: window.kept.length > 40,
    };
  })()`);
  const before = await look() as Record<string, unknown>;
  assert.deepEqual([before.chosen, before.heading, before.scrolls, before.isColumnScrolled, before.kept], ['loja', 'Quadroloja', [200, 120, 90], true, true]);
  assert.match(before.selected as string, /^Loja \d+$/);

  await t.test('critério 39: uma execução nasce, muda de coluna e some, cada mudança em até 2 s', async () => {
    let since = Date.now();
    const born = writeRun(home, 'nasce1', { project: 'loja', title: 'Nasceu' });
    inTime(await shows(`${laneOf('Nasceu')} === 'you'`, since), 'nasce');
    assert.equal(await inPage(laneOf('andaa1')), 'code');
    since = Date.now();
    fs.writeFileSync(path.join(moving, 'events.jsonl'), lines([...CODING, ...DELIVERED]));
    inTime(await shows(`${laneOf('andaa1')} === 'delivered'`, since), 'muda de coluna');
    since = Date.now();
    fs.rmSync(born, { recursive: true });
    inTime(await shows(`${laneOf('Nasceu')} === undefined`, since), 'some');
  });
  await t.test('critério 40: o condutor morto com kill -9 leva a execução a Sua vez em até 2 s, sem evento novo', async () => {
    assert.equal(await inPage(laneOf('morre1')), 'code');
    const events = fs.readFileSync(path.join(dying, 'events.jsonl'), 'utf8');
    const since = Date.now();
    process.kill(-dead.pid!, 'SIGKILL');
    inTime(await shows(`${laneOf('morre1')} === 'you'`, since), 'condutor morto');
    assert.equal(fs.readFileSync(path.join(dying, 'events.jsonl'), 'utf8'), events);
  });
  await t.test('critério 39: depois de quatro quadros, o filtro, as rolagens, o foco, a seleção e os elementos são os mesmos', async () => {
    assert.deepEqual(await look(), before);
  });
  await t.test('critério 13: abrir de novo não abre outro leitor', async () => {
    const [reader, ...others] = readersOf(home);
    assert.ok(reader !== undefined && others.length === 0, 'tem de haver um leitor, e só um');
    // Na mesma tela da primeira, ou a segunda nem chegaria à trava.
    const { DISPLAY, XAUTHORITY } = Object.fromEntries(fs.readFileSync(`/proc/${electron[0]!.pid}/environ`, 'utf8').split('\0').map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));
    const second = spawn(process.execPath, [OPEN, USED, APP], { cwd: APP, env: person(home, { DISPLAY: DISPLAY!, XAUTHORITY: XAUTHORITY! }), stdio: ['ignore', 'pipe', 'pipe'] });
    const ended = finish(second);
    let most = 0;
    while (second.exitCode === null && second.signalCode === null) {
      most = Math.max(most, readersOf(home).length);
      await sleep(20);
    }
    const { code, out } = await ended;
    assert.deepEqual([code, out, most, readersOf(home)], [0, 'O Ovenbird já está aberto.\n', 1, [reader]]);
  });
  await t.test('critério 46: fechar a janela encerra o leitor em até 2 s, e nenhum processo nem execução sofre', async () => {
    const files = snapshot(path.join(home, '.local'));
    const tree = descendants(starter.pid).map(({ pid }) => pid);
    assert.ok(tree.length > 2);
    const ended = finish(screen);
    const since = Date.now();
    process.kill(starter.pid, 'SIGTERM');
    await until(() => readersOf(home).length === 0 || undefined, 'o leitor terminar');
    assert.ok(Date.now() - since <= 2000, `${Date.now() - since} ms`);
    assert.equal((await ended).code, 0);
    assert.deepEqual(processes().filter(({ pid }) => tree.includes(pid)), []);
    assert.deepEqual(snapshot(path.join(home, '.local')), files);
    assert.deepEqual([alive.exitCode, alive.signalCode, isConducted(still)], [null, null, true]);
  });
});

test('critério 46: o aplicativo morto com kill -9 encerra o leitor em até 2 s', { timeout: 60_000 }, async (t) => {
  const home = folder(t);
  writeRun(home, 'aaaaa1');
  const { screen, electron } = await opened(t, [process.execPath, OPEN, USED, APP], home);
  const ended = finish(screen);
  await until(() => readersOf(home).length === 1 || undefined, 'o leitor abrir');
  // Um leitor que ainda está lendo só vê a entrada fechar depois: o primeiro quadro precisa ter saído.
  await sleep(1000);
  const since = Date.now();
  process.kill(electron[0]!.pid, 'SIGKILL');
  await until(() => readersOf(home).length === 0 || undefined, 'o leitor terminar');
  assert.ok(Date.now() - since <= 2000, `${Date.now() - since} ms`);
  await ended;
});

/** Abre uma cópia da janela com o leitor falso no lugar do de verdade. A janela procura o leitor ao lado dela, e nenhuma variável o troca. */
async function withFake(t: TestContext, first: string) {
  const root = folder(t);
  const [app, src, dir] = ['app', 'src', 'pedidos'].map((name) => path.join(root, name)) as [string, string, string];
  for (const made of [path.join(app, 'tests'), src, dir]) fs.mkdirSync(made, { recursive: true });
  fs.cpSync(path.join(APP, 'dist'), path.join(app, 'dist'), { recursive: true });
  fs.copyFileSync(path.join(APP, 'package.json'), path.join(app, 'package.json'));
  fs.copyFileSync(FOLLOW, path.join(app, 'tests/probe-follow.cjs'));
  for (const name of ['board-feed.ts', 'run-feed.ts']) fs.copyFileSync(path.join(APP, 'tests/fake-feed.ts'), path.join(src, name));
  fs.copyFileSync(path.join(APP, 'tests/fake-order.ts'), path.join(src, 'run-order.ts'));
  const turn = (mode: string, whose: '' | 'painel-' = ''): void => {
    fs.writeFileSync(path.join(src, 'novo'), mode);
    fs.renameSync(path.join(src, 'novo'), path.join(src, `${whose}modo`));
  };
  turn(first);
  turn('vivo', 'painel-');
  const { screen, starter } = await opened(t, [process.execPath, OPEN, USED, path.join(app, 'tests/probe-follow.cjs')], folder(t), { PROBE_DIR: dir });
  const ask = asker(dir);
  /** O aviso, a frase no lugar do quadro e os cartões, como estão na tela. */
  const look = (): Promise<unknown> => ask({ page: `[document.querySelector('.stale').innerText, document.querySelector('.reading')?.innerText ?? '', [...document.querySelectorAll('h3')].map((h) => h.textContent).join()]` });
  /** Espera a tela ficar assim e devolve a hora em que ficou, pelo relógio da página. */
  const until20s = async (code: string): Promise<number> =>
    await ask({ page: `new Promise((done, fail) => { const end = Date.now() + 20000; const look = () => (${code}) ? done(Date.now()) : Date.now() > end ? fail(new Error(document.body.innerText)) : setTimeout(look, 10); look(); })` }) as number;
  /** Uma linha por leitor aberto: a hora, e quantos outros viviam. */
  const openings = (whose: '' | 'painel-' = ''): { pid: number; at: number; others: number }[] => fs.readFileSync(path.join(src, `${whose}aberturas`), 'utf8').trimEnd().split('\n').map((line) => {
    const [pid, at, others] = line.split(' ').map(Number) as [number, number, number];
    return { pid, at, others };
  });
  const living = (whose: '' | 'painel-' = ''): number[] => {
    const alive = new Set(processes().map(({ pid }) => pid));
    return openings(whose).map(({ pid }) => pid).filter((pid) => alive.has(pid));
  };
  const close = async (): Promise<void> => {
    const ended = finish(screen);
    process.kill(starter.pid, 'SIGTERM');
    assert.equal((await ended).code, 0);
    assert.deepEqual(living(), []);
  };
  return { ask, look, until: until20s, turn, openings, living, close, src };
}
const HAS_NOTICE = `document.querySelector('.stale').innerText !== ''`;
const NOTICE = /^Sem notícias do Ovenbird desde \d\d:\d\d\. O quadro pode estar velho\.$/;

// Passa de 5 s pelo que prova: 10 s sem notícia, e 5 s entre um leitor e outro.
test('critérios 43, 44 e 46: o aviso aparece com o leitor preso ou morto e some na primeira notícia, sem haver dois leitores', { timeout: 90_000 }, async (t) => {
  const fake = await withFake(t, 'vivo');
  await fake.until(`document.querySelector('h3')?.textContent === 'Leitor 1'`);

  await t.test('critério 43: o leitor preso deixa o quadro e, depois de 10 s, o aviso no alto; ele não é morto nem trocado', async () => {
    const box = `[...document.querySelectorAll('.stale, h1, .scroll')].map((e) => { const { top, bottom } = e.getBoundingClientRect(); return [Math.round(top), Math.round(bottom)]; })`;
    assert.equal(await fake.ask({ page: `document.querySelector('.stale').getBoundingClientRect().height` }), 0);
    await fake.ask({ page: `document.querySelector('nav button').focus()` });
    const since = Date.now();
    fake.turn('calado');
    const took = await fake.until(HAS_NOTICE) - since;
    // A última notícia pode ter saído até 1 s antes de o leitor se calar.
    assert.ok(took > 8900 && took < 10_600, `${took} ms`);
    const [notice, , titles] = await fake.look() as string[];
    assert.match(notice!, NOTICE);
    assert.equal(titles, 'Leitor 1');
    const [stale, heading, scroll] = await fake.ask({ page: box }) as [number, number][];
    assert.ok(stale![1] > stale![0] && stale![1] === heading![0] && heading![1] <= scroll![0], 'o aviso empurra, e não cobre');
    assert.equal(await fake.ask({ page: `document.activeElement === document.querySelector('nav button')` }), true, 'o aviso tirou o foco');
    await sleep(6000);
    assert.deepEqual([fake.openings().length, fake.living().length], [1, 1]);
  });
  await t.test('critério 43: a primeira notícia tira o aviso', async () => {
    fake.turn('vivo');
    await fake.until(`!(${HAS_NOTICE})`);
    assert.deepEqual(await fake.look(), ['', '', 'Leitor 1']);
  });
  await t.test('critério 44: o leitor que termina mostra o aviso na hora, e outro abre a cada 5 s, até um responder', async () => {
    const since = Date.now();
    fake.turn('morre');
    const took = await fake.until(HAS_NOTICE) - since;
    assert.ok(took < 1000, `${took} ms`);
    assert.match((await fake.look() as string[])[0]!, NOTICE);
    // O terceiro precisa ter morrido: ele lê o modo logo depois de anotar que abriu.
    await until(() => fake.openings().length === 3 && fake.living().length === 0 || undefined, 'a segunda tentativa');
    fake.turn('vivo');
    await fake.until(`document.querySelector('h3')?.textContent === 'Leitor 4'`);
    assert.deepEqual(await fake.look(), ['', '', 'Leitor 4']);
    const openings = fake.openings();
    assert.deepEqual(openings.map(({ others }) => others), [0, 0, 0, 0], 'havia outro leitor vivo quando um abriu');
    for (const [before, after] of [[openings[1]!, openings[2]!], [openings[2]!, openings[3]!]] as const) assert.ok(after.at - before.at >= 5000 && after.at - before.at < 6500, `${after.at - before.at} ms`);
    assert.equal(fake.living().length, 1);
  });
  await t.test('critério 46: fechar com o aviso na tela não deixa leitor, e nenhum nasce depois', async () => {
    fake.turn('morre');
    await fake.until(HAS_NOTICE);
    const count = fake.openings().length;
    await fake.close();
    await sleep(5500);
    assert.equal(fake.openings().length, count);
  });
});

test('critérios 44 e 45: sem nenhum quadro, a janela diz o erro e tenta de novo; com um leitor de outra versão, diz o que fazer e para', { timeout: 90_000 }, async (t) => {
  const fake = await withFake(t, 'morre');
  await fake.until(`document.querySelector('.reading')?.innerText.startsWith('Não')`);
  assert.deepEqual(await fake.look(), ['', 'Não consegui ler as execuções: EACCES: sem permissão. Tentando de novo.', '']);
  fake.turn('vivo');
  await fake.until(`document.querySelector('h3')?.textContent === 'Leitor 2'`);
  fake.turn('versao');
  await fake.until(`document.querySelector('.reading') !== null`);
  assert.deepEqual(await fake.look(), ['', 'A janela e o motor são de versões diferentes. Feche, rode npm run build em app/ e abra de novo.', '']);
  await until(() => fake.living().length === 0 || undefined, 'o leitor de outra versão terminar');
  fake.turn('vivo');
  await sleep(6000);
  assert.deepEqual(fake.openings().map(({ others }) => others), [0, 0]);
  assert.deepEqual((await fake.look() as string[])[2], '');
  await fake.close();
});

const PANEL = `document.querySelector('[role="dialog"]')`;
/** O texto do painel, com um espaço no lugar de cada quebra, ou nada se ele está fechado. */
const PANEL_TEXT = `(${PANEL}?.innerText ?? '').replace(/\\s+/g, ' ')`;
const cardNamed = (title: string): string => `[...document.querySelectorAll('article')].find((one) => one.querySelector('h3').textContent === '${title}')`;
const buttonNamed = (name: string): string => `${PANEL}.querySelector('[aria-label="${name}"]')`;

test('janela, critérios 1, 3, 4, 8, 11 e 12: o cartão abre o painel da execução, que acompanha o que muda e fecha sem mexer no quadro nem nas execuções', { timeout: 90_000 }, async (t) => {
  const home = folder(t);
  const dir = folder(t);
  for (let i = 0; i < 12; i++) writeRun(home, `loja${String(i).padStart(2, '0')}`, { title: `Loja ${String(i).padStart(2, '0')}` });
  writeRun(home, 'blog01', { project: 'blog', title: 'Do blog' });
  const moving = writeRun(home, 'andaa1', { title: 'Anda', events: CODING });
  await conduct(t, moving);
  writeRun(home, 'pronto', { title: 'Pronto', events: DELIVERED });
  // Um ticket comprido, para a coluna da direita rolar numa janela de 960 × 600.
  const cases = Array.from({ length: 40 }, (_, i) => `### caso-${i}\n\n- criterion: 1\n- level: command\n- action: pedir ${i}\n- expected: ${i === 0 ? 'um resultado comprido, '.repeat(30) : i}\n- uses: none\n`).join('\n');
  fs.writeFileSync(path.join(moving, 'ticket.md'), `# Anda\n\n## Problem\n\n${'Um motivo comprido para o resumo. '.repeat(20)}\n\n## Cases\n\n${cases}`);

  const { screen, starter } = await opened(t, [process.execPath, OPEN, USED, FOLLOW], home, { PROBE_DIR: dir });
  const ask = asker(dir);
  const inPage = (page: string): Promise<unknown> => ask({ page });
  /** A hora em que a página mostrou o que `code` diz, ou infinito depois de 10 s. */
  const when = async (code: string): Promise<number> =>
    await inPage(`new Promise((done) => { const end = Date.now() + 10000; const look = () => (${code}) ? done(Date.now()) : Date.now() > end ? done(1e15) : setTimeout(look, 5); look(); })`) as number;
  const shows = async (code: string, what: string): Promise<void> => assert.ok(await when(code) < 1e15, `${what}: ${await inPage('document.body.innerText')}`);
  const panelReaders = (): number => processes().filter(({ command }) => command[1]?.endsWith('src/run-feed.ts')).length;
  /** Ao trocar de execução, o leitor anterior ainda leva um instante para terminar. */
  const oneReader = (): Promise<unknown> => until(() => panelReaders() === 1 || undefined, 'sobrar um leitor do painel');
  const files = snapshot(path.join(home, '.local'));

  await ask({ size: [960, 600] });
  await shows(`innerWidth === 960 && ${cardNamed('Do blog')} !== undefined`, 'o quadro');
  await inPage(`[...document.querySelectorAll('.tabs button')].find((one) => one.textContent.startsWith('loja')).click()`);
  await shows(`${cardNamed('Do blog')} === undefined`, 'o filtro');
  await inPage(`document.querySelector('.scroll').scrollLeft = 200; document.querySelector('.you .cards').scrollTop = 300`);
  const board = `[document.querySelector('.scroll').scrollLeft, document.querySelector('.you .cards').scrollTop, document.querySelector('[aria-pressed="true"] .label').textContent]`;
  const before = await inPage(board);
  assert.deepEqual(before, [200, 300, 'loja']);
  /** Os cartões de Sua vez, na ordem da coluna. */
  const order = await inPage(`[...document.querySelectorAll('.you h3')].map((one) => one.textContent)`) as string[];
  assert.equal(order.length, 12);
  const closed = `${PANEL} === null && document.title === 'Ovenbird' && document.querySelector('.opened').textContent === 'Ovenbird'`;

  await t.test('critérios 1 e 3: o clique no cartão abre o painel em até 1 s, e Esc o fecha com o quadro e o foco no lugar', async () => {
    const title = order[5]!;
    await inPage(`window.clicked = undefined; document.addEventListener('mousedown', () => (window.clicked ??= Date.now()), { capture: true })`);
    await ask({ click: cardNamed(title) });
    const at = await when(`${PANEL_TEXT}.startsWith('loja ${title} ')`);
    const since = await inPage('window.clicked') as number;
    t.diagnostic(`abre: ${at - since} ms`);
    assert.ok(at - since <= 1000 + DRAW, `${at - since} ms`);
    assert.deepEqual(await inPage(`[document.title, document.querySelector('.opened').textContent, document.activeElement === ${PANEL}, document.querySelectorAll('[inert]').length]`), [title, title, true, 3]);
    await ask({ press: ['Escape'] });
    await shows(closed, 'Esc');
    assert.deepEqual(await inPage(board), before);
    assert.equal(await inPage(`document.activeElement === ${cardNamed(title)}`), true);
  });
  await t.test('critérios 1 e 3: o Enter no cartão abre, e o botão e o clique no quadro escurecido fecham', async () => {
    await ask({ press: ['Enter'] });
    await shows(`${PANEL_TEXT}.startsWith('loja ${order[5]} ')`, 'Enter');
    await ask({ click: buttonNamed('Fechar o painel') });
    await shows(closed, 'o botão');
    await ask({ click: `${cardNamed(order[4]!)}.querySelector('button')` });
    await shows(`${PANEL_TEXT}.startsWith('loja ${order[4]} ')`, 'o botão do cartão');
    await ask({ click: `document.querySelector('.sheet-scrim')` });
    await shows(closed, 'o quadro escurecido');
    assert.deepEqual(await inPage(board), before);
    assert.equal(await inPage(`document.activeElement === ${cardNamed(order[4]!)}`), true);
  });
  await t.test('critério 1: selecionar um texto do cartão não abre o painel, e o clique seguinte no texto abre', async () => {
    const heading = `${cardNamed(order[5]!)}.querySelector('h3')`;
    await ask({ drag: heading });
    await shows(`String(getSelection()) !== ''`, 'a seleção');
    await sleep(200);
    assert.equal(await inPage(closed), true);
    await ask({ click: heading });
    await shows(`${PANEL_TEXT}.startsWith('loja ${order[5]} ')`, 'o clique no texto selecionado');
    await ask({ press: ['Escape'] });
    await shows(closed, 'Esc');
  });
  await t.test('critério 4: Sua vez, N de N, com as vizinhas na ordem da coluna e com o filtro', async () => {
    await inPage(`document.querySelector('.you .cards').scrollTop = 1e6`);
    await ask({ click: cardNamed(order[10]!) });
    await shows(`${PANEL_TEXT}.startsWith('loja ${order[10]} Sua vez, 11 de 12')`, '11 de 12');
    await ask({ click: buttonNamed('Próxima pergunta') });
    await shows(`${PANEL_TEXT}.startsWith('loja ${order[11]} Sua vez, 12 de 12') && ${buttonNamed('Próxima pergunta')}.disabled`, '12 de 12');
    await oneReader();
    assert.equal(await inPage(`document.activeElement === ${PANEL}`), true, 'o botão da ponta se desligou, e o foco volta ao painel');
    // Pelo teclado, o foco fica no botão: dois Enter andam duas vezes.
    await inPage(`${buttonNamed('Pergunta anterior')}.focus()`);
    await ask({ press: ['Enter'] });
    await shows(`${PANEL_TEXT}.startsWith('loja ${order[10]} Sua vez, 11 de 12')`, 'o primeiro Enter');
    await ask({ press: ['Enter'] });
    await shows(`${PANEL_TEXT}.startsWith('loja ${order[9]} Sua vez, 10 de 12')`, 'o segundo Enter');
    assert.equal(await inPage(`document.activeElement === ${buttonNamed('Pergunta anterior')}`), true);
    await ask({ press: ['Escape'] });
    await shows(closed, 'Esc');
    assert.equal(await inPage(`document.activeElement === ${cardNamed(order[9]!)}`), true);
  });
  await t.test('critérios 11 e 12: em 960 × 600, o painel cabe na largura, cada coluna rola sozinha, e nada foi gravado', async () => {
    await inPage(`${cardNamed('Anda')}.click()`);
    await shows(`${PANEL_TEXT}.startsWith('loja Anda Código')`, 'o nome da coluna');
    const fit = await inPage(`(() => {
      const box = ${PANEL}.getBoundingClientRect(), around = document.querySelector('main').getBoundingClientRect();
      const [side, main] = ['.run-side', '.run-main'].map((name) => document.querySelector(name));
      side.scrollTop = 40; main.scrollTop = 150;
      const rolls = [side, main].map((one) => getComputedStyle(one).overflowY);
      return { rolls, inside: box.left >= around.left && box.right <= around.right && box.bottom <= around.bottom, wide: ${PANEL}.scrollWidth <= ${PANEL}.clientWidth, main: main.scrollTop, page: document.documentElement.scrollWidth - innerWidth };
    })()`);
    assert.deepEqual(fit, { inside: true, wide: true, rolls: ['auto', 'auto'], main: 150, page: 0 });
    assert.deepEqual(snapshot(path.join(home, '.local')), files);
  });
  await t.test('critério 6: o clique num texto cortado em 4 linhas o abre inteiro', async () => {
    const cut = `document.querySelector('.run-cases td .run-cut')`;
    const size = `[${cut}.clientHeight, ${cut}.scrollHeight > ${cut}.clientHeight]`;
    await inPage(`document.querySelector('.run-main').scrollTop = 0`);
    assert.deepEqual(await inPage(size), [80, true]);
    await ask({ click: cut });
    await shows(`${cut}.clientHeight > 80 && ${cut}.scrollHeight === ${cut}.clientHeight`, 'o texto inteiro');
    await inPage(`document.querySelector('.run-main').scrollTop = 150`);
  });
  await t.test('critério 8: a mudança chega ao painel em até 2 s, sem perder a rolagem, e o lugar acompanha o quadro', async () => {
    const asks = `document.querySelector('.run-step[data-state="you"]') !== null`;
    assert.equal(await inPage(asks), false);
    // O nome do passo entra acima da tabela: o que não pode sair do lugar é o caso que a pessoa lê.
    const reading = `document.querySelectorAll('.run-case')[3].getBoundingClientRect().top`;
    const before = await inPage(reading);
    const since = Date.now();
    fs.writeFileSync(path.join(moving, 'events.jsonl'), lines([...CODING, { type: 'step_finished', step: 'implement', verdict: 'contradiction' }, ...ASKED]));
    const at = await when(asks);
    t.diagnostic(`muda: ${at - since} ms`);
    assert.ok(at - since <= CHANGE + DRAW, `${at - since} ms`);
    assert.equal(await inPage(reading), before);
    assert.ok(Number(await inPage(`document.querySelector('.run-main').scrollTop`)) >= 150);
    await shows(`${PANEL_TEXT}.startsWith('loja Anda Sua vez, ')`, 'o lugar novo');
  });
  await t.test('critério 1: o menu continua à vista, e escolher um projeto nele volta ao quadro', async () => {
    await inPage(`[...document.querySelectorAll('nav .list button')].find((one) => one.textContent.startsWith('blog')).click()`);
    await shows(`${closed} && ${cardNamed('Do blog')} !== undefined && ${cardNamed(order[0]!)} === undefined`, 'o menu');
    await until(() => panelReaders() === 0 || undefined, 'o leitor do painel terminar');
  });
  await t.test('critério 1: uma execução que o quadro não mostrou, ou pedida por outra página, não é aberta, e fechar a janela com o painel aberto encerra o leitor', async () => {
    await inPage(`window.ovenbird.openRun('nao-existe')`);
    await sleep(300);
    assert.equal(panelReaders(), 0);
    // Outra página não abre nem uma que o quadro mostrou: o leitor ficaria aberto por 300 ms.
    await ask({ stranger: `window.ovenbird.openRun('blog01')` });
    assert.equal(panelReaders(), 0);
    await ask({ click: cardNamed('Do blog') });
    await shows(`${PANEL_TEXT}.startsWith('blog Do blog')`, 'o do blog');
    await oneReader();
    const ended = finish(screen);
    const since = Date.now();
    process.kill(starter.pid, 'SIGTERM');
    await until(() => panelReaders() === 0 || undefined, 'o leitor do painel terminar');
    assert.ok(Date.now() - since <= 2000, `${Date.now() - since} ms`);
    assert.equal((await ended).code, 0);
  });
});

// Passa de 5 s pelo que prova: 10 s sem notícia.
test('janela, critérios 1, 6, 8 e 12: lendo, o painel diz isso; com o leitor calado por mais de 10 s, avisa, e a primeira notícia tira o aviso; a de outra execução não entra, e a tabela das provas se lê na menor janela', { timeout: 90_000 }, async (t) => {
  const fake = await withFake(t, 'vivo');
  fake.turn('calado', 'painel-');
  await fake.until(`document.querySelector('h3')?.textContent === 'Leitor 1'`);
  await fake.ask({ click: `document.querySelector('article')` });
  await fake.until(`${PANEL_TEXT} === 'Código Lendo a execução…'`);
  fake.turn('vivo', 'painel-');
  await fake.until(`${PANEL_TEXT} === 'loja Ticket aaaaa1 Código'`);
  fake.turn('calado', 'painel-');
  const since = Date.now();
  const at = await fake.until(`${PANEL}.querySelector('.stale').innerText !== ''`);
  assert.ok(at - since > 8500 && at - since <= 10_000 + 2 * DRAW, `${at - since} ms`);
  assert.match(await fake.ask({ page: `${PANEL}.querySelector('.stale').innerText` }) as string, /^Sem notícias do Ovenbird desde \d\d:\d\d\. O painel pode estar velho\.$/);
  // O leitor do quadro está vivo: o aviso é só do painel.
  assert.equal(await fake.ask({ page: `document.querySelector('main > .stale').innerText` }), '');
  fake.turn('vivo', 'painel-');
  await fake.until(`${PANEL}.querySelector('.stale').innerText === ''`);
  // Uma notícia atrasada, de outra execução, não aparece no lugar desta.
  const late = { v: 1, type: 'run', run: 'bbbbb1', seen: 1, project: 'loja', title: 'Atrasada', chips: [], steps: [] };
  await fake.ask({ send: { id: 'bbbbb1', reading: { run: late } } });
  await sleep(200);
  assert.equal(await fake.ask({ page: PANEL_TEXT }), 'loja Ticket aaaaa1 Código');
  // Na menor janela, com quatro colunas de prova, cada célula tem lugar para uma palavra, e só a tabela rola para o lado.
  await fake.ask({ size: [960, 600] });
  fake.turn('prova', 'painel-');
  await fake.until(`innerWidth === 960 && document.querySelectorAll('.run-cell').length === 4`);
  const fit = await fake.ask({ page: `(() => { const at = (name) => document.querySelector(name); return [Math.min(...[...document.querySelectorAll('.run-cell .run-cut')].map((one) => one.clientWidth)) >= 50, at('.run-table').scrollWidth > at('.run-table').clientWidth, at('.run-main').scrollWidth === at('.run-main').clientWidth]; })()` });
  assert.deepEqual(fit, [true, true, true]);
  assert.deepEqual([fake.openings('painel-').length, fake.living('painel-').length], [1, 1]);
  await fake.close();
  assert.deepEqual(fake.living('painel-'), []);
});

const TURN = `${PANEL}.querySelector('.run-turn')`;
const TURN_TEXT = `(${PANEL}?.querySelector('.run-turn')?.innerText ?? '').replace(/\\s+/g, ' ')`;
const turnButton = (name: string): string => `[...${PANEL}.querySelectorAll('.run-turn button')].find((one) => one.textContent === '${name}')`;
/** Quantos botões e escolhas da caixa aceitam um clique. */
const FREE = `${TURN}.querySelectorAll('button:not(:disabled), input:not(:disabled)').length`;

// Passa de 5 s pelo que prova: 10 s sem resposta do motor.
test('janela, critérios 17 a 21: um pedido por clique, o que a caixa diz enquanto espera, na recusa e sem resposta, e o aviso com o painel fechado', { timeout: 120_000 }, async (t) => {
  const fake = await withFake(t, 'calado');
  const { ask, src } = fake;
  const mode = (name: string, run = ''): void => {
    fs.writeFileSync(path.join(src, 'novo-modo'), name);
    fs.renameSync(path.join(src, 'novo-modo'), path.join(src, `pedido-modo${run}`));
  };
  const orders = (): string[] => (fs.existsSync(path.join(src, 'pedidos')) ? fs.readFileSync(path.join(src, 'pedidos'), 'utf8').trimEnd().split('\n') : []);
  const arrive = (count: number): Promise<unknown> => until(() => orders().length === count || undefined, `${count} pedidos`);
  fs.writeFileSync(path.join(src, 'duas'), '');
  fake.turn('vivo');
  fake.turn('aprova-3', 'painel-');
  mode('calado');
  await fake.until(`${cardNamed('Outra')} !== undefined`);
  await ask({ click: cardNamed('Leitor 1') });
  await fake.until(`${TURN_TEXT}.includes('Aprova no evento 3?') && ${FREE} !== 0`);

  await t.test('critério 17: um pedido que não cabe no painel, ou de outra página, é recusado sem abrir programa', async () => {
    const fits = { run: 'aaaaa1', seen: 3, verb: 'answer', option: 'approved' };
    const wrong = [{ ...fits, run: 'bbbbb1' }, { ...fits, seen: 2 }, { ...fits, verb: 'cancel' }, { ...fits, option: 'outra' }, { ...fits, text: 7 }, { ...fits, text: 'a'.repeat(10_001) }, null];
    const said = await ask({ page: `Promise.all(${JSON.stringify(wrong)}.map((one) => window.ovenbird.ask(one)))` });
    assert.deepEqual(said, wrong.map(() => ({ refused: ['o pedido não é um dos que o painel oferece; nada foi gravado'] })));
    await ask({ stranger: `void window.ovenbird.ask(${JSON.stringify(fits)})` });
    // Com o painel fechado, nada está oferecido, nem o que ele mostrou por último.
    await ask({ press: ['Escape'] });
    await fake.until(`${PANEL} === null`);
    assert.deepEqual(await ask({ page: `window.ovenbird.ask(${JSON.stringify(fits)})` }), (said as unknown[])[0]);
    assert.deepEqual(orders(), []);
    await ask({ click: cardNamed('Leitor 1') });
    await fake.until(`${TURN_TEXT}.includes('Aprova no evento 3?') && ${FREE} !== 0`);
  });
  await t.test('critério 19: o clique manda o caminho marcado, a caixa se desliga com Enviando…, e o segundo clique não abre outro programa', async () => {
    assert.equal(await ask({ page: FREE }), 4);
    await ask({ page: `${TURN}.querySelectorAll('input')[0].click()` });
    await ask({ page: `{ const go = ${turnButton('Aprovar e começar')}; go.focus(); go.click(); go.click(); }` });
    await fake.until(`${turnButton('Enviando…')} !== undefined`);
    assert.equal(await ask({ page: FREE }), 0);
    await arrive(1);
    // Mesmo um pedido feito por fora dos botões espera o primeiro.
    assert.deepEqual(await ask({ page: `window.ovenbird.ask({ run: 'aaaaa1', seen: 3, verb: 'answer', option: 'approved' })` }), { refused: ['já há um pedido a caminho para esta execução'] });
    assert.deepEqual(orders().map((line) => JSON.parse(line) as object), [{ v: 1, run: 'aaaaa1', seen: 3, verb: 'answer', option: 'approved' }]);
    assert.equal(await ask({ page: `document.activeElement === ${PANEL}` }), true, 'o botão se desligou, e o foco volta ao painel');
  });
  await t.test('critério 19: outro painel abre e faz o pedido dele enquanto isso, e a caixa do primeiro volta como estava', async () => {
    mode('feito', '-bbbbb1');
    await ask({ press: ['Escape'] });
    await fake.until(`${PANEL} === null`);
    await ask({ click: cardNamed('Outra') });
    await fake.until(`${PANEL_TEXT}.startsWith('loja Ticket bbbbb1') && ${FREE} === 4`);
    await ask({ click: turnButton('Aprovar e começar') });
    await fake.until(`${TURN_TEXT}.includes('Gravado. O Ovenbird segue daqui.')`);
    assert.equal(await ask({ page: FREE }), 0);
    await arrive(2);
    await ask({ press: ['Escape'] });
    await ask({ click: cardNamed('Leitor 1') });
    await fake.until(`${PANEL_TEXT}.startsWith('loja Ticket aaaaa1') && ${turnButton('Enviando…')} !== undefined`);
    assert.equal(await ask({ page: FREE }), 0);
    assert.equal(await ask({ page: `${TURN}.querySelectorAll('input')[0].checked` }), true, 'o caminho mandado continua marcado');
  });
  await t.test('critério 19: passados 10 s sem resposta, a caixa diz que ainda espera', async () => {
    await fake.until(`${TURN_TEXT}.includes('Ainda estou esperando o motor. Não precisa clicar de novo.')`);
  });
  await t.test('critério 18: a recusa aparece linha por linha, e os botões voltam', async () => {
    mode('recusa');
    await fake.until(`${FREE} === 4`);
    assert.deepEqual(await ask({ page: `[...${TURN}.querySelectorAll('.run-notes p')].map((one) => one.textContent)` }), ['O Ovenbird não aceitou:', 'a execução já tem um condutor vivo', 'veja: ovenbird status']);
  });
  await t.test('critério 20: sem resposta, a caixa diz o motivo, lê a execução de novo e só então libera os botões', async () => {
    const before = fake.openings('painel-').length;
    mode('morre');
    await ask({ click: turnButton('Aprovar e começar') });
    await arrive(3);
    await fake.until(`${TURN_TEXT}.includes('Não sei se o pedido foi gravado: ') && ${FREE} === 4`);
    assert.match(await ask({ page: TURN_TEXT }) as string, /EACCES: sem permissão\. Confira abaixo como a execução ficou\./);
    assert.equal(fake.openings('painel-').length, before + 1);
  });
  await t.test('critério 20: com o painel fechado, a recusa aparece no alto da janela com o título, até a pessoa a fechar', async () => {
    mode('calado');
    await ask({ click: turnButton('Aprovar e começar') });
    await arrive(4);
    await ask({ press: ['Escape'] });
    await fake.until(`${PANEL} === null`);
    mode('recusa');
    await fake.until(`document.querySelector('.notices').innerText !== ''`);
    assert.deepEqual(await ask({ page: `[...document.querySelectorAll('.notices p')].map((one) => one.textContent)` }), ['Ticket aaaaa1', 'O Ovenbird não aceitou:', 'a execução já tem um condutor vivo', 'veja: ovenbird status']);
    await ask({ click: cardNamed('Outra') });
    await fake.until(`${TURN_TEXT} !== ''`);
    await ask({ page: `{ const shut = document.querySelector('.notices button'); shut.focus(); shut.click(); }` });
    await fake.until(`document.querySelector('.notices').innerText === ''`);
    assert.equal(await ask({ page: `document.activeElement === ${PANEL}` }), true, 'o botão sumiu, e o foco vai para o painel');
    await ask({ press: ['Escape'] });
    await fake.until(`${PANEL} === null`);
  });
  await t.test('critério 21: a execução muda por fora: a caixa antiga fica desligada, e só Ver o que mudou traz a nova', async () => {
    await ask({ click: cardNamed('Leitor 1') });
    await fake.until(`${TURN_TEXT}.includes('Aprova no evento 3?') && ${FREE} !== 0`);
    fake.turn('aprova-5', 'painel-');
    await fake.until(`${TURN_TEXT}.includes('A execução mudou.')`);
    await sleep(1500);
    assert.match(await ask({ page: TURN_TEXT }) as string, /Aprova no evento 3\?/);
    assert.equal(await ask({ page: FREE }), 1);
    // O segundo clique de um clique duplo cairia num botão da caixa nova: ela começa desligada.
    const firstSight = `new Promise((done) => { ${turnButton('Ver o que mudou')}.click(); const look = () => ${TURN_TEXT}.includes('Aprova no evento 5?') ? done(${FREE}) : requestAnimationFrame(look); look(); })`;
    assert.equal(await ask({ page: firstSight }), 0);
    await fake.until(`${TURN_TEXT}.includes('Aprova no evento 5?') && ${FREE} === 4`);
    assert.equal(orders().length, 4);
  });
  await t.test('critério 14: um erro do ticket que vai e volta não troca o caminho sugerido pelo outro', async () => {
    const suggested = `[...${TURN}.querySelectorAll('.run-path')].find((one) => one.textContent.includes('Sugerido')).querySelector('input').checked`;
    assert.equal(await ask({ page: suggested }), true);
    fake.turn('erro-5', 'painel-');
    await fake.until(`${TURN_TEXT}.includes('o arquivo mudou')`);
    fake.turn('aprova-5', 'painel-');
    await fake.until(`${TURN}.querySelectorAll('input').length === 2 && ${FREE} !== 0`);
    assert.equal(await ask({ page: suggested }), true);
  });
  await t.test('critério 12: em 960 × 600, a caixa com os dois caminhos não fica por cima dos casos', async () => {
    const position = `getComputedStyle(${TURN}).position`;
    assert.equal(await ask({ page: position }), 'sticky');
    await ask({ size: [960, 600] });
    await fake.until(`innerHeight <= 600 && ${position} === 'static'`);
  });
  await fake.close();
});

/** O que o `npm start` põe no ambiente, e que não pode chegar ao motor. */
const FROM_NPM = { npm_config_x: '1', npm_lifecycle_event: 'start', INIT_CWD: '/x', NODE: '/x/node', COLOR: '1', NODE_ENV: 'production', ELECTRON_NO_ATTACH_CONSOLE: '1' };
const environOf = (pid: number): Record<string, string> => Object.fromEntries(fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').filter((pair) => pair !== '').map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));
const isAlive = (pid: number): boolean => processes().some((one) => one.pid === pid);
/** Um agente que demora: a janela termina com ele no meio. */
const SLOW_PLANNER = 'await sleep(4000); plan();';

// Passa de 5 s pelo que prova: a janela de verdade, o condutor de verdade e três jeitos de terminar.
test('janela, critérios 15, 16 e 21 a 25: com o motor de verdade, a janela aprova, e a execução segue sem ela', { timeout: 240_000 }, async (t) => {
  const world = new AgentWorld(t, { script: { planner: [SLOW_PLANNER] } });
  // `npm run check:window` põe pastas dele no `PATH`, e a janela as tira: a conta parte de um `PATH` sem elas.
  world.env.PATH = world.env.PATH!.split(':').filter((dir) => !/(node_modules\/\.bin|node-gyp-bin)\/*$/.test(dir)).join(':');
  const waiting = async (title: string): Promise<string> => {
    fs.writeFileSync(world.path('ticket.md'), ticket({ title }));
    const id = world.run();
    await until(() => world.status(id).state === 'waiting' || undefined, 'a aprovação');
    return id;
  };
  const open = async () => {
    const dir = folder(t);
    const window = await opened(t, [process.execPath, OPEN, USED, FOLLOW], world.home, { ...FROM_NPM, MINHA: 'sim', PATH: `/x/node_modules/.bin:${world.env.PATH}`, PROBE_DIR: dir });
    const ask = asker(dir);
    const shows = async (code: string): Promise<number> =>
      await ask({ page: `new Promise((done, fail) => { const end = Date.now() + 15000; const look = () => (${code}) ? done(Date.now()) : Date.now() > end ? fail(new Error(document.body.innerText)) : setTimeout(look, 10); look(); })` }) as number;
    return { ...window, ask, shows };
  };
  const first = await waiting('Primeiro');

  await t.test('critérios 16, 21 e 25: o ticket lido de novo mostra a versão nova; a execução que muda entre a tela e o clique é recusada pelo motor, e a caixa nova só vem com um clique', async () => {
    const { ask, shows, screen, starter } = await open();
    await shows(`${cardNamed('Primeiro')} !== undefined`);
    await ask({ click: cardNamed('Primeiro') });
    await shows(`${TURN_TEXT}.includes('Aprova estes 2 casos?')`);
    assert.ok((await ask({ page: TURN_TEXT }) as string).includes(`Para mudar o ticket, edite ${world.path('ticket.md')} e clique aqui.`));
    await ask({ click: turnButton('Ler o ticket de novo') });
    await shows(`${TURN_TEXT}.includes('O Ovenbird não aceitou:') && ${turnButton('Aprovar e começar')}.disabled === false`);
    assert.deepEqual(world.story(first), ['run_created', 'asked approve']);
    fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Primeiro, na versão 2' }));
    await shows(`${TURN_TEXT}.includes('O arquivo do ticket mudou depois desta versão')`);
    await ask({ click: turnButton('Ler o ticket de novo') });
    await shows(`${PANEL}.innerText.includes('Primeiro, na versão 2')`);
    assert.equal(world.status(first).state, 'waiting');

    // Critérios 16 e 21: a execução muda entre a tela e o clique.
    if (await ask({ page: `${turnButton('Ver o que mudou')} !== undefined` })) await ask({ click: turnButton('Ver o que mudou') });
    await shows(`${turnButton('Aprovar e começar')}?.disabled === false`);
    // Com o leitor parado, a tela fica para trás, e quem confere é o motor.
    const reader = processes().find(({ command }) => command[1]?.endsWith('src/run-feed.ts') && command[2] === first)!;
    process.kill(reader.pid, 'SIGSTOP');
    fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Primeiro, na versão 3' }));
    const other = world.cli('answer', first, 'change_ticket');
    assert.equal(other.code, 0, other.err);
    await until(() => world.status(first).state === 'waiting' || undefined, 'a versão 3');
    const before = world.events(first);
    await ask({ click: turnButton('Aprovar e começar') });
    await shows(`${TURN_TEXT}.includes('mudou desde que você a viu')`);
    assert.deepEqual(world.events(first), before);
    process.kill(reader.pid, 'SIGCONT');
    await shows(`${TURN_TEXT}.includes('A execução mudou.') && ${turnButton('Aprovar e começar')}.disabled`);
    await ask({ click: turnButton('Ver o que mudou') });
    await shows(`${PANEL}.innerText.includes('Primeiro, na versão 3') && ${turnButton('Aprovar e começar')}?.disabled === false`);
    const ended = finish(screen);
    process.kill(starter.pid, 'SIGTERM');
    await ended;
  });

  const ways: [string, (pids: { starter: number; electron: number }) => void][] = [
    ['fechar a janela', ({ starter }) => process.kill(starter, 'SIGTERM')],
    ['Ctrl+C no terminal do npm start', ({ starter, electron }) => [starter, electron].forEach((pid) => process.kill(pid, 'SIGINT'))],
    ['kill -9 na janela', ({ electron }) => process.kill(electron, 'SIGKILL')],
  ];
  for (const [index, [name, end]] of ways.entries()) {
    await t.test(`critérios 15, 22 e 24: aprovada pela janela, a execução segue com o mesmo condutor depois de ${name}`, async () => {
      const title = `Jeito ${index + 1}`;
      const id = await waiting(title);
      const { ask, shows, screen, starter, electron } = await open();
      await shows(`${cardNamed(title)} !== undefined`);
      await ask({ click: cardNamed(title) });
      await shows(`${turnButton('Aprovar e começar')}?.disabled === false`);
      await ask({ click: turnButton('Aprovar e começar') });
      const at = await shows(`${PANEL}.querySelector('.run-step[data-state="now"]')?.innerText.includes('Planejar')`);
      const [created, asked, answered] = world.events(id) as unknown as { at: string; [field: string]: unknown }[];
      t.diagnostic(`${title}: ${at - Date.parse(answered!.at)} ms`);
      assert.ok(at - Date.parse(answered!.at) <= CHANGE + DRAW, `${at - Date.parse(answered!.at)} ms`);
      assert.deepEqual([created!.type, asked!.type, answered!.type, answered!.step, answered!.verdict, answered!.text], ['run_created', 'asked', 'answered', 'approve', 'approved', '']);

      const conductor = world.conductor();
      const env = environOf(conductor);
      assert.equal(env.MINHA, 'sim');
      assert.deepEqual(Object.keys(env).filter((key) => /^(npm_|NODE_(?!COMPILE_CACHE)|ELECTRON_|OVENBIRD_APP_)|^(INIT_CWD|CHROME_DESKTOP|NODE|COLOR)$/.test(key)), []);
      assert.equal(env.PATH, world.env.PATH);
      // Os canais internos do Chromium não chegam ao condutor, que os passaria ao agente.
      const held = (pid: number): string[] => fs.readdirSync(`/proc/${pid}/fd`).flatMap((fd) => {
        try {
          return /^(socket|pipe):/.test(fs.readlinkSync(`/proc/${pid}/fd/${fd}`)) ? [fs.readlinkSync(`/proc/${pid}/fd/${fd}`)] : [];
        } catch {
          return []; // Fechou no meio da leitura.
        }
      });
      const ofWindow = new Set(electron.slice(0, 1).flatMap(({ pid }) => held(pid)));
      assert.ok(ofWindow.size > 0);
      assert.deepEqual(held(conductor).filter((channel) => ofWindow.has(channel)), []);
      const group = (pid: number): string => fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1]!.split(' ')[2]!;
      assert.notEqual(group(conductor), group(electron[0]!.pid), 'um Ctrl+C no terminal alcançaria o condutor');

      const ended = finish(screen);
      end({ starter: starter.pid, electron: electron[0]!.pid });
      await ended;
      assert.equal(isAlive(electron[0]!.pid), false);
      assert.equal(world.conductor(), conductor);
      await until(() => world.story(id).includes('step_finished plan planned') || undefined, 'o passo seguinte');
      assert.equal(world.story(id).includes('resumed'), false);
      await until(() => ['delivered', 'failed', 'waiting'].includes(world.status(id).state as string) || undefined, 'a entrega');
      assert.equal(world.status(id).state, 'delivered');
    });
  }

  await t.test('critério 23: a janela morta no meio do pedido não o desfaz nem deixa trava, e ao abrir de novo ela mostra como ficou', async () => {
    // As outras execuções gravaram o mesmo arquivo: com outro texto, esta não pode ser aprovada.
    fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Primeiro, na versão 3' }));
    const { ask, shows, screen, electron } = await open();
    await shows(`${cardNamed('Primeiro, na versão 3')} !== undefined`);
    await ask({ click: cardNamed('Primeiro, na versão 3') });
    await shows(`${turnButton('Aprovar e começar')}?.disabled === false`);
    // A trava presa segura o pedido no meio, como um condutor que acabou de parar.
    const holder = await conduct(t, world.runPath(first));
    await ask({ click: turnButton('Aprovar e começar') });
    await until(() => processes().some(({ command }) => command[1]?.endsWith('src/run-order.ts')) || undefined, 'o programa do pedido');
    const ended = finish(screen);
    process.kill(electron[0]!.pid, 'SIGKILL');
    process.kill(-holder.pid!, 'SIGKILL');
    await ended;
    await until(() => world.story(first).includes('answered approve approved') || undefined, 'a aprovação gravada');
    const again = await open();
    await again.shows(`${cardNamed('Primeiro, na versão 3')} !== undefined`);
    await again.ask({ click: cardNamed('Primeiro, na versão 3') });
    await again.shows(`${PANEL_TEXT}.includes('Planejar') && ${TURN} === null`);
    await until(() => world.status(first).state === 'delivered' || undefined, 'a entrega');
    assert.equal(world.story(first).filter((line) => line.startsWith('answered approve approved')).length, 1);
    const closing = finish(again.screen);
    process.kill(again.starter.pid, 'SIGTERM');
    await closing;
  });
});

/** A confirmação de cancelar, e o botão dela que cancela. */
const DIALOG = `document.querySelector('dialog[open]')`;
const RED = `document.querySelector('.run-danger')`;
/** Um agente que não consegue seguir, e diz o motivo e o que já tentou. */
const STUCK = `answer('contradiction', { summary: 'O aviso do topo diz o contrário.', stop: { reason: 'ticket_conflict', tried: ['li o aviso', 'procurei no ticket'] } });`;
const FIXED = `${EDIT} answer('done', { summary: 'troquei a cor' });`;

// Passa de 5 s pelo que prova: a janela de verdade, com o condutor de verdade, até a pergunta e depois dela.
test('janela, critérios 26 a 30: com o motor de verdade, a janela responde a uma pergunta, pelo mouse e pelo teclado', { timeout: 120_000 }, async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [STUCK, `await sleep(1500); ${STUCK}`, `await sleep(1500); ${STUCK}`, FIXED] }, steps: agentSteps({ ask: personStep({ recheck: 'prove', continue: 'plan', change_ticket: 'approve', cancel: 'cancelled' }) }) });
  fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Com dúvida' }));
  const id = world.run();
  await until(() => world.status(id).state === 'waiting' || undefined, 'a aprovação');
  assert.equal(world.cli('answer', id, 'approved').code, 0);
  const asks = (count: number): Promise<unknown> => until(() => world.story(id).filter((line) => line === 'asked ask').length === count || undefined, `a pergunta ${count}`);
  await asks(1);
  const dir = folder(t);
  const { screen, starter } = await opened(t, [process.execPath, OPEN, USED, FOLLOW], world.home, { PATH: world.env.PATH!, PROBE_DIR: dir });
  const ask = asker(dir);
  const shows = async (code: string): Promise<number> =>
    await ask({ page: `new Promise((done, fail) => { const end = Date.now() + 15000; const look = () => (${code}) ? done(Date.now()) : Date.now() > end ? fail(new Error(document.body.innerText)) : setTimeout(look, 10); look(); })` }) as number;
  const option = (title: string): string => `[...${PANEL}.querySelectorAll('.run-option')].find((one) => one.innerText.startsWith('${title}'))`;
  const FIELD = `${TURN}.querySelector('textarea')`;
  const isFree = `${option('Continuar')}?.disabled === false`;
  const answers = (): string[] => world.events(id).filter(({ type }) => type === 'answered').slice(1).map((event) => { const { verdict, text } = event as unknown as { verdict: string; text: string }; return `${verdict}: ${text}`; });
  await shows(`${cardNamed('Com dúvida')} !== undefined`);
  await ask({ click: cardNamed('Com dúvida') });
  await shows(isFree);

  await t.test('critérios 26 e 27: o que o agente disse, o que tentou e as respostas do motor', async () => {
    const said = (await ask({ page: `${PANEL}.querySelector('.run-main').innerText.replace(/\\s+/g, ' ')` })) as string;
    for (const part of ['Decidir o que apareceu', 'O aviso do topo diz o contrário.', 'Já tentei:', 'li o aviso', 'procurei no ticket']) assert.ok(said.includes(part), `${part}: ${said}`);
    assert.deepEqual(await ask({ page: `[...${PANEL}.querySelectorAll('.run-option-title')].map((one) => one.textContent)` }), ['Seguir para prove', 'Continuar', 'Mudar o ticket']);
  });
  await t.test('critério 12: em 960 × 600, a caixa da pergunta não fica por cima dos casos', async () => {
    const position = `getComputedStyle(${TURN}).position`;
    await ask({ size: [1440, 900] });
    await shows(`${position} === 'sticky'`);
    await ask({ size: [960, 600] });
    await shows(`${position} === 'static'`);
    await ask({ size: [1440, 900] });
    await shows(`${position} === 'sticky'`);
  });
  await t.test('critério 28: a tecla só leva o foco à resposta; no campo, ela é texto', async () => {
    await ask({ press: ['3'] });
    await shows(`document.activeElement === ${option('Mudar o ticket')}`);
    await ask({ click: FIELD });
    await ask({ press: ['1'] });
    assert.equal(await ask({ page: `document.activeElement === ${FIELD}` }), true);
    assert.deepEqual(answers(), []);
  });
  await t.test('critério 30: a resposta que não aceita texto é recusada pelo motor, e o texto fica', async () => {
    await ask({ click: FIELD });
    await ask({ write: 'mude o aviso' });
    await shows(`${FIELD}.value === 'mude o aviso'`);
    await ask({ click: option('Mudar o ticket') });
    await shows(`${TURN_TEXT}.includes('O Ovenbird não aceitou:') && ${isFree}`);
    assert.equal(await ask({ page: `${FIELD}.value` }), 'mude o aviso');
    assert.equal(await ask({ page: `document.activeElement === ${FIELD}` }), true, 'o foco volta ao texto');
    assert.deepEqual(answers(), []);
  });
  await t.test('critério 29: Enter quebra a linha, e Ctrl+Enter envia o texto a quem planeja', async () => {
    await ask({ click: FIELD });
    await ask({ press: ['End', 'Enter'] });
    await ask({ write: 'e o rodapé' });
    await shows(`${FIELD}.value.includes('\\n')`);
    assert.deepEqual(answers(), []);
    await ask({ press: ['Control+Enter'] });
    const at = await shows(`${PANEL}.querySelector('.run-step[data-state="now"]') !== null`);
    await until(() => answers().length === 1 || undefined, 'a resposta');
    assert.match(answers()[0]!, /^continue: mude o aviso\n ?e o rodapé$/);
    const { at: saved } = world.events(id).findLast(({ type }) => type === 'answered') as unknown as { at: string };
    t.diagnostic(`responde: ${at - Date.parse(saved)} ms`);
    assert.ok(at - Date.parse(saved) <= CHANGE + DRAW);
  });
  await t.test('critério 28: o clique numa resposta vai com o texto do campo, que começa vazio na pergunta seguinte', async () => {
    await asks(2);
    await shows(isFree);
    assert.equal(await ask({ page: `${FIELD}.value` }), '');
    await ask({ click: FIELD });
    await ask({ write: 'agora vai' });
    await ask({ click: option('Continuar') });
    await until(() => answers().length === 2 || undefined, 'a segunda resposta');
    assert.equal(answers()[1], 'continue: agora vai');
    await asks(3);
    await shows(isFree);
    await ask({ click: FIELD });
    await ask({ write: '  ' });
    await ask({ click: option('Continuar') });
    await until(() => answers().length === 3 || undefined, 'a terceira resposta');
    assert.equal(answers()[2], 'continue: ', 'só espaços não vão como texto');
    await until(() => world.status(id).state === 'delivered' || undefined, 'a entrega');
  });
  const ended = finish(screen);
  process.kill(starter.pid, 'SIGTERM');
  await ended;
});

test('janela, critérios 31, 34 e 35: retomar manda um pedido só, sem resposta nem texto, e o que só o terminal resolve não tem botão', { timeout: 60_000 }, async (t) => {
  const fake = await withFake(t, 'calado');
  const { ask, src } = fake;
  const file = path.join(src, 'pedidos');
  const orders = (): string[] => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trimEnd().split('\n') : []);
  fs.writeFileSync(path.join(src, 'pedido-modo'), 'calado');
  fake.turn('vivo');
  fake.turn('limite-3', 'painel-');
  await fake.until(`${cardNamed('Leitor 1')} !== undefined`);
  await ask({ click: cardNamed('Leitor 1') });
  await fake.until(`${turnButton('Retomar com mais 30 min')}?.disabled === false`);
  assert.equal(await ask({ page: `[...${PANEL}.querySelectorAll('.run-meter')].map((one) => one.innerText.replace(/\\s+/g, ' ')).join('; ')` }), 'Tempo de trabalho 30 min de 30 min; Gasto US$ 1,12 de US$ 2,00');
  const wide = (await ask({ page: `[...${PANEL}.querySelectorAll('.run-meter i')].map((one) => one.getBoundingClientRect().width / one.parentElement.getBoundingClientRect().width)` })) as number[];
  assert.deepEqual(wide.map((one) => Math.round(one * 100)), [100, 56]);

  const fits = { run: 'aaaaa1', seen: 3, verb: 'resume' };
  const wrong = [{ ...fits, seen: 2 }, { ...fits, option: 'approved' }, { ...fits, text: 'oi' }, { ...fits, verb: 'answer', option: 'resume' }];
  const refused = { refused: ['o pedido não é um dos que o painel oferece; nada foi gravado'] };
  assert.deepEqual(await ask({ page: `Promise.all(${JSON.stringify(wrong)}.map((one) => window.ovenbird.ask(one)))` }), wrong.map(() => refused));
  await ask({ page: `{ const go = ${turnButton('Retomar com mais 30 min')}; go.click(); go.click(); }` });
  await fake.until(`${turnButton('Enviando…')}?.disabled === true`);
  await until(() => orders().length === 1 || undefined, 'o pedido');
  fs.writeFileSync(path.join(src, 'pedido-modo'), 'feito');
  await fake.until(`${TURN_TEXT}.includes('Gravado. O Ovenbird segue daqui.')`);
  assert.deepEqual(orders().map((line) => JSON.parse(line) as object), [{ v: 1, ...fits }]);

  // O segundo clique de um clique duplo em "Ver o que mudou" cairia no botão da caixa nova: ela começa desligada.
  fake.turn('limite-4', 'painel-');
  await fake.until(`${TURN_TEXT}.includes('O tempo acabou no evento 4.')`);
  fake.turn('limite-5', 'painel-');
  await fake.until(`${TURN_TEXT}.includes('A execução mudou.')`);
  assert.equal(await ask({ page: `new Promise((done) => { ${turnButton('Ver o que mudou')}.click(); const look = () => ${TURN_TEXT}.includes('O tempo acabou no evento 5.') ? done(${FREE}) : requestAnimationFrame(look); look(); })` }), 0);
  await fake.until(`${turnButton('Retomar com mais 30 min')}?.disabled === false`);

  fake.turn('presa-6', 'painel-');
  await fake.until(`${turnButton('Ver o que mudou')} !== undefined`);
  await ask({ click: turnButton('Ver o que mudou') });
  await fake.until(`${TURN_TEXT}.includes('Presa no evento 6.')`);
  const said = (await ask({ page: TURN_TEXT })) as string;
  for (const part of ['A outra espera você.', 'No terminal: ovenbird status aaaaa1', 'Para cancelar: ovenbird cancel aaaaa1']) assert.ok(said.includes(part), said);
  assert.equal(await ask({ page: `${TURN}.querySelectorAll('button').length` }), 0);
  assert.deepEqual(await ask({ page: `window.ovenbird.ask(${JSON.stringify({ ...fits, seen: 6 })})` }), refused);
  assert.equal(orders().length, 1);
});

// Passa de 5 s pelo que prova: a janela de verdade, com o condutor de verdade, num limite de tempo que acaba e numa queda.
test('janela, critérios 31, 33 e 34: com o motor de verdade, a janela retoma uma parada por tempo e uma queda, uma vez cada', { timeout: 120_000 }, async (t) => {
  // O limite é de 3 s: a primeira chamada o gasta, e a queda é na segunda, já com o limite somado.
  const world = new AgentWorld(t, { runtime: { ...RUNTIME, limits: { usd: 5, minutes: 0.05 } }, script: { implementer: [`${EDIT} spend(0.3); await sleep(60000);`, 'await sleep(60000);', `await sleep(1000); answer('done', { summary: 'troquei a cor' });`] } });
  fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Parada' }));
  const id = world.run();
  await until(() => world.status(id).state === 'waiting' || undefined, 'a aprovação');
  world.approve(id);
  const resumed = (): object[] => world.events(id).filter(({ type }) => type === 'resumed').map((event) => { const { step, reason } = event as unknown as { step: string; reason: string }; return { step, reason }; });
  await until(() => world.status(id).reason === 'time_limit' || undefined, 'o fim do tempo');
  const dir = folder(t);
  const { screen, starter } = await opened(t, [process.execPath, OPEN, USED, FOLLOW], world.home, { PATH: world.env.PATH!, PROBE_DIR: dir });
  const ask = asker(dir);
  const shows = async (code: string): Promise<number> =>
    await ask({ page: `new Promise((done, fail) => { const end = Date.now() + 15000; const look = () => (${code}) ? done(Date.now()) : Date.now() > end ? fail(new Error(document.body.innerText)) : setTimeout(look, 10); look(); })` }) as number;
  await shows(`${cardNamed('Parada')} !== undefined`);
  await ask({ click: cardNamed('Parada') });

  await t.test('critérios 31 e 34: o botão diz o que libera, e é só isso que o motor libera', async () => {
    await shows(`${turnButton('Retomar com mais 0,05 min')}?.disabled === false`);
    const said = ((await ask({ page: PANEL_TEXT })) as string).replace(/\s+/g, ' ');
    for (const part of ['Parei no limite de tempo. O que já foi feito está guardado.', 'de 0,05 min', 'US$ 0,30 de US$ 5,00', 'Retomar continua a mesma conversa, de onde parou']) assert.ok(said.includes(part), `${part}: ${said}`);
    await ask({ click: turnButton('Retomar com mais 0,05 min') });
    const at = await shows(`${PANEL}.querySelector('.run-step[data-state="now"]') !== null`);
    const { at: saved } = world.events(id).findLast(({ type }) => type === 'resumed') as unknown as { at: string };
    t.diagnostic(`retoma: ${at - Date.parse(saved)} ms`);
    assert.ok(at - Date.parse(saved) <= CHANGE + DRAW);
    assert.deepEqual(resumed(), [{ step: 'implement', reason: 'time_limit' }]);
    const { limits } = world.status(id).usage as { limits: object };
    assert.deepEqual(limits, { usd: 5, minutes: 0.1 });
  });
  await t.test('critérios 33 e 34: depois de uma queda, a janela diz a hora, retoma do mesmo passo, e nenhum limite novo se abre', async () => {
    await world.called(id, 'implementer', 2);
    process.kill(world.conductor(), 'SIGKILL');
    await shows(`${turnButton('Retomar deste passo')}?.disabled === false`);
    assert.match(await ask({ page: `${PANEL}.querySelector('.run-alert').innerText` }) as string, /^O Ovenbird caiu às \d\d:\d\d/);
    await ask({ click: turnButton('Retomar deste passo') });
    await until(() => world.status(id).state === 'delivered' || undefined, 'a entrega');
    assert.deepEqual(resumed(), [{ step: 'implement', reason: 'time_limit' }, { step: 'implement', reason: 'interrupted' }]);
    assert.deepEqual((world.status(id).usage as { limits: object }).limits, { usd: 5, minutes: 0.1 });
  });
  const ended = finish(screen);
  process.kill(starter.pid, 'SIGTERM');
  await ended;
});

test('janela, critérios 36 a 39: a confirmação abre com o foco em Voltar, e nada é pedido até o botão vermelho', { timeout: 60_000 }, async (t) => {
  const fake = await withFake(t, 'calado');
  const { ask, src } = fake;
  const file = path.join(src, 'pedidos');
  const orders = (): string[] => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trimEnd().split('\n') : []);
  const opening = async (): Promise<void> => {
    await ask({ click: turnButton('Cancelar a execução') });
    await fake.until(`${DIALOG} !== null && !${RED}.disabled`);
  };
  const isShut = `${DIALOG} === null && ${PANEL} !== null`;
  const isBack = `document.activeElement === ${turnButton('Cancelar a execução')}`;
  fs.writeFileSync(path.join(src, 'pedido-modo'), 'calado');
  fake.turn('vivo');
  fake.turn('limite-3', 'painel-');
  await fake.until(`${cardNamed('Leitor 1')} !== undefined`);
  await ask({ click: cardNamed('Leitor 1') });
  await fake.until(`${turnButton('Cancelar a execução')}?.disabled === false`);

  await t.test('critério 36: o foco em Voltar, e um clique duplo no botão não confirma nem fecha', async () => {
    const seen = await ask({ page: `new Promise((done) => { ${turnButton('Cancelar a execução')}.focus(); ${turnButton('Cancelar a execução')}.click(); const look = () => ${DIALOG} === null ? requestAnimationFrame(look) : done([${RED}.disabled, document.activeElement.textContent, ${DIALOG}.innerText.replace(/\\s+/g, ' ')]); look(); })` });
    assert.deepEqual(seen, [true, 'Voltar', 'Cancelar esta execução? Ela sai do quadro. O ticket fica guardado. Voltar Cancelar a execução']);
    await ask({ page: `${DIALOG}.click()` });
    assert.equal(await ask({ page: `${DIALOG} !== null` }), true);
    await fake.until(`!${RED}.disabled`);
  });
  await t.test('critério 37: Esc, Voltar e um clique fora fecham só a confirmação, e o foco volta ao botão', async () => {
    // Depois de um clique no texto, nada tem o foco, e Esc ainda fecha só ela.
    await ask({ click: `${DIALOG}.querySelector('p')` });
    await ask({ press: ['Escape'] });
    await fake.until(`${isShut} && ${isBack}`);
    await opening();
    await ask({ press: ['Enter'] });
    await fake.until(`${isShut} && ${isBack}`);
    await opening();
    await ask({ click: 'document.documentElement' });
    await fake.until(`${isShut} && ${isBack}`);
    assert.deepEqual(orders(), []);
  });
  await t.test('critério 37: o segundo clique de um clique duplo que fecha a confirmação não cai no que está embaixo dela', async () => {
    const resume = `${PANEL}.querySelector('.run-turn .run-act')`;
    assert.equal(await ask({ page: `${resume}.disabled` }), false);
    // Neste tamanho, o botão de retomar fica fora da confirmação, debaixo do escurecido.
    await ask({ size: [960, 600] });
    await fake.until('innerWidth === 960');
    for (const under of [resume, `document.querySelector('.sheet-scrim')`]) {
      await opening();
      await ask({ click: under });
      await ask({ click: under });
      await fake.until(`${DIALOG} === null`);
      assert.equal(await ask({ page: `${PANEL} !== null` }), true, 'o painel continua aberto');
      assert.deepEqual(orders(), []);
    }
    await ask({ size: [1440, 900] });
  });
  await t.test('critério 37: depois de "Voltar", o botão vermelho já não cancela', async () => {
    await opening();
    await ask({ page: `{ const go = ${RED}; go.previousElementSibling.click(); new Promise((done) => setTimeout(() => { go.click(); done(true); }, 100)); }` });
    await fake.until(isShut);
    assert.deepEqual(orders(), []);
    assert.equal(await ask({ page: `${turnButton('Cancelar a execução')}?.disabled` }), false);
  });
  await t.test('critério 36: numa janela baixa, um título muito longo rola dentro da confirmação, e ela cabe inteira', async () => {
    await ask({ size: [960, 600] });
    await fake.until('innerWidth === 960');
    await opening();
    const fits = await ask({ page: `{ const at = ${DIALOG}; at.querySelector('p').textContent = 'título longo '.repeat(200); [at.getBoundingClientRect().bottom <= innerHeight, at.scrollHeight > at.clientHeight]; }` });
    assert.deepEqual(fits, [true, true]);
    await ask({ press: ['Escape'] });
    await fake.until(isShut);
    await ask({ size: [1440, 900] });
  });
  await t.test('critério 37: apertar dentro e soltar fora não fecha, e Esc segurado fecha só a confirmação', async () => {
    await opening();
    const drag = `{ const at = ${DIALOG}; at.querySelector('p').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); at.dispatchEvent(new MouseEvent('click', { bubbles: true })); new Promise((done) => setTimeout(() => done(at.hasAttribute('data-closing')), 50)); }`;
    assert.equal(await ask({ page: drag }), false);
    await ask({ press: ['Escape'] });
    await fake.until(isShut);
    await ask({ page: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', repeat: true }))` });
    assert.equal(await ask({ page: `${PANEL} !== null` }), true);
  });
  await t.test('critério 21: a execução muda com a confirmação aberta: ela fecha, sem pedir nada', async () => {
    await opening();
    fake.turn('limite-4', 'painel-');
    await fake.until(`${isShut} && ${TURN_TEXT}.includes('A execução mudou.')`);
    assert.deepEqual(orders(), []);
    await ask({ click: turnButton('Ver o que mudou') });
    await fake.until(`${turnButton('Cancelar a execução')}?.disabled === false`);
  });
  await t.test('critérios 19 e 39: confirmado, um pedido só; recusado, a caixa diz por quê', async () => {
    await opening();
    await ask({ page: `{ const go = ${RED}; go.click(); go.click(); }` });
    await fake.until(`${DIALOG} === null && ${turnButton('Enviando…')}?.disabled === true`);
    // O foco fica no painel, e não se perde na página.
    await fake.until(`document.activeElement.matches('.sheet')`);
    await until(() => orders().length === 1 || undefined, 'o pedido');
    fs.writeFileSync(path.join(src, 'pedido-modo'), 'recusa');
    await fake.until(`${TURN_TEXT}.includes('O Ovenbird não aceitou:') && ${turnButton('Cancelar a execução')}?.disabled === false`);
    assert.deepEqual(orders().map((line) => JSON.parse(line) as object), [{ v: 1, run: 'aaaaa1', seen: 4, verb: 'cancel' }]);
  });
  await t.test('critério 38: a nova prova que parou pela metade tem só o botão que a abandona, e o painel fecha com o sim', async () => {
    fake.turn('metade-5', 'painel-');
    await fake.until(`${turnButton('Ver o que mudou')} !== undefined`);
    await ask({ click: turnButton('Ver o que mudou') });
    await fake.until(`${turnButton('Abandonar a nova prova')}?.disabled === false`);
    assert.equal(await ask({ page: `${TURN}.querySelectorAll('button').length` }), 1);
    fs.writeFileSync(path.join(src, 'pedido-modo'), 'feito');
    await ask({ click: turnButton('Abandonar a nova prova') });
    await fake.until(`${DIALOG} !== null && !${RED}.disabled`);
    assert.equal(await ask({ page: `${RED}.textContent` }), 'Abandonar a nova prova');
    await ask({ click: RED });
    await fake.until(`${PANEL} === null`);
    assert.equal(await ask({ page: `document.activeElement.innerText.includes('Leitor 1')` }), true, 'o foco volta ao cartão');
  });
});

// Passa de 5 s pelo que prova: a janela de verdade, com o motor de verdade, que cancela uma execução e recusa a outra.
test('janela, critérios 37 e 39: com o motor de verdade, a janela cancela a execução que a pessoa viu, e não a que mudou', { timeout: 120_000 }, async (t) => {
  const world = new AgentWorld(t);
  const waiting = async (title: string): Promise<string> => {
    fs.writeFileSync(world.path('ticket.md'), ticket({ title }));
    const id = world.run();
    await until(() => world.status(id).state === 'waiting' || undefined, 'a aprovação');
    return id;
  };
  const [gone, changed] = [await waiting('Sai do quadro'), await waiting('Muda antes')];
  const dir = folder(t);
  const { screen, starter } = await opened(t, [process.execPath, OPEN, USED, FOLLOW], world.home, { PATH: world.env.PATH!, PROBE_DIR: dir });
  const ask = asker(dir);
  const shows = async (code: string): Promise<number> =>
    await ask({ page: `new Promise((done, fail) => { const end = Date.now() + 15000; const look = () => (${code}) ? done(Date.now()) : Date.now() > end ? fail(new Error(document.body.innerText)) : setTimeout(look, 10); look(); })` }) as number;
  const confirming = async (title: string): Promise<void> => {
    await shows(`${cardNamed(title)} !== undefined`);
    await ask({ click: cardNamed(title) });
    await shows(`${turnButton('Cancelar a execução')}?.disabled === false`);
    await ask({ click: turnButton('Cancelar a execução') });
    await shows(`${DIALOG} !== null && !${RED}.disabled`);
  };

  await t.test('critério 39: a execução muda entre a tela e o clique: o motor recusa, e nada fica gravado', async () => {
    await confirming('Muda antes');
    // Com o leitor parado, a tela fica para trás, e quem confere é o motor.
    const reader = processes().find(({ command }) => command[1]?.endsWith('src/run-feed.ts') && command[2] === changed)!;
    process.kill(reader.pid, 'SIGSTOP');
    fs.writeFileSync(world.path('ticket.md'), ticket({ title: 'Muda antes, na versão 2' }));
    assert.equal(world.cli('answer', changed, 'change_ticket').code, 0);
    await until(() => world.status(changed).state === 'waiting' || undefined, 'a versão 2');
    const before = world.events(changed);
    await ask({ click: RED });
    await shows(`${TURN_TEXT}.includes('mudou desde que você a viu')`);
    assert.deepEqual(world.events(changed), before);
    assert.equal(fs.existsSync(world.runPath(changed, 'cancel')), false);
    process.kill(reader.pid, 'SIGCONT');
    await shows(`${DIALOG} === null`);
    await ask({ press: ['Escape'] });
    await shows(`${PANEL} === null`);
  });
  await t.test('critério 37: confirmada, a execução termina cancelada, o painel fecha e o cartão sai do quadro', async () => {
    await confirming('Sai do quadro');
    assert.match(await ask({ page: `${DIALOG}.innerText` }) as string, /“Sai do quadro” sai do quadro e não pode ser retomada\./);
    await ask({ click: RED });
    await shows(`${PANEL} === null && ${cardNamed('Sai do quadro')} === undefined`);
    assert.equal(world.status(gone).state, 'cancelled');
    assert.equal(await ask({ page: 'document.title' }), 'Ovenbird');
    assert.equal(world.status(changed).state, 'waiting');
  });
  const ended = finish(screen);
  process.kill(starter.pid, 'SIGTERM');
  await ended;
});
