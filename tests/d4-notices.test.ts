import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { findMove } from '../src/repository/branch.ts';
import { ERASES_LINE, ERASES_POSIX, readAttention } from '../src/repository/attention.ts';
import { movedText } from '../src/delivery/delivery.ts';
import type { Moved } from '../src/run/state.ts';
import { type Copy, filteredChanges, readChanges, type Store } from '../src/repository/worktree.ts';
import { DeliveryWorld } from './deliveries.ts';
import { assertState, read } from './proofs.ts';
import { ALONE } from './tickets.ts';

/** Um repositório com uma mudança pronta, filha de `base`, e onde a `main` ainda vai andar. */
class Repo {
  readonly dir: string;
  readonly store: Store;
  readonly base: string;
  readonly change: string;

  constructor(t: TestContext, files: Record<string, string>, changed: Record<string, string | null>) {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-move-'));
    t.after(() => fs.rmSync(this.dir, { recursive: true, force: true }));
    this.git('init', '-q', '-b', 'main');
    this.git('config', 'user.name', 'Ana');
    this.git('config', 'user.email', 'ana@example.com');
    this.base = this.commit(files);
    this.git('checkout', '-q', '-b', 'mudança');
    this.change = this.commit(changed);
    this.git('checkout', '-q', 'main');
    const objects = path.join(this.dir, '.git/separado');
    fs.mkdirSync(objects);
    this.store = { gitDir: path.join(this.dir, '.git'), commonDir: path.join(this.dir, '.git'), objects };
  }

  git(...args: string[]): string {
    const { status, stdout, stderr } = spawnSync('git', [...ALONE, ...args], { cwd: this.dir, encoding: 'utf8' });
    if (status !== 0) throw new Error(stderr);
    return stdout.trim();
  }

  commit(files: Record<string, string | null>): string {
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(this.dir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (text === null) fs.rmSync(file);
      else fs.writeFileSync(file, text);
    }
    this.git('add', '-A', '--', ...Object.keys(files));
    this.git('commit', '-q', '-m', 'x');
    return this.git('rev-parse', 'HEAD');
  }

  move(from = 'refs/heads/main'): Moved | undefined {
    const found = findMove(this.store, this.dir, from, this.base, this.change);
    if (found === undefined) return undefined;
    const { tip: _, tree: __, ...moved } = found;
    return moved;
  }

  say(from = 'refs/heads/main'): string | undefined {
    const moved = this.move(from);
    return movedText({ branch: 'x', commit: this.change, base: this.base, from, attention: [], ...(moved === undefined ? {} : { moved }) });
  }
}

const TEN = Array.from({ length: 10 }, (_, i) => `linha ${i}\n`).join('');
const at = (line: number, text: string): string => TEN.replace(`linha ${line}\n`, `${text}\n`);

test('D15: a branch parada não dá aviso, e a que andou diz quanto e se há conflito', (t) => {
  const repo = new Repo(t, { 'a.txt': TEN, 'b.txt': TEN }, { 'a.txt': at(1, 'nova') });
  const since = repo.base.slice(0, 12);
  assert.equal(repo.say(), undefined);
  repo.commit({ 'a.txt': at(9, 'da main') });
  assert.equal(repo.say(), `a main andou 1 commit desde ${since}, e a prova não o viu; a mudança entra sem conflito`);
  repo.commit({ 'b.txt': 'x' });
  assert.equal(repo.say(), `a main andou 2 commits desde ${since}, e a prova não os viu; a mudança entra sem conflito`);
  repo.commit({ 'a.txt': at(1, 'outra') });
  assert.equal(repo.say(), `a main andou 3 commits desde ${since}, e a prova não os viu; há conflito em a.txt`);
  assert.equal(repo.git('status', '--porcelain'), '');
});

test('D15: acima de 5 arquivos em conflito, o aviso conta os outros', (t) => {
  const files = (text: string): Record<string, string> => Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`${i}.txt`, `${text}\n`]));
  const repo = new Repo(t, files('a'), files('b'));
  repo.commit(files('c'));
  assert.match(repo.say()!, /; há conflito em 0\.txt, 1\.txt, 2\.txt, 3\.txt, 4\.txt e mais 2$/);
});

test('D15: a branch reescrita e a que sumiu têm aviso próprio', (t) => {
  const repo = new Repo(t, { 'a.txt': TEN }, { 'a.txt': at(1, 'nova') });
  const since = repo.base.slice(0, 12);
  repo.git('checkout', '-q', '--orphan', 'outra');
  repo.commit({ 'a.txt': at(9, 'outra história') });
  repo.git('branch', '-f', 'main');
  assert.equal(repo.say(), `a main foi reescrita desde ${since}, e a prova não viu o que mudou; a mudança entra sem conflito`);
  repo.git('branch', '-D', 'main');
  assert.equal(repo.say(), 'a main, de onde a execução partiu, não existe mais');
});

test('D15: um remoto vale pelo que o repositório já tem', (t) => {
  const repo = new Repo(t, { 'a.txt': TEN }, { 'a.txt': at(1, 'nova') });
  repo.git('update-ref', 'refs/remotes/upstream/main', repo.commit({ 'b.txt': 'x' }));
  assert.match(repo.say('refs/remotes/upstream/main')!, /^a upstream\/main andou 1 commit /);
});

test('D15: quando o git não sabe conferir o conflito, o aviso diz', (t) => {
  const repo = new Repo(t, { 'a.txt': TEN }, { 'a.txt': at(1, 'nova') });
  repo.commit({ 'a.txt': at(9, 'da main') });
  // Um git de antes do 2.41 recusa a opção que diz de onde ler os atributos.
  const old = path.join(repo.dir, 'velho');
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'git'), `#!/bin/sh\nfor arg; do case "$arg" in --attr-source=*) echo "unknown option: $arg" >&2; exit 129;; esac; done\nexec ${real} "$@"\n`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = `${old}:${before}`;
  try {
    assert.match(repo.say()!, /, e a prova não o viu; não deu para conferir se há conflito$/);
  } finally {
    process.env.PATH = before;
  }
});

test('D6, D15: procurar conflito não roda programa nenhum, e segue os atributos da base, e não os da mudança', (t) => {
  const repo = new Repo(t, { 'a.txt': TEN, 'preso.bin': TEN, 'soma.log': 'a\n', 'meu.txt': TEN }, {
    'preso.bin': at(1, 'nova'), 'soma.log': 'a\nb\n', 'meu.txt': at(1, 'nova'), '.gitattributes': '* merge=espiao\npreso.bin merge=union\n',
  });
  const spy = path.join(repo.dir, 'espiao');
  fs.writeFileSync(spy, `#!/bin/sh\necho rodou >> ${repo.dir}/rodou\nexit 0\n`, { mode: 0o755 });
  repo.commit({ '.gitattributes': 'preso.bin -merge\nsoma.log merge=union\nmeu.txt merge=espiao\n', 'preso.bin': at(9, 'da main'), 'soma.log': 'a\nc\n', 'meu.txt': at(9, 'da main') });
  for (const [key, value] of [['merge.espiao.driver', `${spy} %A`], ['merge.default', 'espiao'], ['attr.tree', 'mudança']] as const) repo.git('config', key, value);
  fs.writeFileSync(path.join(repo.dir, '.git/info/attributes'), 'a.txt merge=espiao\n');
  const { conflicts } = repo.move()!;
  assert.deepEqual(conflicts, ['.gitattributes', 'meu.txt', 'preso.bin']);
  assert.equal(fs.existsSync(path.join(repo.dir, 'rodou')), false);
});

const why = (file: string, erases = false): string[] => readAttention([{ file, erases }]).map((mark) => mark.why);
for (const [reason, yes, no] of [
  ['dados', ['db/Migrations/7.cs', 'migration/a.js', 'x/y.SQL'], ['src/migrations.ts', 'src/sql.ts']],
  ['login ou permissão', ['src/AuthToken.cs', 'src/OAuth2.ts', 'telas/Permissões.tsx', 'src/loginForm.js', 'a/senhas/b.txt'], ['src/author.ts', 'src/tokenizer.ts', 'src/authentic.ts', 'lib/user_session.py', 'src/tokens.css']],
  ['atualização automática', ['src/updater.ts', 'src/AutoUpdate.ts', 'electron-builder.yml', 'src/autoUpdater/index.ts'], ['src/update.ts', 'docs/electron-builder/a.md']],
  ['roda sozinho no CI ou na máquina de quem baixa', ['.github/workflows/ci.yml', 'pacote/.husky/pre-commit', '.vscode/tasks.json', '.claude/settings.json', '.gitlab-ci.yml', 'ci/azure-pipelines-prod.yml'], ['github/a.yml', 'docs/gitlab-ci.md']],
] as const) {
  test(`D16: ${reason}: marca pelo caminho, e não marca o que só parece`, () => {
    for (const file of yes) assert.ok(why(file).includes(reason), file);
    for (const file of no) assert.deepEqual(why(file), [], file);
  });
}

test('D16: um arquivo com dois motivos tem duas marcas, e uma linha que apaga dados basta', () => {
  assert.deepEqual(why('.github/login.sql'), ['dados', 'login ou permissão', 'roda sozinho no CI ou na máquina de quem baixa']);
  assert.deepEqual(why('src/a.ts', true), ['dados']);
});

test('D16: só a linha nova conta, também num arquivo que o projeto marca como binário', (t) => {
  const repo = new Repo(t, { 'antes.py': 'DROP TABLE x\ny\n', 'sai.py': 'delete from x\n', 'muda.cs': 'a\n', 'igual.txt': 'drop table\n' }, {
    'antes.py': 'DROP TABLE x\nz\n', 'sai.py': 'x\n', 'muda.cs': 'a\nawait db.DropColumn("x");\n', '.gitattributes': '*.cs -diff\n', 'novo açúcar.js': 'q("Delete   FROM t")\n', 'fala.md': 'drop the table\n',
    'soma.py': '++ truncate table x\n', 'igual.txt': null,
  });
  const copy = { ...repo.store, dir: repo.dir, base: repo.base } as Copy;
  const found = readChanges(copy, repo.git('rev-parse', `${repo.change}^{tree}`), { posix: ERASES_POSIX, line: ERASES_LINE, unsure: () => false, signs: () => false });
  assert.deepEqual(found.filter(({ erases }) => erases).map(({ file }) => file).sort(), ['muda.cs', 'novo açúcar.js', 'soma.py']);
  assert.equal(found.length, 8);
});

test('D19: o filtro vale pelos atributos da base, da mudança ou do repositório, e só para o que a mudança escreve', (t) => {
  const repo = new Repo(t, { '.gitattributes': '*.png filter=lfs\n', 'parado.png': 'a\n', 'sai.png': 'a\n', 'muda.png': 'a\n' }, {
    '.gitattributes': '*.bin filter=cofre\n*.txt -filter\n', 'muda.png': 'b\n', 'sai.png': null, 'dados.bin': 'x', 'a.txt': 'x', 'segredo.env': 'x', 'solto.md': 'x',
  });
  fs.writeFileSync(path.join(repo.dir, '.git/info/attributes'), 'segredo.env filter=chave\n');
  const copy = { ...repo.store, dir: repo.dir, base: repo.base } as Copy;
  assert.deepEqual(filteredChanges(copy, repo.git('rev-parse', `${repo.change}^{tree}`)), [
    { file: 'dados.bin', filter: 'cofre' }, { file: 'muda.png', filter: 'lfs' }, { file: 'segredo.env', filter: 'chave' },
  ]);
});

test('D14, D15, D16: com a main adiante, a entrega sai na base provada e avisa no texto e no status', async (t) => {
  const world = new DeliveryWorld(t, { script: { implementer: [`fs.mkdirSync('db/migrations', { recursive: true }); fs.writeFileSync('db/migrations/1.js', 'x'); fs.writeFileSync('src/total.mjs', fs.readFileSync('src/total.mjs', 'utf8').replace('> 100', '>= 100')); answer('done');`] } });
  const id = world.run();
  await world.settled(id);
  fs.writeFileSync(world.path('repo/outro.txt'), 'x');
  world.git('add', 'outro.txt');
  world.git('commit', '-q', '-m', 'andou');
  world.approve(id);
  const status = await world.settled(id);
  assertState(status, 'delivered');
  const branch = status.delivery.branch;
  assert.equal(world.git('rev-parse', `${branch}^`).trim(), world.base(id));
  assert.deepEqual(status.delivery.moved, { how: 'ahead', commits: 1, conflicts: [] });
  const since = world.base(id).slice(0, 12);
  const lines = world.lines(id);
  assert.ok(lines.includes(`atenção: a main andou 1 commit desde ${since}, e a prova não o viu; a mudança entra sem conflito`), lines.join('\n'));
  assert.ok(lines.includes('atenção: db/migrations/1.js: dados'));
  assert.match(read(world.runPath(id, 'entrega.md')), new RegExp(`\n## Leia com atenção\n\n- \`db/migrations/1\\.js\`: dados\n- a \`main\` andou 1 commit desde \`${since}\`, e a prova não o viu; a mudança entra sem conflito\n\n`));
});

test('D14, D15: sem branch de partida, não há aviso, e o status diz como juntar', async (t) => {
  const world = new DeliveryWorld(t);
  const start = world.git('rev-parse', 'HEAD').trim();
  const project = JSON.parse(read(world.path('project.json')));
  fs.writeFileSync(world.path('project.json'), JSON.stringify({ ...project, base: start }));
  world.git('commit', '-q', '--allow-empty', '-m', 'andou');
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  assert.deepEqual([status.delivery.from, status.delivery.moved], [undefined, undefined]);
  const lines = world.lines(id);
  assert.ok(lines.includes(`branch: ${status.delivery.branch}, com 1 commit sobre o commit ${start.slice(0, 12)}`));
  assert.ok(lines.includes(`para juntar: na branch que vai receber a mudança, git merge ${status.delivery.branch}`));
});
