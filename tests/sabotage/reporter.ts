import type { TestEvent } from 'node:test/reporters';

export type Report = { name: string; passed: boolean; skipped: boolean; message: string; /** Como o arquivo morreu, se morreu. */ signal?: string };

/** Uma linha de JSON por teste terminado, para o script ler sem interpretar texto feito para pessoas. */
export default async function* (events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const { type, data } of events) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const error = type === 'test:fail' ? data.details.error.cause ?? data.details.error : '';
    const report: Report = {
      name: data.name,
      passed: type === 'test:pass',
      skipped: data.skip !== undefined || data.todo !== undefined,
      message: error instanceof Error ? error.message : String(error),
    };
    const signal = type === 'test:fail' ? (data.details.error as { signal?: string | null }).signal : undefined;
    if (signal) report.signal = signal;
    yield JSON.stringify(report) + '\n';
  }
}
