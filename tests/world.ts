import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { RunEvent } from '../src/run/journal.ts';

export const CLI = path.join(import.meta.dirname, '..', 'src', 'cli.ts');

export type StepInput = {
  v: number; run: string; step: string; visit: number; interrupted: boolean; run_dir: string; ticket: string;
  project: Record<string, unknown>; previous: Record<string, unknown> | null;
  results: Record<string, Record<string, unknown>>; answers: Record<string, unknown>[];
};
type Written = { flow?: object; scripts?: Record<string, string>; ticket?: string; project?: object };
type CliResult = { code: number | null; out: string; err: string };

/** Uma máquina de mentira: pasta pessoal, projeto, fluxo e avisos só do teste. */
export class World {
  readonly home: string;
  readonly env: NodeJS.ProcessEnv;
  /** O Ovenbird que roda. Um teste que muda um arquivo dele usa uma cópia. */
  program = CLI;
  #opened = false;
  #uncached = false;

  constructor(t: TestContext) {
    this.home = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-'));
    const bin = path.join(this.home, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(
      path.join(bin, 'notify-send'),
      '#!/bin/sh\nfor arg; do printf "%s\\037" "$arg"; done >> "$HOME/notified"\necho >> "$HOME/notified"\n',
      { mode: 0o755 },
    );
    const nodeDir = path.dirname(process.execPath);
    this.env = { ...process.env, HOME: this.home, PATH: `${bin}:${nodeDir}:${process.env.PATH}` };
    delete this.env.NODE_TEST_CONTEXT;
    fs.mkdirSync(this.path('repo'));
    fs.mkdirSync(this.path('seen'));
    t.after(async () => {
      // Olha de novo a cada volta: o condutor, ou o `bwrap` que ele abriu, pode criar um processo entre o olhar e a morte dele.
      await until(() => {
        const alive = this.processes();
        alive.forEach(kill);
        return alive.length === 0;
      });
      fs.rmSync(this.home, { recursive: true, force: true });
    });
  }

  path(...parts: string[]): string {
    return path.join(this.home, ...parts);
  }

  /** Sem a compilação guardada que o CI usa, como na máquina de uma pessoa. `elapsed` exige. */
  uncached(): this {
    if (this.#opened) throw new Error('chame uncached() antes de abrir o Ovenbird: um condutor já aberto continuaria com a compilação guardada');
    delete this.env.NODE_COMPILE_CACHE;
    this.#uncached = true;
    return this;
  }

  /** Quantos milissegundos a ação leva. É o único jeito de medir um prazo do Ovenbird: `deadlines.test.ts` recusa outro relógio. */
  async elapsed(action: () => unknown): Promise<number> {
    // Falha em qualquer máquina, e não só no CI, onde a compilação guardada existe.
    if (!this.#uncached || this.env.NODE_COMPILE_CACHE !== undefined) throw new Error('um teste de prazo mede o programa como a pessoa o roda: chame uncached() ao criar o mundo');
    const start = performance.now();
    await action();
    return performance.now() - start;
  }

  /** Deixa só estes programas ao alcance, como numa máquina em que falta algum. */
  onlyPrograms(...names: string[]): void {
    const dir = this.path('only');
    fs.mkdirSync(dir);
    for (const name of names) {
      const found = this.env.PATH!.split(':').map((p) => path.join(p, name)).find((file) => fs.existsSync(file));
      if (found === undefined) throw new Error(`não achei ${name} no PATH`);
      fs.symlinkSync(found, path.join(dir, name));
    }
    this.env.PATH = dir;
  }

  write({ flow, scripts = {}, ticket = '# Um ticket\n', project = {} }: Written): this {
    fs.mkdirSync(this.path('flow', 'steps'), { recursive: true });
    if (flow) fs.writeFileSync(this.path('flow', 'flow.json'), JSON.stringify(flow));
    for (const [name, body] of Object.entries(scripts)) {
      fs.writeFileSync(this.path('flow', 'steps', `${name}.mjs`), PRELUDE + body);
    }
    fs.writeFileSync(this.path('ticket.md'), ticket);
    fs.writeFileSync(
      this.path('project.json'),
      JSON.stringify({ version: 1, name: 'demo', repository: 'repo', flow: 'flow/flow.json', ...project }),
    );
    return this;
  }

  cli(...args: string[]): CliResult {
    this.#opened = true;
    const result = spawnSync(process.execPath, [this.program, ...args], { cwd: this.home, env: this.env, encoding: 'utf8' });
    return { code: result.status, out: result.stdout, err: result.stderr };
  }

  cliAsync(...args: string[]): Promise<CliResult> {
    this.#opened = true;
    const child = spawn(process.execPath, [this.program, ...args], { cwd: this.home, env: this.env });
    const result: CliResult = { code: null, out: '', err: '' };
    child.stdout.on('data', (chunk) => (result.out += chunk));
    child.stderr.on('data', (chunk) => (result.err += chunk));
    return new Promise((resolve) => child.on('close', (code) => resolve({ ...result, code })));
  }

  /** Inicia uma execução e devolve o identificador. */
  run(): string {
    const result = this.cli('run', 'project.json', 'ticket.md');
    if (result.code !== 0) throw new Error(`run saiu com ${result.code}: ${result.err}`);
    return result.out.trim();
  }

  runPath(id: string, ...parts: string[]): string {
    return this.path('.local/state/ovenbird/runs', id, ...parts);
  }

  events(id: string): RunEvent[] {
    const lines = fs.readFileSync(this.runPath(id, 'events.jsonl'), 'utf8').split('\n');
    return lines.slice(0, -1).map((line) => JSON.parse(line));
  }

  /** Eventos resumidos, para comparar a história inteira de uma vez. */
  story(id: string): string[] {
    return this.events(id).map((event) => {
      const e = event as Record<string, unknown>;
      return [e.type, e.step, e.verdict ?? e.reason ?? e.state].filter((part) => part !== undefined).join(' ');
    });
  }

  status(id: string): Record<string, any> {
    return JSON.parse(this.cli('status', id, '--json').out);
  }

  /** Espera o condutor sair e devolve o estado final. */
  async settled(id: string): Promise<Record<string, any>> {
    await until(() => this.status(id).state !== 'running' && this.processes().length === 0);
    return this.status(id);
  }

  /** Como `settled`, com outras execuções vivas no mesmo mundo. */
  async settledAlone(id: string): Promise<Record<string, any>> {
    await until(() => this.status(id).state !== 'running');
    return this.status(id);
  }

  /** O que cada execução de um passo recebeu na entrada, em ordem. */
  seen(step: string): StepInput[] {
    const files = fs.readdirSync(this.path('seen')).filter((f) => f.startsWith(`${step}-`)).sort();
    return files.map((f) => JSON.parse(fs.readFileSync(this.path('seen', f), 'utf8')));
  }

  notices(): string[][] {
    if (!fs.existsSync(this.path('notified'))) return [];
    const lines = fs.readFileSync(this.path('notified'), 'utf8').split('\n').slice(0, -1);
    return lines.map((line) => line.split('\x1f').slice(0, -1));
  }

  /** Todo processo nascido neste mundo leva a pasta pessoal dele no ambiente. */
  processes(match = ''): number[] {
    return fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name)).map(Number).filter((pid) => {
      try {
        const env = fs.readFileSync(`/proc/${pid}/environ`, 'utf8');
        const command = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
        return env.split('\0').includes(`HOME=${this.home}`) && command.includes(match);
      } catch {
        return false;
      }
    });
  }

  /** Processos dentro das caixas deste mundo. Eles não têm o ambiente dele, mas têm as pastas dele montadas. */
  boxed(match = ''): number[] {
    return fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name)).map(Number).filter((pid) => {
      try {
        // Numa montagem, o quarto campo é o caminho de origem, sem a raiz do disco em que ele está.
        return fs.readFileSync(`/proc/${pid}/mountinfo`, 'utf8').includes(`${path.basename(this.home)}/`) && command(pid).includes(match);
      } catch {
        return false;
      }
    });
  }

  conductor(): number {
    const [pid] = this.processes('conductor.ts').filter((p) => !command(p).startsWith('sh '));
    if (pid === undefined) throw new Error('nenhum condutor vivo');
    return pid;
  }
}

function command(pid: number): string {
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
  } catch {
    return '';
  }
}

export function kill(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Já tinha terminado.
  }
}

export async function until(condition: () => boolean, seconds = 15): Promise<void> {
  const limit = Date.now() + seconds * 1000;
  while (!condition()) {
    if (Date.now() > limit) throw new Error(`esperei ${seconds} s por ${condition}`);
    await sleep(20);
  }
}

export function script(name: string, next: Record<string, string>, extra: object = {}): object {
  return { kind: 'script', command: ['node', `steps/${name}.mjs`], next, ...extra };
}

export function person(next: Record<string, string>, question = 'Como seguir?'): object {
  return { kind: 'person', question, next };
}

export function flow(start: string, steps: Record<string, object>): object {
  return { version: 1, flow: 'teste', start, steps };
}

/** Disponível em todo script de teste: `input`, `home`, `reply(...)` e `sleep(ms)`. Registra a entrada recebida. */
const PRELUDE = `
import fs from 'node:fs';
import { spawn } from 'node:child_process';
const home = process.env.HOME;
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const count = fs.readdirSync(home + '/seen').filter((f) => f.startsWith(input.step + '-')).length + 1;
// Escreve com outro nome e renomeia, para o teste nunca ler o arquivo pela metade.
fs.writeFileSync(home + '/seen/.new', JSON.stringify(input));
fs.renameSync(home + '/seen/.new', home + '/seen/' + input.step + '-' + String(count).padStart(3, '0') + '.json');
const reply = (value) => fs.writeSync(1, JSON.stringify(value));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
`;

