import { count, LIMITS, readerText, record, WORKERS, workerText, writerText } from './textos.mjs';

const checks = [{ name: 'testes', command: ['node', '--test'] }];
const texts = [...WORKERS.map((worker) => workerText(worker, checks)), writerText(), readerText()];
record(texts.map((text) => count(text, LIMITS)).join(' '));
