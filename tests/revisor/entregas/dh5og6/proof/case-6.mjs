// O GitHub recusa a branch: o código de saída, quantas vezes o aviso aparece, a mensagem dele e a última linha.
import { countNotices, publish, record } from './publicar.mjs';

const { code, lines } = await publish({ refusal: 'error: GH013: Repository rule violations found' });
record(`saída ${code}`, countNotices(lines), ...lines.filter((line) => line.includes('GH013')), lines.at(-1));
