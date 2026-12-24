import fs from 'node:fs';
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
// Com `quebra` no ticket, a primeira execução sai com erro, e a retomada termina.
if (input.ticket.includes('quebra') && !input.interrupted) process.exit(3);
const passed = input.interrupted || input.answers.length > 0;
console.log(JSON.stringify({ verdict: passed ? 'passed' : 'failed', summary: Object.keys(input).join(' ') }));
