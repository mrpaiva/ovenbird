import { delivery, observe, overall } from './lib.mjs';

const { streak } = await overall(delivery('aaaaaa', 'loja', 'accepted'), delivery('bbbbbb', 'site', 'accepted'), delivery('cccccc', 'loja', 'accepted'));
observe(streak);
