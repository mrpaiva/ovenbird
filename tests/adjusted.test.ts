import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { overallStreak } from '../src/evaluation/stats.ts';
import { accepted, run, single } from './reviews.ts';

const CLI = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
/** Datas fixas, uma hora depois da outra: a ordem não depende da máquina. */
const stamp = (hour: number): string => new Date(Date.UTC(2026, 0, 1, hour)).toISOString();

type Event = Record<string, unknown>;

/** O mundo de teste do ajuste: um repositório `loja` com a branch da entrega, e a pasta da execução escrita à mão. */
class Loja {
  readonly home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-ajuste-')));
  readonly repo = path.join(this.home, 'loja');
  readonly env: NodeJS.ProcessEnv;
  readonly first: string;
  #hour = 0;

  constructor(t: TestContext) {
    t.after(() => fs.rmSync(this.home, { recursive: true, force: true }));
    const clean = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_') && !name.startsWith('XDG_'));
    this.env = { ...Object.fromEntries(clean), HOME: this.home, GIT_CONFIG_NOSYSTEM: '1' };
    fs.writeFileSync(path.join(this.home, '.gitconfig'), '[user]\n\tname = Pessoa\n\temail = pessoa@example.com\n');
    fs.mkdirSync(this.repo);
    this.git('init', '-q', '-b', 'main');
    this.first = this.commit({ 'src/frete.ts': 'velho\n', 'src/outro.ts': 'um\n', 'README.md': '# loja\n' }, 'primeiro');
  }

  git(...args: string[]): string {
    this.#hour++;
    const date = stamp(this.#hour);
    const result = spawnSync('git', args, {
      cwd: this.repo, encoding: 'utf8', timeout: 60_000, env: { ...this.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  }

  /** Grava os arquivos na branch aberta e faz um commit só com eles. */
  commit(files: Record<string, string>, message: string): string {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(this.repo, file)), { recursive: true });
      fs.writeFileSync(path.join(this.repo, file), text);
    }
    this.git('add', '-A');
    this.git('commit', '-q', '-m', message);
    return this.git('rev-parse', 'HEAD');
  }

  /** Uma entrega de `id`, como a execução a deixaria: a branch com um commit, e os eventos. `extra` vem depois do fim, e `start` é de onde ela parte. */
  entrega(id: string, extra: Event[] = [], start = this.first): string {
    const base = this.git('rev-parse', start);
    const branch = `fix/frete-${id}`;
    this.git('switch', '-q', '-c', branch, base);
    const commit = this.commit({ 'src/frete.ts': 'novo\n' }, `fix: frete\n\nTroca o frete.\n\nOvenbird-Run: ${id}`);
    this.git('switch', '-q', 'main');
    const dir = path.join(this.home, '.local/state/ovenbird/runs', id);
    fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
    const json = (file: string, value: unknown): void => fs.writeFileSync(path.join(dir, file), JSON.stringify(value, null, 2) + '\n');
    fs.writeFileSync(path.join(dir, 'ticket.md'), '# Frete\n');
    fs.writeFileSync(path.join(dir, 'lock'), '');
    json('project.json', { version: 1, name: 'loja', repository: this.repo, flow: 'flow/flow.json' });
    json('flow/flow.json', { version: 1, flow: 'entrega', start: 'deliver', steps: { deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } } } });
    const from = 'refs/heads/main';
    const events: Event[] = [
      { type: 'run_created', project: 'loja', flow: 'entrega', base, from },
      { type: 'step_started', step: 'deliver', visit: 1, interrupted: false },
      { type: 'step_finished', step: 'deliver', verdict: 'done', data: { delivery: { branch, commit, base, from, attention: [] } } },
      { type: 'ended', state: 'delivered' },
      ...extra,
    ];
    fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((event, i) => JSON.stringify({ v: 1, seq: i + 1, at: stamp(this.#hour + i + 1), ...event }) + '\n').join(''));
    this.#hour += events.length;
    return branch;
  }

  /** Acrescenta um commit à branch da entrega. */
  ajustar(branch: string, files: Record<string, string>): void {
    this.git('switch', '-q', branch);
    this.commit(files, 'ajuste');
    this.git('switch', '-q', 'main');
  }

  /** Aponta o remoto `origin` para o próprio repositório, para o `git remote` listá-lo. */
  origin(): void {
    this.git('config', 'remote.origin.url', this.repo);
  }

  /** Um colega publica `files` na origin/main; a main local fica como estava. */
  remote(files: Record<string, string>): void {
    this.origin();
    this.git('switch', '-q', '-c', 'colega');
    const commit = this.commit(files, 'trabalho do colega');
    this.git('switch', '-q', 'main');
    this.git('update-ref', 'refs/remotes/origin/main', commit);
    this.git('branch', '-q', '-D', 'colega');
  }

  /** Junta `from` na branch, como quem traz a main para a entrega. */
  receive(branch: string, from: string, ...options: string[]): void {
    this.git('switch', '-q', branch);
    this.git('merge', '-q', '--no-edit', ...options, from);
    this.git('switch', '-q', 'main');
  }

  /** A linha da comparação que o `review ... aceitaria` imprimiu. */
  compared(id = 'aaaaaa'): string {
    return this.ovenbird('review', id, 'aceitaria')[1]!;
  }

  /** As linhas que o `ovenbird` imprimiu, com a saída de erro se ele não terminou bem. */
  ovenbird(...args: string[]): string[] {
    const result = spawnSync(process.execPath, [CLI, ...args], { cwd: this.home, encoding: 'utf8', timeout: 60_000, env: this.env });
    assert.equal(result.status, 0, `ovenbird ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trimEnd().split('\n');
  }

  events(id: string): Event[] {
    const file = path.join(this.home, '.local/state/ovenbird/runs', id, 'events.jsonl');
    return fs.readFileSync(file, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line) as Event);
  }
}

test('ajuste, critério 1: um commit a mais na branch da entrega aparece como diferença, e a linha mostra os arquivos', (t) => {
  const loja = new Loja(t);
  loja.ajustar(loja.entrega('aaaaaa'), { 'src/frete.ts': 'outro\n', 'tests/frete.test.ts': 'teste\n' });
  const review = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(review[1], 'comparação: difere do que foi provado: src/frete.ts, tests/frete.test.ts');
});

test('ajuste, critério 1: a branch que recebeu a main não conta o que veio dela como ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('switch', '-q', 'main');
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('switch', '-q', branch);
  loja.git('merge', '-q', '--no-edit', 'main');
  loja.git('switch', '-q', 'main');
  const review = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(review[1], 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: um squash com a linha da execução conta como a entrega, e o ajuste dentro dele aparece', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('branch', '-q', '-D', branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.commit({ 'src/frete.ts': 'outro\n' }, 'fix: frete\n\nOvenbird-Run: aaaaaa');
  loja.commit({ 'src/outro.ts': 'tres\n' }, 'mais um');
  const review = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(review[1], 'comparação: difere do que foi provado: src/frete.ts');
});

test('ajuste, critério 1: um merge com ajuste mostra o arquivo que só o ajuste criou', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  loja.git('merge', '-q', '--no-ff', '--no-edit', branch);
  loja.commit({ 'src/outro.ts': 'tres\n' }, 'mais um');
  const review = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(review[1], 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 3: só a documentação mudada sai sem ajuste, com a linha que diz isso', (t) => {
  const loja = new Loja(t);
  loja.ajustar(loja.entrega('aaaaaa'), { 'README.md': '# loja nova\n' });
  const review = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.deepEqual(review.slice(0, 2), ['avaliação gravada: aceitaria (#5)', 'comparação: só a documentação difere do que foi provado: README.md']);
});

test('ajuste, critério 1: com 11 arquivos a linha mostra 10 e diz quantos ficaram de fora', (t) => {
  const loja = new Loja(t);
  const files = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`src/a${String(i + 1).padStart(2, '0')}.ts`, 'x\n']));
  loja.ajustar(loja.entrega('aaaaaa'), files);
  const review = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  const shown = Object.keys(files).sort().slice(0, 10).join(', ');
  assert.equal(review[1], `comparação: difere do que foi provado: ${shown} e mais 1`);
});

test('ajuste, critério 1: com 10 arquivos a linha mostra todos, sem "e mais"', (t) => {
  const loja = new Loja(t);
  const files = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`src/a${String(i + 1).padStart(2, '0')}.ts`, 'x\n']));
  loja.ajustar(loja.entrega('aaaaaa'), files);
  const review = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(review[1], `comparação: difere do que foi provado: ${Object.keys(files).sort().join(', ')}`);
});

test('ajuste, critério 2: um ajuste fora da documentação grava o aceite como com ajuste, no aceite e no status', (t) => {
  const loja = new Loja(t);
  loja.ajustar(loja.entrega('aaaaaa'), { 'src/frete.ts': 'outro\n' });
  assert.equal(loja.ovenbird('review', 'aaaaaa', 'aceitaria')[0], 'avaliação gravada: aceitaria, com ajuste (#5)');
  assert.equal(loja.ovenbird('status', 'aaaaaa').find((line) => line.startsWith('avaliação:')), 'avaliação: aceita com ajuste (#5)');
});

test('ajuste, critério 4: sem como comparar, o aceite conta e aparece em "aceitas sem comparação"', (t) => {
  const loja = new Loja(t);
  loja.git('branch', '-q', '-D', loja.entrega('aaaaaa'));
  const review = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(review[1], 'comparação: não deu para comparar: a branch fix/frete-aaaaaa não existe mais, e a entrega não foi achada na main');
  const stats = loja.ovenbird('stats', 'loja');
  assert.equal(stats.find((line) => line.startsWith('sequência')), 'sequência: 1 de 10');
  assert.equal(stats.find((line) => line.startsWith('aceitas sem comparação')), 'aceitas sem comparação: aaaaaa');
});

test('ajuste, critério 5: a sequência para na aceita com ajuste mais nova, e as contas separam as duas', (t) => {
  const loja = new Loja(t);
  const [, second] = ['aaaaaa', 'bbbbbb', 'cccccc'].map((id) => loja.entrega(id));
  loja.ajustar(second!, { 'src/frete.ts': 'outro\n' });
  for (const id of ['aaaaaa', 'bbbbbb', 'cccccc']) loja.ovenbird('review', id, 'aceitaria');
  const stats = loja.ovenbird('stats', 'loja');
  assert.equal(stats.find((line) => line.startsWith('sequência')), 'sequência: 1 de 10, desde bbbbbb, aceita com ajuste');
  assert.equal(stats.find((line) => line.startsWith('entregas')), 'entregas: 3 (2 aceitas, 1 aceita com ajuste)');
});

test('ajuste, critério 6: um aceite de antes da comparação conta como antes, e repetir o aceite o compara', (t) => {
  const loja = new Loja(t);
  loja.ajustar(loja.entrega('aaaaaa', [{ type: 'reviewed', result: 'accepted', text: '' }]), { 'src/frete.ts': 'outro\n' });
  assert.equal(loja.ovenbird('stats', 'loja')[1], 'sequência: 1 de 10');
  loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(loja.ovenbird('stats', 'loja')[1], 'sequência: 0 de 10, desde aaaaaa, aceita com ajuste');
  assert.equal(loja.ovenbird('review', 'aaaaaa', 'aceitaria')[0], 'nada mudou');
});

test('ajuste, critério 6: repetir sem texto mantém o texto, e o registro anterior fica em events.jsonl', (t) => {
  const loja = new Loja(t);
  loja.ajustar(loja.entrega('aaaaaa'), { 'src/frete.ts': 'outro\n' });
  loja.ovenbird('review', 'aaaaaa', 'aceitaria', 'bom');
  assert.equal(loja.ovenbird('review', 'aaaaaa', 'aceitaria')[0], 'nada mudou');
  loja.ajustar('fix/frete-aaaaaa', { 'README.md': '# nova\n' });
  loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  const accepted = loja.events('aaaaaa').filter((event) => event.type === 'reviewed');
  assert.equal(accepted.length, 2);
  assert.deepEqual(accepted.map((event) => event.text), ['bom', 'bom']);
  assert.equal(loja.ovenbird('status', 'aaaaaa').find((line) => line.startsWith('avaliação:')), 'avaliação: aceita com ajuste (#6)');
});

test('ajuste, critério 1: a branch que recebeu a main do remoto não conta o que veio dela como ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.remote({ 'src/outro.ts': 'dois\n' });
  loja.receive(branch, 'refs/remotes/origin/main', '--no-ff');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: com a main local atrasada, a entrega que já entrou pelo remoto não vira ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('switch', '-q', '-c', 'colega');
  loja.git('merge', '-q', '--no-ff', '--no-edit', branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'trabalho do colega');
  loja.git('update-ref', 'refs/remotes/origin/main', loja.git('rev-parse', 'HEAD'));
  loja.git('switch', '-q', 'main');
  loja.git('branch', '-q', '-D', 'colega');
  loja.origin();
  loja.receive(branch, 'refs/remotes/origin/main', '--no-ff');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: depois de a main local avançar até a entrega, a comparação continua igual', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.remote({ 'src/outro.ts': 'dois\n' });
  loja.receive(branch, 'refs/remotes/origin/main', '--no-ff');
  loja.git('merge', '-q', branch);
  loja.git('update-ref', 'refs/remotes/origin/main', 'main');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: com a main local e a do remoto divergentes, o que cada uma trouxe não vira ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.remote({ 'src/outro.ts': 'dois\n' });
  loja.commit({ 'src/local.ts': 'local\n' }, 'trabalho local');
  loja.receive(branch, 'main', '--no-ff');
  loja.receive(branch, 'refs/remotes/origin/main', '--no-ff');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: com a main local e a do remoto divergentes, o ajuste aparece mesmo assim', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.remote({ 'src/outro.ts': 'dois\n' });
  loja.commit({ 'src/local.ts': 'local\n' }, 'trabalho local');
  loja.receive(branch, 'main', '--no-ff');
  loja.receive(branch, 'refs/remotes/origin/main', '--no-ff');
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 1: a main que recebeu a entrega por avanço direto, e depois outro trabalho, não vira ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('merge', '-q', branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.receive(branch, 'main');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: dois avanços diretos da entrega, com ajuste entre eles, mostram o ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('merge', '-q', branch);
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  loja.git('merge', '-q', branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.receive(branch, 'main');
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 1: dois merges com ajuste no meio, e a branch apagada, mostram o ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('merge', '-q', '--no-ff', '--no-edit', branch);
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  loja.git('merge', '-q', '--no-ff', '--no-edit', branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('branch', '-q', '-D', branch);
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 1: ajuste depois de a branch receber a main, e um avanço direto, mostram o ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.receive(branch, 'main', '--no-ff');
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  loja.git('merge', '-q', branch);
  loja.git('branch', '-q', '-D', branch);
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 1: um merge sem ajuste na main, com a entrega dentro, não vira ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('merge', '-q', '--no-ff', '--no-edit', branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.receive(branch, 'main');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

/** Junta na main, com `git merge`, uma branch de outro trabalho, que muda só `src/outro.ts`. */
function outroTrabalho(loja: Loja, branch: string, ...options: string[]): void {
  loja.git('switch', '-q', '-c', branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('switch', '-q', 'main');
  loja.git('merge', '-q', ...options, branch);
}

for (const other of ['fix/frete-aaaaaa-2', 'colega/fix/frete-aaaaaa']) {
  test(`ajuste, critério 1: o merge de ${other}, que só contém o nome da branch, não vira ajuste`, (t) => {
    const loja = new Loja(t);
    loja.git('merge', '-q', '--no-ff', '--no-edit', loja.entrega('aaaaaa'));
    outroTrabalho(loja, other, '--no-ff', '--no-edit');
    assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
  });
}

test('ajuste, critério 1: o avanço direto de uma branch que só termina com o nome da entrega não vira ajuste', (t) => {
  const loja = new Loja(t);
  loja.git('merge', '-q', '--no-ff', '--no-edit', loja.entrega('aaaaaa'));
  outroTrabalho(loja, 'colega/fix/frete-aaaaaa');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

for (const [how, subject] of [
  ['do GitHub', 'Merge pull request #7 from dono/fix/frete-aaaaaa'],
  ['da cópia do remoto', "Merge remote-tracking branch 'origin/fix/frete-aaaaaa'"],
  ['do GitLab', "Merge branch 'fix/frete-aaaaaa' into 'main'"],
] as const) {
  test(`ajuste, critério 1: um segundo merge ${how}, com ajuste, continua a aparecer com a branch apagada`, (t) => {
    const loja = new Loja(t);
    const branch = loja.entrega('aaaaaa');
    loja.origin();
    loja.git('merge', '-q', '--no-ff', '--no-edit', branch);
    loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
    loja.git('merge', '-q', '--no-ff', '-m', subject, branch);
    loja.git('branch', '-q', '-D', branch);
    assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
  });
}

test('ajuste, critério 1: a branch posta de volta no primeiro commit do repositório mostra a mudança que sumiu', (t) => {
  const loja = new Loja(t);
  loja.git('branch', '-q', '-f', loja.entrega('aaaaaa'), 'main');
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/frete.ts');
});

test('ajuste, critério 1: a branch posta na main de hoje mostra só a mudança que sumiu, e não o outro trabalho', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('branch', '-q', '-f', branch, 'main');
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/frete.ts');
});

test('ajuste, critério 1: a branch posta numa main que depois andou mostra só a mudança que sumiu', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('branch', '-q', '-f', branch, 'main');
  loja.commit({ 'src/mais.ts': 'mais\n' }, 'mais um');
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/frete.ts');
});

test('ajuste, critério 1: a entrega refeita sem a linha da execução, com ajuste, e juntada por avanço direto mostra o ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('switch', '-q', branch);
  fs.writeFileSync(path.join(loja.repo, 'src/novo.ts'), 'novo\n');
  loja.git('add', '-A');
  loja.git('commit', '-q', '--amend', '-m', 'fix: frete refeito');
  loja.git('switch', '-q', 'main');
  loja.git('merge', '-q', branch);
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

/**
 * Como a main do remoto fica depois que a entrega entra lá por um PR e um colega muda `src/outro.ts`. A main daqui tem um
 * commit que não foi enviado, e recebe a do remoto com um merge, como num `git pull`.
 */
function pullComMerge(loja: Loja, branch: string, how: 'merge' | 'squash'): void {
  loja.origin();
  loja.git('switch', '-q', '-c', 'remota');
  if (how === 'merge') loja.git('merge', '-q', '--no-ff', '-m', `Merge pull request #1 from dono/${branch}`, branch);
  else {
    loja.git('merge', '-q', '--squash', branch);
    loja.git('commit', '-q', '-m', 'fix: frete (#1)\n\nOvenbird-Run: aaaaaa');
  }
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'trabalho do colega');
  loja.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  loja.git('switch', '-q', 'main');
  loja.git('branch', '-q', '-D', 'remota');
  loja.commit({ 'src/local.ts': 'local\n' }, 'trabalho local');
  loja.git('merge', '-q', '--no-edit', 'refs/remotes/origin/main');
}

for (const how of ['merge', 'squash'] as const) {
  for (const sent of [false, true]) {
    test(`ajuste, critério 1: um pull com merge, depois de a entrega entrar por ${how}${sent ? ', já enviado,' : ''} não vira ajuste`, (t) => {
      const loja = new Loja(t);
      const branch = loja.entrega('aaaaaa');
      pullComMerge(loja, branch, how);
      if (sent) loja.git('update-ref', 'refs/remotes/origin/main', 'main');
      loja.git('branch', '-q', '-D', branch);
      assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
    });
  }

  test(`ajuste, critério 1: um pull com merge não esconde o ajuste que entrou por ${how}`, (t) => {
    const loja = new Loja(t);
    const branch = loja.entrega('aaaaaa');
    loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
    pullComMerge(loja, branch, how);
    loja.git('update-ref', 'refs/remotes/origin/main', 'main');
    loja.git('branch', '-q', '-D', branch);
    assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
  });
}

test('ajuste, critério 1: a branch que recebeu a main depois de um pull com merge não conta o trabalho dos outros', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  pullComMerge(loja, branch, 'merge');
  loja.receive(branch, 'main', '--no-ff');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

for (const [how, go] of [
  ['git merge -', (loja, branch) => { loja.git('switch', '-q', branch); loja.git('switch', '-q', 'main'); loja.git('merge', '-q', '-'); }],
  ['git merge <commit>', (loja, branch) => { loja.git('merge', '-q', loja.git('rev-parse', branch)); }],
  ['git reset --hard <branch>', (loja, branch) => { loja.git('reset', '-q', '--hard', branch); }],
] as [string, (loja: Loja, branch: string) => void][]) {
  test(`ajuste, critério 1: o ajuste que entrou por ${how} aparece com a branch apagada`, (t) => {
    const loja = new Loja(t);
    const branch = loja.entrega('aaaaaa');
    loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
    go(loja, branch);
    loja.git('branch', '-q', '-D', branch);
    assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
  });

  test(`ajuste, critério 1: depois de ${how} sem ajuste, a branch que recebe a main não conta o outro trabalho`, (t) => {
    const loja = new Loja(t);
    const branch = loja.entrega('aaaaaa');
    go(loja, branch);
    loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
    loja.receive(branch, 'main');
    assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
  });
}

test('ajuste, critério 1: outro commit posto na main com git reset, depois da entrega, não vira ajuste', (t) => {
  const loja = new Loja(t);
  loja.git('merge', '-q', '--no-ff', '--no-edit', loja.entrega('aaaaaa'));
  const other = loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('reset', '-q', '--hard', 'HEAD~1');
  loja.git('reset', '-q', '--hard', other);
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 4: um avanço direto feito no remoto, com a branch apagada e mais commits, não dá para comparar', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.origin();
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  loja.git('update-ref', '-m', 'fetch: fast-forward', 'refs/remotes/origin/main', branch);
  loja.git('branch', '-q', '-D', branch);
  assert.equal(loja.compared(), 'comparação: não deu para comparar: a main avançou direto até a entrega, a branch fix/frete-aaaaaa não existe mais, e não dá para saber o que veio dela depois');
});

test('ajuste, critério 1: um avanço direto feito no remoto só até a entrega, com a branch apagada, é igual', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.origin();
  loja.git('update-ref', '-m', 'fetch: fast-forward', 'refs/remotes/origin/main', branch);
  loja.git('branch', '-q', '-D', branch);
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: o squash de outra entrega, que cita também a linha desta, não vira ajuste', (t) => {
  const loja = new Loja(t);
  loja.git('branch', '-q', '-D', loja.entrega('aaaaaa'));
  loja.commit({ 'src/frete.ts': 'novo\n' }, 'fix: frete (#1)\n\nOvenbird-Run: aaaaaa');
  loja.commit({ 'src/b.ts': 'b\n' }, 'feat: b (#2)\n\n* fix: frete\n\nOvenbird-Run: aaaaaa\n\n* feat: b\n\nOvenbird-Run: bbbbbb');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: um segundo squash desta entrega, com ajuste, mostra o ajuste', (t) => {
  const loja = new Loja(t);
  loja.git('branch', '-q', '-D', loja.entrega('aaaaaa'));
  loja.commit({ 'src/frete.ts': 'novo\n' }, 'fix: frete (#1)\n\nOvenbird-Run: aaaaaa');
  loja.commit({ 'src/novo.ts': 'novo\n' }, 'fix: frete (#2)\n\nOvenbird-Run: aaaaaa');
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

/** Um colega acrescenta um commit à cópia da branch da entrega que está no remoto. A branch daqui não o conhece. */
function ajusteNoRemoto(loja: Loja, branch: string, files: Record<string, string>): void {
  loja.origin();
  loja.git('switch', '-q', '-c', 'remota', branch);
  loja.git('update-ref', `refs/remotes/origin/${branch}`, loja.commit(files, 'ajuste no remoto'));
  loja.git('switch', '-q', 'main');
  loja.git('branch', '-q', '-D', 'remota');
}

for (const local of ['parada', 'apagada']) {
  test(`ajuste, critério 1: o ajuste que só está na cópia do remoto aparece, com a branch daqui ${local}`, (t) => {
    const loja = new Loja(t);
    const branch = loja.entrega('aaaaaa');
    ajusteNoRemoto(loja, branch, { 'src/novo.ts': 'novo\n' });
    if (local === 'apagada') loja.git('branch', '-q', '-D', branch);
    assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
  });
}

test('ajuste, critério 1: um ajuste enviado e depois desfeito aqui não volta pela cópia do remoto', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  const proved = loja.git('rev-parse', branch);
  loja.origin();
  loja.ajustar(branch, { 'src/desfeito.ts': 'x\n' });
  loja.git('update-ref', `refs/remotes/origin/${branch}`, branch);
  loja.git('branch', '-q', '-f', branch, proved);
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 1: o que ficou só na cópia do remoto não conta depois de a entrega entrar na main sem ele', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  ajusteNoRemoto(loja, branch, { 'src/desfeito.ts': 'x\n' });
  loja.git('merge', '-q', '--no-ff', '--no-edit', branch);
  loja.git('branch', '-q', '-D', branch);
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

for (const rebased of [false, true]) {
  test(`ajuste, critério 1: um merge com a palavra main no título ${rebased ? 'e a branch rebaseada ' : ''}não esconde o ajuste`, (t) => {
    const loja = new Loja(t);
    const branch = loja.entrega('aaaaaa');
    loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
    if (rebased) {
      loja.git('switch', '-q', branch);
      loja.git('rebase', '-q', 'main');
      loja.git('switch', '-q', 'main');
    }
    loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
    loja.git('merge', '-q', '--no-ff', '-m', 'fix: corrige a main page (#12)', branch);
    loja.git('branch', '-q', '-D', branch);
    assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
  });
}

test('ajuste, critério 1: a branch que recebe a main, depois de um merge com a palavra main no título, continua igual', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('merge', '-q', '--no-ff', '-m', 'fix: corrige a main page (#12)', branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.receive(branch, 'main');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: um avanço direto desfeito e refeito com um merge de outro título não esconde o ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  loja.git('merge', '-q', branch);
  loja.git('reset', '-q', '--hard', loja.first);
  loja.git('merge', '-q', '--no-ff', '-m', 'fix: frete (#12)', branch);
  loja.git('branch', '-q', '-D', branch);
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 1: num segundo PR, o que a branch recebeu da main pela cópia do remoto não vira ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.git('merge', '-q', '--no-ff', '--no-edit', branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('switch', '-q', '-c', 'remota', branch);
  loja.git('merge', '-q', '--no-ff', '--no-edit', 'main');
  loja.git('switch', '-q', 'main');
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  loja.receive(branch, 'remota', '-m', `Merge branch '${branch}' of example.com:dono/loja into ${branch}`);
  loja.git('merge', '-q', '--no-ff', '--no-edit', branch);
  for (const one of ['remota', branch]) loja.git('branch', '-q', '-D', one);
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 1: um segundo PR com ajuste, recebido por um pull com merge já enviado, mostra o ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.origin();
  loja.git('switch', '-q', '-c', 'remota');
  loja.git('merge', '-q', '--no-ff', '-m', `Merge pull request #1 from dono/${branch}`, branch);
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  loja.git('switch', '-q', 'remota');
  loja.git('merge', '-q', '--no-ff', '-m', `Merge pull request #2 from dono/${branch}`, branch);
  loja.git('switch', '-q', 'main');
  loja.commit({ 'src/local.ts': 'local\n' }, 'trabalho local');
  loja.git('merge', '-q', '--no-ff', '-m', "Merge branch 'main' of example.com:dono/loja", 'remota');
  loja.git('update-ref', 'refs/remotes/origin/main', 'main');
  for (const one of ['remota', branch]) loja.git('branch', '-q', '-D', one);
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 1: a cópia do remoto atrasada não esconde o ajuste nem traz de volta o que foi desfeito', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.origin();
  loja.ajustar(branch, { 'src/desfeito.ts': 'x\n' });
  loja.git('update-ref', `refs/remotes/origin/${branch}`, branch);
  loja.git('switch', '-q', branch);
  loja.git('rm', '-q', 'src/desfeito.ts');
  loja.commit({ 'src/novo.ts': 'novo\n' }, 'troca o ajuste');
  loja.git('switch', '-q', 'main');
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

/** A entrega entra na main do remoto por um PR, e a daqui a recebe com `pulls` merges seguidos, cada um já enviado. `from` é a pasta do remoto. */
function variosPulls(loja: Loja, branch: string, pulls: number, from = 'example.com:dono/loja'): void {
  loja.origin();
  loja.git('switch', '-q', '-c', 'remota');
  loja.git('merge', '-q', '--no-ff', '-m', `Merge pull request #1 from dono/${branch}`, branch);
  for (let i = 1; i <= pulls; i++) {
    loja.commit({ [`src/dela${i}.ts`]: 'x\n' }, `trabalho do colega ${i}`);
    loja.git('switch', '-q', 'main');
    loja.commit({ [`src/daqui${i}.ts`]: 'x\n' }, `trabalho local ${i}`);
    loja.git('merge', '-q', '--no-ff', '-m', `Merge branch 'main' of ${from}`, 'remota');
    loja.git('switch', '-q', 'remota');
    loja.git('merge', '-q', '--ff-only', 'main');
  }
  loja.git('switch', '-q', 'main');
  loja.git('branch', '-q', '-D', 'remota');
  loja.git('update-ref', 'refs/remotes/origin/main', 'main');
}

test('ajuste, critério 1: o dobro de pulls com merge não chega a dobrar o trabalho da comparação', (t) => {
  // Cada chamada do git abre um processo: contar as chamadas não depende da pressa da máquina.
  const calls = [4, 8].map((pulls) => {
    const loja = new Loja(t);
    variosPulls(loja, loja.entrega('aaaaaa'), pulls);
    const bin = path.join(loja.home, 'conta');
    const count = path.join(loja.home, 'chamadas');
    const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\necho >> ${count}\nexec ${real} "$@"\n`, { mode: 0o755 });
    loja.env.PATH = `${bin}:${loja.env.PATH}`;
    assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
    return fs.readFileSync(count, 'utf8').length;
  });
  assert.ok(calls[0]! > 0);
  assert.ok(calls[1]! < 2 * calls[0]!, `com 4 pulls, ${calls[0]} chamadas do git; com 8, ${calls[1]}`);
});

test('ajuste, critério 1: um pull com merge de uma pasta com espaço no nome não vira ajuste', (t) => {
  const loja = new Loja(t);
  variosPulls(loja, loja.entrega('aaaaaa'), 1, '/srv/meus projetos/loja');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

for (const local of ['parada', 'apagada']) {
  test(`ajuste, critério 1: o ajuste que entrou commit a commit aparece pela cópia do remoto, com a branch daqui ${local}`, (t) => {
    const loja = new Loja(t);
    const branch = loja.entrega('aaaaaa');
    ajusteNoRemoto(loja, branch, { 'src/novo.ts': 'novo\n' });
    const copy = `refs/remotes/origin/${branch}`;
    loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
    loja.git('cherry-pick', `${loja.first}..${copy}`);
    // Um commit que ficou na cópia e não entrou não conta.
    loja.git('switch', '-q', '-c', 'remota', copy);
    loja.git('update-ref', copy, loja.commit({ 'src/fora.ts': 'x\n' }, 'não entrou'));
    loja.git('switch', '-q', 'main');
    if (local === 'apagada') loja.git('branch', '-q', '-D', branch);
    assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
  });
}

/** A entrega entra por squash, sem ajuste, e a branch daqui é apagada. Só sobra a cópia do remoto. */
function squashEApaga(loja: Loja, branch: string): void {
  loja.commit({ 'src/frete.ts': 'novo\n' }, 'fix: frete (#1)\n\nOvenbird-Run: aaaaaa');
  loja.git('branch', '-q', '-D', branch);
}

test('ajuste, critério 1: o commit da main refeito por um pull com rebase, e que a cópia do remoto tem, não vira ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.origin();
  const local = loja.commit({ 'src/local.ts': 'local\n' }, 'trabalho local');
  loja.receive(branch, 'main', '--no-ff');
  loja.git('update-ref', `refs/remotes/origin/${branch}`, branch);
  loja.git('reset', '-q', '--hard', loja.first);
  squashEApaga(loja, branch);
  loja.git('cherry-pick', local);
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: o que ficou de fora do squash, e entrou depois por outro PR, não vira ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  ajusteNoRemoto(loja, branch, { 'src/novo.ts': 'novo\n' });
  squashEApaga(loja, branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('cherry-pick', `refs/remotes/origin/${branch}`);
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: um commit vazio na cópia do remoto e na main não traz o ajuste que ficou de fora', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  ajusteNoRemoto(loja, branch, { 'src/novo.ts': 'novo\n' });
  const copy = `refs/remotes/origin/${branch}`;
  loja.git('switch', '-q', '-c', 'remota', copy);
  loja.git('commit', '-q', '--allow-empty', '-m', 'acorda o CI');
  loja.git('update-ref', copy, 'remota');
  loja.git('switch', '-q', 'main');
  squashEApaga(loja, branch);
  loja.git('commit', '-q', '--allow-empty', '-m', 'acorda o CI');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: o ajuste que entrou commit a commit aparece, mesmo com a main mudada em linhas vizinhas', (t) => {
  const loja = new Loja(t);
  const lista = (...changed: [number, string][]): string => Array.from({ length: 9 }, (_, i) => `${changed.find(([line]) => line === i)?.[1] ?? i}\n`).join('');
  // A lista já existia antes da entrega.
  loja.commit({ 'src/lista.ts': lista() }, 'lista');
  const branch = loja.entrega('aaaaaa', [], 'main');
  const base = loja.git('rev-parse', 'main');
  ajusteNoRemoto(loja, branch, { 'src/lista.ts': lista([6, 'ajuste']) });
  loja.git('branch', '-q', '-D', branch);
  loja.commit({ 'src/lista.ts': lista([3, 'colega']) }, 'outro trabalho');
  loja.git('cherry-pick', `${base}..refs/remotes/origin/${branch}`);
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/lista.ts');
});

for (const adjusted of [false, true]) {
  test(`ajuste, critério 1: a branch rebaseada sobre a main, depois de um squash ${adjusted ? 'com' : 'sem'} ajuste, não conta o trabalho dos outros`, (t) => {
    const loja = new Loja(t);
    const branch = loja.entrega('aaaaaa');
    loja.commit({ 'src/frete.ts': 'novo\n', ...(adjusted ? { 'src/novo.ts': 'novo\n' } : {}) }, 'fix: frete (#1)\n\nOvenbird-Run: aaaaaa');
    loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
    loja.git('switch', '-q', branch);
    loja.git('rebase', '-q', 'main');
    loja.git('switch', '-q', 'main');
    assert.equal(loja.compared(), adjusted ? 'comparação: difere do que foi provado: src/novo.ts' : 'comparação: igual ao que foi provado');
    loja.ajustar(branch, { 'src/depois.ts': 'x\n' });
    assert.equal(loja.compared(), `comparação: difere do que foi provado: src/depois.ts${adjusted ? ', src/novo.ts' : ''}`);
  });
}

test('ajuste, critério 1: a branch rebaseada sobre a main, depois de entrar commit a commit com ajuste, mostra só o ajuste', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.ajustar(branch, { 'src/novo.ts': 'novo\n' });
  loja.commit({ 'src/mais.ts': 'mais\n' }, 'trabalho de antes');
  loja.git('cherry-pick', `${loja.first}..${branch}`);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('switch', '-q', branch);
  loja.git('rebase', '-q', 'main');
  loja.git('switch', '-q', 'main');
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/novo.ts');
});

test('ajuste, critério 1: a branch criada de novo no remoto a partir da main não conta o trabalho dos outros', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.origin();
  squashEApaga(loja, branch);
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.git('update-ref', `refs/remotes/origin/${branch}`, 'main');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
});

test('ajuste, critério 1: um conflito com a main mostra os arquivos em conflito, e os que o ajuste mudou', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.commit({ 'src/frete.ts': 'dela\n' }, 'frete da main');
  loja.receive(branch, 'main', '-X', 'ours');
  loja.ajustar(branch, { 'src/frete.ts': 'outro\n', 'src/novo.ts': 'novo\n' });
  assert.equal(loja.compared(), 'comparação: difere do que foi provado: src/frete.ts, src/novo.ts');
});

test('ajuste, critério 1: a comparação não escreve nada no repositório da pessoa', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.remote({ 'src/outro.ts': 'dois\n' });
  loja.receive(branch, 'refs/remotes/origin/main', '--no-ff');
  const snapshot = (): string[] => [loja.git('for-each-ref'), loja.git('status', '--porcelain'), loja.git('count-objects', '-v')];
  const before = snapshot();
  assert.notEqual(before[0], '');
  assert.equal(loja.compared(), 'comparação: igual ao que foi provado');
  assert.deepEqual(snapshot(), before);
});

test('ajuste, critério 4: um git que não aceita --attr-source diz que não deu para comparar, e o aceite conta', (t) => {
  const loja = new Loja(t);
  const branch = loja.entrega('aaaaaa');
  loja.commit({ 'src/outro.ts': 'dois\n' }, 'outro trabalho');
  loja.receive(branch, 'main', '--no-ff');
  // Um git de antes do 2.41 recusa a opção que diz de onde ler os atributos.
  const old = path.join(loja.home, 'velho');
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'git'), `#!/bin/sh\nfor arg; do case "$arg" in --attr-source=*) echo "unknown option: $arg" >&2; exit 129;; esac; done\nexec ${real} "$@"\n`, { mode: 0o755 });
  loja.env.PATH = `${old}:${loja.env.PATH}`;
  assert.equal(loja.compared(), 'comparação: não deu para comparar: o git não conseguiu juntar a entrega com a base de hoje dela, e isso pede o git 2.41 ou mais novo');
  assert.equal(loja.ovenbird('stats', 'loja').find((line) => line.startsWith('aceitas sem comparação')), 'aceitas sem comparação: aaaaaa');
});

test('ajuste, critério 2: com ajuste e defeito depois, o status diz as duas coisas, e o stats conta o defeito', (t) => {
  const loja = new Loja(t);
  loja.ajustar(loja.entrega('aaaaaa'), { 'src/frete.ts': 'outro\n' });
  loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  loja.ovenbird('review', 'aaaaaa', 'defeito', 'o total sai errado');
  const status = loja.ovenbird('status', 'aaaaaa');
  const at = status.findIndex((line) => line.startsWith('avaliação:'));
  assert.equal(status[at], 'avaliação: aceita com ajuste (#5), com defeito depois');
  assert.equal(status[at + 1], 'comparação: difere do que foi provado: src/frete.ts');
  assert.equal(loja.ovenbird('stats', 'loja').find((line) => line.startsWith('entregas')), 'entregas: 1 (1 com defeito)');
});

test('ajuste, critério 5: o stats --json separa a aceita com ajuste, e o status --json traz o que foi comparado', (t) => {
  const loja = new Loja(t);
  loja.ajustar(loja.entrega('aaaaaa'), { 'src/frete.ts': 'outro\n' });
  loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  const project = JSON.parse(loja.ovenbird('stats', '--json').join('\n')).projects[0];
  assert.deepEqual(project.held_by, { run: 'aaaaaa', adjusted: true });
  assert.equal(project.deliveries.adjusted, 1);
  assert.equal(project.deliveries.accepted, 0);
  assert.deepEqual(project.deliveries.uncompared, []);
  assert.deepEqual(JSON.parse(loja.ovenbird('status', 'aaaaaa', '--json').join('\n')).review.compared, { files: ['src/frete.ts'] });
});

test('ajuste, critério 5: na sequência geral, a aceita com ajuste de loja para a conta, e a de site conta', () => {
  const ran = (id: string, project: string, ended: number, review: ReturnType<typeof accepted>) => run(id, single, ended - 3, [
    { type: 'step_started', step: 'build', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'build', verdict: 'done' },
    { type: 'ended', state: 'delivered' },
    review,
  ], project, `/srv/${project}`);
  const reviewed = (minute: number, files: string[]): ReturnType<typeof accepted> => ({
    type: 'reviewed', result: 'accepted', text: '', minute, compared: { files },
  });
  const facts = [
    ran('aaaaaa', 'loja', 20, reviewed(21, ['src/frete.ts'])),
    ran('bbbbbb', 'site', 30, reviewed(31, [])),
  ];
  assert.deepEqual(overallStreak(facts), { streak: 1, held_by: { run: 'aaaaaa', adjusted: true }, projects: 2 });
});

test('ajuste, critério 6: retirar o aceite com ajuste deixa a entrega não avaliada', (t) => {
  const loja = new Loja(t);
  loja.ajustar(loja.entrega('aaaaaa'), { 'src/frete.ts': 'outro\n' });
  loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(loja.ovenbird('status', 'aaaaaa').find((line) => line.startsWith('avaliação:')), 'avaliação: aceita com ajuste (#5)');
  loja.ovenbird('review', 'aaaaaa', 'engano', '5', 'era outra');
  assert.equal(loja.ovenbird('status', 'aaaaaa').find((line) => line.startsWith('avaliação:')), 'avaliação: não avaliada');
});
