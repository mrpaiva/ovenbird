import fs from 'node:fs';

const { wrongPrompt } = await import('/work/src/draft.ts');
const code = ['if (total > 99) {', 'return 0;', '}'];
const lines = wrongPrompt([{ fix: `trocar por:\n${code.join('\n')}`, passes: 'nenhum caso testa 99' }]).split('\n').map((line) => line.trim());
fs.writeFileSync('/out/observed', `${code.filter((line) => lines.includes(line)).length} linhas de código`);
