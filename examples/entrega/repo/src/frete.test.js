import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frete } from './frete.js';

test('compra pequena paga frete', () => assert.equal(frete(99.99), 15));
test('compra grande não paga', () => assert.equal(frete(250), 0));
