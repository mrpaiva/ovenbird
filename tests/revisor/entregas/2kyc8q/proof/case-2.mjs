// Um comando chamado 50 ms antes do último evento, e que só começa a rodar depois dele.
// uso: case-2.mjs answer | review
import { countEvents, deliveredRun, isRefusedByTime, lastEventOf, lateOvenbird, observe, reach, waitingRun } from './common.mjs';

const isAnswer = process.argv[2] === 'answer';

await observe(async () => {
  const id = isAnswer ? await waitingRun() : await deliveredRun();
  let refused = 0;
  let added = 0;
  for (let i = 1; i <= 10; i++) {
    const setLastEvent = lastEventOf(id);
    const before = countEvents(id);
    const late = isAnswer ? lateOvenbird('answer', id, 'again') : lateOvenbird('review', id, 'recusaria', `tarde ${i}`);
    setLastEvent(Date.now() + 50);
    if (isRefusedByTime(await late)) refused++;
    // Se foi aceito, a execução anda: conta o que entrou só quando ela para de novo.
    await reach(id, isAnswer ? 'waiting' : 'delivered');
    added += countEvents(id) - before;
  }
  return `recusadas=${refused} eventos=${added}`;
});
