import { delivery, observe, overall } from './lib.mjs';

const { streak, held_by: held } = await overall(delivery('aaaaaa', 'loja', 'accepted'), delivery('bbbbbb', 'site'), delivery('cccccc', 'loja', 'accepted'));
observe(`${streak} ${held?.run}`);
