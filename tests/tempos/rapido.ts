import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from 'node:test';
import type { TestEvent } from 'node:test/reporters';
import { inspect } from 'node:util';
import { timed } from './reporter.ts';
import { FAST_MS, GOAL_MS, load, readTimes, timeOf, TIMES, type Times } from './tempos.ts';

const TESTS = path.join(import.meta.dirname, '..');
/** O que aconteceu num arquivo. `todo` são os marcados como por fazer, que não contam como passou nem como falha, `untimed` são os que rodaram sem tempo guardado, e `slow` os que passaram da meta nesta máquina. */
type Result = { passed: number; failures: string[]; skipped: number; todo: number; untimed: number; slow: number };

/** Os testes de um arquivo que ficam fora do rápido: os lentos e os que o CI pula. */
function left(times: Times, file: string): { slow: string[]; skipped: string[] } {
  const all = Object.entries(times.tests[file] ?? {});
  return {
    slow: all.filter(([, ms]) => ms !== null && ms > FAST_MS).map(([name]) => name),
    skipped: all.filter(([, ms]) => ms === null).map(([name]) => name),
  };
}

/** Um filtro que acha só este nome, inteiro. */
function exactly(name: string): RegExp {
  return new RegExp(`^${name.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}$`);
}

/** Como o processo do arquivo acabou, quando o erro diz. */
function ending(error: object): string {
  const { exitCode, signal } = error as { exitCode?: number | null; signal?: string | null };
  return signal ? `terminou pelo sinal ${signal}\n` : typeof exitCode === 'number' ? `saiu com ${exitCode}\n` : '';
}

/** Roda um arquivo sem os testes que ficam de fora. */
async function runFile(file: string, times: Times): Promise<Result> {
  const result: Result = { passed: 0, failures: [], skipped: 0, todo: 0, untimed: 0, slow: 0 };
  const { slow, skipped } = left(times, file);
  let printed = '';
  const events: AsyncIterable<TestEvent> = run({ files: [path.join(TESTS, file)], testSkipPatterns: [...slow, ...skipped].map(exactly) });
  for await (const event of events) {
    if (event.type === 'test:stderr') printed += event.data.message;
    // Um erro que chega depois do fim do teste só vem aqui.
    if (event.type === 'test:diagnostic') printed += `${event.data.message}\n`;
    if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
    const test = timed(event);
    const failed = event.type === 'test:fail' && event.data.todo === undefined;
    if (failed) {
      const error = event.data.details.error;
      // Um grupo falha junto com o teste de dentro dele, que já foi contado.
      if (event.data.details.type === 'suite' && 'failureType' in error && error.failureType === 'subtestsFailed') continue;
      const name = path.resolve(event.data.name) === event.data.file ? 'o arquivo falhou fora de um teste' : event.data.name;
      const why = `${inspect(error.cause ?? error)}${test === undefined ? `\n${ending(error)}${printed}`.trimEnd() : ''}`;
      result.failures.push(`falhou: ${file}: ${name}\n${why.replace(/^/gm, '    ')}`);
    }
    // Sem `test`, o evento é de um grupo, ou do arquivo em que o filtro tirou tudo.
    if (test === undefined) continue;
    if (test.ms === null) {
      result.skipped++;
      continue;
    }
    if (event.data.todo !== undefined) result.todo++;
    else if (!failed) result.passed++;
    if (!test.inside && timeOf(times, file, test.name) === undefined) result.untimed++;
    if (test.ms > GOAL_MS) result.slow++;
  }
  return result;
}

async function quick(): Promise<void> {
  if (process.argv.length > 2) {
    console.error('test:rapido não recebe argumentos; para rodar um arquivo: node --test <arquivo>');
    process.exitCode = 2;
    return;
  }
  const read = load(path.join(import.meta.dirname, 'tempos.json'), readTimes);
  if ('problem' in read) {
    console.error(`não li ${TIMES}: ${read.problem}. Para refazer: npm run test:tempos`);
    process.exitCode = 1;
    return;
  }
  const times = read.value;
  // Os testes herdam a variável, e cada um abre o Ovenbird várias vezes.
  process.env.NODE_COMPILE_CACHE ||= path.join(os.homedir(), '.cache', 'ovenbird', 'compilacao');

  // Cada `run()` põe os seus ouvintes no processo, e com mais de 10 o Node avisaria de um vazamento que não existe.
  process.setMaxListeners(0);

  const files = fs.readdirSync(TESTS).filter((name) => name.endsWith('.test.ts')).sort();
  const queue = [...files];
  const results: Result[] = [];
  await Promise.all(Array.from({ length: Math.max(1, os.availableParallelism() - 1) }, async () => {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      const result = await runFile(file, times);
      for (const failure of result.failures) console.log(`${failure}\n`);
      results.push(result);
    }
  }));

  const sum = (count: (result: Result) => number): number => results.reduce((total, result) => total + count(result), 0);
  const [passed, failed] = [sum((r) => r.passed), sum((r) => r.failures.length)];
  const out = files.map((file) => left(times, file));
  const [slow, skipped] = [out.flatMap((o) => o.slow).length, out.flatMap((o) => o.skipped).length];
  const line = (count: number, text: string): string[] => (count === 0 ? [] : [text]);
  console.log([
    failed > 0 ? `rápido: ${failed} falharam, ${passed} passaram` : passed > 0 ? `rápido: ${passed} testes passaram` : 'nenhum teste rodou',
    ...line(sum((r) => r.skipped), `pulados ao rodar: ${sum((r) => r.skipped)}`),
    ...line(sum((r) => r.todo), `por fazer (todo), sem contar como passou: ${sum((r) => r.todo)}`),
    `ficaram de fora: até ${slow} acima de 0,3 s e até ${skipped} que o CI pula, pelos tempos de ${times.measured}`,
    ...line(sum((r) => r.untimed), `rodaram sem tempo guardado: ${sum((r) => r.untimed)}. Para medir: npm run test:tempos`),
    ...line(sum((r) => r.slow), `passaram de 2 s nesta máquina: ${sum((r) => r.slow)}`),
    'Isto não é a suíte inteira. Antes do PR, rode os testes ligados à mudança.',
  ].join('\n'));
  if (failed > 0 || passed === 0) process.exitCode = 1;
}

await quick();
