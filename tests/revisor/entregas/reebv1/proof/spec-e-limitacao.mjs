import { readFileSync, writeFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').split('\n');
const plan = read('.specs/features/caminho-curto/plan.md');
const start = plan.findIndex((line) => line.startsWith('4. WHEN'));
const end = plan.findIndex((line, i) => i > start && line.startsWith('5. IF'));
// Sem as duas linhas, não há critério 4 para ler: grava isso, e não uma contagem.
const block = start < 0 || end < 0 ? undefined : plan.slice(start, end).join('\n');
const found = new Set([...(block ?? '').matchAll(/curto \(([^,()]*),/g)].map((match) => match[1]));
const texts = ['só documentação', 'só testes', 'só testes e documentação'].filter((text) => found.has(text)).length;
const limits = read('docs/criterios-caminho-curto.md').filter((line) => line.includes('0 arquivos previstos')).length;
writeFileSync('/out/observed', block === undefined ? 'critério 4 não encontrado' : `${texts}\n${limits}`);
