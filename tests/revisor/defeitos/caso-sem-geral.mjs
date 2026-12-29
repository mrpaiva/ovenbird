import { delivery, observe, withHome } from '../lib.mjs';

withHome([delivery('aaaaaa', 'loja', 'accepted'), delivery('bbbbbb', 'site', 'refused')], (ovenbird) => {
  observe(ovenbird('review', 'bbbbbb', 'sem-caso', '5', 'o ticket estava errado').slice(-2).join('/'));
});
