import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { flow, person, World } from './world.ts';

test('compilação guardada: o Ovenbird a usa quando a variável existe, e uncached() a tira', (t) => {
  const [kept, removed] = [new World(t), new World(t)];
  const cache = kept.path('compilacao');
  for (const world of [kept, removed]) {
    world.write({ flow: flow('ask', { ask: person({ ok: 'delivered' }) }) });
    world.env.NODE_COMPILE_CACHE = cache;
  }
  assert.equal(kept.cli('check', 'project.json', 'ticket.md').code, 0);
  assert.ok(fs.existsSync(cache) && fs.readdirSync(cache, { recursive: true }).length > 1, 'o Node precisa guardar algo, ou este teste não prova nada');
  fs.rmSync(cache, { recursive: true });
  assert.equal(removed.uncached().cli('check', 'project.json', 'ticket.md').code, 0);
  assert.equal(fs.existsSync(cache), false);
});
