import fs from 'node:fs';

const { judgeChange } = await import('/work/src/short-path.ts');
const change = (file) => ({ file, erases: false, lines: 1 });
const { widened } = judgeChange({ files: ['src/a.ts'], risk: [] }, [change('src/a.ts'), change('pacotes/loja/.specs/frete/plan.md')]);
fs.writeFileSync('/out/observed', widened.join('; ') || 'nada fora do previsto');
