import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { oneLine } from './errors.ts';
import type { RuntimePlan } from './runtime.ts';
import { commandBox, findOnPath, PROGRAM, programBox, writeBoxFiles } from './sandbox.ts';
import { runsRoot } from './store.ts';

const MIN_VERSION = '2.1.354';
const MIN_FREE_BYTES = 2 * 1024 ** 3;

/** O programa `claude` do PATH da pessoa, sem links: é esse arquivo que entra na caixa. */
export function findProgram(): string | undefined {
  const file = findOnPath('claude');
  return file && fs.realpathSync(file);
}

/** Confere a máquina sem gastar nada, e devolve um erro por linha, com o comando que resolve. Sem `runtime`, só a caixa dos comandos. */
export async function checkMachine(runtime: RuntimePlan | undefined): Promise<string[]> {
  const errors: string[] = [];
  const space = freeSpaceProblem(freeBytes(runsRoot()), runsRoot());
  if (space !== undefined) errors.push(space);
  if (findOnPath('bwrap') === undefined) return [...errors, 'não achei o bwrap; instale com: sudo apt install bubblewrap'];

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-check-'));
  const server = net.createServer((socket) => socket.destroy()).listen(0, '127.0.0.1');
  try {
    writeBoxFiles(dir);
    await new Promise((resolve) => server.on('listening', resolve));
    const { port } = server.address() as net.AddressInfo;
    const checks = [checkIsolation('dos comandos', commandBox({ boxDir: dir }), dir, port)];
    if (runtime !== undefined) checks.push(checkProgram(runtime.login!, dir));
    errors.push(...(await Promise.all(checks)).flat());
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return errors;
}

function freeBytes(dir: string): number {
  let existing = dir;
  while (!fs.existsSync(existing)) existing = path.dirname(existing);
  const { bavail, bsize } = fs.statfsSync(existing);
  return bavail * bsize;
}

export function freeSpaceProblem(bytes: number, dir: string): string | undefined {
  if (bytes >= MIN_FREE_BYTES) return undefined;
  return `há ${(bytes / 1024 ** 3).toFixed(1)} GiB livres em ${dir}, e uma execução pede ao menos 2; libere espaço nesse disco`;
}

async function checkProgram(login: string, boxDir: string): Promise<string[]> {
  const program = findProgram();
  const isolated = checkIsolation('do agente', programBox({ boxDir, program: program ?? '/dev/null', login: boxDir }), boxDir);
  if (program === undefined) {
    return [...(await isolated), 'não achei o programa claude no PATH; instale com: curl -fsSL https://claude.ai/install.sh | bash'];
  }
  const enter = login === path.join(os.homedir(), '.claude') ? 'claude auth login' : `CLAUDE_CONFIG_DIR=${login} claude auth login`;
  const noLogin = `não há login do plano em ${login}; entre com: ${enter}`;
  const hasFolder = fs.statSync(login, { throwIfNoEntry: false })?.isDirectory() === true;
  const [box, version, auth] = await Promise.all([
    isolated,
    runInBox(programBox({ boxDir, program, login: boxDir }), [PROGRAM, '--version']),
    hasFolder ? runInBox(programBox({ boxDir, program, login: fs.realpathSync(login) }), [PROGRAM, 'auth', 'status']) : undefined,
  ]);
  // Sem a caixa, as outras duas respostas só repetiriam o mesmo problema.
  if (box.length > 0) return box;
  const errors: string[] = [];
  const found = /^(\d+\.\d+\.\d+)/.exec(version.out)?.[1];
  if (found === undefined) errors.push(`o programa claude não diz a versão dele: ${oneLine(version.err || version.out).slice(0, 300) || 'nenhuma resposta'}`);
  else if (isOlder(found, MIN_VERSION)) errors.push(`o claude é a versão ${found}, e a mínima é ${MIN_VERSION}; atualize com: claude update`);
  if (auth === undefined || !hasPlanLogin(auth.out)) errors.push(noLogin);
  return errors;
}

/** Quais destes programas a caixa dos comandos não acha. */
export async function findMissing(programs: string[], tools: string[]): Promise<Set<string>> {
  if (programs.length === 0) return new Set();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-check-'));
  try {
    writeBoxFiles(dir);
    const look = 'for program; do command -v -- "$program" > /dev/null && printf "%s\\0" "$program"; done';
    const { out } = await runInBox(commandBox({ boxDir: dir, tools }), ['sh', '-c', look, 'sh', ...programs]);
    const found = out.split('\0');
    return new Set(programs.filter((program) => !found.includes(program)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function isOlder(version: string, minimum: string): boolean {
  return version.localeCompare(minimum, 'en', { numeric: true }) < 0;
}

/** Só o login do plano serve: um login de API cobraria por fora. */
function hasPlanLogin(output: string): boolean {
  try {
    const status = JSON.parse(output) as { loggedIn?: boolean; authMethod?: string };
    return status.loggedIn === true && status.authMethod === 'claude.ai';
  } catch {
    return false;
  }
}

/** Roda dentro da caixa: tenta ler a pasta pessoal e um arquivo de fora, e, com uma porta, falar com a máquina. */
const ESCAPE = `
const [home, file, port] = process.argv.slice(1);
const fs = require('node:fs');
const found = [];
try { if (fs.readdirSync(home).some((name) => name !== '.claude')) found.push('a pasta pessoal'); } catch {}
if (fs.existsSync(file)) found.push('arquivos de fora');
const done = () => { console.log('conferido: ' + found.join(', ')); process.exit(); };
if (port === '') done();
const socket = require('node:net').connect(Number(port), '127.0.0.1');
socket.on('connect', () => { found.push('a rede'); done(); });
socket.on('error', done);
`;

async function checkIsolation(name: string, box: string[], outside: string, port?: number): Promise<string[]> {
  const { out, err } = await runInBox(box, ['node', '-e', ESCAPE, os.homedir(), path.join(outside, 'passwd'), String(port ?? '')]);
  const found = /^conferido: (.*)$/m.exec(out)?.[1];
  if (found === '') return [];
  const why = found === undefined ? oneLine(err).slice(0, 300) || 'ela não abriu' : `de dentro dá para alcançar ${found}`;
  return [`a caixa ${name} não isola: ${why}; confira o bwrap com: bwrap --unshare-all --ro-bind / / true`];
}

function runInBox(box: string[], command: string[]): Promise<{ out: string; err: string }> {
  const child = spawn(findOnPath('bwrap')!, [...box, '--', ...command], {
    env: {}, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, killSignal: 'SIGKILL',
  });
  const result = { out: '', err: '' };
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (result.out += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (result.err += chunk));
  return new Promise((resolve) => {
    child.on('error', (error) => resolve({ ...result, err: error.message }));
    child.on('close', () => resolve(result));
  });
}
