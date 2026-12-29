import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const { shellWord } = await import('/work/src/errors.ts');
// Em letras, porque a comparação do Ovenbird conta espaços seguidos como um.
const got = execFileSync('sh', ['-c', `printf %s ${shellWord('/srv/minha  loja')}`], { encoding: 'utf8' });
fs.writeFileSync('/out/observed', `${got.length} letras`);
