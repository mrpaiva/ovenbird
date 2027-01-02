import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareReports, readJunit } from '../src/proof/junit.ts';

const suite = (inside: string): string => `<?xml version="1.0"?>\n<testsuites>\n${inside}\n</testsuites>\n`;
const one = (name: string, inside = '', extra = ''): string => `<testcase name="${name}" classname="test"${extra}>${inside}</testcase>`;
/** Cada nome e como terminaram os testes dele, na ordem. */
const read = (inside: string): object => Object.fromEntries([...(readJunit(suite(inside)) ?? [])].map(([name, outcomes]) => [name, outcomes.join()]));

test('P22: o relatório diz quem passou, falhou ou foi pulado, com o arquivo e os grupos no nome', () => {
  assert.deepEqual(read(`<!-- um > comentário <testcase> -->${one('a', '', ' file="/work/tests/a.test.js"')}<testcase name="b" classname="test"/>
    <testsuite name="grupo"><testcase name="c" classname="test"><failure message="a > b &lt;x&gt;"><![CDATA[</testcase>]]></failure></testcase></testsuite>
    ${one('d', '<error/>')}${one('e', '<skipped type="skipped"/>')}${one('f', '<skipped type="todo"/><failure/>')}`), {
    'tests/a.test.js > a': 'passed', b: 'passed', 'grupo > c': 'failed', d: 'failed', e: 'skipped', f: 'skipped',
  });
});

test('P22: o Vitest repete o arquivo no grupo e na classe, e ele aparece uma vez', () => {
  const text = '<testsuites name="vitest tests"><testsuite name="a.test.ts"><testcase classname="a.test.ts" name="grupo &gt; soma &amp; &#34;x&#x22;"></testcase></testsuite></testsuites>';
  assert.deepEqual([...readJunit(text)!], [['a.test.ts > grupo > soma & "x"', ['passed']]]);
});

test('P22: nome repetido no mesmo lugar: cada teste conta, na ordem do relatório', () => {
  assert.deepEqual(read(`${one('a')}${one('a', '<failure/>')}${one('b', '<skipped/>')}${one('b')}${one('c', '<skipped/>')}${one('c', '<failure/>')}${one('d')}${one('d')}`), { a: 'passed,failed', b: 'skipped,passed', c: 'skipped,failed', d: 'passed,passed' });
});

for (const [name, text] of [
  ['vazio', ''], ['cortado', suite(one('a')).slice(0, -20)], ['cortado num texto', '<testsuites><testcase name="a"><failure><![CDATA[abc'], ['outra coisa', '<html></html>'],
  ['não é XML', 'TAP version 13\nok 1'], ['fechado fora de ordem', '<testsuites><testsuite></testsuites></testsuite>'], ['dois no mesmo arquivo', `${suite('')}<testsuites></testsuites>`],
] as const) {
  test(`P22: relatório ${name} não é lido`, () => assert.equal(readJunit(text), undefined));
}

test('P22: um projeto sem nenhum teste tem um relatório vazio, e não a falta de um', () => {
  assert.equal(readJunit('<testsuites/>')?.size, 0);
  assert.equal(readJunit(suite(''))?.size, 0);
});

test('P22: compara teste a teste o antes e o agora', () => {
  const map = (given: Record<string, string>): never => new Map(Object.entries(given).map(([name, outcome]) => [name, [outcome]])) as never;
  const before = map({ a: 'passed', b: 'passed', c: 'passed', d: 'failed', e: 'failed', f: 'skipped', g: 'passed' });
  const now = map({ a: 'passed', b: 'failed', c: 'skipped', d: 'failed', e: 'passed', f: 'failed', novo: 'failed' });
  assert.deepEqual(compareReports(before, now), { worse: ['b', 'f', 'novo'], missing: ['c', 'g'], known: ['d'], unclear: [], dropped: [], passed: 2 });
});
