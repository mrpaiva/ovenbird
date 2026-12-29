import { delivery, observe, overall } from '../lib.mjs';

const { streak } = await overall(delivery('aaaaaa', 'loja', 'accepted'), delivery('bbbbbb', 'exemplo', 'refused'), delivery('cccccc', 'site', 'accepted'));
observe(streak);
