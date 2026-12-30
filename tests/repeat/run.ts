import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyProject, killAllFrom, runTest, type TestRun } from '../sabotage/run.ts';

export type Repeated = { file: string; name: string };

/** Os testes que procuram uma falha rara, de dois processos ao mesmo tempo. Cada PR os roda uma vez. */
export const RARE: readonly Repeated[] = [
  { file: 'tests/crash-window.test.ts', name: '6, 26: condutor morto enquanto o bwrap começa não deixa processo nem trava' },
  { file: 'tests/status-during-start.test.ts', name: '30: 200 consultas durante 10 inícios não impedem nenhum, e todas mostram running' },
  { file: 'tests/s5-cancel.test.ts', name: '30: consultas durante a retomada a mostram como running e não a impedem' },
  { file: 'tests/called-at.test.ts', name: 'issue 18, critério 1: resposta chamada logo depois do último evento nunca é recusada pela hora' },
  { file: 'tests/called-at.test.ts', name: 'issue 18, critério 1a: avaliação chamada logo depois do último evento nunca é recusada pela hora' },
];

/** Mais que o teste mais lento da lista leva numa máquina ocupada. */
const TEST_SECONDS = 180;

/** Roda cada teste `times` vezes, numa cópia do projeto. Uma falha não para as outras: o que interessa é a frequência. */
export async function repeat(
  root: string, list: readonly Repeated[], times: number, report: (test: Repeated, run: TestRun) => void, seconds = TEST_SECONDS,
): Promise<void> {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-repetir-'));
  const clean = (): void => {
    killAllFrom(temp);
    fs.rmSync(temp, { recursive: true, force: true });
  };
  process.once('exit', clean);
  try {
    const copy = path.join(temp, 'projeto');
    copyProject(root, copy);
    fs.copyFileSync(path.join(import.meta.dirname, '..', 'sabotage', 'reporter.ts'), path.join(temp, 'reporter.ts'));
    const queue = Array.from({ length: times }, () => list).flat();
    // Tantos de cada vez quantos arquivos o `node --test` rodaria: a disputa pela máquina ajuda a falha a aparecer.
    await Promise.all(Array.from({ length: Math.max(1, os.availableParallelism() - 1) }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) report(next, await runTest(copy, next, seconds));
    }));
  } finally {
    process.off('exit', clean);
    clean();
  }
}

if (import.meta.main) {
  const [text = '30', ...rest] = process.argv.slice(2);
  if (!/^[1-9]\d{0,3}$/.test(text) || rest.length > 0) {
    console.error('diga só quantas vezes rodar cada teste, de 1 a 9999: npm run repeat -- 30');
    process.exit(2);
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(1));
  const passed = new Map(RARE.map(({ name }) => [name, 0]));
  await repeat(path.join(import.meta.dirname, '..', '..'), RARE, Number(text), ({ name }, { kind, detail }) => {
    if (kind === 'passed') passed.set(name, passed.get(name)! + 1);
    else console.log(`NÃO PASSOU: ${name}\n  motivo: ${detail}`);
  });
  for (const [name, count] of passed) console.log(`${count} de ${text}: ${name}`);
  if ([...passed.values()].some((count) => count !== Number(text))) process.exitCode = 1;
}
