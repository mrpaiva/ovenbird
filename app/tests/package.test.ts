import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOrder } from '../src/controls.ts';
import { find, HEADERS, isOurs, type PackageFile, typeOf } from '../src/package.ts';
import { initialSize } from '../src/size.ts';

const page: PackageFile = { body: new Uint8Array([1]), type: 'text/html' };
const files = new Map([['index.html', page]]);

test('critério 16: só o endereço do pacote é nosso', () => {
  assert.equal(isOurs('ovenbird://app/index.html'), true);
  for (const url of ['https://app/index.html', 'http://127.0.0.1:80/', 'file:///etc/passwd', 'ovenbird://outro/index.html', 'ovenbird://app.exemplo.com/', 'ovenbirds://app/', 'data:text/html,oi', 'não é endereço']) {
    assert.equal(isOurs(url), false, url);
  }
});

test('critério 16: só sai arquivo que está na lista, e nunca um caminho no disco', () => {
  assert.equal(find(files, 'ovenbird://app/index.html'), page);
  for (const url of ['ovenbird://app/', 'ovenbird://app/../../package.json', 'ovenbird://app/%2e%2e/main.cjs', 'ovenbird://app//etc/passwd', 'ovenbird://outro/index.html', 'file:///index.html']) {
    assert.equal(find(files, url), undefined, url);
  }
});

test('critério 16: a página não se conecta a nada nem roda código escrito no HTML', () => {
  const policy = HEADERS['Content-Security-Policy'];
  assert.match(policy, /^default-src 'none';/);
  assert.doesNotMatch(policy, /unsafe|https?:|\*|connect-src/);
});

test('critério 11: só existem as três ordens dos botões', () => {
  for (const order of ['minimize', 'toggleMaximize', 'close']) assert.equal(isOrder(order), true);
  for (const other of ['destroy', 'Close', '', undefined, null, {}, ['close'], 'constructor']) assert.equal(isOrder(other), false);
});

test('critério 20: um arquivo de tipo desconhecido no pacote é recusado', () => {
  assert.equal(typeOf('inter-latin.woff2'), 'font/woff2');
  assert.throws(() => typeOf('nota.txt'), /tipo desconhecido: nota\.txt/);
});

test('critério 12: a janela abre com 1440 × 900, ou o tamanho da tela se ela for menor', () => {
  assert.deepEqual(initialSize({ width: 2560, height: 1440 }), { width: 1440, height: 900 });
  assert.deepEqual(initialSize({ width: 1440, height: 900 }), { width: 1440, height: 900 });
  assert.deepEqual(initialSize({ width: 1366, height: 768 }), { width: 1366, height: 768 });
  assert.deepEqual(initialSize({ width: 1280, height: 1024 }), { width: 1280, height: 900 });
});
