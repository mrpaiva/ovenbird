import { delivery, observe, overall } from './lib.mjs';

const { streak } = await overall(
  delivery('aaaaaa', 'loja', 'accepted'), delivery('bbbbbb', 'demo', 'refused'), delivery('cccccc', 'exemplo-frete'), delivery('dddddd', 'site', 'accepted'),
);
observe(streak);
