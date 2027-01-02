#!/usr/bin/env node
// O comando `ovenbird`. Este arquivo nunca sai daqui: o `package.json` e quem já o usa o procuram por este caminho.
import { runCli } from './terminal/index.ts';

await runCli(process.argv.slice(2));
