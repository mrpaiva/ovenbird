import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { ALONE, approval, commit, ticket } from './tickets.ts';
import { flow, person, script, until, World } from './world.ts';

/** O que o Claude de mentira faz em cada chamada de cada papel. A última se repete. */
export type Script = { writer?: string[]; reader?: string[]; ticket?: object; planner?: string[]; tester?: string[]; implementer?: string[]; reviewer?: string[]; probe?: string[]; version?: string; auth?: string };
export type Seen = { args: string[]; prompt: string; env: Record<string, string> };
type Called = 'planner' | 'tester' | 'implementer' | 'reviewer' | 'probe';
export type Options = { script?: Script; steps?: Record<string, object>; project?: object; runtime?: object; files?: Record<string, string>; scripts?: Record<string, string> };

export const RUNTIME = {
  version: 1,
  roles: {
    planner: { program: 'claude-code', model: 'forte', effort: 'high' },
    implementer: { program: 'claude-code', model: 'barato', effort: 'medium' },
  },
  limits: { usd: 5, minutes: 60 },
};

export const EDIT = `fs.writeFileSync('src/color.ts', 'export const formatColor = () => "#0af";\\n');`;
/** O repositório de onde a cópia parte. */
export const FILES = { 'src/color.ts': 'export const formatColor = () => "#036";\n', 'package.json': '{}\n', '.gitignore': 'dist/\n*.tmp\n' };

export function agent(role: string, next: Record<string, string>, extra: object = {}): object {
  return { kind: 'agent', role, next, ...extra };
}

/** Aprova, planeja, implementa e prova; dúvida, travamento e falha voltam a quem resolve. */
export function agentSteps(extra: Record<string, object> = {}): Record<string, object> {
  return {
    approve: approval({ approved: 'plan' }),
    plan: agent('planner', { planned: 'implement', product_question: 'ask' }),
    implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'plan', no_change: 'plan', exhausted: 'ask' }, { max_visits: 3 }),
    prove: script('prove', { passed: 'delivered', failed: 'plan', repeated: 'ask' }, { max_same_failure: 2 }),
    ask: person({ continue: 'plan', change_ticket: 'approve', cancel: 'cancelled' }),
    ...extra,
  };
}

export class AgentWorld extends World {
  constructor(t: TestContext, options: Options = {}) {
    super(t);
    const { script: roles = {}, steps = agentSteps(), project = {}, runtime = RUNTIME, files = {}, scripts = {} } = options;
    commit(this, { ...FILES, ...files });
    fs.mkdirSync(this.path('.claude'));
    fs.writeFileSync(this.path('.claude/.credentials.json'), '{"claudeAiOauth":{"accessToken":"token-plantado"}}');
    fs.writeFileSync(this.path('claude.json'), JSON.stringify(runtime));
    this.claude({ planner: ['plan();'], implementer: [`${EDIT} answer('done', { summary: 'troquei a cor' });`], ...roles });
    this.write({
      ticket: ticket(), flow: flow('approve', steps), scripts: { prove: `reply({ verdict: 'passed' });`, ...scripts },
      project: { runtime: 'claude.json', protected: ['package.json'], ...project },
    });
  }

  /** Troca o roteiro do Claude de mentira. */
  claude(script: Script): void {
    const source = fs.readFileSync(path.join(import.meta.dirname, 'fake-claude.mjs'), 'utf8');
    const file = this.path('bin/claude');
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, source.replace('const SCRIPT = {};', () => `const SCRIPT = ${JSON.stringify(script)};`), { mode: 0o755 });
  }

  /** Começa, espera a aprovação e aprova. */
  async approved(): Promise<string> {
    const id = this.run();
    await this.settled(id);
    this.approve(id);
    return id;
  }

  approve(id: string): void {
    const { code, err } = this.cli('answer', id, 'approved');
    if (code !== 0) throw new Error(err);
  }

  /** O que cada chamada de um papel recebeu, em ordem. */
  calls(id: string, role: Called): Seen[] {
    const dir = this.runPath(id, 'sessions/seen');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((name) => name.startsWith(`${role}-`)).sort().map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
  }

  async called(id: string, role: Called, times = 1): Promise<void> {
    await until(() => this.calls(id, role).length >= times);
  }

  git(...args: string[]): string {
    const result = spawnSync('git', [...ALONE, '-C', this.path('repo'), ...args], { env: this.env, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout;
  }

  /** O conteúdo de um arquivo depois de aplicar a mudança da execução no commit de partida. */
  delivered(id: string, file: string, patch = 'changes.patch'): string {
    const dir = fs.mkdtempSync(this.path('conferir-'));
    this.git('worktree', 'add', '-q', '--detach', dir, this.base(id));
    try {
      const result = spawnSync('git', ['-C', dir, 'apply', this.runPath(id, patch)], { env: this.env, encoding: 'utf8' });
      if (result.status !== 0) throw new Error(result.stderr);
      return fs.readFileSync(path.join(dir, file), 'utf8');
    } finally {
      this.git('worktree', 'remove', '--force', dir);
    }
  }

  base(id: string): string {
    return (this.events(id)[0] as { base?: string }).base!;
  }
}

export function flag(call: Seen, name: string): string | undefined {
  const at = call.args.indexOf(name);
  return at === -1 ? undefined : call.args[at + 1];
}

/** Os resultados de um passo, em ordem. */
export const finished = (world: AgentWorld, id: string, step: string): any[] =>
  world.events(id).filter((event) => event.type === 'step_finished' && event.step === step);

/** Uma resposta do implementador que para com este `stop`. */
export const stopped = (stop: unknown, extra = ''): string => `answer('contradiction', { summary: 'azul ou verde?', stop: ${JSON.stringify(stop)}${extra} });`;
/** O programa que gastou tudo o que podia. */
export const spentOut = `end({ subtype: 'error_max_budget_usd', is_error: true });`;
/** A pergunta fixa de quem chegou a um limite. */
export const QUESTION = 'antes de continuar: a premissa do ticket ou o desenho da solução pode estar errado?';

/** Separa o texto como o Markdown faz: uma cerca só termina numa linha com o mesmo tanto de crases, ou mais. */
export function split(prompt: string): { inside: string; outside: string } {
  const parts = { inside: '', outside: '' };
  let fence = '';
  for (const line of prompt.split('\n')) {
    const [, run = '', rest = ''] = /^(`{3,})(.*)$/.exec(line) ?? [];
    if (fence === '' && run !== '') {
      assert.equal(rest, 'dado');
      fence = run;
    } else if (fence !== '' && run.length >= fence.length && rest.trim() === '') fence = '';
    else parts[fence === '' ? 'outside' : 'inside'] += `${line}\n`;
  }
  assert.equal(fence, '', 'uma cerca ficou aberta');
  return parts;
}
