// Issue 45, critério 1 a 10 (primeira parte): o `after` de `## Scope`. Os testes do começo são de função pura; os de comando, no fim, montam a pasta temporária e rodam o `ovenbird`.
import { type ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { dependencyLines, issueOf, standing } from '../src/parallel/after.ts';
import type { RunState } from '../src/run/state.ts';
import { readTicket } from '../src/ticket/ticket.ts';
import { CLI, until, World } from './world.ts';

const scoped = (...lines: string[]): string => ['# T', '', '## Scope', ...lines].join('\n');

test('issue 45, critério 1: `- after:` lê as issues na ordem do ticket, com a linha do campo', () => {
  const { after, afterErrors } = readTicket(scoped('- files: a.txt', '- risk: none', '- after: #25, dona/loja#25, bbbbbb'));
  assert.deepEqual(after, { line: 6, items: ['#25', 'dona/loja#25', 'bbbbbb'] });
  assert.deepEqual(afterErrors, []);
});

test('issue 45, critério 10: ticket sem `after` não tem campo nem erro novo', () => {
  const { after, afterErrors, scopeErrors } = readTicket(scoped('- files: a.txt', '- risk: none'));
  assert.equal(after, undefined);
  assert.deepEqual(afterErrors, []);
  assert.deepEqual(scopeErrors, []);
});

test('issue 45, critério 1: um valor vazio dá um item vazio, que a conferência recusa depois', () => {
  const { after } = readTicket(scoped('- files: a.txt', '- risk: none', '- after:'));
  assert.deepEqual(after?.items, ['']);
});

test('issue 45, critério 6: `after` é lido mesmo sem `files` nem `risk`, e as faltas continuam sendo erros', () => {
  const { after, scopeErrors } = readTicket(scoped('- after: #25'));
  assert.deepEqual(after?.items, ['#25']);
  assert.ok(scopeErrors.some((error) => error.includes('falta o campo files')));
});

test('issue 45, critério 10: a continuação de `after` numa linha recuada entra nos itens', () => {
  const { after } = readTicket(scoped('- files: a.txt', '- risk: none', '- after: #25,', '  #26'));
  assert.deepEqual(after?.items, ['#25', '#26']);
});

test('issue 45, critério 4: um `after` repetido é recusado com a linha, e não some sem aviso', () => {
  const { after, afterErrors } = readTicket(scoped('- files: a.txt', '- risk: none', '- after: #25', '- after: #26'));
  assert.deepEqual(after?.items, ['#25']);
  assert.equal(afterErrors.length, 1);
  assert.ok(afterErrors[0]!.startsWith('linha 7: ## Scope: after aparece uma vez só'), afterErrors[0]);
});

test('issue 45, critério 4: um `after` recuado é recusado com a linha', () => {
  const { afterErrors } = readTicket(scoped('- files: a.txt', '- risk: none', '- after: #25', '  - after: #26'));
  assert.equal(afterErrors.length, 1);
  assert.ok(afterErrors[0]!.startsWith('linha 7:'), afterErrors[0]);
});

test('issue 45, critério 4: `After` com maiúscula é recusado, também num ticket sem aprovação', () => {
  const { afterErrors, scopeErrors } = readTicket(scoped('- files: a.txt', '- risk: none', '- after: #25', '- After: #26'));
  assert.equal(afterErrors.length, 1);
  assert.ok(scopeErrors.some((error) => error.startsWith('linha 7:')));
});

test('issue 45, critério 4: `after` numa segunda `## Scope` é recusado', () => {
  const { after, afterErrors } = readTicket(['# T', '', '## Scope', '- files: a.txt', '- risk: none', '- after: #25', '', '## Scope', '- after: #26'].join('\n'));
  assert.deepEqual(after?.items, ['#25']);
  assert.equal(afterErrors.length, 1);
  assert.ok(afterErrors[0]!.startsWith('linha 9:'), afterErrors[0]);
});

test('issue 45, critério 4: um `after` que a leitura não pega é recusado com a linha, e não some sem aviso', () => {
  for (const line of ['after: #25', '- after #25', '- after dona/loja#25', '- after = #25', '- **after**: #25', '- `after`: #25', '1. after: #25', '- [ ] after: #25']) {
    const { after, afterErrors } = readTicket(scoped('- files: a.txt', '- risk: none', line));
    assert.equal(after, undefined, line);
    assert.equal(afterErrors.length, 1, line);
    assert.ok(afterErrors[0]!.startsWith('linha 6: ## Scope: after aparece uma vez só, sem recuo, como "- after: #25"'), afterErrors[0]);
  }
});

test('issue 45, critério 4: mais uma issue solta abaixo de `after` é recusada, e o que não é issue segue', () => {
  const lone = (...lines: string[]): string[] => readTicket(scoped(...lines)).afterErrors;
  const refused = (number: number, line: string): string[] => [`linha ${number}: ## Scope: a continuação de after vem recuada: ${line}`];
  assert.deepEqual(lone('- after: #25', '#26'), refused(5, '#26'));
  assert.deepEqual(lone('- after: #25', '- #26'), refused(5, '- #26'));
  assert.deepEqual(lone('- after: #25', '- #26, `dona/loja#27`,'), refused(5, '- #26, `dona/loja#27`,'));
  assert.deepEqual(lone('- after: #25', '- dona/loja#26'), refused(5, '- dona/loja#26'));
  assert.deepEqual(lone('- after: #25', '', '#26'), refused(6, '#26'));
  assert.deepEqual(lone('- after: #25,', '  #26', '#27'), refused(6, '#27'));
  for (const line of ['- risk: none', '  #26', '<!-- nota -->', '* outra coisa', '- #30 fica fora daqui', 'Este trabalho muda a tela.', '- after a reunião, ver com a Ana', 'After #25 is merged, remove the flag.']) {
    assert.deepEqual(lone('- after: #25', line), [], line);
  }
  assert.deepEqual(lone('- after: #25', 'Este trabalho muda a tela.', '#26'), []);
  assert.deepEqual(lone('- after: #25', '```', '- after: #26', '```', '#26'), []);
});

test('issue 45, critério 4: num fluxo que confere a seção, a linha errada de `after` tem um erro só', () => {
  const { scopeErrors } = readTicket(scoped('- files: a.txt', '- risk: none', '- after #25'));
  assert.equal(scopeErrors.filter((error) => error.startsWith('linha 6:')).length, 1, scopeErrors.join(' / '));
});

test('issue 45, critério 3: a issue de um nome de ticket é o número, com ou sem o sufixo', () => {
  assert.equal(issueOf('/x/25.md'), '25');
  assert.equal(issueOf('/x/25-2.md'), '25');
  assert.equal(issueOf('/x/125.md'), '125');
  assert.equal(issueOf('/x/25-nota.md'), undefined);
  assert.equal(issueOf('/x/25-2-3.md'), undefined);
  assert.equal(issueOf('/x/0.md'), undefined);
});

test('issue 45, critério 7: uma linha por dependência, no texto de `depende de`', () => {
  assert.deepEqual(dependencyLines([{ on: '#25', text: 'nenhuma execução foi iniciada' }]), ['depende de #25: nenhuma execução foi iniciada']);
});

const state = (fields: Record<string, unknown>): RunState => ({ current: 'implement', previous: null, ...fields }) as unknown as RunState;

test('issue 45, critério 1: em que pé está cada texto da tabela', () => {
  assert.equal(standing('aaaaaa', 'T aaaaaa', state({ status: 'running' }), 'main'), 'execução aaaaaa (T aaaaaa), em implement');
  assert.equal(standing('bbbbbb', 'T bbbbbb', state({ status: 'waiting' }), 'main'), 'execução bbbbbb (T bbbbbb), espera você em implement');
  assert.equal(standing('cccccc', 'T cccccc', state({ status: 'waiting', reason: 'cost_limit' }), 'main'), 'execução cccccc (T cccccc), parada em implement: cost_limit');
  assert.equal(standing('dddddd', 'T dddddd', state({ status: 'failed' }), 'main'), 'execução dddddd (T dddddd), falhou em implement');
  assert.equal(standing('hhhhhh', 'T hhhhhh', state({ status: 'cancelled', current: 'cancelled' }), 'main'), 'execução hhhhhh (T hhhhhh), cancelada');
});

test('issue 45, critério 1: entrega juntada, não juntada e com a branch apagada', () => {
  const delivered = state({ status: 'delivered', current: 'delivered', previous: { step: 'deliver' }, review: { items: [] }, delivery: { branch: 'fix/eeeeee' } });
  assert.equal(standing('eeeeee', 'T eeeeee', delivered, 'main', { joined: false, branchExists: true }), 'execução eeeeee (T eeeeee), entregue em fix/eeeeee, e ainda não está na main');
  assert.equal(standing('eeeeee', 'T eeeeee', delivered, 'main', { joined: false, branchExists: false }), 'execução eeeeee (T eeeeee), entregue, mas a branch fix/eeeeee não existe mais');
  assert.equal(standing('eeeeee', 'T eeeeee', delivered, 'main', { joined: true, branchExists: false }), 'já está na main');
});

// Os testes de comando: repositórios, clones, execuções escritas à mão e entregas, numa pasta temporária do teste.
const RUNS = '.local/state/ovenbird/runs';
const CLOCK = Date.UTC(2026, 11, 1, 12);
const HOUR = 3600;
const STARTED = [
  { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
  { type: 'step_started', step: 'implement', visit: 1, interrupted: false },
];
const FINISHED = { type: 'step_finished', step: 'implement', verdict: 'done' };
const approve = (next: string) => ({ kind: 'person', question: 'Aprova o ticket?', approves: 'ticket', next: { approved: next, change_ticket: 'approve', cancel: 'cancelled' } });
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const linesOf = (text: string): string[] => text.split('\n').filter((line, i, all) => line !== '' || i < all.length - 1);

/** Um ticket válido. `after` ausente não escreve a linha; vazio escreve `- after:`, sem valor. */
function ticket(title: string, files: string[], { delivers = false, after }: { delivers?: boolean; after?: string } = {}): string {
  return [
    `# ${title}`, '', '**Kind**: feature', '', '## Problem', '', 'O texto está velho.', '',
    '## Criteria', '', '1. The system SHALL mostrar o texto novo', '',
    '## Cases', '', '### mostra', '', '- criterion: 1', '- level: command', '- action: ler o texto', '- expected: `novo`', '- uses: none', '',
    ...(delivers ? ['## Delivery', '', `- title: ${title}`, '- changes: O texto muda.', '- check: abra o texto e leia.', ''] : []),
    '## Scope', '', `- files: ${files.join(', ')}`, '- risk: none',
    ...(after === undefined ? [] : [`- after: ${after}`.trimEnd()]), '',
  ].join('\n');
}

type Ctx = { base: string; from: string };
type Run = { repo?: string; source?: string; files?: string[]; age?: number; deliver?: boolean; raw?: string; then?: (ctx: Ctx) => object[] };
type Delivery = Run & { changes?: Record<string, string>; review?: 'accepted' | 'refused'; marked?: boolean };
type Status = { state?: string; ticket?: { version?: number; after?: { on: string; run?: string; text: string }[] } };

class Lab {
  readonly home: string;
  readonly env: NodeJS.ProcessEnv;
  #texts = 0;
  #clock = CLOCK;
  #holders: ChildProcess[] = [];

  constructor(world: World) {
    this.home = fs.realpathSync(world.home);
    this.env = { ...world.env, GIT_CONFIG_GLOBAL: '/dev/null' };
    for (const name of ['XDG_CONFIG_HOME', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete this.env[name];
  }

  path(...parts: string[]): string {
    return path.join(this.home, ...parts);
  }

  write(file: string, text: string): void {
    fs.mkdirSync(path.dirname(this.path(file)), { recursive: true });
    fs.writeFileSync(this.path(file), text);
  }

  /** Um texto que ainda não apareceu em arquivo nenhum. */
  text(): string {
    return `texto ${++this.#texts}\n`;
  }

  git(repo: string, args: string[], { input = '', env = {} }: { input?: string; env?: Record<string, string> } = {}): string {
    const date = `${(this.#clock += 1000) / 1000} +0000`;
    const who = { GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_AUTHOR_DATE: date, GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com', GIT_COMMITTER_DATE: date };
    return execFileSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', ...args], {
      cwd: this.path(repo), env: { ...this.env, ...who, ...env }, input, encoding: 'utf8',
    }).trim();
  }

  head(repo: string, ref = 'HEAD'): string {
    return this.git(repo, ['rev-parse', ref]);
  }

  /** Um repositório com `main` e um commit; com `origin`, o remoto dele. */
  repo(name = 'repo', origin?: string): void {
    fs.mkdirSync(this.path(name), { recursive: true });
    this.git(name, ['init', '-q', '-b', 'main']);
    const files = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((one) => [`${one}.txt`, `${one}\n`]));
    this.commit(name, { ...files, 'longo.txt': Array.from({ length: 12 }, (_, i) => `l${i + 1}\n`).join('') }, 'primeiro commit');
    if (origin !== undefined) this.git(name, ['remote', 'add', 'origin', origin]);
  }

  clone(name: string, origin?: string): void {
    this.git('.', ['clone', '-q', this.path('repo'), name]);
    if (origin !== undefined) this.git(name, ['remote', 'set-url', 'origin', origin]);
  }

  commit(repo: string, files: Record<string, string>, message: string): void {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(this.path(repo, name), text);
    this.git(repo, ['add', '--', ...Object.keys(files)]);
    this.git(repo, ['commit', '-q', '-m', message]);
  }

  /** Outro conteúdo para o arquivo, com a linha da execução sozinha na mensagem: é o squash marcado. */
  markedSquash(repo: string, id: string, file: string): void {
    this.commit(repo, { [file]: this.text() }, `T ${id} (#7)\n\nCom um ajuste à mão.\n\nOvenbird-Run: ${id}`);
  }

  project({ base, approval = true }: { base?: string; approval?: boolean } = {}): void {
    const build = { kind: 'script', command: ['true'], next: { done: 'delivered' } };
    const steps = approval ? { approve: approve('build'), build } : { build };
    this.write('fluxo/flow.json', JSON.stringify({ version: 1, flow: 'simples', start: approval ? 'approve' : 'build', steps }));
    this.write('project.json', JSON.stringify({ version: 1, name: 'loja', repository: 'repo', flow: 'fluxo/flow.json', ...(base === undefined ? {} : { base }) }));
  }

  /** O ticket novo, que `check` e `run` leem. */
  ticket(after?: string, { file = 'novo.md', files = ['z.txt'] }: { file?: string; files?: string[] } = {}): void {
    this.write(file, ticket('Um ticket novo', files, { after }));
  }

  /** Uma execução escrita à mão, à espera da aprovação. `age` é a idade do primeiro evento, em segundos. */
  run(id: string, options: Run = {}): void {
    const { repo = 'repo', source = `${id}.md`, files = ['a.txt'], age = HOUR, deliver = true, raw, then = () => [] } = options;
    const base = this.head(repo, 'main');
    const from = 'refs/heads/main';
    const text = ticket(`T ${id}`, files, { delivers: true });
    const original = `originais/${id}/${source}`;
    const dir = `${RUNS}/${id}`;
    const steps = {
      approve: approve('implement'),
      implement: { kind: 'script', command: ['true'], next: { done: deliver ? 'deliver' : 'delivered' } },
      ...(deliver ? { deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } } } : {}),
    };
    this.write(original, text);
    this.write(`${dir}/ticket.md`, text);
    this.write(`${dir}/lock`, '');
    this.write(`${dir}/project.json`, `${JSON.stringify({ version: 1, name: 'loja', repository: this.path(repo), flow: this.path('fluxo-dela/flow.json') }, null, 2)}\n`);
    this.write(`${dir}/entrega.md`, `# T ${id}\n`);
    this.write(`${dir}/flow/flow.json`, JSON.stringify({ version: 1, flow: 'entrega', start: 'approve', steps }));
    if (raw !== undefined) {
      this.write(`${dir}/events.jsonl`, raw);
      return;
    }
    const events: object[] = [
      { type: 'run_created', project: 'loja', flow: 'entrega', base, from, ticket: { version: 1, sha256: sha256(text), found: {}, source: this.path(original) } },
      { type: 'asked', step: 'approve', question: 'Aprova o ticket?', options: ['approved', 'change_ticket', 'cancel'] },
      ...then({ base, from }),
    ];
    const first = CLOCK - age * 1000;
    this.write(`${dir}/events.jsonl`, events.map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: new Date(first + i * 1000).toISOString(), ...event })}\n`).join(''));
  }

  /** Uma execução com a trava segurada por outro processo, como uma que anda. */
  async walking(id: string, options: Run = {}): Promise<void> {
    this.run(id, { ...options, then: () => STARTED });
    const lock = this.path(RUNS, id, 'lock');
    this.#holders.push(spawn('flock', [lock, 'sleep', '60'], { detached: true, stdio: 'ignore' }));
    await until(() => spawnSync('flock', ['-n', lock, 'true']).status !== 0, 10);
  }

  failed(id: string, options: Run = {}): void {
    this.run(id, { ...options, then: () => [...STARTED, { type: 'failed', step: 'implement', reason: 'timeout', detail: 'passou de 1800 segundos' }] });
  }

  limited(id: string, options: Run = {}): void {
    this.run(id, { ...options, then: () => [...STARTED, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'gastou 10 dólares' }] });
  }

  cancelled(id: string, options: Run = {}): void {
    this.run(id, { ...options, then: () => [{ type: 'ended', state: 'cancelled' }] });
  }

  /** Uma entrega já feita: a branch `fix/<id>`, com um commit só sobre a base, e os eventos até o fim. */
  delivery(id: string, options: Delivery = {}): void {
    const { repo = 'repo', changes = { 'a.txt': this.text() }, review, marked = true } = options;
    const branch = `fix/${id}`;
    this.run(id, {
      ...options,
      then: ({ base, from }) => {
        const commit = this.branchOn(repo, branch, base, changes, `T ${id}\n\nMuda o texto.${marked ? `\n\nOvenbird-Run: ${id}` : ''}\n`);
        return [
          ...STARTED,
          FINISHED,
          { type: 'step_started', step: 'deliver', visit: 1, interrupted: false },
          { type: 'branching', step: 'deliver', branch, commit, base },
          { type: 'step_finished', step: 'deliver', verdict: 'done', summary: branch, data: { delivery: { branch, commit, base, from, attention: [] } } },
          { type: 'ended', state: 'delivered' },
          ...(review === undefined ? [] : [{ type: 'reviewed', result: review, text: review === 'refused' ? 'não serve' : '' }]),
        ];
      },
    });
  }

  /** Cria a branch sem tocar no índice nem na pasta aberta, como a entrega do Ovenbird faz. */
  branchOn(repo: string, branch: string, base: string, changes: Record<string, string>, message: string): string {
    const index = this.path('indice-da-entrega');
    const env = { GIT_INDEX_FILE: index };
    this.git(repo, ['read-tree', base], { env });
    for (const [name, text] of Object.entries(changes)) {
      const blob = this.git(repo, ['hash-object', '-w', '--stdin'], { input: text });
      this.git(repo, ['update-index', '--add', '--cacheinfo', `100644,${blob},${name}`], { env });
    }
    const commit = this.git(repo, ['commit-tree', this.git(repo, ['write-tree'], { env }), '-p', base], { input: message });
    this.git(repo, ['update-ref', `refs/heads/${branch}`, commit]);
    fs.rmSync(index);
    return commit;
  }

  /** O `ovenbird` de verdade, na pasta temporária. */
  cli(...args: string[]): { code: number | null; out: string[]; err: string[] } {
    const result = spawnSync(process.execPath, [CLI, ...args], { cwd: this.home, env: this.env, encoding: 'utf8', timeout: 90_000 });
    const clean = (text: string): string => text.replaceAll(`${this.home}/`, '');
    return { code: result.status, out: linesOf(clean(result.stdout)), err: linesOf(clean(result.stderr)) };
  }

  /** Troca o número da linha por N só se ele é mesmo o da linha de `after` no arquivo. */
  numbered(line: string, file = 'novo.md'): string {
    const at = fs.readFileSync(this.path(file), 'utf8').split('\n').findIndex((text) => text.startsWith('- after:')) + 1;
    return line.replace(/linha (\d+)/g, (all, number: string) => (at > 0 && Number(number) === at ? 'linha N' : all));
  }

  /** "Gravar o check": as linhas do stderr que não são avisos, e o código de saída, separados por `/`. */
  check(file = 'novo.md'): string {
    const { code, err } = this.cli('check', 'project.json', file);
    return [...err.filter((line) => !line.startsWith('aviso: ')).map((line) => this.numbered(line, file)), code].join('/');
  }

  statusOf(id: string): Status {
    const { out } = this.cli('status', id, '--json');
    return JSON.parse(out.join('\n')) as Status;
  }

  /** Roda `run` e espera a execução chamar a pessoa. */
  async start(): Promise<{ code: number | null; out: string[]; err: string[]; id?: string }> {
    const result = this.cli('run', 'project.json', 'novo.md');
    const id = result.out.at(-1) ?? '';
    if (!/^[a-z0-9]{6}$/.test(id)) return result;
    await until(() => this.statusOf(id).state === 'waiting', 60);
    return { ...result, id };
  }

  /** Quantas pastas há na pasta das execuções. */
  runs(): number {
    const root = this.path(RUNS);
    return fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }).filter((one) => one.isDirectory()).length : 0;
  }

  stop(): void {
    for (const child of this.#holders) {
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        // Já terminou.
      }
    }
  }
}

test('issue 45, critério 1: em-que-pe, uma linha por dependência, com o que está em cada passo', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  const files = ['b.txt'];
  lab.repo();
  lab.project();
  lab.run('bbbbbb', { source: '22.md', files });
  lab.limited('cccccc', { source: '23.md', files });
  lab.failed('dddddd', { source: '24.md', files });
  lab.delivery('eeeeee', { source: '25.md', files });
  lab.delivery('ffffff', { source: '26.md', files, review: 'refused' });
  lab.delivery('gggggg', { source: '27.md', files });
  lab.git('repo', ['branch', '-q', '-D', 'fix/gggggg']);
  lab.cancelled('hhhhhh', { source: '28.md', files });
  lab.ticket('#21, #22, #23, #24, #25, #26, #27, #28, hhhhhh, #29');
  await lab.walking('aaaaaa', { source: '21.md', files });
  assert.equal(lab.check(), [
    'depende de #21: execução aaaaaa (T aaaaaa), em implement',
    'depende de #22: execução bbbbbb (T bbbbbb), espera você em approve',
    'depende de #23: execução cccccc (T cccccc), parada em implement: cost_limit',
    'depende de #24: execução dddddd (T dddddd), falhou em implement',
    'depende de #25: execução eeeeee (T eeeeee), entregue em fix/eeeeee, e ainda não está na main',
    'depende de #26: execução ffffff (T ffffff), entregue em fix/ffffff, e você recusou',
    'depende de #27: execução gggggg (T gggggg), entregue, mas a branch fix/gggggg não existe mais',
    'depende de #28: nenhuma execução foi iniciada',
    'depende de hhhhhh: execução hhhhhh (T hhhhhh), cancelada',
    'depende de #29: nenhuma execução foi iniciada',
  ].join('/') + '/0');
});

test('issue 45, critério 2: ja-na-main, a entrega juntada na main dá já está na main, por issue, por nome e por squash marcado', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo('repo', 'https://github.com/Dona/Loja.git');
  lab.clone('outro', 'git@github.com:dona/loja.git');
  lab.project();
  lab.delivery('aaaaaa', { source: '25.md' });
  lab.delivery('bbbbbb', { repo: 'outro', source: '26.md', changes: { 'b.txt': lab.text() } });
  lab.git('repo', ['merge', '-q', '--no-ff', 'fix/aaaaaa', '-m', 'junta a entrega']);
  lab.markedSquash('repo', 'bbbbbb', 'b.txt');
  lab.ticket('#25, dona/loja#26, bbbbbb');
  assert.equal(lab.check(), 'depende de #25: já está na main/depende de dona/loja#26: já está na main/depende de bbbbbb: já está na main/0');
});

test('issue 45, critério 2: uma entrega recusada e outra com a branch apagada, já juntadas, dizem já está na main', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.delivery('aaaaaa', { source: '25.md', review: 'refused' });
  lab.delivery('bbbbbb', { source: '26.md', changes: { 'b.txt': lab.text() } });
  lab.markedSquash('repo', 'aaaaaa', 'a.txt');
  lab.markedSquash('repo', 'bbbbbb', 'b.txt');
  lab.git('repo', ['branch', '-q', '-D', 'fix/bbbbbb']);
  lab.ticket('#25, #26');
  assert.equal(lab.check(), 'depende de #25: já está na main/depende de #26: já está na main/0');
});

test('issue 45, critério 3: a-mais-nova, a execução mais nova, do mesmo repositório e com o original de número certo', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.repo('outro');
  lab.project();
  lab.failed('zzzzzz', { source: '25.md', age: 900 });
  lab.failed('aaaaaa', { source: '25-2.md', age: 600 });
  lab.cancelled('bbbbbb', { source: '25.md', age: 300 });
  lab.failed('cccccc', { source: '25.md', age: 200, repo: 'outro' });
  lab.failed('dddddd', { source: '125.md', age: 100 });
  lab.failed('eeeeee', { source: '25-nota.md', age: 90 });
  lab.failed('ffffff', { source: '25-2-3.md', age: 80 });
  lab.ticket('#25');
  assert.equal(lab.check(), 'depende de #25: execução aaaaaa (T aaaaaa), falhou em implement/0');
});

test('issue 45, critério 4: recusa, cada valor de after com a sua linha e o seu motivo', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo('repo', 'https://github.com/dona/loja.git');
  lab.repo('outro');
  lab.project();
  lab.run('aaaaaa', { repo: 'outro' });
  const values = ['25', '#0', 'zzzzzz', 'aaaaaa', '', '#25, x y', 'dona/outra#25', '#30', 'Dona/Loja#30'];
  const results = values.map((after) => {
    lab.ticket(after, { file: '30-2.md' });
    return lab.check('30-2.md');
  });
  const refused = (item: string) => `ticket: linha N: ## Scope: after precisa de uma issue, como #25, ou de uma execução que existe, e tem "${item}"/1`;
  assert.equal(results.join(' | '), [
    refused('25'),
    refused('#0'),
    refused('zzzzzz'),
    refused('aaaaaa'),
    refused(''),
    refused('x y'),
    'ticket: linha N: ## Scope: after só aceita uma issue deste repositório, e tem "dona/outra#25"/1',
    'ticket: linha N: ## Scope: after aponta a issue do próprio ticket: "#30"/1',
    'ticket: linha N: ## Scope: after aponta a issue do próprio ticket: "Dona/Loja#30"/1',
  ].join(' | '));
});

test('issue 45, critério 4: uma issue de outro repositório é recusada também depois de outra de mesmo número', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo('repo', 'https://github.com/dona/loja.git');
  lab.project();
  lab.ticket('#25, dona/outra#25');
  const after = lab.check();
  lab.ticket('dona/outra#25, #25');
  const reversed = lab.check();
  lab.ticket('#25, dona/loja#25');
  const same = lab.check();
  assert.equal([after, reversed, same].join(' | '), [
    'ticket: linha N: ## Scope: after só aceita uma issue deste repositório, e tem "dona/outra#25"/1',
    'ticket: linha N: ## Scope: after só aceita uma issue deste repositório, e tem "dona/outra#25"/1',
    'depende de #25: nenhuma execução foi iniciada/0',
  ].join(' | '));
});

test('issue 45, critério 5: sem-branch, uma entrega sem o passo deliver, e uma execução que não parte de uma branch', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.run('aaaaaa', { source: '25.md', deliver: false, then: () => [...STARTED, FINISHED, { type: 'ended', state: 'delivered' }] });
  lab.ticket('#25');
  const first = lab.check();
  lab.git('repo', ['checkout', '-q', '--detach']);
  lab.ticket('#26');
  const second = lab.check();
  assert.equal([first, second].join(' | '), 'não dá para saber quando #25 é juntada: a execução aaaaaa não cria uma branch/1 | não dá para saber quando #26 é juntada: esta execução não parte de uma branch/1');
});

test('issue 45, critério 5: uma base que não é branch recusa a dependência, e a branch main não', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project({ base: lab.head('repo') });
  lab.ticket('#26');
  const refused = lab.check();
  lab.project();
  lab.ticket('#26');
  const fine = lab.check();
  assert.equal([refused, fine].join(' | '), 'não dá para saber quando #26 é juntada: esta execução não parte de uma branch/1 | depende de #26: nenhuma execução foi iniciada/0');
});

test('issue 45, critério 5: uma execução ilegível é recusada pelo nome, e não é achada pela issue', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.run('aaaaaa', { source: '25.md', raw: '{isto não é JSON\n' });
  lab.ticket('aaaaaa');
  const named = lab.check();
  lab.ticket('#25');
  const byIssue = lab.check();
  assert.ok(named.startsWith('não dá para saber quando aaaaaa é juntada: a execução aaaaaa não pode ser lida: ') && named.endsWith('/1'), named);
  assert.equal(byIssue, 'depende de #25: nenhuma execução foi iniciada/0');
});

test('issue 45, critério 6: qualquer-fluxo, sem aprovação o after é conferido, e a recusa não cria a execução', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project({ approval: false });
  lab.ticket('#25');
  const first = lab.check();
  lab.ticket('x');
  const run = lab.cli('run', 'project.json', 'novo.md');
  const refused = [run.err.map((line) => lab.numbered(line)).join('/'), run.out.length, run.code, lab.runs()].join(' | ');
  assert.equal([first, refused].join(' | '), 'depende de #25: nenhuma execução foi iniciada/0 | ticket: linha N: ## Scope: after precisa de uma issue, como #25, ou de uma execução que existe, e tem "x" | 0 | 1 | 0');
});

test('issue 45, critério 7: na-aprovacao, as linhas aparecem no status, e o status --json traz o after', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.ticket('#25');
  const started = await lab.start();
  assert.ok(started.id !== undefined, started.err.join(' / '));
  const id = started.id;
  const shown = (): string => lab.cli('status', id).out.filter((line) => line.startsWith('depende de ')).join('/');
  const before = shown();
  lab.failed('aaaaaa', { source: '25.md', files: ['b.txt'] });
  const now = shown();
  const after = JSON.stringify(lab.statusOf(id).ticket?.after);
  assert.equal([started.err.map((line) => lab.numbered(line)).join('/'), started.out.length, before, now, after].join(' | '), 'depende de #25: nenhuma execução foi iniciada | 1 | depende de #25: nenhuma execução foi iniciada | depende de #25: execução aaaaaa (T aaaaaa), falhou em implement | [{"on":"#25","run":"aaaaaa","text":"execução aaaaaa (T aaaaaa), falhou em implement"}]');
});

test('issue 45, critério 7: uma execução apagada depois de ser achada aparece como não dá para conferir, e o status segue', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.run('aaaaaa', { source: '25.md' });
  lab.ticket('aaaaaa');
  const started = await lab.start();
  assert.ok(started.id !== undefined, started.err.join(' / '));
  fs.rmSync(lab.path(RUNS, 'aaaaaa'), { recursive: true, force: true });
  const status = lab.cli('status', started.id);
  assert.equal(status.code, 0);
  assert.ok(status.out.includes('depende de aaaaaa: não deu para conferir: a execução aaaaaa não existe mais'), status.out.join(' / '));
  assert.ok(status.out.length > 1, status.out.join(' / '));
});

test('issue 45, critério 8: ticket-novo, uma resposta com after recusado não grava a versão', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.ticket('#25');
  const started = await lab.start();
  assert.ok(started.id !== undefined, started.err.join(' / '));
  const id = started.id;
  lab.ticket('x');
  const answered = lab.cli('answer', id, 'change_ticket');
  assert.equal([answered.code, lab.numbered(answered.err[0] ?? ''), lab.statusOf(id).ticket?.version].join(' | '), '1 | ticket: linha N: ## Scope: after precisa de uma issue, como #25, ou de uma execução que existe, e tem "x" | 1');
});

test('issue 45, critério 8: uma resposta cujo after aponta a própria execução é recusada, e a versão não muda', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.ticket('#25');
  const started = await lab.start();
  assert.ok(started.id !== undefined, started.err.join(' / '));
  const id = started.id;
  lab.ticket(id);
  const answered = lab.cli('answer', id, 'change_ticket');
  assert.equal(answered.code, 1);
  assert.ok(answered.err.some((line) => line.includes(`after aponta a issue do próprio ticket: "${id}"`)), answered.err.join(' / '));
  assert.equal(lab.statusOf(id).ticket?.version, 1);
});

test('issue 45, critério 9: sem-aviso-de-arquivo, a execução que o ticket põe em after não gera aviso', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.run('aaaaaa', { source: '25.md', files: ['a.txt'] });
  lab.delivery('bbbbbb', { source: '26.md', files: ['a.txt'] });
  lab.run('cccccc', { source: '27.md', files: ['a.txt'] });
  lab.ticket('#25, bbbbbb', { files: ['a.txt'] });
  const { code, err } = lab.cli('check', 'project.json', 'novo.md');
  const warned = err.filter((line) => line.startsWith('aviso: ')).map((line) => /execução ([a-z0-9]{6})(?![a-z0-9])/.exec(line)?.[1] ?? line);
  assert.equal([...warned, code].join(' '), 'cccccc 0');
});

test('issue 45, critério 10: nao-muda-o-resto, um ticket sem after segue como antes', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.ticket();
  const { code, err, out } = lab.cli('check', 'project.json', 'novo.md');
  assert.equal([code, err.join(' / '), out.at(-1)].join('/'), '0//válido');
});

test('issue 45, critério 1: um item repetido vale uma vez, e fica o primeiro escrito', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo('repo', 'https://github.com/dona/loja.git');
  lab.project();
  lab.ticket('dona/loja#25, #25');
  assert.equal(lab.check(), 'depende de dona/loja#25: nenhuma execução foi iniciada/0');
});

test('issue 45, critério 1: uma entrega feita em outro clone aparece como ainda não juntada, e não como branch apagada', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo('repo', 'https://github.com/dona/loja.git');
  lab.clone('outro', 'https://github.com/dona/loja.git');
  lab.project();
  lab.delivery('bbbbbb', { repo: 'outro', source: '26.md', changes: { 'b.txt': lab.text() } });
  lab.ticket('#26');
  const here = 'depende de #26: execução bbbbbb (T bbbbbb), entregue em fix/bbbbbb, e ainda não está na main/0';
  assert.equal(lab.check(), here);
  lab.git('outro', ['merge', '-q', '--no-ff', 'fix/bbbbbb', '-m', 'junta no outro']);
  assert.equal(lab.check(), here);
  lab.git('outro', ['branch', '-q', '-D', 'fix/bbbbbb']);
  assert.equal(lab.check(), 'depende de #26: execução bbbbbb (T bbbbbb), entregue, mas a branch fix/bbbbbb não existe mais/0');
});

test('issue 45, critério 2: com a pasta do repositório dela apagada, a entrega já juntada segue dita como juntada, e as outras não somem', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo('repo', 'https://github.com/dona/loja.git');
  lab.clone('outro', 'https://github.com/dona/loja.git');
  lab.project();
  const b = { 'b.txt': lab.text() };
  lab.delivery('aaaaaa', { repo: 'outro', source: '25.md', age: 100 });
  lab.failed('eeeeee', { source: '25.md', age: 900 });
  lab.delivery('bbbbbb', { repo: 'outro', source: '26.md', changes: b });
  lab.failed('cccccc', { source: '27.md', age: 900 });
  lab.failed('dddddd', { repo: 'outro', source: '27.md', age: 100 });
  lab.cancelled('ffffff', { repo: 'outro', source: '28.md' });
  lab.markedSquash('repo', 'aaaaaa', 'a.txt');
  fs.rmSync(lab.path('outro'), { recursive: true });
  lab.ticket('#25, aaaaaa, #26, bbbbbb, #27, ffffff');
  assert.equal(lab.check(), [
    'depende de #25: já está na main',
    'depende de aaaaaa: já está na main',
    'depende de #26: nenhuma execução foi achada neste repositório; a bbbbbb (T bbbbbb) é de um que não existe mais',
    'depende de bbbbbb: execução bbbbbb (T bbbbbb), de um repositório que não existe mais',
    'depende de #27: execução cccccc (T cccccc), falhou em implement',
    'depende de ffffff: execução ffffff (T ffffff), cancelada', '0',
  ].join('/'));
});

test('issue 45, critério 3: uma execução de outro repositório não conta, e apagar a pasta dele não recusa o ticket', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo('repo', 'https://github.com/dona/loja.git');
  lab.repo('alheio', 'https://github.com/outra/coisa.git');
  lab.project();
  lab.run('aaaaaa', { repo: 'alheio', source: '25.md', deliver: false, then: () => [...STARTED, FINISHED, { type: 'ended', state: 'delivered' }] });
  lab.ticket('#25');
  assert.equal(lab.check(), 'depende de #25: nenhuma execução foi iniciada/0');
  fs.rmSync(lab.path('alheio'), { recursive: true });
  assert.equal(lab.check(), 'depende de #25: nenhuma execução foi achada neste repositório; a aaaaaa (T aaaaaa) é de um que não existe mais/0');
  lab.ticket('aaaaaa');
  assert.equal(lab.check(), 'não dá para saber quando aaaaaa é juntada: a execução aaaaaa não cria uma branch/1');
});

test('issue 45, critério 1: o nome da branch de partida vai limpo para a tela', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.delivery('aaaaaa', { source: '25.md' });
  lab.git('repo', ['checkout', '-q', '-b', 'x\u009by']);
  lab.ticket('#25');
  const line = lab.check();
  assert.ok(line.includes('e ainda não está na x') && !line.includes('\u009b'), JSON.stringify(line));
});

test('issue 45, critério 6: sem aprovação, um after que a leitura não pega é recusado pelo comando', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project({ approval: false });
  lab.ticket();
  fs.appendFileSync(lab.path('novo.md'), '- after #25\n');
  const run = lab.cli('run', 'project.json', 'novo.md');
  assert.match(run.err.join('/'), /^ticket: linha \d+: ## Scope: after aparece uma vez só/);
  assert.deepEqual([run.code, run.out.length, lab.runs()], [1, 0, 0]);
});

test('issue 45, critério 8: uma resposta com uma dependência que não dá para saber quando é juntada não grava a versão', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.project();
  lab.run('aaaaaa', { source: '25.md', deliver: false, then: () => [...STARTED, FINISHED, { type: 'ended', state: 'delivered' }] });
  lab.ticket('#26');
  const started = await lab.start();
  assert.ok(started.id !== undefined, started.err.join(' / '));
  lab.ticket('#25');
  const answered = lab.cli('answer', started.id, 'change_ticket');
  assert.equal([answered.code, answered.err[0], lab.statusOf(started.id).ticket?.version].join(' | '), '1 | não dá para saber quando #25 é juntada: a execução aaaaaa não cria uma branch | 1');
});
