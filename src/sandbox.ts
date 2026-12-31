import { type ChildProcess, spawn, type StdioOptions } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { boxFile, killOrphans, LOCK_FD, recordStep } from './lock.ts';
import { isOver, memoryLimit, overText } from './memory.ts';
import { PROOF_DIR } from './proof.ts';
import { identify, interruptChildren, isAlive, killProcess, type ProcessId } from './process.ts';

/** Onde a cópia de trabalho aparece dentro das caixas. */
export const WORK = '/work';
/** Onde um programa da prova grava o que viu. */
export const OUT = '/out';
/** A pasta do fluxo, na caixa de um script isolado. */
export const FLOW = '/flow';
const HOME = '/home/agent';
const NODE = '/opt/node';
/** O que o Ovenbird põe na caixa do agente: o repasse da ferramenta de comando e o socket dela. Na do opencode, também a ponte e o socket da saída. */
const OVENBIRD = '/opt/ovenbird';
export const PROGRAM = '/opt/claude/claude';
/** Onde o opencode aparece na caixa dele. */
const OPENCODE = '/opt/opencode/opencode';

/** Uma caixa do `bwrap` com o programa dentro. Não termina enquanto houver nela um processo vivo. */
export type Box = {
  child: ChildProcess;
  /** Pede ao programa que encerre por conta própria. */
  interrupt(): void;
  kill(): void;
  /** `started` só é falso quando o `bwrap` não chegou a começar o programa: a saída dele e o código não dizem isso. */
  closed: Promise<{ code: number | null; signal: string | null; started: boolean; /** Só vem se a caixa foi encerrada por passar do limite de memória: o motivo. */ over?: string }>;
};

type BoxOptions = {
  /**
   * Opções de uma caixa fechada. Sem elas, é o isolamento de um script comum: a máquina inteira,
   * e só os processos separados.
   */
  args?: string[];
  command: string[];
  cwd: string;
  input: string;
  stdout: 'pipe' | number;
  stderr: 'pipe' | number;
  /** Arquivo da trava, que já está presa em `LOCK_FD`. Uma caixa fechada não a recebe. */
  lockPath: string;
  /** Encerra a caixa se ela passar do limite de memória. Vale para comandos e testes, e não para o programa do agente. */
  limited?: boolean;
};

/** De quanto em quanto tempo a memória de uma caixa é conferida. */
const MEMORY_EVERY_MS = 200;

/**
 * Um programa do PATH da pessoa. Uma pasta relativa, como `./node_modules/.bin`, não conta: ela valeria dentro
 * da cópia, onde quem escolhe os programas é o agente.
 */
export function findOnPath(name: string): string | undefined {
  return (process.env.PATH ?? '').split(':').filter((dir) => path.isAbsolute(dir)).map((dir) => path.join(dir, name)).find((file) => {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  });
}

/** As caixas abertas por este condutor. */
const open = new Set<{ child: ChildProcess; init?: ProcessId }>();

export function openBox({ args, command, cwd, input, stdout, stderr, lockPath, limited = false }: BoxOptions): Box {
  const held = args === undefined ? LOCK_FD : fs.openSync(boxFile(lockPath), 'w');
  const stdio: StdioOptions = ['pipe', stdout, stderr, held, 'pipe', 'pipe', 'pipe', 'pipe'];
  const child = spawn(
    findOnPath('bwrap') ?? 'bwrap',
    [
      // De dentro da caixa dá para ler o ambiente e os argumentos do próprio bwrap, em `/proc/1`. Numa caixa
      // fechada, o ambiente vai vazio e os argumentos, que têm caminhos da pessoa, vão por um descritor.
      ...(args === undefined ? OPEN_BOX : ['--die-with-parent', '--args', '6']),
      // O processo 1 do isolamento segura a trava, então o programa não consegue soltá-la.
      '--sync-fd', String(LOCK_FD),
      // O programa só começa quando o condutor já sabe, e já anotou, qual é o processo 1.
      '--info-fd', '4', '--block-fd', '5',
      // Só traz o código de saída se o programa começou.
      '--json-status-fd', '7',
      '--', ...command,
    ],
    { cwd, stdio, env: args === undefined ? process.env : {} },
  );
  if (held !== LOCK_FD) fs.closeSync(held);
  const box: { child: ChildProcess; init?: ProcessId } = { child };
  open.add(box);
  const [stdin, info, block, given, status] = [child.stdin!, child.stdio[4] as Readable, ...(child.stdio as unknown[]).slice(5)] as [Writable, Readable, Writable, Writable, Readable];

  let killed = false;
  const kill = (): void => {
    killed = true;
    // Antes de informar o processo 1, o bwrap ainda não ligou a morte dele à sua; espera-se o aviso.
    if (box.init === undefined) return;
    killProcess(box.init);
    child.kill('SIGKILL');
  };

  let over: string | undefined;
  const limit = memoryLimit();
  const watch = !limited ? undefined : setInterval(() => {
    if (killed || box.init === undefined || !isOver(box.init, limit)) return;
    over = overText(limit);
    kill();
  }, MEMORY_EVERY_MS);

  let infoText = '';
  info.on('data', (chunk) => {
    infoText += chunk;
    const pid = /"child-pid": (\d+)/.exec(infoText)?.[1];
    if (pid === undefined || box.init !== undefined) return;
    box.init = identify(Number(pid));
    if (box.init === undefined) return;
    recordStep(lockPath, ...[...open].flatMap(({ init }) => init ?? []));
    block.end('x');
    if (killed) kill();
  });
  let statusText = '';
  status.on('data', (chunk) => (statusText += chunk));
  // O programa pode terminar sem ler a entrada, e o bwrap pode morrer antes de liberar o início.
  stdin.on('error', () => {});
  block.on('error', () => {});
  given.on('error', () => {});
  given.end((args ?? []).map((arg) => `${arg}\0`).join(''));
  stdin.end(input);

  const finished = new Promise<{ code: number | null; signal: string | null }>((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', () => {
      // Sem o bwrap de fora, ninguém mais encerra o de dentro: ele seguraria a saída e o passo não acabaria nunca.
      if (box.init !== undefined) killProcess(box.init);
      else killOrphans(lockPath, [...open].filter((other) => other !== box).flatMap(({ child, init }) => [child.pid ?? 0, init?.pid ?? 0]));
      block.destroy();
    });
    child.on('close', (code, signal) => resolve({ code, signal }));
  });
  const closed = finished
    .then(async (result) => {
      if (box.init !== undefined) await waitUntilDead(box.init);
      return { ...result, started: killed || /"exit-code": \d+/.test(statusText), ...(over === undefined ? {} : { over }) };
    })
    .finally(() => {
      clearInterval(watch);
      open.delete(box);
    });
  return { child, kill, interrupt: () => box.init !== undefined && interruptChildren(box.init), closed };
}

/**
 * O kernel só dá o processo 1 por encerrado depois de encerrar todos os do mesmo isolamento.
 * Seguir antes disso deixaria processos do passo vivos, então aqui não há prazo.
 */
async function waitUntilDead(init: ProcessId): Promise<void> {
  while (isAlive(init)) await sleep(2);
}

const OPEN_BOX = ['--dev-bind', '/', '/', '--proc', '/proc', '--unshare-pid', '--die-with-parent'];

const FILES = {
  passwd: () => `agent:x:${process.getuid!()}:${process.getgid!()}::${HOME}:/bin/sh\n`,
  group: () => `agent:x:${process.getgid!()}:\n`,
  hosts: () => '127.0.0.1 localhost\n::1 localhost\n',
  'nsswitch.conf': () => 'passwd: files\ngroup: files\nhosts: files dns\n',
};

/**
 * Grava os arquivos pequenos que as caixas montam: um `/etc` que não fala da máquina, o vazio que cobre o resto,
 * e a configuração do opencode, que só a caixa dele monta.
 */
export function writeBoxFiles(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(FILES)) fs.writeFileSync(path.join(dir, name), content());
  fs.writeFileSync(path.join(dir, 'empty'), '');
  fs.writeFileSync(path.join(dir, 'opencode.json'), JSON.stringify(OPENCODE_CONFIG));
  fs.mkdirSync(path.join(dir, 'nothing'), { recursive: true });
}

/** De `/etc`, só o que programas comuns precisam para abrir. */
const ETC = ['alternatives', 'ld.so.cache', 'localtime', 'ssl/certs', 'ssl/openssl.cnf', 'pki/tls/certs', 'pki/ca-trust'];

/**
 * Começa do zero: nada da máquina aparece se não estiver nesta lista. Vale para as duas caixas, e as duas
 * são abertas pelo condutor, porque um `bwrap` dentro de outro falha no perfil do AppArmor feito para ele.
 */
function closedBox(boxDir: string, env: Record<string, string>, bin: string[]): string[] {
  const args = ['--unshare-user', '--unshare-all', '--die-with-parent', '--cap-drop', 'ALL', '--clearenv', '--ro-bind', '/usr', '/usr'];
  for (const dir of ['bin', 'sbin', 'lib', 'lib32', 'lib64', 'libx32']) {
    const stat = fs.lstatSync(`/${dir}`, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) args.push('--symlink', fs.readlinkSync(`/${dir}`), `/${dir}`);
    else if (stat) args.push('--ro-bind', `/${dir}`, `/${dir}`);
  }
  for (const name of ETC) args.push('--ro-bind-try', `/etc/${name}`, `/etc/${name}`);
  for (const name of Object.keys(FILES)) args.push('--ro-bind', path.join(boxDir, name), `/etc/${name}`);
  const node = nodeArgs();
  args.push(...node.args);
  args.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--tmpfs', HOME);
  const PATH = [node.bin, ...bin, '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin'].join(':');
  for (const [name, value] of Object.entries({ PATH, HOME, LANG: 'C.UTF-8', ...env })) args.push('--setenv', name, value);
  return args;
}

/** Entram só o programa e o npm: a pasta em que o Node foi instalado pode ser `~/.local`, com coisas da pessoa. */
function nodeArgs(): { args: string[]; bin: string } {
  const program = fs.realpathSync(process.execPath);
  const bin = path.dirname(program);
  if (program.startsWith('/usr/')) return { args: [], bin };
  const args = ['--ro-bind', program, `${NODE}/bin/node`];
  const npm = path.join(path.dirname(bin), 'lib/node_modules/npm');
  if (fs.existsSync(path.join(npm, 'bin/npm-cli.js'))) {
    args.push('--ro-bind', npm, `${NODE}/lib/node_modules/npm`);
    for (const name of ['npm', 'npx']) args.push('--symlink', `../lib/node_modules/npm/bin/${name}-cli.js`, `${NODE}/bin/${name}`);
  }
  return { args, bin: `${NODE}/bin` };
}

/** A cópia de trabalho, com o `.git` coberto e os arquivos protegidos presos. */
export type Mounted = {
  dir: string;
  locked: string[];
  /** Pasta que aparece em `.ovenbird`, só para leitura: quem implementa pode rodar a prova, e não mudá-la. */
  proof?: string;
};

/**
 * Nenhuma parte do caminho é um link. Entre um comando e outro o agente pode trocar uma pasta por um link
 * para fora, e o `bwrap`, que monta do lado de fora, o seguiria.
 */
function isPlain(dir: string, file: string): boolean {
  const parts = file.split('/').filter((part) => part !== '');
  for (const i of parts.keys()) {
    const stat = fs.lstatSync(path.join(dir, ...parts.slice(0, i + 1)), { throwIfNoEntry: false });
    if (stat === undefined) return true;
    if (stat.isSymbolicLink()) return false;
    // Um arquivo no lugar de uma pasta: não há onde montar, e quem o pôs ali fica sem o que ia aparecer dentro dela.
    if (i < parts.length - 1 && !stat.isDirectory()) return false;
  }
  return true;
}

/** O que está no lugar de um `readonly` é do mesmo tipo dele: o `bwrap` não monta uma pasta sobre um arquivo, nem o contrário. */
function hasPlace(dir: string, inside: string, source: string): boolean {
  if (!isPlain(dir, inside)) return false;
  const [place, given] = [path.join(dir, inside), source].map((file) => fs.statSync(path.resolve(file), { throwIfNoEntry: false }));
  return place === undefined || given === undefined || place.isDirectory() === given.isDirectory();
}

function workArgs({ dir, locked, proof }: Mounted, boxDir: string, writable: boolean): string[] {
  return [
    writable ? '--bind' : '--ro-bind', dir, WORK,
    '--ro-bind', path.join(boxDir, 'empty'), `${WORK}/.git`,
    ...(writable ? locked.filter((file) => isPlain(dir, file)).flatMap((file) => ['--ro-bind-try', path.join(dir, file), `${WORK}/${file}`]) : []),
    ...(proof === undefined ? [] : ['--ro-bind', proof, `${WORK}/${PROOF_DIR}`]),
    '--chdir', WORK,
  ];
}

/** Desligam o que o Claude Code faria por conta própria: conectores, páginas, troca de modelo e atualização. */
const PROGRAM_ENV = {
  ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
  CLAUDE_CODE_DISABLE_ARTIFACT: '1',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK: '1',
  CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK: '1',
  DISABLE_AUTOUPDATER: '1',
};

/** A caixa do programa do agente: tem o login e a rede, e nenhuma ferramenta que rode comando nela. */
export function programBox(options: {
  boxDir: string;
  /** Programa já resolvido, sem links. */
  program: string;
  login: string;
  /** Para onde vão as conversas. Sem ela, somem com a caixa. */
  sessions?: string;
  work?: Mounted;
  writable?: boolean;
  /** Socket em que o condutor atende a ferramenta de comando. */
  socket?: string;
}): string[] {
  const { boxDir, program, login, sessions, work, writable = false, socket } = options;
  return [
    ...closedBox(boxDir, PROGRAM_ENV, []),
    '--share-net', '--ro-bind-try', '/etc/resolv.conf', '/etc/resolv.conf',
    '--ro-bind', program, PROGRAM,
    ...loginArgs(login, boxDir, sessions),
    ...(socket === undefined ? [] : relayArgs(socket)),
    ...(work === undefined ? ['--dir', WORK, '--chdir', WORK] : workArgs(work, boxDir, writable)),
  ];
}

/** O repasse da ferramenta de comando, e o socket dela, como o programa do agente os vê. */
function relayArgs(socket: string): string[] {
  return ['--ro-bind', path.join(import.meta.dirname, 'relay.ts'), `${OVENBIRD}/relay.ts`, '--ro-bind', socket, `${OVENBIRD}/run.sock`];
}

/** Como o programa do agente abre a ferramenta de comando. */
export const RELAY_COMMAND = ['node', `${OVENBIRD}/relay.ts`, `${OVENBIRD}/run.sock`];

/** O começo do comando que roda o opencode pela ponte, nos caminhos de dentro da caixa dele; os argumentos vêm depois. */
export const BRIDGE_COMMAND = ['node', `${OVENBIRD}/bridge.ts`, `${OVENBIRD}/exit.sock`, OPENCODE];

/**
 * A primeira impede que configuração, plugin, agente, comando e servidor do projeto sejam carregados. A segunda
 * evita a busca da lista de modelos, que a saída recusaria.
 */
const OPENCODE_ENV = { OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_MODELS_FETCH: '1' };

/**
 * A configuração do opencode na caixa. A última regra que casa vence, por isso a negação geral vem primeiro.
 * `edit` vale também para `write`. Os 700 s passam dos 600 s de um comando, para quem encerra o comando ser o condutor.
 */
const OPENCODE_CONFIG = {
  update: 'disable',
  snapshots: false,
  websearch: false,
  mcp: { servers: { ovenbird: { type: 'local', command: RELAY_COMMAND, timeout: 700_000 } } },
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

/**
 * A pasta do login entra inteira, porque a trava que protege a renovação dele fica nela: com só o arquivo,
 * a caixa e a sessão do dia a dia se atropelariam. O resto do que há nela é coberto por algo vazio. A cobertura
 * é a do começo do passo: um arquivo que outra sessão crie ou troque depois aparece para o programa. O agente
 * continua sem alcançá-lo, porque `--restricted` prende as ferramentas de arquivo dele à cópia.
 * Um link não precisa de cobertura: aponta para fora da caixa, ou para algo já coberto.
 */
function loginArgs(login: string, boxDir: string, sessions: string | undefined): string[] {
  const args = ['--bind', login, `${HOME}/.claude`];
  for (const entry of fs.readdirSync(login, { withFileTypes: true })) {
    if (entry.name === '.credentials.json' || entry.name.startsWith('.oauth_refresh.lock') || entry.isSymbolicLink()) continue;
    const target = `${HOME}/.claude/${entry.name}`;
    if (entry.isDirectory()) args.push('--tmpfs', target);
    else args.push('--ro-bind', path.join(boxDir, 'empty'), target);
  }
  // Se `projects` é um link, não dá para montar em cima dele: monta-se no lugar para onde ele aponta.
  const projects = path.join(login, 'projects');
  const link = fs.lstatSync(projects, { throwIfNoEntry: false })?.isSymbolicLink() === true ? fs.readlinkSync(projects) : 'projects';
  args.push(...(sessions === undefined ? ['--tmpfs'] : ['--bind', sessions]), path.resolve(HOME, '.claude', link));
  return args;
}

/**
 * A caixa do programa opencode: sem rede e sem login, e o único caminho para fora é a ponte e o socket da saída.
 * Não carrega configuração do projeto: a do Ovenbird fica em `/etc/opencode`, só para leitura.
 */
export function opencodeBox(options: {
  /** Pasta dos arquivos pequenos, de `writeBoxFiles`. */
  boxDir: string;
  /** Programa já resolvido, sem links. */
  program: string;
  /** Pasta `opencode/` da execução: é onde o programa guarda a conversa. */
  data: string;
  /** Socket da saída, do lado de fora. */
  exit: string;
  /** Socket em que o condutor atende a ferramenta de comando. */
  socket: string;
  work: Mounted;
}): string[] {
  const { boxDir, program, data, exit, socket, work } = options;
  return [
    ...closedBox(boxDir, OPENCODE_ENV, []),
    '--ro-bind', path.join(boxDir, 'opencode.json'), '/etc/opencode/opencode.json',
    '--ro-bind', program, OPENCODE,
    '--bind', data, `${HOME}/.local/share/opencode`,
    '--ro-bind', path.join(import.meta.dirname, 'bridge.ts'), `${OVENBIRD}/bridge.ts`,
    '--ro-bind', exit, `${OVENBIRD}/exit.sock`,
    ...relayArgs(socket),
    ...workArgs(work, boxDir, true),
  ];
}

/** A caixa dos comandos do agente e dos scripts isolados: sem rede e sem login. */
export function commandBox(options: {
  boxDir: string;
  work?: Mounted;
  /** Caminho dentro da cópia e o que aparece lá. */
  readonly?: Record<string, string>;
  tools?: string[];
  flowDir?: string;
  /** O que aparece em `/out`: uma pasta de fora, ou uma vazia que some com a caixa. */
  out?: string | 'empty';
}): string[] {
  const { boxDir, work, readonly = {}, tools = [], flowDir, out } = options;
  const bin = tools.map((tool) => path.join(tool, 'bin')).filter((dir) => fs.existsSync(dir));
  return [
    ...closedBox(boxDir, {}, bin),
    ...tools.flatMap((tool) => ['--ro-bind', tool, tool]),
    ...(work === undefined ? [] : workArgs(work, boxDir, true)),
    ...Object.entries(readonly).filter(([inside, source]) => work === undefined || hasPlace(work.dir, inside, source))
      .flatMap(([inside, source]) => ['--ro-bind', source, `${WORK}/${inside}`]),
    ...(out === undefined ? [] : out === 'empty' ? ['--tmpfs', OUT] : ['--bind', out, OUT]),
    ...(flowDir === undefined ? [] : ['--ro-bind', flowDir, FLOW, '--chdir', FLOW]),
  ];
}
