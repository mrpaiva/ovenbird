import { delivery, observe, withHome } from './lib.mjs';

withHome([delivery('aaaaaa', 'loja', 'accepted'), delivery('bbbbbb', 'site')], (ovenbird) => {
  observe(ovenbird('review', 'bbbbbb', 'aceitaria').slice(-2).join('/'));
});
