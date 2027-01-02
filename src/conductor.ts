// O condutor, aberto pelo `watch.sh` com a pasta da execução. Este arquivo nunca sai daqui: um vigia já aberto o procura por este caminho.
import { conductRun } from './conductor/index.ts';

await conductRun(process.argv[2]!);
