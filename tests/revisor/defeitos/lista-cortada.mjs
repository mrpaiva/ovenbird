import fs from 'node:fs';

const { writePrompt } = await import('/work/src/prompt.ts');
const { readInstructions } = await import('/work/src/roles.ts');
const checks = Array.from({ length: 21 }, (_, i) => ({ name: `teste ${i + 1}`, command: ['node', `t${i + 1}.mjs`] }));
const text = writePrompt(readInstructions('roles', 'implementer'), { worker: 'implementer', lost: false, ticket: '# Um ticket\n', answers: [], rules: [], checks });
fs.writeFileSync('/out/observed', String(text.split('\n').filter((line) => line.startsWith('- teste ')).length));
