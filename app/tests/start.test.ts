import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import manifest from '../package.json' with { type: 'json' };
import { ELECTRON } from '../src/start.ts';

const APP = path.join(import.meta.dirname, '..');
const NOT_ISOLATED = 'O Linux não deixou isolar a janela, e o Ovenbird não abre sem isso. O conserto está em app/README.md, em Isolamento.\n';

function folder(t: TestContext): string {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-app-'));
  t.after(() => fs.rmSync(made, { recursive: true, force: true }));
  return made;
}

function run(args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): { code: number | null; out: string; err: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 20_000, ...options });
  return { code: status, out: stdout, err: stderr };
}

/** Abre com um Electron de mentira: um script que faz o que o teste mandar. */
function fake(t: TestContext, script: string, env: NodeJS.ProcessEnv = {}): { code: number | null; out: string; err: string } {
  const electron = folder(t);
  fs.writeFileSync(path.join(electron, 'electron'), `#!/bin/bash\n${script}\n`, { mode: 0o755 });
  return run([path.join(APP, 'tests/open.ts'), electron, '/a/entrada'], { env: { ...process.env, ...env } });
}

/** Faz o Node dizer que é outro. O CI também roda o `npm start` com um Node 22 de verdade. */
function withVersion(t: TestContext, version: string, start: string): { code: number | null; out: string; err: string } {
  const preload = path.join(folder(t), 'versao.mjs');
  fs.writeFileSync(preload, `Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '${version}' } });`);
  return run(['--import', preload, start]);
}

test('critério 14: um Node mais velho que o 24 sai com 1 e diz qual é', (t) => {
  assert.deepEqual(withVersion(t, '23.11.1', path.join(APP, 'start.mjs')), {
    code: 1, out: '', err: 'O Ovenbird precisa do Node 24 ou mais novo. Este é o 23.11.1.\n',
  });
});

test('critério 14: o Node 24 e os mais novos passam da conferência', (t) => {
  // Uma cópia sem compilar: o erro seguinte mostra que a versão passou, e nenhuma janela abre.
  const copy = folder(t);
  for (const name of ['start.mjs', 'package.json', 'src']) fs.cpSync(path.join(APP, name), path.join(copy, name), { recursive: true });
  for (const version of ['24.0.0', '100.1.0']) {
    const { code, err } = withVersion(t, version, path.join(copy, 'start.mjs'));
    assert.equal(code, 1);
    assert.ok(err === NOT_ISOLATED || err === 'A janela não abriu: falta compilar. Rode npm run build em app/.\n', err);
  }
});

test('critério 15: o Electron sai de /opt, na pasta da versão do package.json', () => {
  assert.equal(ELECTRON, `/opt/ovenbird-electron/${manifest.devDependencies.electron}`);
  assert.match(manifest.devDependencies.electron, /^\d+\.\d+\.\d+$/);
});

test('critério 1: o Electron fica sabendo qual é o Node da pessoa, mesmo com a variável já ocupada', (t) => {
  const script = 'echo "node=$OVENBIRD_APP_NODE" >&2; exit 1';
  assert.deepEqual(fake(t, script, { OVENBIRD_APP_NODE: '/outro/node' }), { code: 1, out: '', err: `A janela não abriu: node=${process.execPath}\n` });
});

test('critério 15: sem a pasta da versão, a mensagem é a do isolamento', () => {
  assert.deepEqual(run([path.join(APP, 'tests/open.ts'), '/nao/existe/45.8.2', APP]), { code: 1, out: '', err: NOT_ISOLATED });
});

test('critério 15: o Chromium que termina por não conseguir se isolar vira a mensagem do conserto', (t) => {
  const messages = [
    '[1:1/1.1:FATAL:sandbox/linux/suid/client/setuid_sandbox_host.cc:172] The SUID sandbox helper binary was found, but is not configured correctly. Rather than run without sandboxing I\'m aborting now.',
    '[1:1/1.1:FATAL:content/browser/zygote_host/zygote_host_impl_linux.cc:132] No usable sandbox! If you are running on Ubuntu 23.10+',
  ];
  for (const message of messages) {
    assert.deepEqual(fake(t, `echo "${message}" >&2; echo '#0 0x55d0a1' >&2; kill -TRAP $$`), { code: 1, out: '', err: NOT_ISOLATED });
  }
});

test('critério 15: outro motivo aparece com a última linha do erro', (t) => {
  assert.deepEqual(fake(t, `echo 'aviso qualquer' >&2; echo 'error while loading shared libraries: libnss3.so' >&2; echo >&2; echo '#0 0x55d0a1' >&2; exit 127`), {
    code: 1, out: '', err: 'A janela não abriu: error while loading shared libraries: libnss3.so\n',
  });
  // Um erro que só fala de sandbox, sem ser o Chromium terminando por isso.
  assert.deepEqual(fake(t, `echo 'não achei /home/ana/sandbox/a.txt' >&2; exit 1`), { code: 1, out: '', err: 'A janela não abriu: não achei /home/ana/sandbox/a.txt\n' });
});

test('critério 15: o Electron que termina sem dizer nada, até com 0, não passa por janela aberta', (t) => {
  assert.deepEqual(fake(t, 'exit 0'), { code: 1, out: '', err: 'A janela não abriu: o Electron terminou com o código 0, sem dizer por quê\n' });
  assert.deepEqual(fake(t, 'kill -KILL $$'), { code: 1, out: '', err: 'A janela não abriu: o Electron terminou com SIGKILL, sem dizer por quê\n' });
});

test('critério 15: um Electron que não dá para executar vira erro, e não espera', (t) => {
  const { code, err } = run([path.join(APP, 'tests/open.ts'), folder(t), APP]);
  assert.equal(code, 1);
  assert.match(err, /^A janela não abriu: spawn .* ENOENT\n$/);
});

test('critério 13: quando o Electron diz que já há uma janela, a pessoa lê isso, e a saída é 0', (t) => {
  // O canal com quem abriu é um socket: uma linha JSON por mensagem.
  const notice = (text: string): string => `node -e 'process.send(${JSON.stringify(text)}, () => process.exit(0))'`;
  assert.deepEqual(fake(t, notice('already-open')), { code: 0, out: 'O Ovenbird já está aberto.\n', err: '' });
  assert.deepEqual(fake(t, notice('opened')), { code: 0, out: '', err: '' });
});

test('critério 15: nenhuma variável da pessoa desliga o isolamento, e o Electron só recebe a entrada', (t) => {
  const { out } = fake(t, 'echo "args: $*"; env', {
    ELECTRON_DISABLE_SANDBOX: '1', ELECTRON_RUN_AS_NODE: '1', CHROME_DEVEL_SANDBOX: '/tmp/x', NODE_OPTIONS: '--no-warnings', OVENBIRD_OUTRA: 'fica',
  });
  assert.match(out, /^args: \/a\/entrada$/m);
  assert.match(out, /^OVENBIRD_OUTRA=fica$/m);
  assert.doesNotMatch(out, /^(ELECTRON_|CHROME_DEVEL_SANDBOX|NODE_OPTIONS)/m);
});
