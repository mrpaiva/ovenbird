import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.join(import.meta.dirname, '..');

type Source = { file: string; text: string };
type Import = { file: string; target: string; typeOnly: boolean };

function sources(folder: string): Source[] {
  return fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(folder, entry.name);
    if (entry.isDirectory()) return ['node_modules', 'dist'].includes(entry.name) ? [] : sources(file);
    return /\.(ts|tsx|mjs|cjs|js)$/.test(entry.name) ? [{ file, text: fs.readFileSync(path.join(ROOT, file), 'utf8') }] : [];
  });
}

/** Cada import de um caminho relativo, a partir da raiz do repositório. Um `import { type X }` conta como valor, porque o Node ainda carrega o arquivo. */
function imports({ file, text }: Source): Import[] {
  const found = [
    ...[...text.matchAll(/\b(?:import|export)\s+(type\s)?[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g)].map(([, type, target]) => ({ target: target!, typeOnly: type !== undefined })),
    ...[...text.matchAll(/\b(?:import|require|require\.resolve)\s*\(?\s*['"`]([^'"`]+)['"`]/g)].map(([, target]) => ({ target: target!, typeOnly: false })),
  ];
  return found.filter(({ target }) => target.startsWith('.')).map(({ target, typeOnly }) => ({ file, typeOnly, target: path.posix.join(path.posix.dirname(file), target) }));
}

const engineUsesApp = (from: Source[]): string[] => from.flatMap(imports).filter(({ target }) => target.startsWith('app/')).map(({ file, target }) => `${file} importa ${target}`);
const appUsesEngine = (from: Source[]): string[] => from.flatMap(imports).filter(({ target, typeOnly }) => target.startsWith('src/') && !typeOnly).map(({ file, target }) => `${file} importa ${target}`);

test('janela, critério 21: o motor não importa do aplicativo, e o aplicativo só importa tipos do motor', () => {
  const [engine, app] = [sources('src'), sources('app')];
  assert.ok(engine.flatMap(imports).some(({ target }) => target === 'src/run/state.ts'), 'a busca precisa achar os imports do motor, ou não prova nada');
  assert.ok(app.flatMap(imports).some(({ target }) => target === 'app/src/failure.ts'), 'a busca precisa achar os imports do aplicativo, ou não prova nada');
  assert.deepEqual(engineUsesApp(engine), []);
  assert.deepEqual(appUsesEngine(app), []);
});

test('janela, critério 21: a busca acusa cada jeito de importar, e aceita import type', () => {
  const app = (text: string): string[] => appUsesEngine([{ file: 'app/src/main.ts', text }]);
  for (const text of [
    "import { listRuns } from '../../src/run/store.ts';", "import {\n  type Run,\n  listRuns,\n} from '../../src/run/store.ts';", "import { type Run } from '../../src/run/store.ts';",
    "import '../../src/run/store.ts';", "const s = await import('../../src/run/store.ts');", "require('../../src/run/store.ts');", "export * from '../../src/run/store.ts';",
    "import type { A } from './a.ts';\nimport { listRuns } from '../../src/run/store.ts';",
  ]) assert.deepEqual(app(text), ['app/src/main.ts importa src/run/store.ts'], text);
  assert.deepEqual(app("import type { Run } from '../../src/run/store.ts';\nimport type {\n  Board,\n} from '../../src/board/board.ts';"), []);
  assert.deepEqual(app("import { open } from '../src/start.ts';"), []);
  assert.deepEqual(engineUsesApp([{ file: 'src/cli.ts', text: "import type { Card } from '../app/src/card.ts';" }]), ['src/cli.ts importa app/src/card.ts']);
});

test('janela, critério 21: o package.json da raiz não tem dependência em execução nem build', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'workspaces']) assert.ok(!(field in manifest), field);
  assert.deepEqual(Object.keys(manifest.scripts).filter((name) => /build|install|prepare/.test(name)), []);
});
