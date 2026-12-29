import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { World } from './world.ts';

// Os casos da issue 43 montam à mão as execuções, os repositórios e as entregas, numa pasta temporária só do teste.
const RUNS = '.local/state/ovenbird/runs';
const CLOCK = Date.UTC(2026, 11, 1, 12);
const STARTED = [
  { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
  { type: 'step_started', step: 'implement', visit: 1, interrupted: false },
];
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const attention = (out: string): string[] => out.split('\n').filter((line) => line.startsWith('atenção: '));
const notices = (out: string): string[] => out.split('\n').filter((line) => line.startsWith('aviso: '));
const DROP = (name: string): string => `atenção: a entrega fix/${name}`;

function ticket(title: string): string {
  return [
    `# ${title}`, '', '**Kind**: feature', '', '## Problem', '', 'O texto está velho.', '',
    '## Criteria', '', '1. The system SHALL mostrar o texto novo', '',
    '## Cases', '', '### mostra', '', '- criterion: 1', '- level: command', '- action: ler o texto', '- expected: `novo`', '- uses: none', '',
    '## Delivery', '', `- title: ${title}`, '- changes: O texto muda.', '- check: abra o texto e leia.', '',
    '## Scope', '', '- files: a.txt', '- risk: none', '',
  ].join('\n');
}

type DeliveryOptions = {
  repo?: string; base?: string; from?: string; changes?: Record<string, string>; review?: 'accepted' | 'refused'; marked?: boolean; shift?: number;
};

/** O mínimo para montar casos à mão: repositórios, commits, branches, execuções e entregas, todos dentro do `World` do teste. */
class Lab {
  readonly home: string;
  readonly env: NodeJS.ProcessEnv;
  readonly world: World;
  #clock = CLOCK;
  #texts = 0;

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

  git(dir: string, args: string[]): string {
    const date = `${(this.#clock += 1000) / 1000} +0000`;
    const who = { GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_AUTHOR_DATE: date, GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com', GIT_COMMITTER_DATE: date };
    return execFileSync('git', ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0', ...args], {
      cwd: this.path(dir), env: { ...this.env, ...who }, encoding: 'utf8',
    }).trim();
  }

  head(repo: string, ref = 'HEAD'): string {
    return this.git(repo, ['rev-parse', ref]);
  }

  /** O repositório com a `main` e um primeiro commit, com cinco arquivos de uma linha. */
  repo(name = 'repo'): string {
    fs.mkdirSync(this.path(name), { recursive: true });
    this.git(name, ['init', '-q', '-b', 'main']);
    return this.commit(name, Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((one) => [`${one}.txt`, `${one}\n`])), 'primeiro commit');
  }

  commit(repo: string, files: Record<string, string>, message: string): string {
    for (const [name, text] of Object.entries(files)) this.write(path.join(repo, name), text);
    this.git(repo, ['add', '--', ...Object.keys(files)]);
    this.git(repo, ['commit', '-q', '-m', message]);
    return this.head(repo);
  }

  /** Muda cada arquivo na `main`, com um texto novo. */
  change(repo: string, files: string[]): string {
    return this.commit(repo, Object.fromEntries(files.map((file) => [file, this.text()])), `muda ${files.join(', ')}`);
  }

  /** Um commit numa branch nova sobre `parent`, e volta para a `main`. */
  branchOn(repo: string, branch: string, parent: string, files: Record<string, string>, message: string): string {
    this.git(repo, ['checkout', '-q', '-B', branch, parent]);
    const commit = this.commit(repo, files, message);
    this.git(repo, ['checkout', '-q', 'main']);
    return commit;
  }

  /** Outro conteúdo para o arquivo, com a linha da execução sozinha na mensagem: é o squash marcado. */
  markedSquash(repo: string, id: string, file: string): string {
    return this.commit(repo, { [file]: this.text() }, `T ${id} (#7)\n\nCom um ajuste à mão.\n\nOvenbird-Run: ${id}`);
  }

  /** Uma execução escrita à mão, à espera da aprovação, com os eventos que `tail` acrescenta. */
  run(id: string, { repo = 'repo', from = 'refs/heads/main', base, tail = [], shift = 0 }: { repo?: string; from?: string; base: string; tail?: object[]; shift?: number }): void {
    const dir = path.join(RUNS, id);
    const text = ticket(`T ${id}`);
    const approve = { kind: 'person', question: 'Aprova o ticket?', approves: 'ticket', next: { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' } };
    const steps = {
      approve,
      implement: { kind: 'script', command: ['true'], next: { done: 'deliver' } },
      deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } },
    };
    this.write(`${id}.md`, text);
    this.write(`${dir}/ticket.md`, text);
    this.write(`${dir}/lock`, '');
    this.write(`${dir}/project.json`, `${JSON.stringify({ version: 1, name: 'loja', repository: this.path(repo), flow: this.path('fluxo-dela/flow.json') }, null, 2)}\n`);
    this.write(`${dir}/entrega.md`, `# T ${id}\n`);
    this.write(`${dir}/flow/flow.json`, JSON.stringify({ version: 1, flow: 'entrega', start: 'approve', steps }));
    const events: object[] = [
      { type: 'run_created', project: 'loja', flow: 'entrega', base, from, ticket: { version: 1, sha256: sha256(text), found: {}, source: this.path(`${id}.md`) } },
      { type: 'asked', step: 'approve', question: 'Aprova o ticket?', options: ['approved', 'change_ticket', 'cancel'] },
      ...tail,
    ];
    const start = CLOCK - 3_600_000 + shift;
    this.write(`${dir}/events.jsonl`, events.map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: new Date(start + i * 1000).toISOString(), ...event })}\n`).join(''));
  }

  /** Uma entrega feita: a branch `fix/<id>` com um commit sobre `base`, e os eventos até o fim. Devolve o commit. */
  delivery(id: string, { repo = 'repo', base = this.head(repo, 'main'), from = 'refs/heads/main', changes = { 'a.txt': this.text() }, review, marked = true, shift }: DeliveryOptions = {}): string {
    const branch = `fix/${id}`;
    const commit = this.branchOn(repo, branch, base, changes, `T ${id}\n\nMuda o texto.${marked ? `\n\nOvenbird-Run: ${id}` : ''}\n`);
    this.run(id, {
      repo, from, base, shift,
      tail: [
        ...STARTED,
        { type: 'step_finished', step: 'implement', verdict: 'done' },
        { type: 'step_started', step: 'deliver', visit: 1, interrupted: false },
        { type: 'branching', step: 'deliver', branch, commit, base },
        { type: 'step_finished', step: 'deliver', verdict: 'done', summary: branch, data: { delivery: { branch, commit, base, from, attention: [] } } },
        { type: 'ended', state: 'delivered' },
        ...(review === undefined ? [] : [{ type: 'reviewed', result: review, text: review === 'refused' ? 'não serve' : '' }]),
      ],
    });
    return commit;
  }

  /** Uma execução que falhou, sem entrega. */
  failed(id: string, base: string): void {
    this.run(id, { base, tail: [...STARTED, { type: 'failed', step: 'implement', reason: 'timeout', detail: 'passou de 1800 segundos' }] });
  }

  cli(...args: string[]) {
    return this.world.cli(...args);
  }
}

function setup(t: TestContext): { world: World; lab: Lab } {
  const world = new World(t);
  return { world, lab: new Lab(world) };
}

test('issue 43, critério 1: a entrega que se cruza diz o que tem em comum, e a outra aparece na do publish também', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.delivery('aaaaaa', { base, changes: { 'a.txt': lab.text(), 'b.txt': lab.text() } });
  lab.delivery('bbbbbb', { base, changes: { 'b.txt': lab.text(), 'c.txt': lab.text() } });
  lab.delivery('cccccc', { base, changes: { 'c.txt': lab.text() } });
  lab.failed('dddddd', base);
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), [`${DROP('bbbbbb')}, da execução bbbbbb, também muda b.txt; depois de juntar uma, a prova da outra não vale mais`]);
  assert.deepEqual(attention(lab.cli('status', 'bbbbbb').out), [
    `${DROP('aaaaaa')}, da execução aaaaaa, também muda b.txt; depois de juntar uma, a prova da outra não vale mais`,
    `${DROP('cccccc')}, da execução cccccc, também muda c.txt; depois de juntar uma, a prova da outra não vale mais`,
  ]);
  assert.deepEqual(attention(lab.cli('publish', 'aaaaaa').out), [`${DROP('bbbbbb')}, da execução bbbbbb, também muda b.txt; depois de juntar uma, a prova da outra não vale mais`]);
});

for (const [count, names, shown] of [
  [3, ['a.txt', 'b.txt', 'c.txt'], 'a.txt, b.txt, c.txt'],
  [4, ['a.txt', 'b.txt', 'c.txt', 'e.txt'], 'a.txt, b.txt, c.txt e mais 1'],
] as const) {
  test(`issue 43, critério 1: com ${count} arquivos em comum, a lista mostra ${count > 3 ? 'até 3 e conta o resto' : 'todos'}`, (t) => {
    const { lab } = setup(t);
    const base = lab.repo();
    const same = Object.fromEntries(names.map((file) => [file, lab.text()]));
    lab.delivery('aaaaaa', { base, changes: same });
    lab.delivery('bbbbbb', { base, changes: Object.fromEntries(names.map((file) => [file, lab.text()])) });
    lab.commit('repo', Object.fromEntries(names.map((file) => [file, lab.text()])), 'muda os mesmos');
    assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), [
      `atenção: a main andou 1 commit depois desta prova, e mexeu em ${shown}, que esta entrega também muda`,
      `${DROP('bbbbbb')}, da execução bbbbbb, também muda ${shown}; depois de juntar uma, a prova da outra não vale mais`,
    ]);
  });
}

test('issue 43, critério 2: a entrega recusada, a de branch apagada e a já juntada não contam', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.delivery('aaaaaa', { base });
  lab.delivery('bbbbbb', { base, review: 'refused' });
  lab.delivery('cccccc', { base });
  lab.git('repo', ['branch', '-D', 'fix/cccccc']);
  lab.delivery('ffffff', { base, review: 'accepted' });
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), [`${DROP('ffffff')}, da execução ffffff, também muda a.txt; depois de juntar uma, a prova da outra não vale mais`]);
});

test('issue 43, critério 2: o mesmo repositório é o mesmo `origin`, qualquer que seja a forma do endereço', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.git('repo', ['remote', 'add', 'origin', 'https://github.com/Dona/Loja.git']);
  lab.git('.', ['clone', '-q', lab.path('repo'), 'outro']);
  lab.git('outro', ['remote', 'set-url', 'origin', 'git@github.com:dona/loja.git']);
  lab.delivery('aaaaaa', { base });
  lab.delivery('bbbbbb', { repo: 'outro', base: lab.head('outro', 'main') });
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), [`${DROP('bbbbbb')}, da execução bbbbbb, também muda a.txt; depois de juntar uma, a prova da outra não vale mais`]);
  lab.markedSquash('repo', 'bbbbbb', 'a.txt');
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), ['atenção: a main andou 1 commit depois desta prova, e mexeu em a.txt, que esta entrega também muda']);
});

test('issue 43, critério 3: a branch com commit além do provado ganha o fim com o comando para apagá-la', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.delivery('aaaaaa', { base });
  const commit = lab.delivery('bbbbbb', { base });
  lab.branchOn('repo', 'fix/bbbbbb', commit, { 'c.txt': lab.text() }, 'muda c.txt\n');
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), [
    `${DROP('bbbbbb')}, da execução bbbbbb, também muda a.txt; depois de juntar uma, a prova da outra não vale mais; se ela já foi juntada, apague a branch: git -C ${lab.path('repo')} branch -D fix/bbbbbb`,
  ]);
});

test('issue 43, critério 4: a base que andou 2 commits, com e sem arquivo em comum, e a lista com uma linha por entrega', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.delivery('aaaaaa', { base, changes: { 'a.txt': lab.text(), 'd.txt': lab.text() } });
  lab.delivery('bbbbbb', { base, changes: { 'c.txt': lab.text() }, shift: 3_600_000 });
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), []);
  lab.change('repo', ['a.txt']);
  lab.change('repo', ['b.txt']);
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), ['atenção: a main andou 2 commits depois desta prova, e mexeu em a.txt, que esta entrega também muda']);
  assert.deepEqual(attention(lab.cli('status', 'bbbbbb').out), ['atenção: a main andou 2 commits depois desta prova, em outros arquivos']);
  assert.deepEqual(attention(lab.cli('publish', 'aaaaaa').out), ['atenção: a main andou 2 commits depois desta prova, e mexeu em a.txt, que esta entrega também muda']);
  assert.deepEqual(notices(lab.cli('status').out), ['aviso: bbbbbb: a main andou depois da prova desta entrega', 'aviso: aaaaaa: a main andou depois da prova desta entrega']);
});

test('issue 43, critério 4: uma só mudança na base diz "andou 1 commit"', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.delivery('aaaaaa', { base });
  lab.change('repo', ['a.txt']);
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), ['atenção: a main andou 1 commit depois desta prova, e mexeu em a.txt, que esta entrega também muda']);
});

test('issue 43, critério 4: o publish com destino mostra a linha antes do envio, que falha aqui', (t) => {
  const { world, lab } = setup(t);
  const base = lab.repo();
  lab.git('repo', ['remote', 'add', 'origin', 'https://github.com/dona/loja.git']);
  lab.delivery('aaaaaa', { base });
  lab.change('repo', ['a.txt']);
  // Um `gh` que sai com 1: o envio não chega ao GitHub, e a linha da base sai antes dele.
  fs.writeFileSync(world.path('bin', 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const result = lab.cli('publish', 'aaaaaa', 'dona/loja');
  assert.equal(result.code, 1);
  assert.deepEqual(attention(result.out), ['atenção: a main andou 1 commit depois desta prova, e mexeu em a.txt, que esta entrega também muda']);
});

test('issue 43, critério 5: a base reescrita e a branch de partida que sumiu', (t) => {
  const { lab } = setup(t);
  lab.repo();
  lab.change('repo', ['b.txt']);
  lab.delivery('aaaaaa');
  lab.git('repo', ['reset', '-q', '--hard', 'HEAD~1']);
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), ['atenção: a main foi reescrita depois desta prova']);
  assert.deepEqual(notices(lab.cli('status').out), ['aviso: aaaaaa: a main foi reescrita depois da prova desta entrega']);
  lab.change('repo', ['b.txt']);
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), ['atenção: a main foi reescrita depois desta prova']);
});

test('issue 43, critério 5: sem a branch de partida, o status, o publish e a lista dizem que não dá para saber', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.git('repo', ['branch', 'velha']);
  lab.delivery('aaaaaa', { base, from: 'refs/heads/velha' });
  lab.git('repo', ['branch', '-D', 'velha']);
  const gone = 'atenção: a velha, de onde esta entrega partiu, não existe mais; não dá para saber se esta prova ainda vale';
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), [gone]);
  assert.deepEqual(attention(lab.cli('publish', 'aaaaaa').out), [gone]);
  assert.deepEqual(notices(lab.cli('status').out), ['aviso: aaaaaa: a velha, de onde esta entrega partiu, não existe mais']);
});

test('issue 43, critério 6: a lista sem execução tem uma linha por entrega que a base andou, e nenhuma para as que não contam', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.git('repo', ['branch', 'velha']);
  lab.delivery('aaaaaa', { base });
  lab.delivery('bbbbbb', { base, review: 'refused' });
  lab.delivery('cccccc', { base, from: 'refs/heads/velha' });
  lab.change('repo', ['b.txt']);
  assert.deepEqual(notices(lab.cli('status').out), ['aviso: aaaaaa: a main andou depois da prova desta entrega']);
});

test('issue 43, critério 7: a branch comparada é a deste computador, e não o `origin` depois de um fetch', (t) => {
  const { lab } = setup(t);
  lab.repo();
  lab.git('.', ['clone', '-q', lab.path('repo'), 'outro']);
  lab.delivery('aaaaaa', { repo: 'outro', base: lab.head('outro', 'main') });
  lab.change('repo', ['b.txt']);
  lab.git('outro', ['fetch', '-q']);
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), []);
  lab.git('outro', ['merge', '-q', '--ff-only', 'origin/main']);
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), ['atenção: a main andou 1 commit depois desta prova, em outros arquivos']);
});

test('issue 43, critério 8: uma entrega já juntada não mostra linha nenhuma, e as outras ficam de fora', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  const same = { 'b.txt': lab.text() };
  lab.delivery('aaaaaa', { base });
  lab.delivery('bbbbbb', { base, changes: same });
  lab.delivery('cccccc', { base, changes: { 'c.txt': lab.text() } });
  lab.delivery('dddddd', { base, changes: { 'a.txt': lab.text(), 'b.txt': lab.text(), 'c.txt': lab.text() }, review: 'refused' });
  lab.delivery('eeeeee', { base });
  lab.git('repo', ['merge', '-q', '--no-ff', '-m', 'junta a primeira', 'fix/aaaaaa']);
  lab.commit('repo', same, 'muda o b');
  lab.markedSquash('repo', 'cccccc', 'c.txt');
  for (const id of ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd']) assert.equal(lab.cli('status', id).out.split('\n').filter((line) => line.startsWith('atenção: ') || line.startsWith('aviso: ')).length, 0, id);
  assert.deepEqual(notices(lab.cli('status').out), ['aviso: eeeeee: a main andou depois da prova desta entrega']);
});

test('issue 43, falhas: uma entrega cujo repositório sumiu diz que não dá para conferir, e a lista não a cita', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.delivery('aaaaaa', { base });
  fs.rmSync(lab.path('repo'), { recursive: true, force: true });
  const result = lab.cli('status', 'aaaaaa');
  assert.equal(result.code, 0);
  const found = attention(result.out);
  assert.equal(found.length, 1);
  assert.match(found[0]!, /^atenção: não deu para conferir se esta prova ainda vale: \S/);
  assert.deepEqual(notices(lab.cli('status').out), []);
});

test('issue 43, critério 1: execução falhada com o mesmo arquivo não entra na conta', (t) => {
  const { lab } = setup(t);
  const base = lab.repo();
  lab.delivery('aaaaaa', { base });
  lab.failed('dddddd', base);
  assert.deepEqual(attention(lab.cli('status', 'aaaaaa').out), []);
});
