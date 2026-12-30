import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import manifest from '../package.json' with { type: 'json' };

const APP = path.join(import.meta.dirname, '..');
const read = (name: string): string => fs.readFileSync(path.join(APP, name), 'utf8');

/** Montadas aos pedaços, para que este arquivo não se acuse. */
const FORBIDDEN = [['no', 'sandbox'], ['disable', 'setuid', 'sandbox'], ['disable', 'namespace', 'sandbox'], ['disable', 'seccomp', 'filter', 'sandbox']].map((words) => words.join('-'));

/** Todo arquivo de texto de uma pasta, menos o que não é código nosso. */
function texts(folder: string): string[] {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return ['node_modules', 'dist'].includes(entry.name) ? [] : texts(file);
    return /\.(png|woff2)$/.test(entry.name) ? [] : [file];
  });
}

const accused = (files: Iterable<[string, string]>): string[] => [...files].filter(([, text]) => FORBIDDEN.some((option) => text.includes(option))).map(([name]) => name);

test('critério 15: nada em app/ nem no CI desliga o isolamento do Chromium', () => {
  const files = [...texts(APP), ...texts(path.join(APP, '../.github'))];
  for (const name of ['start.mjs', 'src/start.ts', 'src/main.ts', 'package.json', 'tests/window.ts', '../.github/workflows/ci.yml']) {
    assert.ok(files.includes(path.join(APP, name)), `a busca precisa olhar ${name}`);
  }
  assert.deepEqual(accused(files.map((file) => [file, fs.readFileSync(file, 'utf8')])), []);
  assert.deepEqual(accused(FORBIDDEN.map((option) => [option, `spawn('electron', ['--${option}'])`])), FORBIDDEN, 'a busca precisa achar cada opção');
});

test('critério 15: a versão e a soma do Electron são as mesmas no package.json, no perfil e no script', () => {
  const version = manifest.devDependencies.electron;
  const sums = JSON.parse(read('node_modules/electron/checksums.json')) as Record<string, string>;
  const script = read('instalar-electron.sh');
  assert.equal(/^VERSION=(.+)$/m.exec(script)![1], version);
  assert.equal(/^SHA256=(.+)$/m.exec(script)![1], sums[`electron-v${version}-linux-x64.zip`]);
  const program = `/opt/ovenbird-electron/${version}/electron`;
  const paths = read('apparmor/ovenbird-electron').match(/\/opt\/\S+/g);
  assert.deepEqual(paths, [program, program], 'no nome do perfil e na regra');
});

test('door 2: as dependências do aplicativo têm versão exata', () => {
  assert.ok(!('dependencies' in manifest));
  for (const [name, version] of Object.entries(manifest.devDependencies)) assert.match(version, /^\d+\.\d+\.\d+$/, name);
});

test('critério 20: o pacote traz as três fontes e o logo, e nenhum arquivo aponta para fora', () => {
  const files = fs.readdirSync(path.join(APP, 'dist/page'));
  for (const name of ['inter-latin-wght-normal.woff2', 'space-grotesk-latin-wght-normal.woff2', 'jetbrains-mono-latin-wght-normal.woff2', 'logo.png']) {
    assert.ok(files.includes(name), `falta ${name}`);
  }
  const css = read('dist/page/page.css');
  const used = [...css.matchAll(/url\(["']?([^"')]+)/g)].map(([, url]) => url!.replace(/^\.\//, ''));
  assert.ok(used.length > 3);
  for (const url of used) assert.ok(files.includes(url), `o CSS pede ${url}, que não está no pacote`);
  assert.doesNotMatch(css + read('dist/page/index.html'), /https?:|\/\/[a-z]/i);
});

test('critério 20: LICENCAS.md cita cada parte com a licença dela', () => {
  const text = read('LICENCAS.md');
  for (const [name, license] of [['Inter', 'OFL-1.1'], ['Space Grotesk', 'OFL-1.1'], ['JetBrains Mono', 'OFL-1.1'], ['Lucide', 'ISC'], ['React', 'MIT'], ['Electron', 'MIT']]) {
    assert.match(text, new RegExp(`^\\| ${name} \\| ${license} \\|`, 'm'));
  }
});

test('critério 15: app/README.md tem a seção Isolamento, com o comando do conserto', () => {
  const section = /^## Isolamento$([\s\S]*?)(?=^## )/m.exec(read('README.md'))![1]!;
  assert.match(section, /^sudo bash app\/instalar-electron\.sh$/m);
});
