import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, type TestContext } from 'node:test';
import { BRANCH, DeliveryWorld } from './deliveries.ts';
import { FIXED } from './proofs.ts';
import { flow } from './world.ts';

const ID = 'abc123';
const NOTICE = 'o PR já foi aberto pelo Ovenbird; ignore o convite do GitHub para abrir outro';
const LINK = 'PR: https://github.com/dono/loja/pull/7';
const INVITATION = [`Create a pull request for '${BRANCH(ID)}' on GitHub by visiting:`, `     https://github.com/dono/loja/pull/new/${BRANCH(ID)}`];
const FAILED = 'o git não enviou a branch a dono/loja; o motivo está acima, e nenhum PR foi aberto';

/** Uma linha de `echo` para um gancho, com o texto entre aspas. */
const says = (lines: string[]): string[] => lines.map((line) => `echo "${line}"`);
/** Quantas linhas da saída são o aviso. */
const notices = (lines: string[]): number => lines.filter((line) => line.includes('já foi aberto') || line.includes('ignore o convite')).length;

/**
 * Um projeto com a execução já entregue, escrita à mão: a caixa não abre outra caixa, então não há passo real.
 * O GitHub é um repositório vazio numa pasta, alcançado por `insteadOf`, e os ganchos dele escrevem o que o GitHub diria.
 */
class Delivered extends DeliveryWorld {
  constructor(t: TestContext) {
    super(t);
    fs.copyFileSync(path.join(import.meta.dirname, 'fake-gh.mjs'), this.path('bin/gh'));
    fs.chmodSync(this.path('bin/gh'), 0o755);
    this.ghState({});
    fs.writeFileSync(this.path('.gitconfig'), `[url "${this.path('github')}/"]\n\tinsteadOf = https://github.com/\n`);
    fs.mkdirSync(this.path('github/dono'), { recursive: true });
    this.git('clone', '-q', '--bare', this.path('repo'), this.path('github/dono/loja.git'));
    this.git('remote', 'add', 'origin', 'https://github.com/dono/loja.git');
    const base = this.git('rev-parse', 'main').trim();
    this.git('switch', '-q', '-c', BRANCH(ID));
    const commit = this.advance({ 'src/total.mjs': FIXED });
    this.git('switch', '-q', 'main');
    this.writeRun(base, commit);
    this.hook('github/dono/loja.git/hooks/post-receive', ...says(INVITATION));
  }

  /** Grava `gh.json` com o padrão, mais as mudanças. */
  ghState(changes: object = {}): void {
    fs.writeFileSync(this.path('gh.json'), JSON.stringify({ login: true, broken: false, repos: { 'dono/loja': 'PRIVATE' }, pulls: [], calls: [], ...changes }));
  }

  /** A execução entregue, com quatro eventos, na pasta que o `publish` lê. */
  writeRun(base: string, commit: string): void {
    const dir = this.runPath(ID);
    fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'flow/flow.json'), JSON.stringify(flow('deliver', { deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } } }), null, 2));
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: this.path('repo'), flow: 'flow.json' }, null, 2));
    fs.writeFileSync(path.join(dir, 'ticket.md'), '# Frete\n');
    fs.writeFileSync(path.join(dir, 'entrega.md'), 'Frete grátis a partir de R$ 100.\n');
    const at = '2026-01-01T00:00:00.000Z';
    const bodies = [
      { type: 'run_created', project: 'loja', flow: 'teste', base, from: 'refs/heads/main' },
      { type: 'step_started', step: 'deliver', visit: 1, interrupted: false },
      { type: 'step_finished', step: 'deliver', verdict: 'done', data: { delivery: { branch: BRANCH(ID), commit, base, from: 'refs/heads/main', attention: [] } } },
      { type: 'ended', state: 'delivered', changes: 'saved' },
    ];
    fs.writeFileSync(path.join(dir, 'events.jsonl'), bodies.map((body, index) => JSON.stringify({ v: 1, seq: index + 1, at, ...body }) + '\n').join(''));
    fs.writeFileSync(path.join(dir, 'lock'), '');
  }

  /** Um gancho que roda no repositório da pessoa ou no GitHub de mentira: uma linha de shell por comando. */
  hook(file: string, ...commands: string[]): void {
    fs.mkdirSync(path.dirname(this.path(file)), { recursive: true });
    fs.writeFileSync(this.path(file), `#!/bin/sh\n${commands.join('\n')}\n`, { mode: 0o755 });
  }

  /** Roda `ovenbird publish` com as duas saídas no mesmo arquivo, na ordem em que saem. */
  publish(): { code: number | null; lines: string[] } {
    const file = this.path('saida.txt');
    fs.rmSync(file, { force: true });
    const fd = fs.openSync(file, 'a');
    const result = spawnSync(process.execPath, [this.program, 'publish', ID, 'dono/loja'], { cwd: this.home, env: this.env, stdio: ['ignore', fd, fd] });
    fs.closeSync(fd);
    const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n').map((line) => line.trimEnd());
    return { code: result.status, lines };
  }
}

test('issue 23, critério 1: quando o publish abre o PR, a saída termina com o aviso e o link', (t) => {
  const world = new Delivered(t);
  const { code, lines } = world.publish();
  assert.equal(code, 0, lines.join('\n'));
  assert.deepEqual(lines.slice(-2), [NOTICE, LINK]);
  assert.equal(notices(lines), 1);
});

test('issue 23, critério 1: o aviso vale também quando a branch já tinha sido enviada, e só faltava o PR', (t) => {
  const world = new Delivered(t);
  world.ghState({ broken: true });
  const first = world.publish();
  assert.equal(first.code, 1, first.lines.join('\n'));
  world.ghState({});
  const again = world.publish();
  assert.equal(again.code, 0, again.lines.join('\n'));
  assert.deepEqual(again.lines.slice(-2), [NOTICE, LINK]);
  assert.equal(again.lines.filter((line) => line.startsWith('remote:')).length, 0);
});

test('issue 23, critério 2: sem um PR aberto nesta chamada, o aviso não aparece', (t) => {
  // (a) o envio é recusado pelo GitHub de mentira.
  const refused = new Delivered(t);
  refused.hook('github/dono/loja.git/hooks/pre-receive', 'echo "não pode"', 'exit 1');
  const rejected = refused.publish();
  assert.equal(rejected.code, 1);
  assert.equal(rejected.lines.at(-1), FAILED);
  assert.equal(notices(rejected.lines), 0);

  // (b) o gh falha ao criar o PR.
  const broken = new Delivered(t);
  broken.ghState({ broken: true });
  const ghFailed = broken.publish();
  assert.equal(ghFailed.code, 1);
  assert.equal(ghFailed.lines.at(-1), 'para tentar de novo: ovenbird publish abc123 dono/loja');
  assert.equal(notices(ghFailed.lines), 0);

  // (c) publicar de novo, com o PR já aberto: só o link.
  const twice = new Delivered(t);
  assert.equal(twice.publish().code, 0);
  const second = twice.publish();
  assert.equal(second.code, 0);
  assert.equal(second.lines.at(-1), LINK);
  assert.equal(notices(second.lines), 0);

  // (d) o PR 3 aparece durante o envio, e o gh falha: o PR que já existia não leva o aviso.
  const existing = new Delivered(t);
  const pull = { repo: 'dono/loja', head: BRANCH(ID), baseRefName: 'main', title: 'x', body: '', url: 'https://github.com/dono/loja/pull/3', isCrossRepository: false };
  fs.writeFileSync(existing.path('gh-depois.json'), JSON.stringify({ login: true, broken: true, repos: { 'dono/loja': 'PRIVATE' }, pulls: [pull], calls: [] }));
  existing.hook('github/dono/loja.git/hooks/post-receive', 'cp "$HOME/gh-depois.json" "$HOME/gh.json"');
  const found = existing.publish();
  assert.equal(found.code, 0, found.lines.join('\n'));
  assert.equal(found.lines.at(-1), 'PR: https://github.com/dono/loja/pull/3');
  assert.equal(notices(found.lines), 0);
});

test('issue 23, critério 3: o que o gancho da pessoa e o GitHub dizem continua na tela, com o convite inteiro', (t) => {
  const world = new Delivered(t);
  world.hook('repo/.git/hooks/pre-push', 'echo "gancho: testes passaram"');
  world.hook('github/dono/loja.git/hooks/post-receive', ...says([...INVITATION, 'GitHub found 2 vulnerabilities']));
  const { code, lines } = world.publish();
  assert.equal(code, 0, lines.join('\n'));
  const shown = lines.filter((line) => line.startsWith('gancho:') || line.startsWith('remote:'));
  assert.deepEqual(shown, ['gancho: testes passaram', `remote: ${INVITATION[0]}`, `remote: ${INVITATION[1]}`, 'remote: GitHub found 2 vulnerabilities']);
});

test('issue 23, critério 4: o aviso vai na saída de erro, e a saída normal é a de antes', (t) => {
  const world = new Delivered(t);
  const { code, out, err } = world.cli('publish', ID, 'dono/loja');
  assert.equal(code, 0, err);
  assert.deepEqual(out.trimEnd().split('\n'), [`branch: ${BRANCH(ID)}`, `texto da entrega: ${world.runPath(ID, 'entrega.md')}`, 'sem prova: veja o texto da entrega; a cópia do ticket mudou, e não dá para contar', LINK]);
  assert.equal(err.trimEnd().split('\n').at(-1), NOTICE);
});
