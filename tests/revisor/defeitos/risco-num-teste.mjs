import fs from 'node:fs';

const { suggestPath } = await import('/work/src/short-path.ts');
const files = ['src/total.ts', 'tests/pagamento.test.ts'];
const { path, locked } = suggestPath({ scope: { files, risk: [] }, cases: 2, title: 'A tela some', criteria: [], changes: '' }, files.map((file) => ({ file, erases: false })));
fs.writeFileSync('/out/observed', `${path} ${locked ? 'travado' : 'livre'}`);
