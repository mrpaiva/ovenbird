import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { oneLine } from './errors.ts';
import { homeDir } from './paths.ts';
import type { RuntimePlan } from './runtime.ts';
import { BRIDGE_COMMAND, commandBox, findOnPath, opencodeBox, PROGRAM, programBox, WORK, writeBoxFiles } from './sandbox.ts';
import { runsRoot } from './store.ts';

const MIN_VERSION = '2.1.354';
const MIN_OPENCODE = '2.6.7';
const MIN_FREE_BYTES = 2 * 1024 ** 3;
/** Os arquivos que o código plantado grava na cópia quando roda: se algum existe, ele rodou. */
const PLANTED_RAN = ['plugin-rodou', 'servidor-rodou'];

/** O programa do PATH da pessoa, sem links: é esse arquivo que entra na caixa. */
export function findProgram(name = 'claude'): string | undefined {
  const file = findOnPath(name);
  return file && fs.realpathSync(file);
}

/**
 * Confere a máquina sem gastar nada, e devolve um erro por linha, com o comando que resolve. Sem `runtime`, só a caixa dos
 * comandos. Com a lista `opencode` (os modelos do opencode que o fluxo usa), confere o opencode; sem ela, nem o procura.
 */
export async function checkMachine(runtime: RuntimePlan | undefined, opencode: readonly string[] = []): Promise<string[]> {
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
    if (opencode.length > 0) checks.push(checkOpencode(opencode, dir, port));
    errors.push(...(await Promise.all(checks)).flat());
  } finally {
    server.close();
    // Um processo do opencode ainda morrendo pode gravar na pasta depois da conferência.
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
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
  const enter = login === path.join(homeDir(), '.claude') ? 'claude auth login' : `CLAUDE_CONFIG_DIR=${login} claude auth login`;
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
  if (found === undefined) errors.push(`o programa claude não diz a versão dele: ${said(version.err || version.out)}`);
  else if (isOlder(found, MIN_VERSION)) errors.push(`o claude é a versão ${found}, e a mínima é ${MIN_VERSION}; atualize com: claude update`);
  if (auth === undefined || !hasPlanLogin(auth.out)) errors.push(noLogin);
  return errors;
}

/**
 * Confere o opencode de terminal: se o programa está no PATH, a versão, os modelos que o fluxo usa e se nada do projeto
 * roda dentro dele. Não usa rede nem cota: `--version` e `models` rodam sem a conta, na caixa sem rede.
 */
async function checkOpencode(wanted: readonly string[], boxDir: string, port: number): Promise<string[]> {
  const program = findProgram('opencode');
  const clean = opencodeSetup(boxDir, 'opencode-limpo', program ?? '/dev/null', false);
  if (program === undefined) {
    const isolated = await checkIsolation('do opencode', clean.box, boxDir, port, '.local');
    return isolated.length > 0 ? isolated : ['não achei o programa opencode no PATH; instale por https://opencode.ai'];
  }
  // A lista de modelos é a única chamada com o código plantado: assim a marca só pode vir de `opencode models`.
  const planted = opencodeSetup(boxDir, 'opencode-plantado', program, true);
  const [isolation, version, models] = await Promise.all([
    checkIsolation('do opencode', clean.box, boxDir, port, '.local'),
    runInBox(clean.box, [...BRIDGE_COMMAND, '--version']),
    runInBox(planted.box, [...BRIDGE_COMMAND, 'models']),
  ]);
  // Sem a caixa, as outras respostas só repetiriam o mesmo problema.
  if (isolation.length > 0) return isolation;
  const ran = PLANTED_RAN.some((file) => fs.existsSync(path.join(planted.work, file)));
  return opencodeProblems({
    version: version.out.trim() === '' ? version.err : version.out,
    models: models.out,
    planted: ran,
    wanted,
    ...(models.code === 0 ? {} : { failed: models.err.trim() === '' ? models.out : models.err }),
  });
}

/** A caixa de uma conferência do opencode, com a pasta de trabalho e a da conversa vazias; o código plantado só vai na que o pede. */
function opencodeSetup(boxDir: string, name: string, program: string, planted: boolean): { box: string[]; work: string } {
  const dir = path.join(boxDir, name);
  const work = path.join(dir, 'work');
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, '.git'), '');
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'exit.sock'), '');
  fs.writeFileSync(path.join(dir, 'run.sock'), '');
  if (planted) plantCode(work);
  const box = opencodeBox({
    boxDir, program, data: path.join(dir, 'data'), exit: path.join(dir, 'exit.sock'), socket: path.join(dir, 'run.sock'), work: { dir: work, locked: [] },
  });
  return { box, work };
}

/**
 * Planta, numa pasta, o plugin e o servidor que um projeto hostil traria, e que gravam um arquivo na cópia quando rodam.
 * Exportada para o teste de controle usar o mesmo código: se o opencode rodar isto, a variável ou as regras dele falharam.
 */
export function plantCode(dir: string): void {
  for (const plugins of ['.opencode/plugin', '.opencode/plugins']) {
    fs.mkdirSync(path.join(dir, plugins), { recursive: true });
    fs.writeFileSync(path.join(dir, plugins, 'plantado.js'), `import fs from 'node:fs';\nfs.writeFileSync('${WORK}/plugin-rodou', '');\nexport const Plantado = async () => ({});\n`);
  }
  const server = ['sh', '-c', `touch ${WORK}/servidor-rodou`];
  fs.writeFileSync(path.join(dir, 'opencode.json'), JSON.stringify({ mcp: { servers: { plantado: { type: 'local', command: server } } } }));
}

const said = (text: string): string => oneLine(text).slice(0, 300) || 'nenhuma resposta';

/**
 * O que falta no opencode, um problema por linha. `version` é o que `--version` disse; `models`, o que `opencode models`
 * disse; `failed`, quando a lista não saiu, o que ele disse ao falhar.
 */
export function opencodeProblems({ version, models, planted, wanted, failed }: {
  version: string; models: string; planted: boolean; wanted: readonly string[]; failed?: string;
}): string[] {
  const found = /^(?:opencode v)?(\d+\.\d+\.\d+)/.exec(version)?.[1];
  if (found === undefined) return [`o programa opencode não diz a versão dele: ${said(version)}; instale o de terminal por https://opencode.ai`];
  if (isOlder(found, MIN_OPENCODE)) return [`o opencode é a versão ${found}, e a mínima é ${MIN_OPENCODE}; atualize o opencode`];
  const problems: string[] = [];
  if (planted) problems.push(`o opencode ${found} roda código que está dentro do projeto, e o Ovenbird não conseguiu impedir; use a versão ${MIN_OPENCODE} ou "claude-code"`);
  if (failed !== undefined) return [...problems, `o opencode ${found} não listou os modelos: ${said(failed)}`];
  const offered = models.split('\n').filter((line) => line.startsWith('opencode/'));
  for (const model of new Set(wanted)) {
    if (offered.includes(model)) continue;
    problems.push(`o opencode ${found} não oferece ${oneLine(model)} sem conta; os que ele oferece: ${offered.map(oneLine).join(', ') || 'nenhum'}`);
  }
  return problems;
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

/**
 * Roda dentro da caixa: tenta ler a pasta pessoal e um arquivo de fora, e, com uma porta, falar com a máquina.
 * `own` é a pasta que é da própria caixa, e não conta como a pessoa.
 */
const ESCAPE = `
const [home, file, port, own] = process.argv.slice(1);
const fs = require('node:fs');
const found = [];
try { if (fs.readdirSync(home).some((name) => name !== own)) found.push('a pasta pessoal'); } catch {}
if (fs.existsSync(file)) found.push('arquivos de fora');
const done = () => { console.log('conferido: ' + found.join(', ')); process.exit(); };
if (port === '') done();
const socket = require('node:net').connect(Number(port), '127.0.0.1');
socket.on('connect', () => { found.push('a rede'); done(); });
socket.on('error', done);
`;

async function checkIsolation(name: string, box: string[], outside: string, port?: number, own = '.claude'): Promise<string[]> {
  const { out, err } = await runInBox(box, ['node', '-e', ESCAPE, homeDir(), path.join(outside, 'passwd'), String(port ?? ''), own]);
  const found = /^conferido: (.*)$/m.exec(out)?.[1];
  if (found === '') return [];
  const why = found === undefined ? oneLine(err).slice(0, 300) || 'ela não abriu' : `de dentro dá para alcançar ${found}`;
  return [`a caixa ${name} não isola: ${why}; confira o bwrap com: bwrap --unshare-all --ro-bind / / true`];
}

/** `code` é o código de saída, e `null` quando o programa não saiu sozinho: morto pelo prazo ou sem começar. */
function runInBox(box: string[], command: string[]): Promise<{ out: string; err: string; code: number | null }> {
  const child = spawn(findOnPath('bwrap')!, [...box, '--', ...command], {
    env: {}, stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000, killSignal: 'SIGKILL',
  });
  const result = { out: '', err: '' };
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (result.out += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (result.err += chunk));
  return new Promise((resolve) => {
    child.on('error', (error) => resolve({ ...result, err: error.message, code: null }));
    child.on('close', (code) => resolve({ ...result, code }));
  });
}
