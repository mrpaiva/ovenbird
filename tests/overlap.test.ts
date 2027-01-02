import { type ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commonFiles, isSamePlace } from '../src/parallel/overlap.ts';
import { CLI, World } from './world.ts';

// Os casos desta issue montam à mão as execuções, os clones e as entregas, numa pasta temporária só do teste.
const RUNS = '.local/state/ovenbird/runs';
const CLOCK = Date.UTC(2026, 11, 1, 12);
const STARTED = [
  { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
  { type: 'step_started', step: 'implement', visit: 1, interrupted: false },
];
const approve = (next: string) => ({ kind: 'person', question: 'Aprova o ticket?', approves: 'ticket', next: { approved: next, change_ticket: 'approve', cancel: 'cancelled' } });
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const lines = (): string => Array.from({ length: 12 }, (_, i) => `l${i + 1}\n`).join('');

function ticket(title: string, files: string[] | null, { delivers = false, scope }: { delivers?: boolean; scope?: string } = {}): string {
  return [
    `# ${title}`, '', '**Kind**: feature', '', '## Problem', '', 'O texto está velho.', '',
    '## Criteria', '', '1. The system SHALL mostrar o texto novo', '',
    '## Cases', '', '### mostra', '', '- criterion: 1', '- level: command', '- action: ler o texto', '- expected: `novo`', '- uses: none', '',
    ...(delivers ? ['## Delivery', '', `- title: ${title}`, '- changes: O texto muda.', '- check: abra o texto e leia.', ''] : []),
    ...(scope !== undefined ? [scope] : files === null ? [] : ['## Scope', '', `- files: ${files.join(', ')}`, '- risk: none', '']),
  ].join('\n');
}

type Ctx = { base: string; from: string };
type Options = {
  repo?: string; base?: string; files?: string[] | null; second?: string[]; source?: string; from?: string; deliver?: boolean;
  raw?: string; scope?: string; then?: (ctx: Ctx) => object[];
  changes?: Record<string, string>; review?: 'accepted' | 'refused'; marked?: boolean;
};

/** Um mundo de casos: repositórios, clones, execuções escritas à mão e entregas, todos dentro do `World` do teste. */
class Lab {
  readonly home: string;
  readonly env: NodeJS.ProcessEnv;
  #texts = 0;
  #clock = CLOCK;
  #holders: ChildProcess[] = [];
  readonly world: World;

  constructor(world: World) {
    this.world = world;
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

  git(repo: string, args: string[], { input, env = {} }: { input?: string; env?: Record<string, string> } = {}): string {
    const date = `${(this.#clock += 1000) / 1000} +0000`;
    const who = { GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_AUTHOR_DATE: date, GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com', GIT_COMMITTER_DATE: date };
    return execFileSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', ...args], {
      cwd: this.path(repo), env: { ...this.env, ...who, ...env }, input: input ?? '', encoding: 'utf8',
    }).trim();
  }

  head(repo: string, ref = 'HEAD'): string {
    return this.git(repo, ['rev-parse', ref]);
  }

  repo(name = 'repo'): void {
    fs.mkdirSync(this.path(name), { recursive: true });
    this.git(name, ['init', '-q', '-b', 'main']);
    const files = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((one) => [`${one}.txt`, `${one}\n`]));
    this.commit(name, { ...files, 'longo.txt': lines() }, 'primeiro commit');
  }

  clone(name: string, origin?: string): void {
    this.git('.', ['clone', '-q', this.path('repo'), name]);
    if (origin !== undefined) this.git(name, ['remote', 'set-url', 'origin', origin]);
  }

  commit(repo: string, files: Record<string, string>, message: string): string {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(this.path(repo, name), text);
    this.git(repo, ['add', '--', ...Object.keys(files)]);
    this.git(repo, ['commit', '-q', '-m', message]);
    return this.head(repo);
  }

  /** Outro conteúdo para o arquivo da entrega, com a linha da execução sozinha na mensagem: é o squash marcado. */
  markedSquash(repo: string, id: string, file: string): void {
    this.commit(repo, { [file]: this.text() }, `T ${id} (#7)\n\nCom um ajuste à mão.\n\nOvenbird-Run: ${id}`);
  }

  project({ files = ['a.txt'], base, approval = true }: { files?: string[]; base?: string; approval?: boolean } = {}): void {
    const build = { kind: 'script', command: ['true'], next: { done: 'delivered' } };
    const steps = approval ? { approve: approve('build'), build } : { build };
    this.write('fluxo/flow.json', JSON.stringify({ version: 1, flow: 'simples', start: approval ? 'approve' : 'build', steps }));
    this.write('project.json', JSON.stringify({ version: 1, name: 'loja', repository: 'repo', flow: 'fluxo/flow.json', ...(base === undefined ? {} : { base }) }));
    this.write('novo.md', ticket('Um ticket novo', files));
  }

  /** Uma execução escrita à mão, à espera da aprovação, com o `ticket.md`, a trava e os eventos. */
  run(id: string, options: Options = {}): void {
    const { repo = 'repo', source = `${id}.md`, from = 'refs/heads/main', deliver = true, raw, scope, then = () => [] } = options;
    const files = options.files === undefined ? ['a.txt'] : options.files;
    const base = options.base ?? this.head(repo, 'main');
    const dir = path.join(RUNS, id);
    const text = ticket(`T ${id}`, files, { delivers: true, scope });
    const steps = {
      approve: approve('implement'),
      implement: { kind: 'script', command: ['true'], next: { done: deliver ? 'deliver' : 'delivered' } },
      ...(deliver ? { deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } } } : {}),
    };
    this.write(source, text);
    this.write(`${dir}/ticket.md`, text);
    this.write(`${dir}/lock`, '');
    this.write(`${dir}/project.json`, `${JSON.stringify({ version: 1, name: 'loja', repository: this.path(repo), flow: this.path('fluxo-dela/flow.json') }, null, 2)}\n`);
    this.write(`${dir}/entrega.md`, `# T ${id}\n`);
    this.write(`${dir}/flow/flow.json`, JSON.stringify({ version: 1, flow: 'entrega', start: 'approve', steps }));
    if (raw !== undefined) {
      this.write(`${dir}/events.jsonl`, raw);
      return;
    }
    const asked = { type: 'asked', step: 'approve', question: 'Aprova o ticket?', options: ['approved', 'change_ticket', 'cancel'] };
    const events: object[] = [
      { type: 'run_created', project: 'loja', flow: 'entrega', base, from, ticket: { version: 1, sha256: sha256(text), found: {}, source: this.path(source) } },
      asked,
    ];
    if (options.second !== undefined) {
      const newer = ticket(`T ${id}`, options.second, { delivers: true });
      this.write(`${dir}/ticket-2.md`, newer);
      events.push({ type: 'answered', step: 'approve', verdict: 'change_ticket', text: '', ticket: { version: 2, sha256: sha256(newer), found: {} } }, asked);
    }
    events.push(...then({ base, from }));
    const start = CLOCK - 3_600_000;
    this.write(`${dir}/events.jsonl`, events.map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: new Date(start + i * 1000).toISOString(), ...event })}\n`).join(''));
  }

  /** Uma execução com a trava segurada por outro processo, como uma que anda. */
  async walking(id: string): Promise<void> {
    this.run(id, { then: () => STARTED });
    const lock = this.path(RUNS, id, 'lock');
    this.#holders.push(spawn('flock', [lock, 'sleep', '60'], { detached: true, stdio: 'ignore' }));
    for (let i = 0; i < 100 && spawnSync('flock', ['-n', lock, 'true']).status === 0; i++) await sleep(100);
  }

  failed(id: string): void {
    this.run(id, { then: () => [...STARTED, { type: 'failed', step: 'implement', reason: 'timeout', detail: 'passou de 1800 segundos' }] });
  }

  limited(id: string): void {
    this.run(id, { then: () => [...STARTED, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'gastou 10 dólares' }] });
  }

  cancelled(id: string, options: Options = {}): void {
    this.run(id, { ...options, then: () => [{ type: 'ended', state: 'cancelled' }] });
  }

  /** Uma entrega já feita: a branch `fix/<id>` com um commit só sobre a base, e os eventos até o fim. */
  delivery(id: string, options: Options = {}): string {
    const { repo = 'repo', changes = { 'a.txt': this.text() }, review, marked = true } = options;
    const branch = `fix/${id}`;
    let commit = '';
    this.run(id, {
      ...options,
      then: ({ base, from }) => {
        commit = this.branchOn(repo, branch, base, changes, `T ${id}\n\nMuda o texto.${marked ? `\n\nOvenbird-Run: ${id}` : ''}\n`);
        return [
          ...STARTED,
          { type: 'step_finished', step: 'implement', verdict: 'done' },
          { type: 'step_started', step: 'deliver', visit: 1, interrupted: false },
          { type: 'branching', step: 'deliver', branch, commit, base },
          { type: 'step_finished', step: 'deliver', verdict: 'done', summary: branch, data: { delivery: { branch, commit, base, from, attention: [] } } },
          { type: 'ended', state: 'delivered' },
          ...(review === undefined ? [] : [{ type: 'reviewed', result: review, text: review === 'refused' ? 'não serve' : '' }]),
        ];
      },
    });
    return commit;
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

  cli(args: string[], env: NodeJS.ProcessEnv = this.env): { code: number | null; out: string[]; err: string[] } {
    const result = spawnSync(process.execPath, [CLI, ...args], { cwd: this.home, env, encoding: 'utf8', timeout: 90_000 });
    const split = (text: string): string[] => text.replaceAll(`${this.home}/`, '').split('\n').filter((line, i, all) => line !== '' || i < all.length - 1);
    return { code: result.status, out: split(result.stdout), err: split(result.stderr) };
  }

  /** As linhas do stderr, a última do stdout e o código de saída, separados por `/`. */
  warnings(file = 'novo.md'): string {
    const { code, out, err } = this.cli(['check', 'project.json', file]);
    return [...err, out.at(-1) ?? '', code].join('/');
  }

  /** Só o identificador de cada linha do stderr: uma linha sem ele aparece inteira, e um código que não é 0 também. */
  names(): string {
    const { code, err } = this.cli(['check', 'project.json', 'novo.md']);
    const found = err.map((line) => /execução ([a-z0-9]{6})(?![a-z0-9])/.exec(line)?.[1] ?? line);
    return [...(found.length === 0 ? ['nenhum'] : found), ...(code === 0 ? [] : [`saiu com ${code}`])].join(' ');
  }

  /** O caminho, o tamanho e a data de cada arquivo do `repo`, com o `.git`, e da pasta das execuções. */
  snapshot(): string {
    return ['repo', RUNS].flatMap((dir) => fs.readdirSync(this.path(dir), { recursive: true, encoding: 'utf8' }).sort().flatMap((name) => {
      const stat = fs.lstatSync(this.path(dir, name), { bigint: true });
      return stat.isDirectory() ? [] : [`${dir}/${name} ${stat.size} ${stat.mtimeNs}`];
    })).join('\n');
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

const NOTHING = 'nenhum';

test('issue 42, critério 1: nao-encerradas avisa de cada execução não encerrada que prevê um arquivo em comum', async (t) => {
  const lab = new Lab(new World(t));
  t.after(() => lab.stop());
  lab.repo();
  lab.repo('alheio');
  lab.project();
  lab.run('aaaaaa');
  await lab.walking('bbbbbb');
  lab.failed('cccccc');
  lab.limited('dddddd');
  lab.cancelled('eeeeee');
  lab.run('ffffff', { files: ['b.txt', 'a.txt.bak'] });
  lab.run('gggggg', { second: ['b.txt'] });
  lab.run('hhhhhh', { files: ['b.txt'], second: ['a.txt'] });
  lab.run('iiiiii', { repo: 'alheio' });
  const line = (id: string): string => `aviso: a execução ${id} também mexe em a.txt, e ainda não terminou; a que for entregue depois pode dar conflito ou precisar de outra prova`;
  assert.equal(lab.warnings(), [line('aaaaaa'), line('bbbbbb'), line('cccccc'), line('dddddd'), line('hhhhhh'), 'válido', '0'].join('/'));
});

test('issue 42, critério 2: entrega avisa de quem prevê um arquivo que ela já mudou e não foi juntada', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project({ files: ['c.txt', 'ação.txt'] });
  lab.delivery('aaaaaa', { files: ['c.txt'], changes: { 'ação.txt': lab.text() } });
  lab.delivery('bbbbbb', { files: ['ação.txt', 'c.txt'], changes: { 'a.txt': lab.text() } });
  assert.equal(lab.warnings(), 'aviso: a entrega fix/aaaaaa, da execução aaaaaa, já mexe em ação.txt e ainda não foi juntada; este trabalho parte sem ela/válido/0');
});

test('issue 42, critério 3: quantos-arquivos lista até 3 arquivos em comum, na ordem do ticket, e conta o resto', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project({ files: ['e.txt', 'd.txt', 'c.txt', 'b.txt', 'a.txt'] });
  lab.run('aaaaaa', { files: ['a.txt', 'b.txt', 'c.txt'] });
  lab.run('bbbbbb', { files: ['a.txt', 'b.txt', 'c.txt', 'd.txt'] });
  lab.run('cccccc', { files: ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt'] });
  const line = (id: string, names: string): string => `aviso: a execução ${id} também mexe em ${names}, e ainda não terminou; a que for entregue depois pode dar conflito ou precisar de outra prova`;
  assert.equal(lab.warnings(), [
    line('aaaaaa', 'c.txt, b.txt, a.txt'), line('bbbbbb', 'd.txt, c.txt, b.txt e mais 1'), line('cccccc', 'e.txt, d.txt, c.txt e mais 2'), 'válido', '0',
  ].join('/'));
});

test('issue 42, critério 4: sem-scope avisa de quem não tem ## Scope, deste ticket ou da execução', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  lab.run('aaaaaa', { files: null, source: 'tickets-a.md' });
  lab.run('bbbbbb', { files: ['b.txt'] });
  lab.delivery('cccccc', { files: null });
  const first = lab.warnings();
  lab.write('sem.md', ticket('Um ticket novo', null));
  const second = lab.warnings('sem.md');
  assert.equal(`${first}//${second}`, [
    'aviso: não dá para saber se este ticket e a execução aaaaaa mexem nos mesmos arquivos: falta ## Scope em tickets-a.md',
    'aviso: a entrega fix/cccccc, da execução cccccc, já mexe em a.txt e ainda não foi juntada; este trabalho parte sem ela',
    'válido', '0',
  ].join('/') + '//' + [
    'aviso: não dá para saber se este ticket e a execução aaaaaa mexem nos mesmos arquivos: falta ## Scope em sem.md',
    'aviso: não dá para saber se este ticket e a execução bbbbbb mexem nos mesmos arquivos: falta ## Scope em sem.md',
    'aviso: não dá para saber se este ticket e a execução cccccc mexem nos mesmos arquivos: falta ## Scope em sem.md',
    'válido', '0',
  ].join('/'));
});

test('issue 42, critério 4: um ## Scope que não passa na conferência conta como falta', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  // Sem `risk`: a linha não passa na conferência do ticket.
  lab.run('aaaaaa', { scope: '## Scope\n\n- files: a.txt\n' });
  const [line] = lab.cli(['check', 'project.json', 'novo.md']).err;
  assert.match(line!, /^aviso: não dá para saber se este ticket e a execução aaaaaa mexem nos mesmos arquivos: falta ## Scope em .*aaaaaa\.md$/);
});

test('issue 42, critério 5: juntadas não avisa de entrega que já está na base, por merge, por mesma mudança, ou por squash marcado', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  const base = lab.head('repo');
  lab.project({ base, files: ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'longo.txt'] });
  const same = lab.text();
  lab.delivery('aaaaaa', { base });
  lab.delivery('bbbbbb', { base, files: ['b.txt'], changes: { 'b.txt': same } });
  lab.delivery('cccccc', { base, files: ['longo.txt'], changes: { 'longo.txt': lines().replace('l6', 'novo') } });
  lab.delivery('dddddd', { base, files: ['c.txt'], changes: { 'c.txt': lab.text() } });
  lab.delivery('eeeeee', { base, files: ['d.txt'], changes: { 'd.txt': lab.text() } });
  lab.git('repo', ['merge', '-q', '--no-ff', '-m', 'junta a primeira', 'fix/aaaaaa']);
  lab.commit('repo', { 'b.txt': same }, 'muda o b');
  lab.commit('repo', { 'b.txt': lab.text() }, 'muda o b de novo');
  lab.commit('repo', { 'longo.txt': lines().replace('l4', 'outro') }, 'troca a quarta linha');
  lab.commit('repo', { 'longo.txt': lines().replace('l4', 'outro').replace('l6', 'novo') }, 'troca a sexta linha');
  lab.markedSquash('repo', 'dddddd', 'c.txt');
  lab.commit('repo', { 'd.txt': lab.text() }, 'cita a execução eeeeee');
  assert.equal(lab.names(), 'eeeeee');
});

test('issue 42, critério 5: a branch de partida conta só a que a execução usa, e não outra que tenha o commit', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  lab.git('repo', ['branch', 'velha']);
  const commit = lab.delivery('aaaaaa', { from: 'refs/heads/velha' });
  lab.git('repo', ['branch', 'lateral', commit]);
  const before = lab.names();
  lab.git('repo', ['branch', '-f', 'velha', commit]);
  assert.equal(`${before} ${lab.names()}`, `aaaaaa ${NOTHING}`);
});

test('issue 42, critério 5: base-ja-tem reconhece a entrega que já saiu para a base de um clone do mesmo GitHub', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.git('repo', ['remote', 'add', 'origin', 'https://github.com/Dona/Loja.git']);
  lab.clone('outro', 'git@github.com:dona/loja.git');
  lab.project();
  lab.delivery('aaaaaa', { repo: 'outro' });
  const before = lab.names();
  lab.markedSquash('repo', 'aaaaaa', 'a.txt');
  assert.equal(`${before} ${lab.names()}`, `aaaaaa ${NOTHING}`);
});

test('issue 42, critério 6: fora-da-conta deixa de fora a recusada, a de branch apagada e a de fluxo sem entrega', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  lab.delivery('aaaaaa', { review: 'refused' });
  lab.delivery('bbbbbb');
  lab.git('repo', ['branch', '-D', 'fix/bbbbbb']);
  lab.delivery('cccccc', { review: 'accepted' });
  lab.run('dddddd', {
    deliver: false,
    then: () => [...STARTED, { type: 'step_finished', step: 'implement', verdict: 'done' }, { type: 'ended', state: 'delivered' }],
  });
  assert.equal(lab.names(), 'cccccc');
});

test('issue 42, critério 7: mesmo-repositorio junta as pastas do git e os GitHub iguais, e só elas', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.git('repo', ['remote', 'add', 'origin', 'https://github.com/Dona/Loja.git']);
  lab.clone('c1', 'git@github.com:dona/loja.git');
  lab.clone('c2', 'https://github.com/dona/loja-2.git');
  lab.clone('c3', 'https://gitlab.com/dona/loja.git');
  lab.git('repo', ['worktree', 'add', '--detach', lab.path('arvore-d')]);
  lab.project();
  lab.run('aaaaaa', { repo: 'c1' });
  lab.run('bbbbbb', { repo: 'c2' });
  lab.run('cccccc', { repo: 'c3' });
  lab.run('dddddd', { repo: 'arvore-d' });
  assert.equal(lab.names(), 'aaaaaa dddddd');
});

test('issue 42, critério 8: nao-da-para-ler avisa do que não dá para comparar e segue com as outras', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.clone('velho');
  lab.project();
  lab.run('aaaaaa', { repo: 'velho' });
  lab.delivery('bbbbbb', { repo: 'velho' });
  lab.cancelled('dddddd', { repo: 'velho' });
  lab.run('cccccc');
  lab.run('eeeeee', { raw: 'x\ny\n' });
  fs.renameSync(lab.path('velho'), lab.path('velho-sumiu'));
  assert.equal(lab.warnings(), [
    'aviso: não deu para comparar com a execução aaaaaa: o repositório dela não existe mais',
    'aviso: a execução cccccc também mexe em a.txt, e ainda não terminou; a que for entregue depois pode dar conflito ou precisar de outra prova',
    'aviso: não deu para comparar com a execução eeeeee: linha 1 de events.jsonl é ilegível',
    'válido', '0',
  ].join('/'));
});

test('issue 42, critério 8: uma cópia do ticket alterada não é comparada e diz por quê', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  lab.run('aaaaaa');
  lab.write(`${RUNS}/aaaaaa/ticket.md`, 'mudado à mão\n');
  const [line] = lab.cli(['check', 'project.json', 'novo.md']).err;
  assert.match(line!, /^aviso: não deu para comparar com a execução aaaaaa: a cópia da versão 1 do ticket foi alterada: /);
});

test('issue 42, critério 9: run-comeca avisa, segue e começa a execução como antes', async (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  lab.run('aaaaaa');
  const { code, out, err } = lab.cli(['run', 'project.json', 'novo.md']);
  const id = out.at(-1) ?? '';
  let state = 'sem execução';
  if (/^[a-z0-9]{6}$/.test(id)) {
    for (let i = 0; i < 300 && state !== 'waiting'; i++) {
      const answer = lab.cli(['status', id, '--json']);
      state = answer.code === 0 ? JSON.parse(answer.out.join('\n')).state : answer.err.join(' ');
      if (state !== 'waiting') await sleep(100);
    }
  }
  assert.equal([...err, out.length, code, state].join('/'), 'aviso: a execução aaaaaa também mexe em a.txt, e ainda não terminou; a que for entregue depois pode dar conflito ou precisar de outra prova/1/0/waiting');
});

test('issue 42, critério 9: so-le não grava nada no repositório nem nas execuções', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  lab.delivery('aaaaaa');
  lab.commit('repo', { 'b.txt': lab.text() }, 'muda o b');
  const before = lab.snapshot();
  const names = lab.names();
  assert.equal(`${names} ${lab.snapshot() === before}`, 'aaaaaa true');
});

test('issue 42, critério 1: sem aprovação no fluxo, nem o ticket novo nem as execuções geram aviso', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project({ approval: false });
  lab.run('aaaaaa');
  assert.equal(lab.warnings(), 'válido/0');
});

test('issue 42, critério 3: exatamente 3 e exatamente 4 arquivos em comum, na ordem de quem planeja', () => {
  assert.deepEqual(commonFiles(['a', 'b', 'c', 'd', 'e'], ['b', 'c', 'd', 'x']), ['b', 'c', 'd']);
  assert.deepEqual(commonFiles(['a', 'b', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'x']), ['a', 'b', 'c', 'd']);
  assert.deepEqual(commonFiles(['e', 'd', 'c', 'b', 'a'], ['a', 'b', 'c', 'd', 'e']), ['e', 'd', 'c', 'b', 'a']);
  assert.deepEqual(commonFiles(['a', 'b'], ['c']), []);
});

test('issue 42, critério 7: isSamePlace junta a mesma pasta do git ou o mesmo GitHub, e nada mais', () => {
  assert.equal(isSamePlace({ repository: 'x', common: '/g' }, { repository: 'y', common: '/g' }), true);
  assert.equal(isSamePlace({ repository: 'x', common: '/g', slug: 'github.com/dona/loja' }, { repository: 'y', common: '/h', slug: 'github.com/dona/loja' }), true);
  assert.equal(isSamePlace({ repository: 'x', common: '/g', slug: 'github.com/dona/loja' }, { repository: 'y', common: '/h', slug: 'github.com/dona/loja-2' }), false);
  assert.equal(isSamePlace({ repository: 'x', common: '/g' }, { repository: 'y', common: '/h' }), false);
});

test('issue 42, critério 6: uma entrega já no commit de partida, sem linha da execução, não avisa', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  const commit = lab.delivery('aaaaaa', { marked: false });
  lab.git('repo', ['merge', '-q', '--ff-only', 'fix/aaaaaa']);
  assert.equal(lab.head('repo'), commit);
  assert.equal(lab.names(), NOTHING);
});

test('issue 42, critério 7: um git que recusa --attr-source ainda reconhece a entrega juntada pela linha da execução', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  lab.delivery('aaaaaa', { marked: false });
  lab.markedSquash('repo', 'aaaaaa', 'a.txt');
  const fake = lab.path('git-falso');
  fs.mkdirSync(fake);
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  fs.writeFileSync(path.join(fake, 'git'), `#!/bin/sh\nfor a in "$@"; do case "$a" in --attr-source=*) echo "unknown option" >&2; exit 129;; esac; done\nexec ${real} "$@"\n`, { mode: 0o755 });
  const env = { ...lab.env, PATH: `${fake}:${path.dirname(process.execPath)}:${process.env.PATH}` };
  const { err, code } = lab.cli(['check', 'project.json', 'novo.md'], env);
  assert.deepEqual(err, []);
  assert.equal(code, 0);
});

test('issue 42, critério 8: nenhuma pasta ovenbird-overlap sobra depois da conferência', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  lab.delivery('aaaaaa');
  const tmp = lab.path('tmp-do-teste');
  fs.mkdirSync(tmp);
  lab.cli(['check', 'project.json', 'novo.md'], { ...lab.env, TMPDIR: tmp });
  assert.deepEqual(fs.readdirSync(tmp).filter((name) => name.startsWith('ovenbird-overlap-')), []);
});

test('issue 42, critério 9: com 10 entregas sem arquivo em comum, há um só for-each-ref e nenhum log, cherry ou merge-tree', (t) => {
  const lab = new Lab(new World(t));
  lab.repo();
  lab.project();
  for (let i = 1; i <= 10; i++) lab.delivery(`k0000${i % 10}x`.slice(0, 6), { changes: { 'b.txt': lab.text() } });
  const fake = lab.path('git-espiao');
  fs.mkdirSync(fake);
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const logFile = lab.path('argumentos.txt');
  fs.writeFileSync(path.join(fake, 'git'), `#!/bin/sh\necho "$*" >> ${logFile}\nexec ${real} "$@"\n`, { mode: 0o755 });
  const env = { ...lab.env, PATH: `${fake}:${path.dirname(process.execPath)}:${process.env.PATH}` };
  const { err } = lab.cli(['check', 'project.json', 'novo.md'], env);
  assert.deepEqual(err, []);
  const calls = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean);
  const verbs = (name: string): number => calls.filter((line) => line.split(' ').includes(name)).length;
  assert.equal(calls.filter((line) => line.split(' ').includes('for-each-ref')).length, 1);
  assert.equal(verbs('log') + verbs('cherry') + verbs('merge-tree'), 0);
});
