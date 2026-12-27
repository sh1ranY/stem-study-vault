import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeBlanks, parseBlankAnswers } from '../shared/blanks.ts';

const blanks = [{ id: 'a', options: ['1', '2'], answer: 1 }, { id: 'b', options: ['x', 'y'], answer: 0 }];

test('blanks earn full, partial or no credit', () => {
  assert.equal(gradeBlanks(blanks, { a: 1, b: 0 }), 'ok');
  assert.equal(gradeBlanks(blanks, { a: 1, b: 1 }), 'half');
  assert.equal(gradeBlanks(blanks, {}), 'no');
  assert.equal(gradeBlanks([{ id: 'a', options: ['1'], answer: null }], { a: 0 }), null);
});

test('damaged drafts count as unanswered', () => {
  assert.deepEqual(parseBlankAnswers('not json'), {});
  assert.deepEqual(parseBlankAnswers('{"blanks":{"a":1,"b":-1,"c":"2"}}'), { a: 1 });
});
