import fs from 'node:fs';

const { projectStats } = await import('/work/src/stats.ts');
const run = (id, status) => ({
  id, repository: '/srv/loja',
  state: { project: 'loja', status, endedAt: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z', worked: true, stops: [], review: { items: [] }, proof: { accepted: { cases: ['case-1'], checks: [] } } },
});
const [{ unproven }] = projectStats([run('aaaaaa', 'delivered'), run('bbbbbb', 'cancelled')]);
fs.writeFileSync('/out/observed', String(unproven.cases));
