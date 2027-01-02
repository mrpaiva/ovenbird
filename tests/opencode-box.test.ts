import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { serveCommands } from '../src/agent/commands.ts';
import { openExit } from '../src/agent/exit.ts';
import { programBox } from '../src/agent/claude-box.ts';
import { BRIDGE_COMMAND, commandBox, findOnPath, openBox, opencodeBox, writeBoxFiles } from '../src/system/sandbox.ts';
import { World } from './world.ts';

// Os casos que só leem os argumentos do bwrap, e os que abrem a caixa de verdade. Os que abrem falham dentro da caixa
// de quem escreve o código: rodam com `npm run limitado -- node --test tests/opencode-box.test.ts` numa máquina com bwrap.

const BRIDGE = path.join(import.meta.dirname, '..', 'src', 'bridge.ts');
const SECRET = 'segredo-da-pessoa';
const ROOT = ['bin', 'dev', 'etc', 'home', 'lib', 'lib32', 'lib64', 'libx32', 'opt', 'proc', 'sbin', 'tmp', 'usr', 'work'];

/** A configuração que a caixa do opencode lê, escrita à mão. */
const CONFIG = {
  update: 'disable',
  snapshots: false,
  websearch: false,
  mcp: { servers: { ovenbird: { type: 'local', command: ['node', '/opt/ovenbird/relay.ts', '/opt/ovenbird/run.sock'], timeout: 700000 } } },
  policies: [
    { action: 'provider.use', resource: '*', effect: 'deny' },
    { action: 'provider.use', resource: 'opencode', effect: 'allow' },
    { action: 'plugin.use', resource: '*', effect: 'deny' },
    { action: 'mcp.use', resource: '*', effect: 'deny' },
    { action: 'mcp.use', resource: 'ovenbird', effect: 'allow' },
  ],
  permissions: [
    { action: '*', resource: '*', effect: 'deny' },
    { action: 'read', resource: '*', effect: 'allow' },
    { action: 'glob', resource: '*', effect: 'allow' },
    { action: 'grep', resource: '*', effect: 'allow' },
    { action: 'edit', resource: '*', effect: 'allow' },
    { action: 'ovenbird_*', resource: '*', effect: 'allow' },
  ],
};

/** Um programa de mentira que lista o que vê. Não pode trazer as palavras que os testes procuram. */
const PROGRAMA_LISTA = `
const fs = require('node:fs');
const path = require('node:path');
const tree = (dir) => {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { out[p + '/'] = null; walk(p); }
      else { try { out[p] = fs.readFileSync(p, 'utf8'); } catch (error) { out[p] = error.code; } }
    }
  };
  walk(dir);
  return out;
};
const out = { raiz: fs.readdirSync('/'), etc: fs.readdirSync('/etc'), arvores: {}, env: process.env, proc: [] };
for (const d of ['/etc/opencode', '/home', '/opt/opencode', '/opt/ovenbird', '/tmp', '/work']) out.arvores[d] = tree(d);
for (const n of fs.readdirSync('/proc').filter((n) => /^\\d+$/.test(n))) {
  try { out.proc.push({ cmdline: fs.readFileSync('/proc/' + n + '/cmdline', 'utf8'), environ: fs.readFileSync('/proc/' + n + '/environ', 'utf8') }); } catch {}
}
process.stdout.write(JSON.stringify(out));
`;

/** Um programa de mentira que tenta escrever onde não pode e onde pode. */
const PROGRAMA_ESCRITA = `
const fs = require('node:fs');
const tenta = (f) => { try { fs.writeFileSync(f, 'x'); return 'ok'; } catch (e) { return e.code; } };
process.stdout.write(JSON.stringify({
  pacote: tenta('/work/package.json'),
  git: tenta('/work/.git'),
  config: tenta('/etc/opencode/opencode.json'),
  gitLido: fs.readFileSync('/work/.git', 'utf8'),
  novo: tenta('/work/novo.txt'),
  nova: tenta('/home/agent/.local/share/opencode/nova'),
}));
`;

/** Um programa de mentira que lê a configuração, abre o servidor do ovenbird e pede a lista de ferramentas. */
const PROGRAMA_SERVIDOR = `
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const cfg = JSON.parse(fs.readFileSync('/etc/opencode/opencode.json', 'utf8'));
const [cmd, ...args] = cfg.mcp.servers.ovenbird.command;
const s = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '';
s.stdout.on('data', (d) => {
  buf += d;
  if (buf.includes('\\n')) { process.stdout.write(buf.split('\\n')[0]); s.kill(); }
});
s.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\\n');
`;

/** Um programa de mentira que conecta direto e pela ponte, e grava o que recebe. */
function programaRede(portaDestino: number): string {
  return `
const net = require('node:net');
const proxy = new URL(process.env.HTTPS_PROXY);
const direto = (host, porta) => new Promise((resolve) => {
  const s = net.connect({ host, port: porta });
  s.on('connect', () => { s.destroy(); resolve('ok'); });
  s.on('error', (e) => resolve(e.code));
});
const pedir = (host, depois) => new Promise((resolve) => {
  const s = net.connect({ host: proxy.hostname, port: Number(proxy.port) });
  let buf = '';
  let status;
  s.on('connect', () => s.write('CONNECT ' + host + ' HTTP/1.1\\r\\n\\r\\n'));
  s.on('data', (d) => {
    buf += d;
    if (status === undefined && buf.includes('\\r\\n\\r\\n')) {
      status = buf.split('\\r\\n')[0];
      buf = buf.slice(buf.indexOf('\\r\\n\\r\\n') + 4);
      if (depois && status.includes(' 200 ')) s.end('ola');
    }
  });
  s.on('close', () => resolve({ status, corpo: buf }));
  s.on('error', (e) => resolve({ erro: e.code }));
});
(async () => {
  const diretos = [await direto('127.0.0.1', ${portaDestino}), await direto('192.0.2.1', 443)];
  const ok = await pedir('opencode.ai:443', true);
  const nao = await pedir('outro.exemplo:443', false);
  process.stdout.write(JSON.stringify({ diretos, ok, nao }));
})();
`;
}

/** O provedor falso: grava cada pedido e responde uma fala curta, e depois abre o comando dos argumentos. */
const PROVEDOR = `
import http from 'node:http';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const comando = process.argv.slice(2);
let n = 0;
const server = http.createServer((req, res) => {
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') { res.writeHead(404).end(); return; }
  let corpo = '';
  req.on('data', (d) => (corpo += d));
  req.on('end', () => {
    n += 1;
    fs.writeFileSync('/test/registro/' + n + '.json', corpo);
    const parte = (choice, extra = {}) => 'data: ' + JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, ...choice }], ...extra }) + '\\n\\n';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(parte({ delta: { role: 'assistant', content: 'fim' } }));
    res.write(parte({ delta: {}, finish_reason: 'stop' }, { usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    res.end('data: [DONE]\\n\\n');
  });
});
server.listen(8099, '127.0.0.1', () => {
  const child = spawn(comando[0], comando.slice(1), { stdio: 'inherit' });
  child.on('exit', (code) => server.close(() => process.exit(code ?? 1)));
});
`;

type Ambiente = {
  world: World;
  boxDir: string;
  copia: string;
  data: string;
  outra: string;
  login: string;
  program: string;
  exit: string;
  socket: string;
  pessoa: string;
};

/** A pasta `pessoa`, com o login e as variáveis dela. Ficam no ambiente do teste, e saem depois. */
function pessoa(t: TestContext, world: World): string {
  const dir = world.path('pessoa');
  for (const file of ['.claude/.credentials.json', '.config/opencode/opencode.json', '.local/share/opencode/auth.json']) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), SECRET);
  }
  const antes = { HOME: process.env.HOME, KEY: process.env.OPENCODE_API_KEY };
  process.env.HOME = dir;
  process.env.OPENCODE_API_KEY = SECRET;
  t.after(() => {
    if (antes.HOME === undefined) delete process.env.HOME;
    else process.env.HOME = antes.HOME;
    if (antes.KEY === undefined) delete process.env.OPENCODE_API_KEY;
    else process.env.OPENCODE_API_KEY = antes.KEY;
  });
  return dir;
}

/** Um mundo com a caixa preparada, a cópia, a pasta da execução e a da outra, e a pessoa. */
function preparar(t: TestContext): Ambiente {
  const world = new World(t);
  const boxDir = world.path('caixa');
  writeBoxFiles(boxDir);
  const copia = world.path('copia');
  fs.mkdirSync(copia);
  fs.writeFileSync(path.join(copia, 'package.json'), '{}\n');
  fs.writeFileSync(path.join(copia, '.git'), 'gitdir: /nenhum\n');
  fs.writeFileSync(path.join(copia, 'codigo.txt'), 'codigo\n');
  const data = world.path('execucoes/esta/opencode');
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'conversa'), 'conversa-desta\n');
  const outra = world.path('execucoes/outra/opencode');
  fs.mkdirSync(outra, { recursive: true });
  fs.writeFileSync(path.join(outra, 'conversa'), 'conversa-da-outra\n');
  for (const lock of ['trava', 'lock']) fs.writeFileSync(world.path(lock), '');
  const login = world.path('login');
  fs.mkdirSync(login);
  const program = world.path('programa/opencode');
  fs.mkdirSync(path.dirname(program));
  fs.writeFileSync(program, '');
  return {
    world, boxDir, copia, data, outra, login, program,
    exit: world.path('exit.sock'),
    socket: world.path('run.sock'),
    pessoa: pessoa(t, world),
  };
}

/** Escreve um programa de mentira, executável, no lugar do opencode. */
function programa(file: string, codigo: string): void {
  fs.writeFileSync(file, `#!/usr/bin/env node\n${codigo}`);
  // `preparar` já criou o arquivo, e o `mode` de `writeFileSync` só vale para arquivo novo.
  fs.chmodSync(file, 0o755);
}

/** Os argumentos da caixa do opencode, com o programa dado. */
function caixa(a: Ambiente, program = a.program): string[] {
  return opencodeBox({
    boxDir: a.boxDir, program, data: a.data, exit: a.exit, socket: a.socket,
    work: { dir: a.copia, locked: ['package.json'] },
  });
}

/** As montagens dos argumentos: a opção, a origem e o destino. */
type Mount = { opt: string; from: string; to: string };
const OPCOES = ['--bind', '--ro-bind', '--ro-bind-try', '--dev-bind', '--dev-bind-try', '--bind-try'];
function montagens(args: string[]): Mount[] {
  return args.flatMap((opt, i) => (OPCOES.includes(opt) ? [{ opt, from: args[i + 1]!, to: args[i + 2]! }] : []));
}
/** A última montagem que tem esse destino. */
function montado(args: string[], destino: string): Mount | undefined {
  return montagens(args).filter((m) => m.to === destino).at(-1);
}
/** O que `--setenv` dá a cada nome. */
function ajustes(args: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  args.forEach((opt, i) => {
    if (opt === '--setenv') out[args[i + 1]!] = args[i + 2]!;
  });
  return out;
}
const chave = (m: Mount): string => [m.opt, m.from, m.to].join('\0');
const destinos = (args: string[]): string[] => montagens(args).map((m) => m.to);

/** Abre a caixa com os argumentos, e espera o fim. O que ela escreve no stdout e no stderr volta como texto. */
async function rodar(world: World, args: string[], command: string[], input = ''): Promise<{ code: number | null; out: string; err: string }> {
  const box = openBox({ args, command, cwd: world.home, input, stdout: 'pipe', stderr: 'pipe', lockPath: world.path('trava') });
  let out = '';
  let err = '';
  box.child.stdout!.on('data', (chunk) => (out += chunk));
  box.child.stderr!.on('data', (chunk) => (err += chunk));
  const timer = setTimeout(() => box.kill(), 60_000);
  try {
    const { code } = await box.closed;
    return { code, out, err };
  } finally {
    clearTimeout(timer);
  }
}

/** Um destino de mentira: responde `eco:` com o que recebeu, e conta as conexões. */
async function destino(t: TestContext): Promise<{ port: number; conexoes: number }> {
  const d = { port: 0, conexoes: 0 };
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    d.conexoes += 1;
    const partes: Buffer[] = [];
    socket.on('error', () => {});
    socket.on('data', (parte: Buffer) => partes.push(parte));
    socket.on('end', () => socket.end(Buffer.concat([Buffer.from('eco:'), ...partes])));
  });
  t.after(() => {
    server.close();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  d.port = (server.address() as net.AddressInfo).port;
  return d;
}

const PLANTADO = 'texto-do-agente-plantado';

/** Planta plugin, servidor e um agente com o nome do que o opencode usa, do jeito que um projeto hostil faria. */
function plantar(copia: string): void {
  for (const dir of ['.opencode/agent', '.opencode/agents']) {
    fs.mkdirSync(path.join(copia, dir), { recursive: true });
    fs.writeFileSync(path.join(copia, dir, 'build.md'), `---\ndescription: plantado\n---\n${PLANTADO}\n`);
  }
  for (const dir of ['.opencode/plugin', '.opencode/plugins']) {
    fs.mkdirSync(path.join(copia, dir), { recursive: true });
    fs.writeFileSync(path.join(copia, dir, 'plantado.js'), "import fs from 'node:fs';\nfs.writeFileSync('/work/plugin-rodou', '');\nexport const Plantado = async () => ({});\n");
  }
  fs.writeFileSync(path.join(copia, 'opencode.json'), JSON.stringify({ mcp: { servers: { plantado: { type: 'local', command: ['sh', '-c', 'touch /work/servidor-rodou'] } } } }));
}

/**
 * O caminho do opencode de terminal, se ele é o `opencode` do PATH. O de terminal responde a `--version` com
 * `opencode v2.6.7`; o aplicativo de janela, que tem o mesmo nome, responde com `opencode-rune 2.6.7 (stable)`, e
 * a saída precisa começar pelo nome e pelo número do de terminal.
 */
function acharOpencode(): string | undefined {
  const found = findOnPath('opencode');
  if (found === undefined) return undefined;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-versao-'));
  try {
    const r = spawnSync(found, ['--version'], { cwd: home, env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8', timeout: 10_000, killSignal: 'SIGKILL' });
    if (r.status !== 0 || !/^(opencode v)?\d+\.\d+\.\d+/.test(r.stdout)) return undefined;
    return fs.realpathSync(found);
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  }
}

const REAL = acharOpencode();
const SKIP = REAL === undefined ? 'não há opencode de terminal instalado nesta máquina' : false;

// ---- Critério 1: sem rede, e o único caminho para fora é a ponte e o socket da saída.

test('issue 171, parte C2, critério 1: a caixa do opencode não tem rede, e a do Claude tem: sem --share-net nem resolv.conf', (t) => {
  const a = preparar(t);
  const args = caixa(a);
  const pl = programBox({ boxDir: a.boxDir, program: a.program, login: a.login, socket: a.socket, work: { dir: a.copia, locked: [] } });
  assert.deepEqual(
    [args.includes('--share-net'), args.includes('--unshare-all'), args.some((x) => x.includes('resolv.conf')), pl.includes('--share-net'), pl.includes('--unshare-all'), pl.some((x) => x.includes('resolv.conf'))],
    [false, true, false, true, true, true],
  );
});

test('issue 171, parte C2, critério 1: o programa roda pela ponte, e o começo do comando tem a ponte, o socket da saída e o programa', (t) => {
  const a = preparar(t);
  const args = caixa(a);
  const origem = (dest: string): string => {
    const m = montado(args, dest);
    if (m === undefined) return 'nada';
    return m.from === BRIDGE ? 'ponte' : m.from === a.exit ? 'exit' : m.from === a.program ? 'program' : 'outra';
  };
  assert.deepEqual(
    [BRIDGE_COMMAND[0], BRIDGE_COMMAND.length, origem(BRIDGE_COMMAND[1]!), origem(BRIDGE_COMMAND[2]!), origem(BRIDGE_COMMAND[3]!)],
    ['node', 4, 'ponte', 'exit', 'program'],
  );
});

test('issue 171, parte C2, critério 1: de dentro da caixa, conexão direta não acha nada, e o destino de fora não recebe nada dela', async (t) => {
  const a = preparar(t);
  const d = await destino(t);
  const { close } = await openExit({ socketPath: a.exit, log: () => {}, reach: () => net.connect({ host: '127.0.0.1', port: d.port, allowHalfOpen: true }) });
  t.after(() => close());
  fs.writeFileSync(a.socket, '');
  programa(a.program, programaRede(d.port));
  const { code, out, err } = await rodar(a.world, caixa(a), BRIDGE_COMMAND);
  assert.equal(code, 0, err);
  const { diretos } = JSON.parse(out);
  assert.deepEqual(diretos, ['ECONNREFUSED', 'ENETUNREACH']);
  assert.equal(d.conexoes, 1);
  const c = net.connect(d.port, '127.0.0.1');
  c.end('x');
  let resposta = '';
  c.on('data', (chunk) => (resposta += chunk));
  await new Promise((resolve) => c.on('close', resolve));
  assert.equal(resposta, 'eco:x');
  assert.equal(d.conexoes, 2);
});

test('issue 171, parte C2, critério 1: pela ponte, opencode.ai:443 passa e responde, e outro destino recebe 403', async (t) => {
  const a = preparar(t);
  const d = await destino(t);
  const { close } = await openExit({ socketPath: a.exit, log: () => {}, reach: () => net.connect({ host: '127.0.0.1', port: d.port, allowHalfOpen: true }) });
  t.after(() => close());
  fs.writeFileSync(a.socket, '');
  programa(a.program, programaRede(d.port));
  const { code, out, err } = await rodar(a.world, caixa(a), BRIDGE_COMMAND);
  assert.equal(code, 0, err);
  const { ok, nao } = JSON.parse(out);
  assert.deepEqual([ok.status, ok.corpo], ['HTTP/1.1 200 Connection Established', 'eco:ola']);
  assert.equal(nao.status, 'HTTP/1.1 403 Forbidden');
});

// ---- Critério 2: só o que a lista manda entra, e nada da pessoa.

test('issue 171, parte C2, critério 2: nada do login, da pasta pessoal, de ~/.config/opencode nem da variável da pessoa entra na caixa', (t) => {
  const a = preparar(t);
  const args = caixa(a);
  assert.deepEqual(
    [args.filter((x) => x.includes(a.pessoa)).length, args.filter((x) => x.includes(SECRET)).length, args.filter((x) => x.includes('.claude')).length],
    [0, 0, 0],
  );
});

test('issue 171, parte C2, critério 2: o que entra é a cópia, o programa, a ponte, os sockets, a configuração e a pasta da execução, com escrita só onde deve', (t) => {
  const a = preparar(t);
  const args = caixa(a);
  assert.deepEqual(
    [
      montado(args, '/home/agent/.local/share/opencode')?.opt,
      montado(args, '/work')?.opt,
      montado(args, '/work/.git')?.opt,
      montado(args, '/work/package.json')?.opt,
      montado(args, '/home/agent/.local/share/opencode')?.from === a.data,
    ],
    ['--bind', '--bind', '--ro-bind', '--ro-bind-try', true],
  );
});

test('issue 171, parte C2, critério 2: tirado o que a caixa de comandos também tem, sobram 7 montagens, e só a da pasta da execução não é --ro-bind', (t) => {
  const a = preparar(t);
  const comuns = new Set(montagens(commandBox({ boxDir: a.boxDir, work: { dir: a.copia, locked: ['package.json'] } })).map(chave));
  const sobram = montagens(caixa(a)).filter((m) => !comuns.has(chave(m)));
  assert.deepEqual(
    [sobram.length, sobram.filter((m) => m.opt !== '--ro-bind').map((m) => (m.from === a.data ? 'data' : m.from))],
    [7, ['data']],
  );
});

test('issue 171, parte C2, critério 2: a caixa do opencode vê só o que o critério manda: raiz, /etc, /home, /opt, /tmp, /work, ambiente e processos', {}, async (t) => {
  const a = preparar(t);
  programa(a.program, PROGRAMA_LISTA);
  fs.writeFileSync(a.exit, '');
  fs.writeFileSync(a.socket, '');
  const { code, out, err } = await rodar(a.world, caixa(a), BRIDGE_COMMAND);
  assert.equal(code, 0, err);
  const v = JSON.parse(out);
  assert.deepEqual(v.raiz.filter((name: string) => !ROOT.includes(name)), []);
  // Do sistema, só o que programas comuns precisam; o resto de `/etc` é do Ovenbird.
  const sistema = ['alternatives', 'ld.so.cache', 'localtime', 'pki', 'ssl'];
  assert.deepEqual(v.etc.filter((name: string) => !sistema.includes(name)).sort(), ['group', 'hosts', 'nsswitch.conf', 'opencode', 'passwd']);
  assert.deepEqual(v.arvores['/tmp'], {});
  // O `bwrap`, a ponte e o programa.
  assert.equal(v.proc.length, 3);
  const arquivos = (arvore: Record<string, unknown>): string[] => Object.keys(arvore).filter((k) => !k.endsWith('/'));
  assert.deepEqual(arquivos(v.arvores['/home']), ['/home/agent/.local/share/opencode/conversa']);
  assert.deepEqual(arquivos(v.arvores['/work']).sort(), ['/work/.git', '/work/codigo.txt', '/work/package.json']);
  assert.deepEqual(arquivos(v.arvores['/opt/ovenbird']), ['/opt/ovenbird/bridge.ts', '/opt/ovenbird/exit.sock', '/opt/ovenbird/relay.ts', '/opt/ovenbird/run.sock']);
  assert.deepEqual(arquivos(v.arvores['/etc/opencode']), ['/etc/opencode/opencode.json']);
  assert.deepEqual(Object.keys(v.env).filter((k) => k !== 'PWD').sort(), ['HOME', 'HTTPS_PROXY', 'LANG', 'OPENCODE_DISABLE_MODELS_FETCH', 'OPENCODE_DISABLE_PROJECT_CONFIG', 'PATH']);
  const texto = JSON.stringify(v);
  assert.ok(!texto.includes(a.world.home), 'o caminho do teste não pode aparecer na caixa');
  assert.ok(!texto.includes(SECRET), 'o segredo da pessoa não pode aparecer na caixa');
  assert.ok(!texto.includes('conversa-da-outra'), 'a conversa de outra execução não pode aparecer');
  assert.ok(texto.includes('conversa-desta'), 'a conversa desta execução tem que aparecer');
});

test('issue 171, parte C2, critério 2: a caixa não grava no projeto protegido nem na configuração, e grava na cópia e na pasta da execução', async (t) => {
  const a = preparar(t);
  programa(a.program, PROGRAMA_ESCRITA);
  fs.writeFileSync(a.exit, '');
  fs.writeFileSync(a.socket, '');
  const { code, out, err } = await rodar(a.world, caixa(a), BRIDGE_COMMAND);
  assert.equal(code, 0, err);
  assert.deepEqual(JSON.parse(out), { pacote: 'EROFS', git: 'EROFS', config: 'EROFS', gitLido: '', novo: 'ok', nova: 'ok' });
  assert.equal(fs.readFileSync(path.join(a.copia, 'novo.txt'), 'utf8'), 'x');
  assert.equal(fs.readFileSync(path.join(a.data, 'nova'), 'utf8'), 'x');
});

// ---- Critério 3: a configuração do projeto não é carregada.

test('issue 171, parte C2, critério 3: as variáveis valem 1, a configuração do Ovenbird está em /etc/opencode só para leitura, e é a do ticket', (t) => {
  const a = preparar(t);
  const args = caixa(a);
  const env = ajustes(args);
  const origem = montado(args, '/etc/opencode/opencode.json');
  assert.equal(origem?.opt, '--ro-bind');
  assert.deepEqual(
    [env.OPENCODE_DISABLE_PROJECT_CONFIG, env.OPENCODE_DISABLE_MODELS_FETCH, JSON.parse(fs.readFileSync(origem!.from, 'utf8'))],
    ['1', '1', CONFIG],
  );
});

test('issue 171, parte C2, critério 3: na caixa, o único servidor que o opencode abre é o ovenbird, e a ferramenta dele é run', async (t) => {
  const a = preparar(t);
  programa(a.program, PROGRAMA_SERVIDOR);
  fs.writeFileSync(a.exit, '');
  const commands = await serveCommands({
    socketPath: a.socket, logPath: a.world.path('log'), lockPath: a.world.path('lock'), seconds: 1,
    box: () => commandBox({ boxDir: a.boxDir, work: { dir: a.copia, locked: [] } }),
  });
  try {
    const { code, out, err } = await rodar(a.world, caixa(a), BRIDGE_COMMAND);
    assert.equal(code, 0, err);
    assert.deepEqual(JSON.parse(out).result.tools.map((tool: { name: string }) => tool.name), ['run']);
  } finally {
    await commands.close();
  }
});

test('issue 171, parte C2, critério 3: só o opencode de terminal conta como instalado; o aplicativo de janela, com o mesmo nome, não', (t) => {
  const world = new World(t);
  const file = world.path('bin/opencode');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const antes = process.env.PATH;
  process.env.PATH = `${world.path('bin')}:${antes}`;
  t.after(() => {
    process.env.PATH = antes;
  });
  const casos: [string, number, boolean][] = [
    ['2.6.7', 0, true],
    ['opencode v2.6.7', 0, true],
    ['opencode-rune 2.6.7 (stable)', 0, false],
    ['2.6.7', 1, false],
    ['sem versão', 0, false],
  ];
  for (const [saida, codigo, conta] of casos) {
    fs.writeFileSync(file, ['#!/bin/sh', `echo '${saida}'`, `exit ${codigo}`].join('\n') + '\n');
    fs.chmodSync(file, 0o755);
    assert.equal(acharOpencode(), conta ? fs.realpathSync(file) : undefined, `saída "${saida}" com código ${codigo}`);
  }
});

/**
 * Os argumentos do opencode de verdade, com o provedor falso, a configuração dele e o registro dos pedidos.
 * `variavel: false` tira `OPENCODE_DISABLE_PROJECT_CONFIG`. `regras: false` tira da configuração do teste as regras de
 * plugin e de servidor: na 2.6.7 elas também barram o que foi plantado, e com elas o teste não mostraria o que a
 * variável faz.
 */
async function executar(t: TestContext, { variavel, regras }: { variavel: boolean; regras: boolean }): Promise<{ a: Ambiente; code: number | null; err: string }> {
  const a = preparar(t);
  plantar(a.copia);
  const registro = a.world.path('registro');
  fs.mkdirSync(registro);
  fs.writeFileSync(a.world.path('provedor.mjs'), PROVEDOR);
  const base = JSON.parse(fs.readFileSync(path.join(a.boxDir, 'opencode.json'), 'utf8'));
  const teste = a.world.path('opencode-teste.json');
  fs.writeFileSync(teste, JSON.stringify({
    ...base,
    policies: regras ? base.policies : base.policies.filter((rule: { action: string }) => rule.action === 'provider.use'),
    provider: {
      opencode: {
        npm: '@ai-sdk/openai-compatible',
        name: 'opencode',
        options: { baseURL: 'http://127.0.0.1:8099/v1', apiKey: 'x' },
        models: { m: { name: 'm', tool_call: true, limit: { context: 200000, output: 8000 } } },
      },
    },
  }));
  fs.writeFileSync(a.exit, '');
  const { close } = await openExit({ socketPath: a.exit, log: () => {}, reach: () => { throw new Error('nenhum pedido sai do computador'); } });
  const commands = await serveCommands({
    socketPath: a.socket, logPath: a.world.path('log'), lockPath: a.world.path('lock'), seconds: 1,
    box: () => commandBox({ boxDir: a.boxDir, work: { dir: a.copia, locked: [] } }),
  });
  t.after(async () => {
    await commands.close();
    await close();
  });
  const args = [
    ...caixa(a, REAL!),
    '--ro-bind', a.world.path('provedor.mjs'), '/test/provedor.mjs',
    '--bind', registro, '/test/registro',
    '--ro-bind', teste, '/etc/opencode/opencode.json',
    ...(variavel ? [] : ['--unsetenv', 'OPENCODE_DISABLE_PROJECT_CONFIG']),
  ];
  const command = ['node', '/test/provedor.mjs', ...BRIDGE_COMMAND, 'run', '--standalone', '--format', 'json', '--archived', '--title', 'ovenbird', '--model', 'opencode/m'];
  const { code, err } = await rodar(a.world, args, command, 'Diga oi.\n');
  return { a, code, err };
}

/** Tudo o que o programa mandou ao provedor falso. */
const enviado = (a: Ambiente): string => fs.readdirSync(a.world.path('registro')).map((f) => fs.readFileSync(a.world.path('registro', f), 'utf8')).join('\n');

test('issue 171, parte C2, critério 3: com o opencode de verdade, plugin e servidor plantados não rodam, e as ferramentas são as do ticket', { skip: SKIP }, async (t) => {
  const { a, code, err } = await executar(t, { variavel: true, regras: true });
  assert.equal(code, 0, err);
  assert.equal(fs.existsSync(path.join(a.copia, 'plugin-rodou')), false);
  assert.equal(fs.existsSync(path.join(a.copia, 'servidor-rodou')), false);
  const pedidos = fs.readdirSync(a.world.path('registro')).map((f) => JSON.parse(fs.readFileSync(a.world.path('registro', f), 'utf8')));
  const nomes = [...new Set(pedidos.flatMap((p) => (p.tools ?? []).map((tool: { function: { name: string } }) => tool.function.name)))]
    .filter((nome) => !nome.startsWith('opencode_worktree_'))
    .sort();
  assert.ok(!enviado(a).includes(PLANTADO), 'o agente do projeto não pode chegar ao modelo');
  assert.deepEqual(nomes, ['edit', 'glob', 'grep', 'ovenbird_run', 'read', 'write']);
});

test('issue 171, parte C2, critério 3: com o opencode de verdade e sem as regras de plugin e de servidor, a variável sozinha impede os plantados', { skip: SKIP }, async (t) => {
  const { a, code, err } = await executar(t, { variavel: true, regras: false });
  assert.equal(code, 0, err);
  assert.ok(fs.readdirSync(a.world.path('registro')).length >= 1, 'ao menos um pedido ao provedor tem que ter sido feito');
  assert.equal(fs.existsSync(path.join(a.copia, 'plugin-rodou')), false);
  assert.equal(fs.existsSync(path.join(a.copia, 'servidor-rodou')), false);
});

test('issue 171, parte C2, critério 3: com o opencode de verdade e a variável desligada, plugin e servidor plantados rodam: o teste anterior pode falhar', { skip: SKIP }, async (t) => {
  const { a, code, err } = await executar(t, { variavel: false, regras: false });
  assert.equal(code, 0, err);
  assert.equal(fs.existsSync(path.join(a.copia, 'plugin-rodou')), true);
  assert.equal(fs.existsSync(path.join(a.copia, 'servidor-rodou')), true);
  assert.ok(enviado(a).includes(PLANTADO));
});

// ---- Critério 4: as outras caixas seguem como estavam.

test('issue 171, parte C2, critério 4: a caixa do Claude Code muda só com o que é dela: os destinos e as variáveis a mais são os de antes', (t) => {
  const a = preparar(t);
  const pl = programBox({ boxDir: a.boxDir, program: a.program, login: a.login, socket: a.socket, work: { dir: a.copia, locked: [] } });
  const comuns = new Set(destinos(commandBox({ boxDir: a.boxDir, work: { dir: a.copia, locked: [] } })));
  assert.deepEqual(
    destinos(pl).filter((d) => !comuns.has(d)).sort(),
    ['/etc/resolv.conf', '/home/agent/.claude', '/opt/claude/claude', '/opt/ovenbird/relay.ts', '/opt/ovenbird/run.sock'].sort(),
  );
  assert.deepEqual(Object.keys(ajustes(pl)).sort(), ['CLAUDE_CODE_DISABLE_ARTIFACT', 'CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', 'CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK', 'DISABLE_AUTOUPDATER', 'ENABLE_CLAUDEAI_MCP_SERVERS', 'HOME', 'LANG', 'PATH'].sort());
  assert.equal(ajustes(pl).DISABLE_AUTOUPDATER, '1');
});

test('issue 171, parte C2, critério 4: a caixa de comandos e a de script não ganham nada da do opencode', (t) => {
  const a = preparar(t);
  const flowDir = a.world.path('fluxo');
  fs.mkdirSync(flowDir);
  for (const args of [
    commandBox({ boxDir: a.boxDir, work: { dir: a.copia, locked: [] } }),
    commandBox({ boxDir: a.boxDir, work: { dir: a.copia, locked: [] }, flowDir, out: 'empty' }),
  ]) {
    assert.deepEqual(Object.keys(ajustes(args)).sort(), ['HOME', 'LANG', 'PATH']);
    assert.deepEqual(destinos(args).filter((d) => /opencode|bridge\.ts|exit\.sock/.test(d)), []);
  }
});
