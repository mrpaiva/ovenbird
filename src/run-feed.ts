// O leitor do painel, aberto pela janela com a execução. Este arquivo nunca sai daqui: uma janela já aberta o procura por este caminho.
import { runFeed } from './window/index.ts';

await runFeed(process.argv.slice(2));
