import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';

const APP = path.join(import.meta.dirname, '..');
const SCRIPT = path.join(APP, 'instalar-electron.sh');

// O bwrap faz o script se ver como administrador, com /opt e /etc/apparmor.d de mentira. No CI, o script também roda de verdade.
const BOX = ['--unshare-user', '--uid', '0', '--gid', '0', '--dev-bind', '/', '/'];
const works = spawnSync('bwrap', [...BOX, 'true']).status === 0;
const skip = !works && process.env.CI === undefined ? 'o bwrap não roda aqui' : false;

class Machine {
  readonly dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-instalar-'));
  readonly script = path.join(this.dir, 'instalar-electron.sh');

  constructor(t: TestContext, { damaged = false } = {}) {
    t.after(() => fs.rmSync(this.dir, { recursive: true, force: true }));
    for (const name of ['opt', 'etc', 'bin', 'kernel/apparmor', 'apparmor', 'zip']) fs.mkdirSync(path.join(this.dir, name), { recursive: true });
    fs.cpSync(path.join(APP, 'apparmor'), path.join(this.dir, 'apparmor'), { recursive: true });
    fs.writeFileSync(this.path('kernel/apparmor/profiles'), 'bwrap (unconfined)\n');

    // Um Electron pequeno, com a soma dele no lugar da de verdade.
    fs.writeFileSync(this.path('zip/version'), '45.8.2');
    fs.writeFileSync(this.path('zip/electron'), 'programa', { mode: 0o755 });
    assert.equal(spawnSync('python3', ['-m', 'zipfile', '-c', '../electron.zip', 'version', 'electron'], { cwd: this.path('zip') }).status, 0);
    const sum = createHash('sha256').update(fs.readFileSync(this.path('electron.zip'))).digest('hex');
    if (damaged) fs.appendFileSync(this.path('electron.zip'), 'x');
    fs.writeFileSync(this.script, fs.readFileSync(SCRIPT, 'utf8').replace(/^SHA256=.+$/m, `SHA256=${sum}`));

    this.program('curl', `echo "$*" >> ${this.dir}/downloads; while [ "$1" != --output ]; do shift; done; cp ${this.dir}/electron.zip "$2"`);
    this.program('apparmor_parser', `
      if [ "$1" = --replace ]; then grep -q ^ovenbird-electron /sys/kernel/security/apparmor/profiles || echo 'ovenbird-electron (unconfined)' >> /sys/kernel/security/apparmor/profiles; fi
      if [ "$1" = --remove ]; then sed -i /^ovenbird-electron/d /sys/kernel/security/apparmor/profiles; fi`);
  }

  path(name: string): string {
    return path.join(this.dir, name);
  }

  program(name: string, script: string): void {
    fs.writeFileSync(this.path(`bin/${name}`), `#!/bin/bash\n${script}\n`, { mode: 0o755 });
  }

  run(...args: string[]): { code: number | null; out: string; err: string } {
    const { status, stdout, stderr } = spawnSync('bwrap', [
      ...BOX, '--bind', this.path('opt'), '/opt', '--bind', this.path('etc'), '/etc/apparmor.d', '--bind', this.path('kernel'), '/sys/kernel/security',
      'bash', this.script, ...args,
    ], { encoding: 'utf8', env: { ...process.env, PATH: `${this.path('bin')}:${process.env.PATH}` } });
    return { code: status, out: stdout, err: stderr };
  }

  /** Tudo o que o script deixou na máquina. */
  left(): { opt: string[]; etc: string[]; loaded: boolean } {
    const list = (name: string): string[] => fs.readdirSync(this.path(name), { recursive: true, encoding: 'utf8' }).sort();
    return { opt: list('opt'), etc: list('etc'), loaded: fs.readFileSync(this.path('kernel/apparmor/profiles'), 'utf8').includes('ovenbird-electron') };
  }
}

const NOTHING = { opt: [], etc: [], loaded: false };
const INSTALLED = {
  opt: ['ovenbird-electron', 'ovenbird-electron/45.8.2', 'ovenbird-electron/45.8.2/electron', 'ovenbird-electron/45.8.2/version'],
  etc: ['ovenbird-electron'], loaded: true,
};

test('critério 15: o script não roda sem administrador', { skip: process.getuid!() === 0 }, () => {
  for (const args of [[], ['desfazer']]) {
    const { status, stdout, stderr } = spawnSync('bash', [SCRIPT, ...args], { encoding: 'utf8' });
    assert.deepEqual([status, stdout, stderr], [1, '', 'Falta ser administrador. Rode: sudo bash app/instalar-electron.sh\n']);
  }
});

test('critério 15: o script instala o Electron e o perfil, e rodar de novo não baixa nem estraga nada', { skip }, (t) => {
  const machine = new Machine(t);
  const first = machine.run();
  assert.equal(first.code, 0, first.err);
  assert.deepEqual(machine.left(), INSTALLED);
  assert.match(first.out, /Pronto: o Electron 45\.8\.2 está em \/opt\/ovenbird-electron\/45\.8\.2, e o perfil está ativo\.\n$/);
  assert.equal(fs.statSync(machine.path('opt/ovenbird-electron/45.8.2')).mode & 0o777, 0o755);
  assert.equal(fs.statSync(machine.path('opt/ovenbird-electron/45.8.2/version')).mode & 0o777, 0o644);

  const again = machine.run();
  assert.equal(again.code, 0, again.err);
  assert.deepEqual(machine.left(), INSTALLED);
  assert.equal(fs.readFileSync(machine.path('downloads'), 'utf8').trim().split('\n').length, 1);
});

test('critério 15: um arquivo com outra soma não é instalado', { skip }, (t) => {
  const machine = new Machine(t, { damaged: true });
  const { code, err } = machine.run();
  assert.equal(code, 1);
  assert.match(err, /O arquivo baixado não é o que o Electron publicou\. Não instalei nada\.\n$/);
  assert.deepEqual(machine.left(), { ...NOTHING, opt: ['ovenbird-electron'] });
});

test('critério 15: um download que falha não deixa a versão pela metade', { skip }, (t) => {
  const machine = new Machine(t);
  machine.program('curl', 'echo "curl: (6) sem rede" >&2; exit 6');
  assert.notEqual(machine.run().code, 0);
  assert.deepEqual(machine.left(), { ...NOTHING, opt: ['ovenbird-electron'] });
});

test('critério 15: desfazer tira tudo, guarda outra versão, e serve também sem nada instalado', { skip }, (t) => {
  const machine = new Machine(t);
  assert.equal(machine.run().code, 0);
  assert.equal(machine.run('desfazer').code, 0);
  assert.deepEqual(machine.left(), NOTHING);
  assert.equal(machine.run('desfazer').code, 0);

  assert.equal(machine.run().code, 0);
  fs.mkdirSync(machine.path('opt/ovenbird-electron/44.0.0'));
  assert.equal(machine.run('desfazer').code, 0);
  assert.deepEqual(machine.left().opt, ['ovenbird-electron', 'ovenbird-electron/44.0.0']);
});

test('critério 15: uma opção que o script não conhece é recusada', { skip }, (t) => {
  const machine = new Machine(t);
  const { code, err } = machine.run('desfaser');
  assert.deepEqual([code, err], [1, 'Não conheço "desfaser". Use sem nada, para instalar, ou com: desfazer\n']);
  assert.deepEqual(machine.left(), NOTHING);
});
