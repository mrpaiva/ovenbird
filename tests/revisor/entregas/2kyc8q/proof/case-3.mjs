// O último evento está uma hora no futuro, como quando o relógio da máquina foi atrasado.
import { isRefusedByTime, lastEventOf, observe, ovenbird, waitingRun } from './common.mjs';

await observe(async () => {
  const id = await waitingRun();
  lastEventOf(id)(Date.now() + 3_600_000);
  return isRefusedByTime(await ovenbird('answer', id, 'again')) ? 1 : 0;
});
