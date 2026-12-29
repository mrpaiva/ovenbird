// Uma avaliação chamada logo depois do último evento: quantas das 60 são recusadas pela hora.
import { deliveredRun, isRefusedByTime, lastEventOf, observe, ovenbird } from './common.mjs';

await observe(async () => {
  const id = await deliveredRun();
  let refused = 0;
  for (let i = 1; i <= 60; i++) {
    const setLastEvent = lastEventOf(id);
    setLastEvent(Date.now());
    if (isRefusedByTime(await ovenbird('review', id, 'recusaria', `motivo ${i}`))) refused++;
  }
  return refused;
});
