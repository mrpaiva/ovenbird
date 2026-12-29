import { record, testLines, WORKERS, workerText } from './textos.mjs';

const checks = [
  { name: 'testes', command: ['node', '--test', 'tests/a b.test.ts'] },
  { name: 'tipos', command: ['npm', 'run', 'typecheck'] },
];
const seen = WORKERS.map((worker) => {
  const lines = testLines(workerText(worker, checks));
  if (lines === undefined) return '(o texto não tem a seção)';
  return lines.filter((line) => line.startsWith('- ')).join(' | ') || '(a seção não tem itens)';
});
record([...new Set(seen)].join('\n'));
