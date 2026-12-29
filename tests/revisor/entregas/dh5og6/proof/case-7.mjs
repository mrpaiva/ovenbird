// Só a saída normal: quantas vezes o aviso aparece nela, e a última linha.
import { countNotices, publish, record } from './publicar.mjs';

const { lines } = await publish({ apart: true });
record(countNotices(lines), lines.at(-1));
