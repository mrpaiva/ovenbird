import type { TestEvent } from 'node:test/reporters';

export type Report = { name: string; passed: boolean; skipped: boolean; message: string };

/** Uma linha de JSON por teste terminado, para o script ler sem interpretar texto feito para pessoas. */
export default async function* (events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const { type, data } of events) {
    // O Node escreve ali que ficou sem memória, e quem roda um mutante procura isso.
    if (type === 'test:stderr') process.stderr.write(data.message);
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const error = type === 'test:fail' ? data.details.error.cause ?? data.details.error : '';
    const report: Report = {
      name: data.name,
      passed: type === 'test:pass',
      skipped: data.skip !== undefined || data.todo !== undefined,
      message: error instanceof Error ? error.message : String(error),
    };
    yield JSON.stringify(report) + '\n';
  }
}
