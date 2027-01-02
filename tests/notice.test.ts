import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Flow } from '../src/run/flow.ts';
import { reasonToNotify } from '../src/conductor/notice.ts';
import { openLog } from '../src/system/log.ts';
import type { RunState } from '../src/run/state.ts';
import { isExample } from '../src/run/store.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const LAUNCH = path.join(ROOT, 'src/system/launch.ts');

/** Uma declaração do nome, e não um import ou um repasse. */
const declared = (name: string): RegExp => new RegExp(String.raw`\b(?:function\s+${name}\s*\(|(?:const|let)\s+${name}\s*[=:]|type\s+${name}\s*=)`);

/** Os quatro nomes que saíram de `src/agent/commands.ts`, `src/system/notify.ts` e `src/evaluation/stats.ts`, e onde estão agora. */
const NEW: Record<string, string[]> = { 'src/system/log.ts': ['openLog', 'MAX_LOG_BYTES'], 'src/conductor/notice.ts': ['reasonToNotify'], 'src/run/store.ts': ['isExample'] };
const OLD = ['src/agent/commands.ts', 'src/system/notify.ts', 'src/evaluation/stats.ts'];

const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('módulos, critério 24: os quatro nomes estão nos arquivos novos, com o mesmo corpo, e os três antigos não os declaram nem repassam', (t) => {
  const world = new World(t);
  // Os mesmos valores do caso `mesmos-valores` do ticket.
  const log = world.path('passo.log');
  fs.writeFileSync(log, '');
  fs.truncateSync(log, 10485755);
  const write = openLog(log);
  write('123456789');
  write.close();
  const bytes = fs.readFileSync(log);
  assert.equal(bytes.length, 10485760);
  assert.equal(bytes.subarray(-5).toString('utf8'), '12345');
  assert.deepEqual([isExample('demo'), isExample('exemplo-frete'), isExample('loja-exemplo')], [true, true, false]);
  assert.equal(
    reasonToNotify({ start: 'a', steps: {} } as unknown as Flow, { status: 'failed', current: 'a', reason: 'exit', detail: 'x' } as unknown as RunState),
    'parou no passo a (exit): x; veja com ovenbird pending',
  );

  // A busca tem de achar cada declaração no arquivo novo; senão a conferência dos antigos passaria sem provar nada.
  for (const [file, names] of Object.entries(NEW)) for (const name of names) assert.match(read(file), declared(name), `a busca acha ${name} em ${file}`);
  for (const [file, names] of Object.entries(NEW)) for (const name of names) assert.doesNotMatch(read(file), /\bexport\s[^;\n]*\bfrom\s+'/, `${file} não repassa ${name}`);

  const names = Object.values(NEW).flat();
  for (const file of OLD) {
    const text = read(file);
    for (const name of names) assert.doesNotMatch(text, declared(name), `${file} não declara ${name}`);
    assert.doesNotMatch(text, /^\s*export\s+(?:type\s+)?[{*]/m, `${file} não repassa nomes de outro arquivo`);
    assert.doesNotMatch(text, /\bexport\s[^;\n]*\bfrom\s+'/, `${file} não repassa com export … from`);
  }
});

test('módulos, critério 13: o aviso, o log e o lançamento não importam o que vem depois deles, e a prova não importa o comando do agente', () => {
  const notify = read('src/system/notify.ts');
  const launch = read('src/system/launch.ts');
  const log = read('src/system/log.ts');
  const prover = read('src/proof/prover.ts');

  // A busca tem de achar um import que existe em cada arquivo; senão a conferência abaixo passaria sem provar nada.
  assert.match(notify, /from '\.\/errors\.ts'/, 'a busca acha o import de errors.ts em notify.ts');
  assert.match(launch, /from 'node:child_process'/, 'a busca acha o import de node:child_process em launch.ts');
  assert.match(log, /from 'node:fs'/, 'a busca acha o import de node:fs em log.ts');
  assert.match(prover, /from '\.\.\/system\/index\.ts'/, 'a busca acha o import de system em prover.ts');

  const later = /from '\.\.\//;
  for (const [file, source] of [['notify.ts', notify], ['launch.ts', launch], ['log.ts', log]] as const) {
    assert.doesNotMatch(source, later, `${file} não importa nada de fora de system`);
  }
  assert.doesNotMatch(prover, /from '[^']*\/(?:commands\.ts|agent\/)/, 'prover.ts não importa commands.ts');
});

test('módulos, spec: o condutor é lançado pela pasta da execução, em texto, e o vigia recebe essa pasta', async (t) => {
  const world = new World(t);
  const run = world.path('run');
  fs.mkdirSync(run);
  const visto = path.join(run, 'visto');
  // O programa falso que o vigia roda: grava a pasta, o nome do script e o terceiro argumento.
  fs.writeFileSync(
    world.path('bin', 'sh'),
    `#!/bin/bash\n{ pwd -P; basename "$1"; printf '%s\\n' "$3"; } > '${path.join(run, 'visto.tmp')}'\nmv '${path.join(run, 'visto.tmp')}' '${visto}'\n`,
    { mode: 0o755 },
  );
  const trava = world.path('trava');
  const code = `import(${JSON.stringify(LAUNCH)}).then(async ({ launchConductor }) => { const fs = await import('node:fs'); const fd = fs.openSync(${JSON.stringify(trava)}, 'w'); launchConductor(${JSON.stringify(run)}, fd); })`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: world.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);

  // A espera conta tentativas de 100 ms: 50 delas dão 5 segundos.
  for (let attempt = 0; attempt < 50 && !fs.existsSync(visto); attempt++) await sleep(100);
  assert.ok(fs.existsSync(visto), 'o vigia gravou a pasta da execução');
  const lines = fs.readFileSync(visto, 'utf8').split('\n');
  assert.deepEqual(lines.slice(0, 3), [fs.realpathSync(run), 'watch.sh', run]);
});
