import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Options } from './agents.ts';
import { toSlug } from '../src/delivery/publishing.ts';
import { BRANCH, DeliveryWorld, TITLE } from './deliveries.ts';
import { assertState, ProofWorld, read } from './proofs.ts';

type Pull = { repo: string; head: string; baseRefName: string; title: string; body: string; url: string; isCrossRepository: boolean };
type Gh = { login: boolean; broken?: boolean; repos: Record<string, string>; pulls: Pull[]; calls: string[][] };

/** Um GitHub de mentira: repositórios vazios numa pasta, para onde os endereços de verdade são desviados. */
class GitHub extends DeliveryWorld {
  constructor(t: TestContext, options: Options = {}) {
    super(t, options);
    fs.copyFileSync(path.join(import.meta.dirname, 'fake-gh.mjs'), this.path('bin/gh'));
    fs.chmodSync(this.path('bin/gh'), 0o755);
    this.gh = { login: true, repos: { 'dono/loja': 'PUBLIC', 'dono/copia': 'PRIVATE' }, pulls: [], calls: [] };
    fs.writeFileSync(this.path('.gitconfig'), `[url "${this.path('github')}/"]\n\tinsteadOf = https://github.com/\n\tinsteadOf = git@github.com:\n`);
    for (const slug of ['dono/loja', 'dono/copia']) {
      fs.mkdirSync(this.path('github', slug, '..'), { recursive: true });
      this.git('clone', '-q', '--bare', this.path('repo'), this.path('github', `${slug}.git`));
    }
    this.git('remote', 'add', 'origin', 'https://github.com/dono/loja.git');
    this.git('remote', 'add', 'copia', 'git@github.com:dono/copia.git');
    this.git('remote', 'add', 'outro', 'https://gitlab.com/dono/loja.git');
  }

  get gh(): Gh {
    return JSON.parse(read(this.path('gh.json')));
  }

  set gh(value: Gh) {
    fs.writeFileSync(this.path('gh.json'), JSON.stringify(value));
  }

  /** Tudo o que há num repositório do GitHub de mentira. */
  refs(slug: string): string[] {
    return execFileSync('git', ['-C', this.path('github', `${slug}.git`), 'for-each-ref', '--format=%(refname) %(objectname)'], { encoding: 'utf8' }).trim().split('\n');
  }

  publish(...args: string[]): { code: number | null; out: string[]; err: string[] } {
    const { code, out, err } = this.cli('publish', ...args);
    return { code, out: out.trimEnd().split('\n'), err: err.trimEnd().split('\n') };
  }

  created(): string[][] {
    return this.gh.calls.filter((args) => args[0] === 'pr' && args[1] === 'create');
  }
}

test('D24: o dono e o repositório saem do endereço, e só do GitHub', () => {
  for (const url of ['https://github.com/dono/loja', 'https://github.com/dono/loja.git', 'https://ana:segredo@github.com/dono/loja.git/', 'git@github.com:dono/loja.git', 'ssh://git@github.com/dono/loja.git', 'ssh://git@ssh.github.com:443/dono/loja.git', 'git@github.com-trabalho:dono/loja.git', 'github.com:dono/loja']) {
    assert.equal(toSlug(url), 'dono/loja', url);
  }
  assert.equal(toSlug('https://github.com/dono/loja.js.git'), 'dono/loja.js');
  for (const url of ['https://gitlab.com/dono/loja', 'https://github.com.falso.com/dono/loja', 'https://falsogithub.com/dono/loja', '/srv/github.com/dono/loja', 'https://github.com/dono', 'https://falso.com/github.com:dono/loja', 'https://github.com/dono/loja/pull/7']) {
    assert.equal(toSlug(url), undefined, url);
  }
});

test('D24, D25: sem destino só mostra; com ele, só a branch vai, só para lá, e o PR abre com o texto', async (t) => {
  const world = new GitHub(t);
  const repo = world.path('repo');
  // O remoto também envia a outro lugar, e há uma etiqueta que ainda não foi.
  world.git('remote', 'set-url', '--push', 'origin', 'https://github.com/dono/loja.git');
  world.git('remote', 'set-url', '--push', '--add', 'origin', 'https://github.com/dono/copia.git');
  world.git('config', 'push.followTags', 'true');
  world.git('tag', '-a', 'v1', '-m', 'v1');
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  const before = [world.refs('dono/loja'), world.refs('dono/copia')];

  const shown = world.publish(id);
  assert.deepEqual([shown.code, shown.out], [0, [
    `branch: ${BRANCH(id)}`, `título: ${TITLE}`, `texto da entrega: ${world.runPath(id, 'entrega.md')}`, 'sem prova: 2 itens, no texto da entrega', `texto do PR: ${world.runPath(id, 'pr.md')}`,
    `para abrir o PR em dono/copia: ovenbird publish ${id} dono/copia`, `para abrir o PR em dono/loja: ovenbird publish ${id} dono/loja`, 'aviso: o repositório é público',
  ]]);
  assert.deepEqual([world.refs('dono/loja'), world.refs('dono/copia')], before);
  assert.deepEqual(world.created(), []);

  const stats = world.cli('stats', '--json').out;
  const sent = world.publish(id, 'Dono/Loja');
  const url = 'https://github.com/dono/loja/pull/7';
  assert.deepEqual([sent.code, sent.out], [0, [...shown.out.slice(0, 5), 'aviso: o repositório é público', `PR: ${url}`]], sent.err.join('\n'));
  const commit = world.git('rev-parse', BRANCH(id)).trim();
  assert.deepEqual(world.refs('dono/loja'), [...before[0]!, `refs/heads/${BRANCH(id)} ${commit}`].sort());
  assert.deepEqual(world.refs('dono/copia'), before[1]);
  const [pull] = world.gh.pulls;
  assert.deepEqual([pull!.title, pull!.baseRefName, pull!.body], [TITLE, 'main', read(world.runPath(id, 'pr.md'))]);

  const { type, repository, into, url: saved } = world.events(id).at(-1) as unknown as Record<string, string>;
  assert.deepEqual([type, repository, into, saved], ['published', 'dono/loja', 'main', url]);
  assert.ok(world.lines(id).includes(`PR: ${url}`));
  const after = world.status(id);
  assert.deepEqual([after.state, after.review, after.last_event_at], ['delivered', status.review, status.last_event_at]);
  assert.equal(world.cli('stats', '--json').out, stats);

  // Repetido, ou com a branch daqui já apagada e outro commit no PR, só mostra o endereço.
  world.git('branch', '-D', BRANCH(id));
  world.git('push', '-q', 'https://github.com/dono/loja.git', `+main:refs/heads/${BRANCH(id)}`);
  const events = world.events(id).length;
  const again = world.publish(id, 'dono/loja');
  assert.deepEqual([again.code, again.out.at(-1), world.created().length, world.events(id).length], [0, `PR: ${url}`, 1, events]);
  assert.equal(read(repo, '.git/HEAD'), 'ref: refs/heads/main\n');

  // Recusar a entrega depois não esconde o PR que já existe.
  assert.equal(world.cli('review', id, 'recusaria', 'não serve').code, 0);
  const refused = world.publish(id, 'dono/loja');
  assert.deepEqual([refused.code, refused.out.at(-1)], [0, `PR: ${url}`]);
});

test('D25, D26: de um remoto, o PR vai para a main do repositório escrito, e --into escolhe outra', async (t) => {
  const world = new GitHub(t);
  world.git('remote', 'add', 'time/a', 'https://github.com/time/loja.git');
  world.git('update-ref', 'refs/remotes/time/a/main', 'main');
  fs.writeFileSync(world.path('project.json'), JSON.stringify({ ...JSON.parse(read(world.path('project.json'))), base: 'time/a/main' }));
  const { id, status } = await world.through();
  assert.equal(status.delivery.from, 'refs/remotes/time/a/main');
  const missing = world.publish(id, 'dono/loja', '--into', 'nova');
  assert.deepEqual([missing.code, missing.err], [1, ['a branch nova não existe em dono/loja; escolha outra com --into']]);
  assert.equal(world.publish(id, 'dono/loja').code, 0);
  assert.deepEqual([world.gh.pulls[0]!.repo, world.gh.pulls[0]!.baseRefName], ['dono/loja', 'main']);
  world.git('push', '-q', 'https://github.com/dono/copia.git', 'main:refs/heads/nova');
  assert.equal(world.publish(id, '--into', 'nova', 'dono/copia').code, 0);
  assert.equal(world.gh.pulls[1]!.baseRefName, 'nova');
  // Repetido em cada um, nada é gravado de novo, e o status mostra os dois.
  const events = world.events(id).length;
  for (const slug of ['dono/loja', 'dono/copia']) assert.equal(world.publish(id, slug).code, 0);
  assert.equal(world.events(id).length, events);
  assert.deepEqual(world.lines(id).filter((line) => line.startsWith('PR: ')), world.gh.pulls.map(({ url }) => `PR: ${url}`));
  assert.deepEqual(world.status(id).delivery.pull_requests.map((pull: Pull) => pull.url), world.gh.pulls.map(({ url }) => url));
  assert.match(world.publish(id, '--into', 'nova').out.at(-1)!, / dono\/copia --into nova$|time\/loja --into nova$/);
});

/** O `publish` sai com 1, diz isto, e nada muda no GitHub. */
function refused(world: GitHub, id: string, ...expected: (string | RegExp)[]): void {
  const before = [world.refs('dono/loja'), world.refs('dono/copia')];
  const { code, err } = world.publish(id, 'dono/loja');
  assert.equal(code, 1, String(expected[0]));
  expected.forEach((line, i) => (typeof line === 'string' ? assert.equal(err[i], line) : assert.match(err.join('\n'), line)));
  assert.deepEqual([world.refs('dono/loja'), world.refs('dono/copia')], before, String(expected[0]));
  assert.deepEqual(world.created(), []);
}

test('D26: cada coisa que impede o PR é dita, sai com 1 e não envia nada', async (t) => {
  const world = new GitHub(t);
  const id = world.run();
  await world.settled(id);
  assert.deepEqual(world.publish(id).err, [`só dá para publicar uma entrega; a execução ${id} está waiting`]);
  world.approve(id);
  assertState(await world.settled(id), 'delivered');
  const [branch, repo, text] = [BRANCH(id), world.path('repo'), world.runPath(id, 'pr.md')];
  const commit = world.git('rev-parse', branch).trim();
  const refuses = (...expected: (string | RegExp)[]): void => refused(world, id, ...expected);
  const other = world.publish(id, 'dono/outra');
  assert.deepEqual([other.code, other.err], [1, [`dono/outra não é um remoto de ${repo} no GitHub`, 'os que são: dono/copia, dono/loja']]);
  assert.equal(world.cli('publish', id, 'loja').code, 2);

  world.gh = { ...world.gh, login: false };
  refuses('o gh ainda não entrou no GitHub; entre com: gh auth login');
  world.gh = { ...world.gh, login: true };
  // Só com o que o Ovenbird usa: em muita máquina o gh mora na mesma pasta que o git.
  const { PATH } = world.env;
  world.onlyPrograms('git', 'flock');
  refuses('falta o gh, o programa do GitHub que abre o PR; instale por https://cli.github.com');
  world.env.PATH = PATH;

  world.git('branch', '-m', branch, 'guardada');
  refuses(`a branch ${branch} não existe mais em ${repo}; para criar de novo: git -C ${repo} branch ${branch} ${commit.slice(0, 12)}`);
  world.git('branch', branch, 'main');
  refuses(/^a branch \S+ já não é a que foi provada: /);
  world.git('branch', '-f', branch, 'guardada');

  const body = read(text);
  fs.writeFileSync(text, 'é'.repeat(65_001));
  refuses(`o texto passa do que o GitHub aceita; encurte ${text} e repita`);
  fs.rmSync(text);
  // O texto da pessoa está lá, e nunca vai no lugar dele.
  assert.ok(fs.existsSync(world.runPath(id, 'entrega.md')));
  refuses(`o texto do PR sumiu: ${text}`);
  fs.writeFileSync(text, body);

  // A main de lá anda, por um commit que nunca passou por esta máquina.
  const there = ['-C', world.path('github/dono/loja.git')];
  const far = world.git(...there, '-c', 'user.name=Bia', '-c', 'user.email=bia@example.com', 'commit-tree', 'main^{tree}', '-p', 'main', '-m', 'lá').trim();
  world.git(...there, 'update-ref', 'refs/heads/main', far);
  assert.throws(() => world.git('cat-file', '-e', far));
  refuses(`não dá para saber o que o PR levaria: a main de dono/loja tem commits que não estão aqui; atualize antes com: git -C ${repo} fetch origin`);
  world.git('push', '-q', 'https://github.com/dono/loja.git', '+main');

  assert.equal(world.cli('review', id, 'recusaria', 'não serve').code, 0);
  refuses(/^você recusou esta entrega; /);
});

test('R15: o que a pessoa mudou no pr.md vai como ela deixou', async (t) => {
  const world = new GitHub(t);
  const { id } = await world.through();
  const mine = `${read(world.runPath(id, 'pr.md'))}\n- [x] Self-reviewed the diff\n`;
  fs.writeFileSync(world.runPath(id, 'pr.md'), mine);
  assert.equal(world.publish(id, 'dono/loja').code, 0);
  assert.equal(world.gh.pulls[0]!.body, mine);
});

test('R15: numa entrega de antes do pr.md, o PR leva o texto da entrega, e o status não fala dele', async (t) => {
  const world = new GitHub(t);
  const { id } = await world.through();
  const file = world.runPath(id, 'events.jsonl');
  const events = world.events(id).map((event) => {
    const { delivery } = ((event as { data?: { delivery?: Record<string, unknown> } }).data ?? {});
    delete delivery?.pull_text;
    return JSON.stringify(event);
  });
  fs.writeFileSync(file, `${events.join('\n')}\n`);
  fs.rmSync(world.runPath(id, 'pr.md'));
  assert.equal(world.lines(id).some((line) => line.includes('pr.md')), false);
  const text = read(world.runPath(id, 'entrega.md'));
  fs.rmSync(world.runPath(id, 'entrega.md'));
  refused(world, id, `o texto da entrega sumiu: ${world.runPath(id, 'entrega.md')}`);
  fs.writeFileSync(world.runPath(id, 'entrega.md'), text);
  assert.equal(world.publish(id, 'dono/loja').code, 0);
  assert.equal(world.gh.pulls[0]!.body, text);
});

test('D27: uma branch que já está lá com outro commit nunca é sobrescrita, e a recusa do gancho da pessoa aparece', async (t) => {
  const world = new GitHub(t);
  const { id } = await world.through();
  const [branch, repo] = [BRANCH(id), world.path('repo')];
  fs.mkdirSync(path.join(repo, '.git/hooks'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.git/hooks/pre-push'), '#!/bin/sh\necho "o gancho disse não"\nexit 1\n', { mode: 0o755 });
  refused(world, id, /^o gancho disse não$/m, /^o git não enviou a branch a dono\/loja; o motivo está acima, e nenhum PR foi aberto$/m);
  fs.rmSync(path.join(repo, '.git/hooks/pre-push'));

  world.git('push', '-q', 'https://github.com/dono/loja.git', `main:refs/heads/${branch}`);
  refused(world, id, new RegExp(`^a branch ${branch} já existe em dono/loja com outro commit \\([0-9a-f]{12}\\), e nada foi enviado; apague a de lá, se ela não serve, e repita$`));
});

test('D26: um PR que levaria commits de outra coisa é recusado, com a conta', async (t) => {
  const world = new GitHub(t);
  world.advance({ 'meu.txt': 'x' });
  world.advance({ 'meu.txt': 'y' });
  const { id } = await world.through();
  const { code, err } = world.publish(id, 'dono/loja');
  assert.deepEqual([code, err], [1, ['o PR levaria também 2 commits que não são desta entrega: a main de dono/loja não tem a base dela; envie a sua main antes, ou escolha outra com --into']]);
});

test('D28: se o PR não abriu depois do envio, o mesmo comando repetido abre um só; dois ao mesmo tempo também', async (t) => {
  const world = new GitHub(t);
  const { id } = await world.through();
  // Alguém com uma cópia do repositório tem um PR de uma branch com o mesmo nome.
  world.gh = { ...world.gh, broken: true, pulls: [{ repo: 'dono/loja', head: BRANCH(id), baseRefName: 'main', title: 'x', body: '', url: 'https://github.com/dono/loja/pull/1', isCrossRepository: true }] };
  const failed = world.publish(id, 'dono/loja');
  assert.deepEqual([failed.code, failed.err.slice(-2)], [1, ['a branch foi enviada a dono/loja, mas o PR não abriu: HTTP 502: Bad Gateway', `para tentar de novo: ovenbird publish ${id} dono/loja`]]);
  assert.equal(world.events(id).at(-1)!.type, 'ended');
  world.gh = { ...world.gh, broken: false };
  const both = await Promise.all([world.cliAsync('publish', id, 'dono/loja'), world.cliAsync('publish', id, 'dono/loja')]);
  assert.ok(both.some(({ code }) => code === 0), JSON.stringify(both));
  assert.equal(world.gh.pulls.length, 2);
  assert.equal(world.events(id).filter(({ type }) => type === 'published').length, 1);
});

test('D26: uma execução sem branch não tem o que publicar', async (t) => {
  const world = new ProofWorld(t);
  const { id } = await world.through();
  assert.equal(world.cli('publish', id).err, `a execução ${id} não criou uma branch: o fluxo dela não tem um passo com deliver; a mudança está em ${world.runPath(id, 'changes.patch')}\n`);
});
