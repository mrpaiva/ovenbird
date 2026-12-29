import { count, readerText, record, writerText } from './textos.mjs';

const WRITER = 'Um caso que precisa de internet ou de outra caixa diz, em action, como montar só com arquivos o estado de que ele parte. Se não há como, não escreva o caso: diga em problem o que fica sem prova.';
const READER = 'Um caso que precisa do que a caixa não dá não pega conserto nenhum: leia o ticket como se ele não existisse.';
record(`${count(writerText(), WRITER)} ${count(readerText(), READER)}`);
