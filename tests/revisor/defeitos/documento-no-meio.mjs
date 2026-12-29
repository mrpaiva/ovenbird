import fs from 'node:fs';

const { suggestPath } = await import('/work/src/short-path.ts');
const files = ['tests/a.test.ts', 'README.md', 'tests/b.test.ts'];
const { reasons } = suggestPath({ scope: { files, risk: [] }, cases: 2, title: 'A tela some', criteria: [], changes: '' }, []);
fs.writeFileSync('/out/observed', reasons[0]);
