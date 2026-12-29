// O que os casos da issue 18 têm em comum: preparar a execução, pôr a hora do último evento e chamar o comando.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const CLI = path.join(process.cwd(), 'src', 'cli.ts');
const COMMAND_MS = 30_000;
const STATE_MS = 30_000;
const CASE_MS = 300_000;

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'issue18-'));
const env = { ...process.env, HOME: home };
delete env.XDG_STATE_HOME;

/** Roda o caso e grava o que ele viu, ou a mensagem do que falhou de outro jeito. */
export async function observe(action) {
  const late = new AbortController();
  let seen;
  try {
    seen = await Promise.race([
      action(),
      sleep(CASE_MS, undefined, { signal: late.signal }).then(() => `o caso não terminou em ${CASE_MS / 1000} s`),
    ]);
  } catch (error) {
    seen = error.message;
  }
  late.abort();
  fs.writeFileSync('/out/observed', `${seen}\n`);
  console.log(seen);
  await cleanUp();
  process.exit(0);
}

/** Cria o projeto e a execução, e espera a pergunta. */
export async function waitingRun() {
  const write = (name, value) => fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value));
  fs.mkdirSync(path.join(home, 'flow'));
  fs.mkdirSync(path.join(home, 'repo'));
  write('flow/flow.json', {
    version: 1, flow: 'x', start: 'ask',
    steps: { ask: { kind: 'person', question: 'q?', next: { again: 'ask', ok: 'delivered' } } },
  });
  write('project.json', { version: 1, name: 'd', repository: 'repo', flow: 'flow/flow.json' });
  write('ticket.md', '# T\n');
  const id = (await succeed('run', 'project.json', 'ticket.md')).out.trim();
  await reach(id, 'waiting');
  return id;
}

export async function deliveredRun() {
  const id = await waitingRun();
  await succeed('answer', id, 'ok');
  await reach(id, 'delivered');
  return id;
}

export async function reach(id, state) {
  const end = performance.now() + STATE_MS;
  for (;;) {
    const now = JSON.parse((await succeed('status', id, '--json')).out).state;
    if (now === state) return;
    if (performance.now() > end) throw new Error(`a execução ficou em ${now}, e não chegou a ${state} em ${STATE_MS / 1000} s`);
    await sleep(20);
  }
}

const eventsFile = (id) => path.join(home, '.local/state/ovenbird/runs', id, 'events.jsonl');

export const countEvents = (id) => fs.readFileSync(eventsFile(id), 'utf8').split('\n').filter((line) => line !== '').length;

/** Lê antes o registro, e devolve quem põe o último evento na hora pedida: entre a hora e o comando só fica a escrita. */
export function lastEventOf(id) {
  const file = eventsFile(id);
  const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n');
  const last = JSON.parse(lines.pop());
  const before = lines.map((line) => `${line}\n`).join('');
  return (ms) => {
    // Troca o arquivo de uma vez, para ninguém ler uma linha pela metade.
    fs.writeFileSync(`${file}.new`, `${before}${JSON.stringify({ ...last, at: new Date(ms).toISOString() })}\n`);
    fs.renameSync(`${file}.new`, file);
  };
}

export const ovenbird = (...args) => start(process.execPath, [CLI, ...args]);

/** O programa é chamado agora, e só começa a rodar 300 ms depois, no mesmo processo. */
export const lateOvenbird = (...args) => start('sh', ['-c', 'sleep 0.3; exec "$@"', 'sh', process.execPath, CLI, ...args]);

/** `true` se foi recusado pela hora, `false` se foi aceito. Outra falha interrompe o caso com a mensagem dela. */
export function isRefusedByTime({ code, err, args }) {
  if (code === 0) return false;
  if (code === 1 && err.includes('mudou agora há pouco')) return true;
  throw new Error(`${args} saiu com ${code}: ${err.trim()}`);
}

async function succeed(...args) {
  const result = await ovenbird(...args);
  if (result.code !== 0) throw new Error(`${args.join(' ')} saiu com ${result.code}: ${result.err.trim()}`);
  return result;
}

/** O processo já existe quando esta função volta; a promessa espera ele terminar. */
function start(program, argv) {
  const child = spawn(program, argv, { cwd: home, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: COMMAND_MS, killSignal: 'SIGKILL' });
  let out = '';
  let err = '';
  child.stdout.setEncoding('utf8').on('data', (chunk) => (out += chunk));
  child.stderr.setEncoding('utf8').on('data', (chunk) => (err += chunk));
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      // O que ele deixou rodando pode segurar a saída aberta: espera só o que já foi escrito.
      const done = () => resolve({ code: code ?? signal, out, err, args: argv.slice(argv.indexOf(CLI) + 1).join(' ') });
      const timer = setTimeout(done, 2000);
      child.on('close', () => { clearTimeout(timer); done(); });
    });
  });
}

/** Encerra o que o caso abriu, que se reconhece pelo HOME, e apaga a pasta. */
async function cleanUp() {
  for (let i = 0; i < 50; i++) {
    const mine = fs.readdirSync('/proc').filter((pid) => {
      if (!/^\d+$/.test(pid) || Number(pid) === process.pid) return false;
      try {
        return fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`HOME=${home}`);
      } catch {
        return false;
      }
    });
    if (mine.length === 0) break;
    for (const pid of mine) {
      try { process.kill(Number(pid), 'SIGKILL'); } catch { /* já terminou */ }
    }
    await sleep(20);
  }
  fs.rmSync(home, { recursive: true, force: true });
}
