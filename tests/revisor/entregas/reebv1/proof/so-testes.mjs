import { line, observe } from './common.mjs';

observe([line(['tests/a.test.ts', 'src/b.spec.ts'])]);
