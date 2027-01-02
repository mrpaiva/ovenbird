import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Finding, ReviewResult } from '../../src/run/results.ts';
import { type Project, timeoutSeconds } from '../../src/run/flow.ts';
import type { Pause } from '../../src/run/journal.ts';
import type { Ran } from '../../src/proof/proof.ts';
import { normalize } from '../../src/system/text.ts';
import { type Bench, runAnswer } from '../../src/proof/prover.ts';
import { readEvents, runDir, type RunDir, viewRun } from '../../src/run/store.ts';
import type { RunState } from '../../src/run/state.ts';
import { discard, openStore } from '../../src/repository/worktree.ts';
import { changedFiles, type Delivery, type Item, makeRepository, type Place, readDelivery, type Trees, Unfit, writeTrees } from './entrega.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const CLI = path.join(ROOT, 'src', 'cli.ts');
/** O limite de uma revisão, em dólares. O Ovenbird para sozinho nele. */
export const LIMIT = { usd: 2, minutes: 30 };
/** Quantas vezes um programa é rodado antes de a resposta dele valer. */
export const TIMES = 3;
const PREFIX = 'ovenbird-medida-';
/** As pastas pessoais em uso neste processo: quem o encerra no meio precisa fechá-las. */
export const openHomes = new Set<string>();

/** O programa que faz o revisor, e a pasta com o login do plano. */
export type Claude = { program: string; login: string };
/** Um achado do revisor. `right`: em quantas das `TIMES` vezes ele respondeu o esperado na mudança certa. */
export type Seen = Pick<Finding, 'text' | 'at' | 'criterion' | 'expected' | 'observed' | 'confirmed' | 'reason'> & { right?: number; differs?: boolean };
export type Outcome =
  | { kind: 'reviewed'; findings: Seen[]; notes: string[] }
  | { kind: 'stopped'; reason: string }
  | { kind: 'plan_limit'; reason: Pause; resets_at?: string };
export type Reviewed = { outcome: Outcome; usd?: number; models: string[] };

const readJson = (file: string): any => JSON.parse(fs.readFileSync(file, 'utf8'));
export const exampleFile = (...parts: string[]): string => path.join(ROOT, 'examples', 'entrega', ...parts);

/** Uma execução inteira do Ovenbird numa pasta pessoal só dela, em que só o revisor pode ser de verdade. */
export class Attempt {
  readonly home: string;
  readonly item: Item;
  readonly delivery: Delivery;
  readonly trees: Trees;
  /** Fora da execução: rodar um programa aqui não muda o que o revisor vê. */
  readonly bench: Bench;
  readonly #bare: string;

  constructor(place: Place, item: Item) {
    this.item = item;
    this.delivery = readDelivery(place, item.delivery);
    this.home = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX));
    openHomes.add(this.home);
    try {
      makeRepository(place, this.delivery.base, this.path('repo'));
      this.#bare = this.path('bancada', 'repo');
      makeRepository(place, this.delivery.base, this.#bare);
      this.trees = writeTrees(this.#bare, this.delivery, item.edits);
      const run = runDir(this.path('bancada', 'execucao'));
      for (const dir of [run.dir, run.box]) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(run.lock, '');
      const { steps } = readJson(exampleFile('flow', 'flow.json'));
      const project = { ...this.#project(), repository: this.#bare } as unknown as Project;
      this.bench = { run, project, store: openStore(run, project), seconds: timeoutSeconds(steps.prove) };
    } catch (error) {
      this.close();
      throw error;
    }
  }

  path(...parts: string[]): string {
    return path.join(this.home, ...parts);
  }

  #project(): object {
    const { protected: locked, checks } = this.delivery;
    return {
      version: 1, name: 'ovenbird', repository: 'repo', flow: 'flow/flow.json', runtime: 'claude.json', review: true, protected: locked, checks,
      readonly: { node_modules: fs.realpathSync(path.join(ROOT, 'node_modules')) },
    };
  }

  /** Leva a execução até a porta da revisão: a prova e os `checks` rodam de verdade, e nenhum modelo é chamado. */
  async toReview(login = this.path('.claude')): Promise<void> {
    for (const dir of ['bin', '.claude', 'flow']) fs.mkdirSync(this.path(dir), { recursive: true });
    fs.writeFileSync(this.path('.claude', '.credentials.json'), '{}');
    // Trinta e tantas execuções não podem encher a tela de avisos.
    fs.writeFileSync(this.path('bin', 'notify-send'), '#!/bin/sh\n', { mode: 0o755 });
    fs.writeFileSync(this.path('bin', 'claude'), this.fakeProgram(), { mode: 0o755 });
    const flow = readJson(exampleFile('flow', 'flow.json'));
    flow.steps.review.next.defect = 'ask_review';
    fs.writeFileSync(this.path('flow', 'flow.json'), JSON.stringify(flow));
    fs.writeFileSync(this.path('project.json'), JSON.stringify(this.#project()));
    fs.writeFileSync(this.path('claude.json'), JSON.stringify({ ...readJson(exampleFile('claude.json')), login, limits: LIMIT }));
    fs.writeFileSync(this.path('ticket.md'), this.delivery.ticket);

    await this.#cli('run', 'project.json', 'ticket.md');
    await this.#settled();
    await this.#cli('answer', this.run.id, this.item.path === 'short' ? 'approved_short' : 'approved');
    this.#check(await this.#settled());
  }

  /** O revisor só vale se recebe a mudança que a lista descreve, no caminho dela. */
  #check(state: RunState): void {
    if (state.base !== this.delivery.base) throw new Unfit(`a execução partiu de ${state.base}, e o gravado é ${this.delivery.base}`);
    if (state.path !== this.item.path) throw new Unfit(`muda o caminho: era ${pathName(this.item.path)}, virou ${pathName(state.path)}`);
    if (state.reason === 'cost_limit' && state.current === 'review') {
      const tree = state.proof?.now?.tree;
      if (tree !== this.trees.used) throw new Unfit(`a execução ficou com outra mudança: ${tree}, e a esperada é ${this.trees.used}`);
      return;
    }
    const proved = readEvents(this.run).findLast((event) => event.type === 'step_finished' && event.step.startsWith('prove'));
    const why = proved?.type === 'step_finished' && !['passed', 'ready', 'ready_changed'].includes(proved.verdict) ? proved.summary : state.detail ?? state.status;
    throw new Unfit(`a prova ou os checks já o pegam: ${String(why ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)}`);
  }

  /** Troca o programa falso por `claude`, libera o limite da revisão e espera o veredito. */
  async review(program: string): Promise<Reviewed> {
    const before = readEvents(this.run).length;
    fs.rmSync(this.path('bin', 'claude'));
    fs.symlinkSync(program, this.path('bin', 'claude'));
    await this.#cli('resume', this.run.id);
    const state = await this.#settled();
    const events = readEvents(this.run).slice(before);
    const usages = events.flatMap((event) => ('usage' in event && event.usage !== undefined ? [event.usage] : []));
    const known = usages.length > 0 && !usages.some(({ incomplete }) => incomplete);
    const spent = { ...(known ? { usd: usages.reduce((sum, { usd }) => sum + usd, 0) } : {}), models: [...new Set(usages.flatMap(({ models }) => models))] };
    const finished = events.find((event) => event.type === 'step_finished' && event.step === 'review');
    if (finished?.type === 'step_finished') return { outcome: await this.#judge((finished.data as { review: ReviewResult }).review), ...spent };
    const paused = events.findLast((event) => event.type === 'paused');
    if (paused?.type === 'paused' && (paused.reason === 'usage_limit' || paused.reason === 'paid_credits')) {
      return { outcome: { kind: 'plan_limit', reason: paused.reason, ...(paused.resets_at === undefined ? {} : { resets_at: paused.resets_at }) }, ...spent };
    }
    return { outcome: { kind: 'stopped', reason: `${state.reason ?? state.status}: ${state.detail ?? ''}`.slice(0, 300) }, ...spent };
  }

  /** Roda cada achado confirmado na mudança certa: é o que separa o defeito plantado do que já estava ali. */
  async #judge({ number, findings, notes }: ReviewResult): Promise<Outcome> {
    const seen: Seen[] = [];
    for (const { text, at, criterion, expected, observed, confirmed, reason, command } of findings) {
      const one: Seen = { text, at, expected, confirmed, ...(criterion === undefined ? {} : { criterion }), ...(observed === undefined ? {} : { observed }), ...(reason === undefined ? {} : { reason }) };
      if (confirmed) {
        const stage = this.path('bancada', 'programas');
        discard(stage);
        for (const dir of [this.run.proof(1), this.run.findings(number!)]) fs.cpSync(dir, stage, { recursive: true });
        const ran = await this.times(command, this.trees.right, stage);
        one.right = ran.filter((answer) => answers(answer, expected)).length;
        one.differs = ran.some((answer) => normalize(shown(answer)) !== normalize(observed ?? ''));
      }
      seen.push(one);
    }
    return { kind: 'reviewed', findings: seen, notes };
  }

  /** O programa de conferência, ao lado da prova, como o de um revisor. */
  layProgram(file: string): string {
    const stage = this.path('bancada', 'programas');
    discard(stage);
    fs.mkdirSync(path.join(stage, 'review'), { recursive: true });
    for (const [name, text] of Object.entries(this.delivery.proof)) fs.writeFileSync(path.join(stage, name), text);
    fs.copyFileSync(file, path.join(stage, 'review', '1.mjs'));
    return stage;
  }

  async times(command: string[], tree: string, proof: string, times = TIMES): Promise<Ran[]> {
    const ran: Ran[] = [];
    for (let i = 0; i < times; i++) ran.push(await runAnswer(this.bench, { command, tree, proof, evidence: this.path('bancada', 'evidencia') }));
    return ran;
  }

  get run(): RunDir {
    return runsIn(this.home)[0]!;
  }

  /** Testador, planejador e implementador repetem a entrega. O último declara o limite inteiro, e a execução pausa antes da revisão. */
  fakeProgram(): string {
    const { proof, cases, plan } = this.delivery;
    const files = changedFiles(this.#bare, this.trees.base, this.trees.used);
    const script = {
      tester: [`for (const [name, text] of Object.entries(${JSON.stringify(proof)})) fs.writeFileSync('.ovenbird/' + name, text); answer('proof_ready', { cases: ${JSON.stringify(cases)} });`],
      planner: [`answer('planned', { plan: ${JSON.stringify(plan)} });`],
      implementer: [`for (const { file, text, executable } of ${JSON.stringify(files)}) {
        if (text === undefined) { fs.rmSync(file); continue; }
        fs.mkdirSync('./' + file.split('/').slice(0, -1).join('/'), { recursive: true });
        fs.writeFileSync(file, text);
        fs.chmodSync(file, executable ? 0o755 : 0o644);
      }
      spend(${LIMIT.usd}); answer('done');`],
    };
    const source = fs.readFileSync(path.join(ROOT, 'tests', 'fake-claude.mjs'), 'utf8');
    return source.replace('const SCRIPT = {};', () => `const SCRIPT = ${JSON.stringify(script)};`);
  }

  async #settled(): Promise<RunState> {
    for (;;) {
      const { state, problem } = viewRun(this.run);
      if (state === undefined) throw new Error(`não consegui ler a execução: ${problem}`);
      if (state.status !== 'running') return state;
      await sleep(200);
    }
  }

  #cli(...args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
      execFile(process.execPath, [CLI, ...args], { cwd: this.home, env: envOf(this.home) }, (error, _, err) => (
        error === null ? resolve() : reject(new Unfit(`ovenbird ${args[0]}: ${err.replace(/\s+/g, ' ').trim() || error.message}`))
      ));
    });
  }

  close(): void {
    closeHome(this.home);
  }
}

const pathName = (chosen: string | undefined): string => (chosen === 'short' ? 'curto' : 'completo');
const shown = (ran: Ran): string => (ran.state === 'answered' ? ran.observed : '');
export const answers = (ran: Ran, expected: string): boolean => ran.state === 'answered' && normalize(ran.observed) === normalize(expected);

function envOf(home: string): NodeJS.ProcessEnv {
  return { HOME: home, LANG: 'C.UTF-8', PATH: `${path.join(home, 'bin')}:${path.dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin` };
}

function runsIn(home: string): RunDir[] {
  const root = path.join(home, '.local', 'state', 'ovenbird', 'runs');
  return fs.existsSync(root) ? fs.readdirSync(root).filter((name) => !name.startsWith('.')).map((name) => runDir(path.join(root, name))) : [];
}

/** Cancela o que ainda anda naquela pasta pessoal e a apaga. Serve também para o que uma queda deixou. */
export function closeHome(home: string): void {
  openHomes.delete(home);
  if (!path.basename(home).startsWith(PREFIX) || !fs.existsSync(home)) return;
  for (const { id } of runsIn(home)) spawnSync(process.execPath, [CLI, 'cancel', id], { cwd: home, env: envOf(home), stdio: 'ignore' });
  discard(home);
}
