import path from 'node:path';
import type { TestEvent } from 'node:test/reporters';
import type { FileRun } from './check.ts';

/** O que esta parte rodou, arquivo por arquivo, como uma linha de saída do GitHub Actions: `parte-1=[...]`. */
export default async function* (events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const runs: FileRun[] = [];
  for await (const { type, data } of events) {
    // O Node dá um resumo por arquivo, e no fim um geral, sem `file`.
    if (type !== 'test:summary' || data.file === undefined) continue;
    runs.push({ file: path.basename(data.file), tests: data.counts.tests, skipped: data.counts.skipped, seconds: Math.round(data.duration_ms / 1000) });
  }
  yield `parte-${process.env.PARTE}=${JSON.stringify(runs)}\n`;
}
