// O leitor do quadro, aberto pela janela. Este arquivo nunca sai daqui: uma janela já aberta o procura por este caminho.
import { boardFeed } from './board/index.ts';

await boardFeed(process.argv.slice(2));
