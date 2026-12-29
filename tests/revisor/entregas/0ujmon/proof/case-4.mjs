import { countOverall, delivery, observe, withHome } from './lib.mjs';

withHome([delivery('aaaaaa', 'loja', 'accepted'), delivery('bbbbbb', 'site', 'accepted')], (ovenbird) => {
  observe(`${ovenbird('stats')[0]}/${countOverall(ovenbird('stats', 'loja'))}`);
});
