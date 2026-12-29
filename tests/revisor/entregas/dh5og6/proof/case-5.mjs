// A branch já está no GitHub e já tem o PR 3: quantas vezes o aviso aparece, e a última linha.
import { countNotices, publish, record } from './publicar.mjs';

const { lines } = await publish({ sent: true, pulls: [3] });
record(countNotices(lines), lines.at(-1));
