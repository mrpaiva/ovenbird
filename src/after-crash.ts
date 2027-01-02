// O que roda quando o condutor morre, aberto pelo `watch.sh` com a pasta da execução. Este arquivo nunca sai daqui: um vigia já aberto o procura por este caminho.
import { afterCrash } from './conductor/index.ts';

await afterCrash(process.argv[2]!);
