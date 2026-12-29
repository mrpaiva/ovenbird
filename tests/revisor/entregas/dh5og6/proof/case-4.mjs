// O gh falha ao criar o PR: quantas vezes o aviso aparece, e a última linha.
import { countNotices, publish, record } from './publicar.mjs';

const { lines } = await publish({ broken: true });
record(countNotices(lines), lines.at(-1));
