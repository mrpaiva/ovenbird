import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeCase, judgeCheck, judgeNew, judgeOld, matchesTicket, missingCode, proofProblems, quoted } from '../src/proof/proof.ts';
import type { CaseResult, CheckResult } from '../src/run/results.ts';
import { normalize } from '../src/system/text.ts';
import type { Case } from '../src/ticket/ticket.ts';

const TERMS = [
  'is not a function', 'is not defined', 'is not a constructor', 'does not provide an export', 'Cannot find module', 'ERR_MODULE_NOT_FOUND', 'ModuleNotFoundError', 'No module named',
  'ImportError', 'NameError', 'AttributeError', 'unexpected keyword argument', 'MissingMethodException', 'Missing script', 'command not found', 'No such file or directory', 'ENOENT',
  'CS0103', 'CS0117', 'CS0234', 'CS0246', 'CS1061', 'CS1501', 'CS7036',
];

test('P15: cada termo da lista faz a resposta parecer código ausente, menos se o ticket o traz entre crases', () => {
  for (const term of TERMS) {
    assert.equal(missingCode(`Error: x ${term} y`, `devolve \`0\`, e não ${term}`), term);
    assert.equal(missingCode(`Error: x ${term} y`, `hoje aparece \`x ${term} y\``), undefined, term);
  }
});

test('P15: undefined só conta se é a resposta inteira, e o shell diz o nome do que faltou', () => {
  assert.equal(missingCode('undefined\n', ''), 'undefined');
  assert.equal(missingCode('valor: undefined', ''), undefined);
  assert.equal(missingCode('undefined', 'hoje mostra `undefined`'), undefined);
  assert.equal(missingCode('sh: 1: exportar: not found\n', ''), 'exportar: not found');
  assert.equal(missingCode('/bin/sh: 12: exportar: not found', 'mostra `exportar: not found`'), undefined);
  assert.equal(missingCode('pedido 12: not found', ''), undefined);
  assert.equal(missingCode('15', ''), undefined);
});

test('P15: a cara de código ausente só importa no código antigo', () => {
  const program = { case: 'case-1', command: ['x'], expected: '0' };
  const ran = { state: 'answered', observed: 'TypeError: a is not a function' } as const;
  assert.deepEqual([judgeCase(program, ran, 'old', '').why, judgeCase(program, ran, 'new', '').why], ['missing_code', 'different']);
});

test('P4: só a quebra de linha no fim e o tipo do espaço são ignorados', () => {
  assert.equal(normalize('R$\u00a010\u202f000\r\n\n'), 'R$ 10 000');
  for (const text of [' 0', '0 ', '\n0', '0\n0', '0\t']) assert.notEqual(normalize(text), '0', JSON.stringify(text));
});

test('P2: o ticket e a prova concordam quando um valor entre crases é uma das linhas esperadas', () => {
  assert.ok(matchesTicket('imprime `a` e depois `b`', 'a\nb\n'));
  assert.ok(matchesTicket('imprime `R$ 10`', 'R$\u00a010'));
  assert.ok(!matchesTicket('imprime `a`', 'ab'));
  assert.ok(!matchesTicket('imprime a', 'a'));
  assert.deepEqual(quoted('a `x` b ``com ` dentro`` c ` ` d'), ['x', 'com ` dentro']);
});

const about = (id: string, more: object = {}): Case => ({ id, criterion: '1', level: 'api', action: 'a', expected: 'b', uses: [], ...more }) as Case;

test('P2: caso de tela não recebe programa, e o caminho do programa é conferido sem se enganar com a forma', () => {
  const cases = (command: string[], id = 'case-1'): string[] => proofProblems([{ case: id, command, expected: '0' }], [about('case-1'), about('case-2', { level: 'screen' })], { 'a.sh': 0o755 }, ['node_modules/', '/opt/py']);
  for (const command of ['node', '.ovenbird/a.sh', './.ovenbird/a.sh', '/work/.ovenbird/a.sh', 'node_modules/.bin/x', '/opt/py/bin/python', '/usr/bin/env']) assert.deepEqual(cases([command]), [], command);
  for (const command of ['src/x', './src/x', '/work/src/x', '.ovenbird/../src/x', 'node_modules/../src/x', '.ovenbirdx/a']) assert.deepEqual(cases([command]), [`case-1: o programa chama ${command} direto`]);
  assert.deepEqual(cases(['node'], 'case-2'), ['case-1: falta o caso', 'case-2: o caso é de tela, e não recebe programa']);
  assert.deepEqual(cases([]), ['case-1: falta o programa']);
});

const result = (id: string, outcome: CaseResult['outcome'], why?: CaseResult['why']): CaseResult => ({ case: id, outcome, ...(why === undefined ? {} : { why }), expected: '0', observed: '1' });
const check = (outcome: CheckResult['outcome']): CheckResult => ({ check: 'testes', outcome, exit: 0, junit: true, worse: [], missing: [], known: [], unclear: [], dropped: [], passed: 1 });

test('P4, P17: falha vence tudo, depois a máquina, depois o que não rodou; só tudo certo é passed', () => {
  const verdict = (cases: CaseResult[], checks: CheckResult[] = []): string => judgeNew({ side: 'new', proof: 1, cases, checks }).verdict;
  const [ok, bad, open, stuck] = [result('a', 'passed'), result('b', 'failed', 'different'), result('c', 'inconclusive', 'cannot'), result('d', 'environment', 'not_started')];
  assert.equal(verdict([ok]), 'passed');
  assert.equal(verdict([ok, open, stuck, bad]), 'failed');
  assert.equal(verdict([ok, open, stuck]), 'environment');
  assert.equal(verdict([ok, open]), 'inconclusive');
  assert.equal(verdict([ok, open], [check('failed')]), 'failed');
  assert.equal(verdict([ok], [check('inconclusive')]), 'inconclusive');
  assert.equal(verdict([ok], [check('environment')]), 'environment');
});

test('P20: a falha é a mesma quando os casos, os motivos e as respostas são os mesmos, na mesma prova', () => {
  const failure = (observed: string, proof = 1, why: CaseResult['why'] = 'different', detail = ''): string | undefined =>
    judgeNew({ side: 'new', proof, cases: [{ case: 'a', outcome: 'failed', why, expected: '0', ...(why === 'different' ? { observed } : { detail }) }], checks: [] }).failure;
  assert.equal(failure('1'), failure('1\n'));
  assert.notEqual(failure('1'), failure('2'));
  assert.notEqual(failure('1'), failure('1', 2));
  assert.equal(failure('', 1, 'silent', 'às 10:01'), failure('', 1, 'silent', 'às 10:02'));
  assert.notEqual(failure('', 1, 'silent'), failure('', 1, 'timeout'));
});

test('P3, P15, P16: no código antigo, o defeito precisa aparecer em todos os que deviam mostrá-lo', () => {
  const ticket = [about('a', { old_code: 'fails' }), about('b', { old_code: 'fails' }), about('c')];
  const verdict = (...cases: CaseResult[]): string => judgeOld(ticket, cases, [], false).verdict;
  const [good, c] = [result('a', 'failed', 'different'), result('c', 'failed', 'silent')];
  assert.equal(verdict(good, result('b', 'failed', 'different'), c), 'ready');
  assert.equal(verdict(good, result('b', 'inconclusive', 'cannot'), c), 'ready');
  assert.equal(verdict(good, result('b', 'passed'), c), 'not_reproduced');
  assert.equal(verdict(good, result('b', 'failed', 'silent'), c), 'broken_proof');
  assert.equal(verdict(result('a', 'inconclusive', 'cannot'), result('b', 'inconclusive', 'screen'), c), 'not_reproduced');
  assert.equal(verdict(good, result('b', 'failed', 'different'), result('c', 'environment', 'not_started')), 'environment');
  assert.equal(judgeOld(ticket, [good, result('b', 'failed', 'different')], [], true).verdict, 'ready_changed');
  assert.equal(judgeOld([about('c')], [c], [], false).verdict, 'ready');
  assert.equal(judgeOld(ticket, [good], ['a: falta'], false).verdict, 'broken_proof');
});

test('P22: um erro novo com testes que já falhavam não é dado como piora do que não se vê', () => {
  const before = { check: 't', junit: true, exit: 0, passed: 1, known: [], last: '' };
  const [green, red] = [['passed'], ['failed']];
  const judge = (exitBefore: number, known: object, exit: number, report: object): (string | undefined)[] => {
    const { outcome, why } = judgeCheck({ ...before, exit: exitBefore }, new Map(Object.entries(known)), { state: 'ended', exit, report: new Map(Object.entries(report)), last: 'x' });
    return [outcome, why];
  };
  assert.deepEqual(judge(1, { a: green, b: red }, 1, { a: green, b: red }), ['passed', undefined]);
  assert.deepEqual(judge(0, { a: green }, 1, { a: green }), ['failed', 'exit']);
  // O único teste que explicava o erro passou, e o erro continua: pode ser a cobertura, ou um gancho.
  assert.deepEqual(judge(1, { a: green, b: red }, 1, { a: green, b: green }), ['inconclusive', 'unexplained']);
  assert.deepEqual(judge(1, { a: green }, 1, { a: green }), ['passed', undefined]);
});
