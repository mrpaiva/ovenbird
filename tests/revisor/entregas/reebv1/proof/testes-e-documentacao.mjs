import { line, observe } from './common.mjs';

observe([line(['README.md', 'tests/a.test.ts']), line(['tests/a.test.ts', 'README.md']), line(['tests/a.test.ts', 'tests/README.md'])]);
