import test from 'node:test';
import assert from 'node:assert';
import { clsx } from '../clsx.js';

test('clsx håndterer strenge, objekter og arrays korrekt', () => {
  assert.strictEqual(clsx('foo', true && 'bar', 'baz'), 'foo bar baz');
  assert.strictEqual(clsx({ foo: true, bar: false, baz: true }), 'foo baz');
  assert.strictEqual(clsx(['foo', 0, false, 'bar']), 'foo bar');
});
