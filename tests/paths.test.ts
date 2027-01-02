import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import * as paths from '../src/system/paths.ts';

test('módulos, critério 15: a pasta pessoal é lida a cada chamada, e os caminhos do motor continuam os mesmos', (t) => {
  const before = process.env.HOME;
  t.after(() => {
    if (before === undefined) delete process.env.HOME;
    else process.env.HOME = before;
  });

  process.env.HOME = '/tmp/casa-a';
  assert.equal(paths.homeDir(), '/tmp/casa-a');
  process.env.HOME = '/tmp/casa-b';
  assert.equal(paths.homeDir(), '/tmp/casa-b');
  assert.equal(paths.stateRoot(), '/tmp/casa-b/.local/state/ovenbird');
  assert.equal(paths.configRoot(), '/tmp/casa-b/.config/ovenbird');

  const root = path.join(import.meta.dirname, '..');
  const rel = (file: string) => path.relative(root, file);
  assert.equal(rel(paths.WATCH_FILE), 'src/watch.sh');
  assert.equal(rel(paths.RELAY_FILE), 'src/relay.ts');
  assert.equal(rel(paths.BRIDGE_FILE), 'src/bridge.ts');
  assert.equal(rel(paths.ROLES_DIR), 'roles');
  assert.equal(rel(paths.EXAMPLE_DIR), 'examples/entrega');
  assert.equal(paths.NODE_FILE, process.execPath);
});
