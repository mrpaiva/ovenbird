import { line, observe } from './common.mjs';

observe([line(['README.md', 'tests/a.test.ts', 'src/a.ts']), line(['docs/uso.md'], 6)]);
