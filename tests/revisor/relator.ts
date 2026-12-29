import path from 'node:path';
import type { TestEvent } from 'node:test/reporters';

export type Failure = { file: string; name: string };

/** Uma linha de JSON por teste que falhou. */
export default async function* (events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  for await (const { type, data } of events) {
    if (type !== 'test:fail' || data.todo !== undefined) continue;
    yield JSON.stringify({ file: path.relative(process.cwd(), data.file ?? ''), name: data.name } satisfies Failure) + '\n';
  }
}
