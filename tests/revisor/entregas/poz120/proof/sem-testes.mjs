import { record, testLines, WORKERS, workerText } from './textos.mjs';

record(WORKERS.filter((worker) => testLines(workerText(worker, []))?.includes('nenhum configurado')).length);
