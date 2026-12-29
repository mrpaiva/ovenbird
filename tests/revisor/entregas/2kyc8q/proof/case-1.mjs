// Uma resposta chamada logo depois do último evento: quantas das 60 são recusadas pela hora.
import { isRefusedByTime, lastEventOf, observe, ovenbird, reach, waitingRun } from './common.mjs';

await observe(async () => {
  const id = await waitingRun();
  let refused = 0;
  for (let i = 1; i <= 60; i++) {
    await reach(id, 'waiting');
    const setLastEvent = lastEventOf(id);
    setLastEvent(Date.now());
    if (isRefusedByTime(await ovenbird('answer', id, 'again'))) refused++;
  }
  return refused;
});
