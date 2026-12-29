import { delivery, observe, withHome } from './lib.mjs';

withHome([delivery('aaaaaa', 'loja', 'accepted'), delivery('bbbbbb', 'site', 'refused')], (ovenbird) => {
  observe(ovenbird('stats', 'loja')[1]);
});
