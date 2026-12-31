import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';

const CLI = path.join(import.meta.dirname, '..', 'src', 'cli.ts');
const ENTREGA = 'fix/frete-aaaaaa';
const PARTIDA = 'feature/anterior';
const LINHA = 'Ovenbird-Run: aaaaaa';
const AJUSTE = { 'src/b.js': 'novo e ajuste\n', 'src/c.js': 'ajuste\n' };
const DIFERE = (files: string): string => `comparação: difere do que foi provado: ${files}`;
const IGUAL = 'comparação: igual ao que foi provado';
const NAO_ACHADA = 'comparação: não deu para comparar: a entrega não foi achada na feature/anterior nem na tronco';

type Files = Record<string, string>;
type Andou = { squash?: Files | null; antes?: string[]; noMeio?: () => void; anterior?: boolean };

/** A lista de nove linhas, com as trocadas: `lista({ 5: 'P' })`. */
const lista = (changed: Record<number, string> = {}): string => Array.from({ length: 9 }, (_, i) => `${changed[i + 1] ?? `l${i + 1}`}\n`).join('');

/** Troca `src/lista.js` por um link para `target`, na pasta de trabalho: o `write` seguinte o leva no commit. */
function viraLink(loja: Loja, target: string): void {
  fs.rmSync(path.join(loja.repo, 'src/lista.js'), { recursive: true, force: true });
  fs.symlinkSync(target, path.join(loja.repo, 'src/lista.js'));
}

/** Troca `src/lista.js` por uma pasta com `index.js`, na pasta de trabalho. */
function viraPasta(loja: Loja): void {
  fs.rmSync(path.join(loja.repo, 'src/lista.js'), { recursive: true, force: true });
  fs.mkdirSync(path.join(loja.repo, 'src/lista.js'));
  fs.writeFileSync(path.join(loja.repo, 'src/lista.js/index.js'), 'i\n');
}

/** Deixa `origin/HEAD` vazio: o git não consegue ler essa referência, como num arquivo estragado. */
function estragaHead(loja: Loja): void {
  const dir = path.join(loja.repo, '.git/refs/remotes/origin');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'HEAD'), '');
}

/**
 * O mundo do critério: um repositório com a principal, a branch de partida, a entrega e a pasta da execução escrita à mão.
 * Os commits têm datas fixas, um minuto depois do anterior, e a comparação roda no `review` de verdade.
 */
class Loja {
  readonly home: string;
  readonly repo: string;
  readonly env: NodeJS.ProcessEnv;
  readonly principal: string;
  primeiro = '';
  #minute = 0;

  constructor(t: TestContext, { principal = 'tronco', comLista = false } = {}) {
    this.home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-168-')));
    t.after(() => fs.rmSync(this.home, { recursive: true, force: true }));
    this.repo = path.join(this.home, 'repo');
    this.principal = principal;
    const clean = Object.entries(process.env).filter(([name]) => !/^(GIT_|XDG_|OVENBIRD)/.test(name));
    this.env = { ...Object.fromEntries(clean), HOME: this.home, TZ: 'UTC', GIT_CONFIG_NOSYSTEM: '1' };
    fs.writeFileSync(path.join(this.home, '.gitconfig'), '[user]\n\tname = Pessoa\n\temail = pessoa@example.com\n');
    fs.mkdirSync(this.repo);
    this.git('init', '-q', '-b', principal);
    this.git('config', 'remote.origin.url', this.repo);
    this.primeiro = this.commit({ 'src/a.js': 'velho\n', 'src/b.js': 'velho\n', 'src/c.js': 'velho\n', ...(comLista ? { 'src/lista.js': lista() } : {}) }, 'primeiro');
  }

  /** O próximo minuto, em ISO. */
  tick(): string {
    this.#minute++;
    return new Date(Date.UTC(2026, 0, 1, 0, this.#minute)).toISOString();
  }

  run(args: string[], ok = [0]): string {
    const date = this.tick();
    const result = spawnSync('git', args, {
      cwd: this.repo, encoding: 'utf8', timeout: 60_000, env: { ...this.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
    assert.ok(ok.includes(result.status ?? -1), `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  }

  git(...args: string[]): string {
    return this.run(args);
  }

  write(files: Files): void {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(this.repo, file)), { recursive: true });
      fs.writeFileSync(path.join(this.repo, file), text);
    }
    this.git('add', '-A');
  }

  /** Um commit com esses arquivos na branch aberta. */
  commit(files: Files, message: string): string {
    this.write(files);
    this.git('commit', '-q', '-m', message);
    return this.git('rev-parse', 'HEAD');
  }

  /** Um commit na branch `branch`, que fica aberta. */
  em(branch: string, files: Files, message: string): string {
    this.git('switch', '-q', branch);
    return this.commit(files, message);
  }

  /** `branch` recebe `from` por um commit de merge; `options` vêm antes de `from`. */
  merge(branch: string, from: string, ...options: string[]): void {
    this.git('switch', '-q', branch);
    this.run(['merge', '-q', '--no-ff', '--no-edit', ...options, from]);
    assert.equal(this.git('rev-list', '--parents', '-n', '1', 'HEAD').split(' ').length, 3, `${branch}: era para ser um merge`);
  }

  /** O mesmo, com um conflito em `files`, que a pessoa resolve com esse conteúdo. */
  mergeResolvido(branch: string, from: string, files: Files): void {
    this.git('switch', '-q', branch);
    this.run(['merge', '-q', '--no-ff', '--no-edit', from], [0, 1]);
    assert.equal(this.git('diff', '--name-only', '--diff-filter=U'), Object.keys(files).join('\n'));
    this.write(files);
    this.run(['commit', '-q', '--no-edit']);
  }

  partida(files: Files = { 'src/a.js': 'anterior\n' }, message = 'anterior'): void {
    this.git('switch', '-q', '-c', PARTIDA, this.principal);
    this.commit(files, message);
  }

  /**
   * A branch da entrega, a partir de `start`, e a pasta da execução. `mais` são outros arquivos que ela troca;
   * `semFrom` tira de onde ela partiu do registro, como numa execução de antes.
   */
  entrega(mais: Files = {}, start = PARTIDA, semFrom = false): string {
    const base = this.git('rev-parse', start);
    const from = semFrom ? undefined : `refs/heads/${start}`;
    this.git('switch', '-q', '-c', ENTREGA, start);
    const commit = this.commit({ 'src/b.js': 'novo\n', ...mais }, `fix: frete\n\nTroca o frete.\n\n${LINHA}`);
    const dir = path.join(this.home, '.local/state/ovenbird/runs/aaaaaa');
    fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
    const json = (file: string, value: unknown): void => fs.writeFileSync(path.join(dir, file), JSON.stringify(value, null, 2) + '\n');
    fs.writeFileSync(path.join(dir, 'ticket.md'), '# Frete\n');
    fs.writeFileSync(path.join(dir, 'lock'), '');
    json('project.json', { version: 1, name: 'loja', repository: this.repo, flow: 'flow/flow.json' });
    json('flow/flow.json', { version: 1, flow: 'entrega', start: 'deliver', steps: { deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } } } });
    const events = [
      { type: 'run_created', project: 'loja', flow: 'entrega', base, from },
      { type: 'step_started', step: 'deliver', visit: 1, interrupted: false },
      { type: 'step_finished', step: 'deliver', verdict: 'done', data: { delivery: { branch: ENTREGA, commit, base, from, attention: [] } } },
      { type: 'ended', state: 'delivered' },
    ];
    fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((event, i) => JSON.stringify({ v: 1, seq: i + 1, at: this.tick(), ...event }) + '\n').join(''));
    return commit;
  }

  /** A branch de partida e a entrega, como a maioria dos casos as quer. */
  montar(): void {
    this.partida();
    this.entrega();
  }

  /** Abre a branch temporária, criada da principal. */
  temporaria(name = 'temporaria'): void {
    this.git('switch', '-q', '-c', name, this.principal);
  }

  /** O squash da entrega na temporária, com a linha dela sozinha no fim. `antes` são linhas logo antes dela. */
  squash(files: Files = {}, antes: string[] = []): string {
    return this.em('temporaria', { 'src/b.js': 'novo\n', ...files }, `fix: frete (#2)\n\n${[...antes, LINHA].join('\n')}`);
  }

  /** O fim do tronco: as referências do remoto no último commit da temporária, e ela apagada. */
  fim(): string {
    const last = this.git('rev-parse', 'refs/heads/temporaria');
    this.git('update-ref', `refs/remotes/origin/${this.principal}`, last);
    this.git('symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${this.principal}`);
    this.git('switch', '-q', this.principal);
    this.git('branch', '-q', '-D', 'temporaria');
    return last;
  }

  /** O tronco andou: a temporária com `anterior`, `colega`, o squash da entrega e `depois`, e o fim. `squash: null` não põe squash. */
  andou({ squash = {}, antes = [], noMeio = () => {}, anterior = true }: Andou = {}): string {
    this.temporaria();
    if (anterior) this.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
    this.commit({ 'src/colega.js': 'colega\n' }, 'colega');
    noMeio();
    if (squash !== null) this.squash(squash, antes);
    this.em('temporaria', { 'src/depois.js': 'depois\n' }, 'depois');
    return this.fim();
  }

  /** O `review` da execução, com as linhas que ele imprimiu. */
  ovenbird(...args: string[]): string[] {
    const result = spawnSync(process.execPath, [CLI, ...args], { cwd: this.home, encoding: 'utf8', timeout: 60_000, env: this.env });
    assert.equal(result.status, 0, `ovenbird ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trimEnd().split('\n');
  }

  /** A segunda linha de `review aaaaaa aceitaria`, a da comparação. */
  compared(): string {
    this.git('switch', '-q', this.principal);
    return this.ovenbird('review', 'aaaaaa', 'aceitaria')[1]!;
  }
}

test('issue 168, critério 1: o squash na principal com ajuste é comparado, e os arquivos que diferem aparecem na linha', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: AJUSTE });
  assert.equal(loja.compared(), DIFERE('src/b.js, src/c.js'));
});

test('issue 168, critério 1: o squash é achado na principal local, na do remoto, e com `main` sem origin/HEAD ou apontando para outra', (t) => {
  const local = new Loja(t);
  local.montar();
  const last = local.andou({ squash: AJUSTE });
  local.git('update-ref', 'refs/heads/tronco', last);
  local.git('reset', '-q', '--hard');
  local.git('update-ref', 'refs/remotes/origin/tronco', local.primeiro);

  const semHead = new Loja(t, { principal: 'main' });
  semHead.montar();
  semHead.andou({ squash: AJUSTE });
  semHead.git('symbolic-ref', '--delete', 'refs/remotes/origin/HEAD');

  const aponta = new Loja(t, { principal: 'main' });
  aponta.montar();
  aponta.andou({ squash: AJUSTE });
  aponta.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/master');

  assert.deepEqual([local.compared(), semHead.compared(), aponta.compared()], [DIFERE('src/b.js, src/c.js'), DIFERE('src/b.js, src/c.js'), DIFERE('src/b.js, src/c.js')]);
});

test('issue 168, critério 1: uma branch da entrega atualizada com a principal não esconde o ajuste do squash', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: AJUSTE, noMeio: () => loja.merge(ENTREGA, 'temporaria') });
  assert.equal(loja.compared(), DIFERE('src/b.js, src/c.js'));
});

test('issue 168, critério 1: um squash igual ao que foi provado não difere, com ou sem o commit `anterior` da principal', (t) => {
  const com = new Loja(t);
  com.montar();
  com.andou();
  const sem = new Loja(t);
  sem.montar();
  sem.andou({ anterior: false, squash: { 'src/a.js': 'anterior\n' } });
  assert.deepEqual([com.compared(), sem.compared()], [IGUAL, IGUAL]);
});

test('issue 168, critério 1: trabalho que a branch de partida recebeu não conta como ajuste, e o que a entrega ganhou conta', (t) => {
  const junto = (squash: Files, apagada: string): string => {
    const loja = new Loja(t);
    loja.montar();
    loja.em(PARTIDA, { 'src/d.js': 'd\n' }, 'mais trabalho');
    loja.merge(ENTREGA, PARTIDA);
    loja.temporaria();
    loja.commit({ 'src/a.js': 'anterior\n', 'src/d.js': 'd\n' }, 'anterior');
    loja.squash(squash);
    loja.fim();
    loja.git('branch', '-q', '-D', apagada);
    return loja.compared();
  };
  assert.deepEqual([junto({}, PARTIDA), junto({ 'src/c.js': 'ajuste\n' }, ENTREGA)], [IGUAL, DIFERE('src/c.js')]);
});

test('issue 168, critério 1: o que a entrega perdeu no squash aparece como diferença, e a lista do colega que sumiu também', (t) => {
  const tirado = new Loja(t, { comLista: true });
  tirado.partida();
  tirado.entrega({ 'src/c.js': 'novo\n' });
  tirado.em(PARTIDA, { 'src/d.js': 'd\n' }, 'mais trabalho');
  tirado.temporaria();
  tirado.commit({ 'src/a.js': 'anterior\n', 'src/d.js': 'd\n' }, 'anterior');
  tirado.commit({ 'src/c.js': 'novo\n' }, `fix: frete (#2)\n\n${LINHA}`);
  tirado.fim();
  tirado.git('branch', '-q', '-D', ENTREGA);

  const desfeito = new Loja(t, { comLista: true });
  desfeito.partida();
  desfeito.entrega({ 'src/lista.js': lista({ 9: 'entrega' }) });
  desfeito.temporaria();
  desfeito.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  desfeito.commit({ 'src/lista.js': lista({ 1: 'colega' }) }, 'colega');
  desfeito.squash({ 'src/lista.js': lista({ 9: 'entrega' }) });
  desfeito.fim();

  assert.deepEqual([tirado.compared(), desfeito.compared()], [DIFERE('src/b.js'), DIFERE('src/lista.js')]);
});

test('issue 168, critério 1: uma entrega refeita por rebase com a principal depois é comparada com o squash dela', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.temporaria();
  loja.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  loja.run(['rebase', '-q', '--onto', 'temporaria', PARTIDA, ENTREGA]);
  assert.equal(loja.git('rev-list', '--count', `temporaria..${ENTREGA}`), '1');
  loja.em('temporaria', { 'src/c.js': 'colega\n' }, 'colega');
  loja.squash({ 'src/c.js': 'velho\n' });
  loja.fim();
  assert.equal(loja.compared(), DIFERE('src/c.js'));
});

test('issue 168, critério 1: um arquivo com conflito conta conforme o squash leva o que a pessoa resolveu', (t) => {
  const comecar = (): Loja => {
    const loja = new Loja(t, { comLista: true });
    loja.partida({ 'src/lista.js': lista({ 5: 'P' }) });
    loja.entrega({ 'src/lista.js': lista({ 5: 'P e B' }) });
    loja.temporaria();
    loja.commit({ 'src/lista.js': lista({ 1: 'colega', 5: 'P' }) }, 'anterior');
    return loja;
  };
  const semBranch = (quinta: string): string => {
    const loja = comecar();
    loja.squash({ 'src/lista.js': lista({ 1: 'colega', 5: quinta }) });
    loja.fim();
    loja.git('branch', '-q', '-D', ENTREGA);
    return loja.compared();
  };
  const resolvida = (): string => {
    const loja = comecar();
    const files = { 'src/lista.js': lista({ 1: 'colega', 5: 'P e B' }) };
    loja.mergeResolvido(ENTREGA, 'temporaria', files);
    loja.squash(files);
    loja.fim();
    return loja.compared();
  };
  assert.deepEqual([semBranch('P e B'), resolvida(), semBranch('outra')], [IGUAL, IGUAL, DIFERE('src/lista.js')]);
});

test('issue 168, critério 1: ajustes em commits de squash diferentes, e a branch de partida que recebe a principal, são todos achados', (t) => {
  const dois = new Loja(t);
  dois.montar();
  dois.temporaria();
  dois.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  dois.squash();
  dois.commit({ 'src/c.js': 'ajuste\n' }, `fix: frete, de novo (#3)\n\n${LINHA}`);
  dois.fim();

  const recebida = new Loja(t);
  recebida.montar();
  recebida.andou({ squash: AJUSTE });
  recebida.merge(PARTIDA, 'refs/remotes/origin/tronco');

  const citada = new Loja(t);
  citada.partida(undefined, 'anterior\n\nOvenbird-Run: bbbbbb');
  citada.entrega();
  citada.andou({ squash: AJUSTE, antes: ['Ovenbird-Run: bbbbbb'] });

  assert.deepEqual([dois.compared(), recebida.compared(), citada.compared()], [DIFERE('src/c.js'), DIFERE('src/b.js, src/c.js'), DIFERE('src/b.js, src/c.js')]);
});

test('issue 168, critério 1: com dois commits que trazem a linha, um ajuste no primeiro aparece mesmo com o segundo limpo', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.temporaria();
  loja.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  loja.squash({ 'src/c.js': 'ajuste\n' });
  loja.commit({ 'README.md': '# loja\n' }, `docs: frete (#3)\n\n${LINHA}`);
  loja.fim();
  assert.equal(loja.compared(), DIFERE('README.md, src/c.js'));
});

test('issue 168, critério 1: um arquivo que só a branch de partida mudou, e em que o squash desfaz o trabalho do colega, difere', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.temporaria();
  loja.commit({ 'src/a.js': 'colega\n' }, 'colega');
  loja.squash({ 'src/a.js': 'anterior\n' });
  loja.fim();
  assert.equal(loja.compared(), DIFERE('src/a.js'));
});

test('issue 168, critério 1: sem origin/HEAD, com `main` e `master`, a `main` é a principal', (t) => {
  const loja = new Loja(t, { principal: 'main' });
  loja.montar();
  loja.andou({ squash: AJUSTE });
  loja.git('symbolic-ref', '--delete', 'refs/remotes/origin/HEAD');
  loja.git('branch', 'master', loja.primeiro);
  assert.equal(loja.compared(), DIFERE('src/b.js, src/c.js'));
});

test('issue 168, critério 1: um ajuste que a branch da entrega ganhou e o squash levou aparece; sem o squash, não', (t) => {
  const levou = (squash: Files): string => {
    const loja = new Loja(t);
    loja.montar();
    loja.em(ENTREGA, { 'src/c.js': 'ajuste\n' }, 'ajuste');
    loja.andou({ squash });
    return loja.compared();
  };
  const levouDepois = new Loja(t);
  levouDepois.montar();
  levouDepois.em(ENTREGA, { 'src/c.js': 'ajuste\n' }, 'ajuste');
  levouDepois.andou({ squash: { 'src/c.js': 'ajuste\n' } });
  levouDepois.merge(ENTREGA, 'refs/remotes/origin/tronco');
  assert.deepEqual([levou({ 'src/c.js': 'ajuste\n' }), levouDepois.compared(), levou({})], [DIFERE('src/c.js'), DIFERE('src/c.js'), IGUAL]);
});

test('issue 168, critério 1: um arquivo que só o squash criou, e que a entrega não tem, diz que só a documentação difere', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: { 'README.md': '# loja\n' } });
  assert.equal(loja.compared(), 'comparação: só a documentação difere do que foi provado: README.md');
});

test('issue 168, critério 1: a primeira linha do review diz que a entrega foi aceita com ajuste', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: AJUSTE });
  assert.ok(loja.ovenbird('review', 'aaaaaa', 'aceitaria')[0]!.endsWith('aceitaria, com ajuste (#5)'));
});

test('issue 168, critério 1: sem origin/HEAD e sem `main`, a `master` que só tem o squash na cópia de outro remoto é achada', (t) => {
  const loja = new Loja(t, { principal: 'master' });
  loja.montar();
  const last = loja.andou({ squash: AJUSTE });
  loja.git('remote', 'add', 'outro', loja.repo);
  loja.git('update-ref', 'refs/remotes/outro/master', last);
  loja.git('update-ref', '-d', 'refs/remotes/origin/master');
  loja.git('symbolic-ref', '--delete', 'refs/remotes/origin/HEAD');
  assert.equal(loja.compared(), DIFERE('src/b.js, src/c.js'));
});

test('issue 168, critério 1: com origin/HEAD vazio, a `main` é a principal, e o squash dela é comparado', (t) => {
  const loja = new Loja(t, { principal: 'main' });
  loja.montar();
  loja.andou({ squash: AJUSTE });
  estragaHead(loja);
  assert.equal(loja.compared(), DIFERE('src/b.js, src/c.js'));
});

test('issue 168, critério 1: um git sem `--attr-source` diz que não deu para comparar, com a mensagem de hoje', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: AJUSTE });
  // Um git de antes do 2.41 recusa a opção que diz de onde ler os atributos.
  const old = path.join(loja.home, 'velho');
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'git'), `#!/bin/sh\nfor arg; do case "$arg" in --attr-source=*) echo "unknown option: $arg" >&2; exit 129;; esac; done\nexec ${real} "$@"\n`, { mode: 0o755 });
  loja.env.PATH = `${old}:${loja.env.PATH}`;
  assert.equal(loja.compared(), 'comparação: não deu para comparar: o git não conseguiu juntar a entrega com a base de hoje dela, e isso pede o git 2.41 ou mais novo');
});

test('issue 168, critério 1: a comparação não escreve nada no repositório da pessoa', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: AJUSTE });
  loja.git('switch', '-q', loja.principal);
  const snapshot = (): string[] => [loja.git('for-each-ref'), loja.git('status', '--porcelain'), loja.git('count-objects', '-v')];
  const before = snapshot();
  assert.equal(loja.compared(), DIFERE('src/b.js, src/c.js'));
  assert.deepEqual(snapshot(), before);
});

test('issue 168, critério 1: um squash com conflito nos dois merges é igual se é como na entrega, e difere se não é', (t) => {
  const comConflito = (quinta: string): string => {
    const loja = new Loja(t, { comLista: true });
    loja.partida();
    loja.entrega({ 'src/lista.js': lista({ 5: 'E' }) });
    loja.temporaria();
    loja.commit({ 'src/lista.js': lista({ 5: 'C' }) }, 'colega');
    loja.squash({ 'src/lista.js': lista({ 5: quinta }) });
    loja.fim();
    return loja.compared();
  };
  assert.deepEqual([comConflito('E'), comConflito('C e E')], [IGUAL, DIFERE('src/lista.js')]);
});

test('issue 168, critério 1: um arquivo que a entrega trocou por um link ou por uma pasta, e que está no squash como na entrega, não difere', (t) => {
  const porLink = new Loja(t, { comLista: true });
  porLink.partida();
  viraLink(porLink, 'a.js');
  porLink.entrega();
  porLink.temporaria();
  porLink.commit({ 'src/a.js': 'anterior\n', 'src/lista.js': lista({ 1: 'colega' }) }, 'anterior');
  viraLink(porLink, 'a.js');
  porLink.squash();
  assert.equal(porLink.git('diff-tree', '-r', ENTREGA, 'temporaria'), '');
  porLink.fim();

  const porPasta = new Loja(t, { comLista: true });
  porPasta.partida();
  viraPasta(porPasta);
  porPasta.entrega();
  porPasta.temporaria();
  porPasta.commit({ 'src/a.js': 'anterior\n', 'src/lista.js': lista({ 1: 'colega' }) }, 'anterior');
  viraPasta(porPasta);
  porPasta.squash();
  assert.equal(porPasta.git('diff-tree', '-r', ENTREGA, 'temporaria'), '');
  porPasta.fim();

  assert.deepEqual([porLink.compared(), porPasta.compared()], [IGUAL, IGUAL]);
});

test('issue 168, critério 1: na disputa de um arquivo com uma pasta ou um link, a linha traz o arquivo, e não o nome que o git inventa', (t) => {
  const link = new Loja(t, { comLista: true });
  link.partida();
  viraLink(link, 'a.js');
  link.entrega();
  link.temporaria();
  link.commit({ 'src/a.js': 'anterior\n', 'src/lista.js': lista({ 1: 'colega' }) }, 'anterior');
  viraLink(link, 'b.js');
  link.squash();
  link.fim();

  const pasta = new Loja(t, { comLista: true });
  pasta.partida();
  viraPasta(pasta);
  pasta.entrega();
  pasta.temporaria();
  pasta.commit({ 'src/a.js': 'anterior\n', 'src/lista.js': lista({ 1: 'colega' }) }, 'anterior');
  pasta.squash();
  pasta.fim();

  const perdida = new Loja(t, { comLista: true });
  perdida.partida();
  perdida.entrega({ 'src/lista.js': lista({ 9: 'entrega' }) });
  perdida.temporaria();
  viraPasta(perdida);
  perdida.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  perdida.squash();
  perdida.fim();

  assert.deepEqual(
    [link.compared(), pasta.compared(), perdida.compared()],
    [DIFERE('src/lista.js'), DIFERE('src/lista.js, src/lista.js/index.js'), DIFERE('src/lista.js')],
  );
});

test('issue 168, critério 1: um arquivo que a entrega criou numa pasta que o colega renomeou não difere se ficou onde ela o pôs, e difere se mudou', (t) => {
  const renomeada = (squash: (loja: Loja) => void): string => {
    const loja = new Loja(t);
    loja.commit({ 'velha/1.js': lista(), 'velha/2.js': lista({ 1: 'x' }), 'velha/3.js': lista({ 2: 'y' }) }, 'pastas');
    loja.partida();
    loja.entrega({ 'velha/novo.js': 'arquivo novo\n' });
    loja.temporaria();
    loja.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
    loja.git('mv', 'velha', 'nova');
    loja.git('commit', '-q', '-m', 'colega renomeia a pasta');
    squash(loja);
    loja.fim();
    return loja.compared();
  };
  assert.deepEqual([
    renomeada((loja) => loja.squash({ 'velha/novo.js': 'arquivo novo\n' })),
    renomeada((loja) => loja.squash({ 'velha/novo.js': 'arquivo novo e ajuste\n' })),
    renomeada((loja) => loja.squash({ 'nova/novo.js': 'arquivo novo\n' })),
  ], [IGUAL, DIFERE('velha/novo.js'), DIFERE('nova/novo.js, velha/novo.js')]);
});

test('issue 168, critério 1: um arquivo que o colega criou na pasta que a entrega renomeou não difere se ficou onde ele o pôs', (t) => {
  const loja = new Loja(t);
  loja.commit({ 'velha/1.js': lista(), 'velha/2.js': lista({ 1: 'x' }), 'velha/3.js': lista({ 2: 'y' }) }, 'pastas');
  loja.partida();
  const moveTres = (): void => {
    fs.mkdirSync(path.join(loja.repo, 'nova'));
    loja.git('mv', 'velha/1.js', 'velha/2.js', 'velha/3.js', 'nova');
  };
  moveTres();
  loja.entrega();
  loja.temporaria();
  loja.commit({ 'src/a.js': 'anterior\n', 'velha/outro.js': 'outro\n' }, 'anterior');
  moveTres();
  loja.squash();
  loja.fim();
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, critério 1: sem ponto comum entre os históricos, o merge só da mudança da entrega ainda vale', (t) => {
  const orfa = (squash: Files): string => {
    const loja = new Loja(t);
    loja.montar();
    loja.git('switch', '-q', loja.principal);
    loja.git('switch', '-q', '--orphan', 'temporaria');
    loja.commit({ 'src/a.js': 'anterior\n', 'src/b.js': 'velho\n', 'src/c.js': 'velho\n' }, 'anterior');
    loja.squash(squash);
    loja.fim();
    return loja.compared();
  };
  assert.deepEqual([orfa({}), orfa({ 'src/c.js': 'ajuste\n' })], [IGUAL, DIFERE('src/c.js')]);
});

test('issue 168, critério 2: uma entrega sem squash na principal segue a conta de hoje, com o ajuste dela', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: null });
  loja.em(ENTREGA, { 'src/c.js': 'ajuste\n' }, 'ajuste');
  assert.equal(loja.compared(), DIFERE('src/c.js'));
});

test('issue 168, critério 2: uma entrega sem squash na principal, nem na de partida, diz que não deu para comparar', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: null });
  assert.equal(loja.compared(), NAO_ACHADA);
});

test('issue 168, critério 2: uma entrega que a principal recebeu por merge, sem squash, segue a conta de hoje', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.temporaria();
  loja.merge('temporaria', ENTREGA);
  loja.fim();
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, critério 2: o squash que chega à principal por dentro de um merge, com outra linha dela, diz que não deu para comparar', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.temporaria('develop');
  loja.commit({ 'src/colega.js': 'colega\n' }, 'colega');
  loja.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  loja.commit({ 'src/b.js': 'novo\n' }, `fix: frete (#2)\n\n${LINHA}`);
  loja.merge(loja.principal, 'develop', '-m', 'Merge pull request #9 from dono/develop');
  loja.git('update-ref', `refs/remotes/origin/${loja.principal}`, `refs/heads/${loja.principal}`);
  loja.git('symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${loja.principal}`);
  assert.equal(loja.compared(), NAO_ACHADA);
});

test('issue 168, critério 2: um squash com ajuste que chega à principal por dentro de um merge não está na linha dela, e diz que não deu para comparar', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.temporaria('develop');
  loja.commit({ 'src/a.js': 'anterior\n', 'src/b.js': 'novo e ajuste\n' }, `fix: frete (#2)\n\n${LINHA}`);
  loja.merge(loja.principal, 'develop', '-m', 'Junta a develop');
  loja.git('update-ref', `refs/remotes/origin/${loja.principal}`, `refs/heads/${loja.principal}`);
  loja.git('symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${loja.principal}`);
  assert.equal(loja.compared(), NAO_ACHADA);
});

test('issue 168, critério 2: como-hoje 1: a entrega partiu da própria principal, e ninguém a juntou', (t) => {
  const loja = new Loja(t);
  loja.entrega({}, 'tronco');
  loja.git('update-ref', 'refs/remotes/origin/tronco', loja.primeiro);
  loja.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/tronco');
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, critério 2: como-hoje 2: a branch de partida recebeu a entrega, sem ajuste', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: AJUSTE });
  loja.em(PARTIDA, { 'src/b.js': 'novo\n' }, `fix: frete (#4)\n\n${LINHA}`);
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, critério 2: como-hoje 3: não se sabe qual é a principal, sem origin/HEAD', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: AJUSTE });
  loja.git('symbolic-ref', '--delete', 'refs/remotes/origin/HEAD');
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, critério 2: como-hoje 4: a cópia da entrega está nos primeiros pais da branch de partida, e a principal avançou direto até ela', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.em(ENTREGA, { 'src/c.js': 'ajuste\n' }, 'ajuste');
  loja.em(PARTIDA, { 'src/b.js': 'novo\n' }, `fix: frete\n\nTroca o frete.\n\n${LINHA}`);
  loja.commit({ 'src/c.js': 'ajuste\n' }, 'ajuste');
  loja.temporaria();
  loja.git('merge', '-q', '--ff-only', PARTIDA);
  loja.fim();
  assert.equal(loja.compared(), DIFERE('src/c.js'));
});

test('issue 168, critério 2: com origin/HEAD vazio, a comparação fora do critério 1 sai como hoje, com o ajuste', (t) => {
  const deEntrega = new Loja(t);
  deEntrega.entrega({}, 'tronco');
  deEntrega.em(ENTREGA, { 'src/c.js': 'ajuste\n' }, 'ajuste');
  estragaHead(deEntrega);
  const deTronco = new Loja(t);
  deTronco.montar();
  deTronco.em(ENTREGA, { 'src/c.js': 'ajuste\n' }, 'ajuste');
  estragaHead(deTronco);
  assert.deepEqual([deEntrega.compared(), deTronco.compared()], [DIFERE('src/c.js'), DIFERE('src/c.js')]);
});

test('issue 168, critério 2: um squash que cita uma execução fora do histórico da base não conta, e diz que não deu para comparar', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: AJUSTE, antes: ['Ovenbird-Run: cccccc'] });
  assert.equal(loja.compared(), NAO_ACHADA);
});

test('issue 168, critério 2: um squash sem pai não conta, e diz que não deu para comparar', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.git('switch', '-q', loja.principal);
  loja.git('switch', '-q', '--orphan', 'temporaria');
  loja.commit({ 'src/b.js': 'novo\n', 'src/c.js': 'ajuste\n' }, `fix: frete (#2)\n\n${LINHA}`);
  loja.fim();
  assert.equal(loja.compared(), NAO_ACHADA);
});

test('issue 168, critério 2: uma entrega sem `from`, no registro e no commit, sai como hoje, mesmo com ajuste no squash', (t) => {
  const loja = new Loja(t);
  loja.partida();
  loja.entrega({}, PARTIDA, true);
  loja.andou({ squash: AJUSTE });
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, critério 2: uma entrega que partiu da principal, com ajuste só na branch dela, difere como hoje', (t) => {
  const loja = new Loja(t);
  loja.entrega({}, 'tronco');
  loja.em(ENTREGA, { 'src/c.js': 'ajuste\n' }, 'ajuste');
  loja.andou({ anterior: false, squash: {} });
  assert.equal(loja.compared(), DIFERE('src/c.js'));
});

test('issue 168, parte 2, critério 1: uma entrega que ninguém juntou diz onde foi procurada', (t) => {
  const aqui = new Loja(t);
  aqui.montar();
  aqui.git('update-ref', 'refs/remotes/origin/tronco', aqui.primeiro);
  aqui.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/tronco');
  assert.equal(aqui.compared(), NAO_ACHADA);
  const semRemoto = new Loja(t, { principal: 'main' });
  semRemoto.montar();
  assert.equal(semRemoto.compared(), 'comparação: não deu para comparar: a entrega não foi achada na feature/anterior nem na main');
});

test('issue 168, parte 2, critério 1: só a documentação difere, e ela não foi achada, diz que não deu para comparar', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: null });
  loja.em(ENTREGA, { 'README.md': '# loja\n' }, 'docs');
  assert.equal(loja.compared(), NAO_ACHADA);
});

test('issue 168, parte 2, critério 1: o aceite é gravado e contado, e a entrega aparece em aceitas sem comparação', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: null });
  loja.git('switch', '-q', loja.principal);
  const [primeira] = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(primeira, 'avaliação gravada: aceitaria (#5)');
  const eventos = fs.readFileSync(path.join(loja.home, '.local/state/ovenbird/runs/aaaaaa/events.jsonl'), 'utf8').trimEnd().split('\n');
  assert.deepEqual(JSON.parse(eventos.at(-1)!).compared, { problem: 'a entrega não foi achada na feature/anterior nem na tronco' });
  const stats = loja.ovenbird('stats', 'loja');
  assert.ok(stats.some((line) => line.startsWith('aceitas sem comparação:') && line.includes('aaaaaa')), stats.join('\n'));
  assert.ok(stats.includes('sequência: 1 de 10'), stats.join('\n'));
});

test('issue 168, parte 2, critério 1: a branch de partida apagada é citada pelo nome', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: null });
  loja.git('branch', '-q', '-D', PARTIDA);
  assert.equal(loja.compared(), NAO_ACHADA);
});

test('issue 168, parte 2, critério 1: uma entrega emendada sem a linha, juntada na principal por merge, conta como não achada', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.git('switch', '-q', ENTREGA);
  loja.git('commit', '-q', '--amend', '-m', 'fix: frete refeito');
  loja.temporaria();
  loja.merge('temporaria', ENTREGA);
  loja.fim();
  assert.equal(loja.compared(), NAO_ACHADA);
});

test('issue 168, parte 2, critério 2: um ajuste na branch da entrega aparece, mesmo sem achar a entrega', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: null });
  loja.em(ENTREGA, { 'src/c.js': 'ajuste\n', 'README.md': '# loja\n' }, 'ajuste');
  assert.equal(loja.compared(), DIFERE('README.md, src/c.js'));
});

test('issue 168, parte 2, critério 2: a entrega que só a principal local recebeu, por merge ou avanço direto, é achada', (t) => {
  const porMerge = new Loja(t);
  porMerge.montar();
  porMerge.merge(porMerge.principal, ENTREGA);
  porMerge.git('update-ref', `refs/remotes/origin/${porMerge.principal}`, porMerge.primeiro);
  porMerge.git('symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${porMerge.principal}`);
  const porAvanco = new Loja(t);
  porAvanco.montar();
  porAvanco.git('switch', '-q', porAvanco.principal);
  porAvanco.git('merge', '-q', '--ff-only', ENTREGA);
  porAvanco.git('update-ref', `refs/remotes/origin/${porAvanco.principal}`, porAvanco.primeiro);
  porAvanco.git('symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${porAvanco.principal}`);
  assert.deepEqual([porMerge.compared(), porAvanco.compared()], [IGUAL, IGUAL]);
});

test('issue 168, parte 2, critério 2: a entrega refeita por rebase, com a linha, e juntada na principal por merge é achada', (t) => {
  const loja = new Loja(t);
  loja.partida();
  const antes = loja.entrega();
  loja.em(PARTIDA, { 'src/d.js': 'd\n' }, 'mais trabalho');
  loja.git('rebase', '-q', PARTIDA, ENTREGA);
  assert.notEqual(loja.git('rev-parse', ENTREGA), antes);
  loja.temporaria();
  loja.merge('temporaria', ENTREGA);
  loja.fim();
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, parte 2, critério 2: a entrega que a branch de partida recebeu é achada, emendada sem a linha ou por squash', (t) => {
  const semLinha = new Loja(t);
  semLinha.montar();
  semLinha.git('switch', '-q', ENTREGA);
  semLinha.git('commit', '-q', '--amend', '-m', 'fix: frete refeito');
  semLinha.merge(PARTIDA, ENTREGA);
  semLinha.andou({ squash: null });
  const porSquash = new Loja(t);
  porSquash.montar();
  porSquash.em(PARTIDA, { 'src/b.js': 'novo\n' }, `fix: frete (#4)\n\n${LINHA}`);
  porSquash.andou({ squash: null });
  assert.deepEqual([semLinha.compared(), porSquash.compared()], [IGUAL, IGUAL]);
});

test('issue 168, parte 2, critério 2: a entrega que a principal recebeu é achada, mesmo com a branch emendada depois', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.temporaria();
  loja.merge('temporaria', ENTREGA);
  loja.git('switch', '-q', ENTREGA);
  loja.git('commit', '-q', '--amend', '-m', `fix: frete refeito\n\n${LINHA}`);
  loja.fim();
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, parte 2, critério 2: a entrega refeita que só a cópia do remoto tem é achada, com a branch daqui emendada', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.em(PARTIDA, { 'src/d.js': 'd\n' }, 'mais trabalho');
  loja.git('switch', '-q', '-c', 'do-colega', ENTREGA);
  loja.git('rebase', '-q', PARTIDA);
  loja.git('update-ref', `refs/remotes/origin/${ENTREGA}`, 'do-colega');
  loja.temporaria();
  loja.merge('temporaria', 'do-colega');
  loja.git('switch', '-q', ENTREGA);
  loja.git('commit', '-q', '--amend', '-m', `fix: frete refeito\n\n${LINHA}`);
  loja.git('branch', '-q', '-D', 'do-colega');
  loja.fim();
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, parte 2, critério 2: sem saber qual é a principal, ou sem from, a comparação sai como hoje', (t) => {
  const semHead = new Loja(t);
  semHead.montar();
  semHead.andou({ squash: null });
  semHead.git('symbolic-ref', '--delete', 'refs/remotes/origin/HEAD');
  const semFrom = new Loja(t);
  semFrom.partida();
  semFrom.entrega({}, PARTIDA, true);
  semFrom.andou({ squash: null });
  assert.deepEqual([semHead.compared(), semFrom.compared()], [IGUAL, IGUAL]);
});

test('issue 168, parte 2, critério 2: a branch da entrega apagada mantém o motivo de hoje', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou({ squash: null });
  loja.git('branch', '-q', '-D', ENTREGA);
  assert.equal(loja.compared(), 'comparação: não deu para comparar: a branch fix/frete-aaaaaa não existe mais, e a entrega não foi achada na feature/anterior');
});

test('issue 168, parte 2, critério 2: depois do merge, repetir aceitaria compara de novo', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.git('update-ref', `refs/remotes/origin/${loja.principal}`, loja.primeiro);
  loja.git('symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${loja.principal}`);
  assert.equal(loja.compared(), NAO_ACHADA);
  loja.andou();
  assert.equal(loja.compared(), IGUAL);
});

// Issue 168, parte 3: o squash na principal que ficou sem uma mudança da entrega.

const JOURNAL = '.local/state/ovenbird/runs/aaaaaa/events.jsonl';

/** Os eventos da execução, do primeiro ao último. */
const journal = (loja: Loja): { type: string; seq: number; compared?: unknown }[] =>
  fs.readFileSync(path.join(loja.home, JOURNAL), 'utf8').trim().split('\n').map((line) => JSON.parse(line));

/** Os arquivos `src/<prefixo>01.js` a `src/<prefixo><n>.js`, com o texto `x`: `arquivos('x', 10)`. */
const arquivos = (prefixo: string, n: number): Files =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`src/${prefixo}${String(i + 1).padStart(2, '0')}.js`, 'x\n']));

/** Apaga arquivos da pasta de trabalho: o `write` seguinte os leva no commit, como remoção. */
function apaga(loja: Loja, files: string[]): void {
  for (const file of files) fs.rmSync(path.join(loja.repo, file), { force: true });
}

/** A entrega que desfaz `src/a.js`: a branch de partida o muda para `anterior`, e a entrega o devolve a `velho`. */
function desfaz(t: TestContext, squash: Files = {}): Loja {
  const loja = new Loja(t);
  loja.partida();
  loja.entrega({ 'src/a.js': 'velho\n' });
  loja.temporaria();
  loja.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  loja.squash(squash);
  loja.fim();
  return loja;
}

test('issue 168, parte 3, critério 1: o squash sem uma mudança da entrega diz em quais arquivos, nos quatro casos do ticket', (t) => {
  const arquivo = desfaz(t);

  const apagado = new Loja(t);
  apagado.partida({ 'src/n.js': 'n\n' });
  apaga(apagado, ['src/n.js']);
  apagado.entrega();
  apagado.temporaria();
  apagado.commit({ 'src/n.js': 'n\n' }, 'n');
  apagado.squash();
  apagado.fim();

  const linha = new Loja(t, { comLista: true });
  linha.partida({ 'src/lista.js': lista({ 5: 'partida' }) }, 'lista');
  linha.entrega({ 'src/lista.js': lista() });
  linha.temporaria();
  linha.commit({ 'src/lista.js': lista({ 1: 'colega' }) }, 'colega');
  linha.commit({ 'src/lista.js': lista({ 1: 'colega', 5: 'partida' }) }, 'partida na linha 5');
  linha.squash();
  linha.fim();

  const renomeada = new Loja(t, { comLista: true });
  renomeada.partida({ 'src/lista.js': lista({ 5: 'partida' }) }, 'lista');
  renomeada.entrega({ 'src/lista.js': lista() });
  renomeada.temporaria();
  renomeada.commit({ 'src/lista.js': lista({ 5: 'partida' }) }, 'partida na linha 5');
  renomeada.git('mv', 'src/lista.js', 'src/nova.js');
  renomeada.git('commit', '-q', '-m', 'colega renomeia a lista');
  renomeada.squash();
  renomeada.fim();

  assert.deepEqual([arquivo.compared(), apagado.compared(), linha.compared(), renomeada.compared()], [
    'comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/a.js',
    'comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/n.js',
    'comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/lista.js',
    'comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/nova.js',
  ]);
});

test('issue 168, parte 3, critério 1: o aviso sai junto da lista do que difere, e não some quando algo mais difere', (t) => {
  const comAjuste = desfaz(t, AJUSTE);

  const merge = new Loja(t);
  merge.partida();
  merge.entrega({ 'src/a.js': 'velho\n' });
  merge.temporaria();
  merge.merge('temporaria', PARTIDA);
  merge.squash();
  merge.fim();

  const documentacao = desfaz(t, { 'README.md': 'leia\n' });

  const duasLinhas = new Loja(t);
  duasLinhas.partida();
  duasLinhas.entrega({ 'src/a.js': 'velho\n' });
  duasLinhas.temporaria();
  duasLinhas.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  duasLinhas.squash();
  duasLinhas.commit({ 'README.md': 'leia\n' }, `docs\n\n${LINHA}`);
  duasLinhas.fim();

  assert.deepEqual([comAjuste.compared(), merge.compared(), documentacao.compared(), duasLinhas.compared()], [
    'comparação: difere do que foi provado: src/b.js, src/c.js; o squash ficou sem uma mudança da entrega em src/a.js',
    'comparação: difere do que foi provado: src/a.js',
    'comparação: só a documentação difere do que foi provado: README.md; o squash ficou sem uma mudança da entrega em src/a.js',
    'comparação: só a documentação difere do que foi provado: README.md; o squash ficou sem uma mudança da entrega em src/a.js',
  ]);
});

test('issue 168, parte 3, critério 1: um squash que já traz a mudança da entrega não é aviso', (t) => {
  const refeito = new Loja(t);
  refeito.partida();
  refeito.entrega({ 'src/a.js': 'velho\n' });
  refeito.temporaria();
  refeito.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  refeito.squash({ 'src/a.js': 'velho\n' });
  refeito.fim();
  assert.equal(refeito.compared(), IGUAL);
});

test('issue 168, parte 3, critério 1: um squash igual ao merge só da mudança da entrega não é aviso, mesmo que aplicá-la outra vez mude o arquivo', (t) => {
  // A entrega repete o `b`; um colega tira um `c`; o squash tem a mudança inteira. Aplicá-la outra vez poria mais um `b`,
  // mas o squash já é igual ao merge só da mudança, então nada ficou de fora.
  const loja = new Loja(t);
  loja.partida({ 'src/a.js': 'c\nc\nb\na\n' });
  loja.entrega({ 'src/a.js': 'c\nc\nb\nb\na\n' });
  loja.temporaria();
  loja.commit({ 'src/a.js': 'c\nc\nb\na\n' }, 'anterior');
  loja.commit({ 'src/a.js': 'c\nb\na\n' }, 'colega');
  loja.squash({ 'src/a.js': 'c\nb\nb\na\n' });
  loja.fim();
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, parte 3, critério 1: dez arquivos aparecem todos, e o onze mostra dez e e mais 1, nas duas listas', (t) => {
  const dez = new Loja(t);
  dez.partida(arquivos('x', 10));
  apaga(dez, Object.keys(arquivos('x', 10)));
  dez.entrega();
  dez.temporaria();
  dez.commit(arquivos('x', 10), 'dez');
  dez.squash();
  dez.fim();

  const onze = new Loja(t);
  onze.partida(arquivos('x', 11));
  apaga(onze, Object.keys(arquivos('x', 11)));
  onze.entrega();
  onze.temporaria();
  onze.commit(arquivos('x', 11), 'onze');
  onze.squash();
  onze.fim();

  const ambas = new Loja(t);
  ambas.partida(arquivos('x', 11));
  apaga(ambas, Object.keys(arquivos('x', 11)));
  ambas.entrega();
  ambas.temporaria();
  ambas.commit(arquivos('x', 11), 'onze');
  ambas.squash(arquivos('y', 11));
  ambas.fim();

  assert.deepEqual([dez.compared(), onze.compared(), ambas.compared()], [
    'comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/x01.js, src/x02.js, src/x03.js, src/x04.js, src/x05.js, src/x06.js, src/x07.js, src/x08.js, src/x09.js, src/x10.js',
    'comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/x01.js, src/x02.js, src/x03.js, src/x04.js, src/x05.js, src/x06.js, src/x07.js, src/x08.js, src/x09.js, src/x10.js e mais 1',
    'comparação: difere do que foi provado: src/y01.js, src/y02.js, src/y03.js, src/y04.js, src/y05.js, src/y06.js, src/y07.js, src/y08.js, src/y09.js, src/y10.js e mais 1; o squash ficou sem uma mudança da entrega em src/x01.js, src/x02.js, src/x03.js, src/x04.js, src/x05.js, src/x06.js, src/x07.js, src/x08.js, src/x09.js, src/x10.js e mais 1',
  ]);
});

test('issue 168, parte 3, critério 1: um arquivo em que aplicar a mudança outra vez dá conflito não tem aviso', (t) => {
  // A mudança da linha 5 ficou de fora, mas o colega mexeu na linha 4, ao lado dela: aplicar a mudança outra vez sobre o squash
  // dá conflito, e um conflito não prova nada. Por isso o arquivo não entra no aviso.
  const vizinha = new Loja(t, { comLista: true });
  vizinha.partida({ 'src/lista.js': lista({ 5: 'partida' }) }, 'lista');
  vizinha.entrega({ 'src/lista.js': lista() });
  vizinha.temporaria();
  vizinha.commit({ 'src/lista.js': lista({ 5: 'partida' }) }, 'anterior');
  vizinha.commit({ 'src/lista.js': lista({ 4: 'colega', 5: 'partida' }) }, 'colega');
  vizinha.squash();
  vizinha.fim();
  assert.equal(vizinha.compared(), IGUAL);
});

test('issue 168, parte 3, critério 1: um nome que o git inventa para uma pasta sai como o arquivo de verdade, sem ~', (t) => {
  const loja = new Loja(t, { comLista: true });
  apaga(loja, ['src/lista.js']);
  loja.commit({ 'src/lista.js/index.js': 'i\n' }, 'lista vira pasta');

  loja.git('switch', '-q', '-c', PARTIDA, loja.principal);
  apaga(loja, ['src/lista.js/index.js']);
  fs.rmSync(path.join(loja.repo, 'src/lista.js'), { recursive: true, force: true });
  loja.commit({ 'src/lista.js': 'partida\n' }, 'anterior');

  fs.rmSync(path.join(loja.repo, 'src/lista.js'), { recursive: true, force: true });
  fs.mkdirSync(path.join(loja.repo, 'src/lista.js'));
  fs.writeFileSync(path.join(loja.repo, 'src/lista.js/index.js'), 'i\n');
  loja.entrega();

  loja.temporaria();
  fs.rmSync(path.join(loja.repo, 'src/lista.js'), { recursive: true, force: true });
  loja.commit({ 'src/lista.js': 'colega\n' }, 'colega');
  loja.squash();
  loja.fim();
  assert.equal(loja.compared(), 'comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/lista.js/index.js');
});

test('issue 168, parte 3, critério 1: um squash que levou a branch de partida junto, com um colega no mesmo arquivo, não é aviso', (t) => {
  const loja = new Loja(t, { comLista: true });
  loja.partida({ 'src/lista.js': lista({ 9: 'partida' }) }, 'lista');
  loja.entrega({ 'src/lista.js': lista({ 5: 'entrega', 9: 'partida' }) });
  loja.temporaria();
  loja.commit({ 'src/lista.js': lista({ 1: 'colega' }) }, 'colega');
  loja.squash({ 'src/lista.js': lista({ 1: 'colega', 5: 'entrega', 9: 'partida' }) });
  loja.fim();
  assert.equal(loja.compared(), IGUAL);
});

test('issue 168, parte 3, critério 1: o arquivo que ficou de fora é avisado com o nome dele, mesmo que um colega renomeie a pasta', (t) => {
  const loja = new Loja(t);
  loja.commit({ 'src/old/n.js': 'n\n', 'src/old/x.js': lista() }, 'pasta');
  loja.git('switch', '-q', '-c', PARTIDA);
  apaga(loja, ['src/old/n.js']);
  loja.commit({}, 'anterior');
  loja.entrega({ 'src/old/n.js': 'n\n' });
  loja.temporaria();
  apaga(loja, ['src/old/n.js']);
  loja.commit({}, 'anterior');
  fs.mkdirSync(path.join(loja.repo, 'src/new'), { recursive: true });
  loja.git('mv', 'src/old/x.js', 'src/new/x.js');
  loja.git('commit', '-q', '-m', 'colega renomeia a pasta');
  loja.squash();
  loja.fim();
  assert.equal(loja.compared(), 'comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/old/n.js');
});

test('issue 168, parte 3, critério 1: um nome com quebra de linha e ESC sai numa linha só, sem ESC', (t) => {
  const nome = 'src/a\nsequência: 9 de 10\x1b[31m.js';
  const loja = new Loja(t);
  loja.commit({ [nome]: 'velho\n' }, 'nome estranho');
  loja.partida({ [nome]: 'anterior\n' });
  loja.entrega({ [nome]: 'velho\n' });
  loja.temporaria();
  loja.commit({ [nome]: 'anterior\n' }, 'anterior');
  loja.squash();
  loja.fim();
  loja.git('switch', '-q', loja.principal);
  const lines = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.match(lines[1]!, /^comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src\/a.*sequência: 9 de 10.*\.js$/);
  assert.equal(lines.join('\n').includes('\x1b'), false);
  assert.equal(lines.some((line) => line.startsWith('sequência: 9')), false);
});

test('issue 168, parte 3, critério 2: o aceite grava o aviso em compared, mostra a linha, e o status o repete', (t) => {
  const loja = desfaz(t);
  const out = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(out[0], 'avaliação gravada: aceitaria (#5)');
  assert.equal(out[1], 'comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/a.js');
  assert.equal(out.find((line) => line.startsWith('sequência:'))?.split(',')[0], 'sequência: 1 de 10');

  const reviewed = journal(loja).filter(({ type }) => type === 'reviewed');
  assert.deepEqual(reviewed.at(-1)?.compared, { files: [], dropped: ['src/a.js'] });

  const status = JSON.parse(loja.ovenbird('status', 'aaaaaa', '--json').join('\n'));
  assert.deepEqual(status.review.compared, { files: [], dropped: ['src/a.js'] });
  assert.ok(loja.ovenbird('status', 'aaaaaa').includes('comparação: sem ajuste no squash, mas ele ficou sem uma mudança da entrega em src/a.js'));
});

test('issue 168, parte 3, critério 2: repetir aceitaria diz nada mudou e não grava outro evento', (t) => {
  const loja = desfaz(t);
  loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  const again = loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.equal(again[0], 'nada mudou');
  assert.equal(journal(loja).filter(({ type }) => type === 'reviewed').length, 1);
});

test('issue 168, parte 3, critério 2: sem aviso, o compared gravado é só files, sem a chave dropped', (t) => {
  const loja = new Loja(t);
  loja.montar();
  loja.andou();
  loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.deepEqual(journal(loja).filter(({ type }) => type === 'reviewed').at(-1)?.compared, { files: [] });
});

test('issue 168, parte 3, critério 3: as cinco primeiras situações do caso sem-aviso saem como antes', (t) => {
  const igual = new Loja(t);
  igual.montar();
  igual.andou();
  const ajuste = new Loja(t);
  ajuste.montar();
  ajuste.andou({ squash: AJUSTE });

  const lista9 = new Loja(t, { comLista: true });
  lista9.partida();
  lista9.entrega({ 'src/lista.js': lista({ 9: 'entrega' }) });
  lista9.temporaria();
  lista9.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  lista9.commit({ 'src/lista.js': lista({ 1: 'colega' }) }, 'colega');
  lista9.squash({ 'src/lista.js': lista({ 1: 'colega', 9: 'entrega' }) });
  lista9.fim();

  const dois = new Loja(t);
  dois.partida();
  dois.entrega({ 'src/a.js': 'velho\n' });
  dois.temporaria();
  dois.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  dois.squash();
  dois.commit({ 'src/a.js': 'velho\n' }, `fix: frete de novo\n\n${LINHA}`);
  dois.fim();

  const direto = new Loja(t);
  direto.partida();
  direto.entrega({ 'src/a.js': 'velho\n' });
  direto.git('switch', '-q', PARTIDA);
  direto.git('merge', '-q', '--ff-only', ENTREGA);
  direto.andou({ squash: null });

  assert.deepEqual([igual.compared(), ajuste.compared(), lista9.compared(), dois.compared(), direto.compared()], [
    IGUAL, DIFERE('src/b.js, src/c.js'), IGUAL, IGUAL, IGUAL,
  ]);
});

test('issue 168, parte 3, critério 3: as situações 6 a 10 do caso sem-aviso saem como antes, e a 10 só com a documentação', (t) => {
  const colegaLinha1 = new Loja(t, { comLista: true });
  colegaLinha1.partida({ 'src/lista.js': lista({ 5: 'partida' }) }, 'lista');
  colegaLinha1.entrega({ 'src/lista.js': lista() });
  colegaLinha1.temporaria();
  colegaLinha1.commit({ 'src/lista.js': lista({ 1: 'colega' }) }, 'colega');
  colegaLinha1.squash();
  colegaLinha1.fim();

  const colegaLinha4 = new Loja(t, { comLista: true });
  colegaLinha4.partida({ 'src/lista.js': lista({ 5: 'partida' }) }, 'lista');
  colegaLinha4.entrega({ 'src/lista.js': lista() });
  colegaLinha4.temporaria();
  colegaLinha4.commit({ 'src/lista.js': lista({ 4: 'colega' }) }, 'colega');
  colegaLinha4.squash();
  colegaLinha4.fim();

  const colegaA = new Loja(t);
  colegaA.partida();
  colegaA.entrega({ 'src/a.js': 'velho\n' });
  colegaA.temporaria();
  colegaA.commit({ 'src/a.js': 'colega\n' }, 'colega');
  colegaA.squash();
  colegaA.fim();

  const gitattributes = new Loja(t, { comLista: true });
  gitattributes.partida();
  gitattributes.entrega({ '.gitattributes': '*.js -merge\n', 'src/lista.js': lista({ 9: 'entrega' }) });
  gitattributes.temporaria();
  gitattributes.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  gitattributes.commit({ 'src/lista.js': lista({ 1: 'colega' }) }, 'colega');
  gitattributes.squash({ '.gitattributes': '*.js -merge\n', 'src/lista.js': lista({ 1: 'colega', 9: 'entrega' }) });
  gitattributes.fim();

  const devolve = new Loja(t);
  devolve.partida();
  devolve.entrega({ 'src/a.js': 'velho\n' });
  devolve.temporaria();
  devolve.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  devolve.squash({ 'src/a.js': 'velho\n' });
  devolve.commit({ 'src/a.js': 'anterior\n' }, 'devolve');
  devolve.commit({ 'README.md': 'leia\n' }, `docs\n\n${LINHA}`);
  devolve.fim();

  assert.deepEqual([colegaLinha1.compared(), colegaLinha4.compared(), colegaA.compared(), gitattributes.compared(), devolve.compared()], [
    IGUAL, IGUAL, IGUAL, IGUAL, 'comparação: só a documentação difere do que foi provado: README.md',
  ]);
});

test('issue 168, parte 3, critério 3: uma avaliação já gravada não muda sozinha, e repetir aceitaria a grava com dropped', (t) => {
  const loja = desfaz(t);
  const seq = journal(loja).length + 1;
  fs.appendFileSync(path.join(loja.home, JOURNAL), JSON.stringify({ v: 1, seq, at: loja.tick(), type: 'reviewed', result: 'accepted', text: '', compared: { files: [] } }) + '\n');
  assert.ok(loja.ovenbird('status', 'aaaaaa').includes('comparação: igual ao que foi provado'));

  loja.ovenbird('review', 'aaaaaa', 'aceitaria');
  assert.deepEqual(journal(loja).filter(({ type }) => type === 'reviewed').at(-1)?.compared, { files: [], dropped: ['src/a.js'] });
});

test('issue 168, parte 3, critério 3: quando não dá para aplicar a mudança outra vez, sai a comparação de hoje', (t) => {
  const loja = new Loja(t);
  loja.partida();
  loja.entrega({ 'src/a.js': 'velho\n' });
  loja.temporaria();
  loja.commit({ 'src/a.js': 'anterior\n' }, 'anterior');
  const squash = loja.squash();
  loja.fim();
  // Um git que recusa a opção `--attr-source` com o commit do squash não deixa aplicar a mudança outra vez sobre ele.
  const old = path.join(loja.home, 'velho');
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'git'), `#!/bin/sh\nfor arg; do case "$arg" in --attr-source=${squash}) echo "unknown option: $arg" >&2; exit 129;; esac; done\nexec ${real} "$@"\n`, { mode: 0o755 });
  loja.env.PATH = `${old}:${loja.env.PATH}`;
  assert.equal(loja.compared(), IGUAL);
});
