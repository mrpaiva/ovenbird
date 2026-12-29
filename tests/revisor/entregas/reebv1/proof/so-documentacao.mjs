import { line, observe } from './common.mjs';

observe([line(['README.md', 'CHANGELOG.md', 'docs/uso.md', 'docs/guia.md']), line(['tests/README.md'])]);
