// Where the log scrolls while it follows the latest answer: to its end while the turn fits, then once to where the
// question and the answer's first lines show, so a long answer is read from its first line (#1318).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIRST_LINES, followStep } from './answerFollow.ts';

const log = (scrollHeight: number) => ({ scrollHeight, clientHeight: 500 });

test('a turn that fits in the log is followed to the end of the log', () => {
  // A log of 500 pixels whose content is 900 tall, the last turn starting at 600: the end, 400, shows all of it.
  assert.deepEqual(followStep(log(900), { start: 600, answer: 650 }, false), { top: 400, stops: false });
  assert.deepEqual(followStep(log(900), { start: 400, answer: 450 }, false), { top: 400, stops: false });
});

test('a turn taller than the log stops at its start, so the start of a long answer stays in view', () => {
  // The answer grew: the end is at 1,300, past the turn's start at 600, so the log stops at 600.
  assert.deepEqual(followStep(log(1800), { start: 600, answer: 650 }, false), { top: 600, stops: true });
});

test('once the log stopped for the turn, reaching the end again follows the answer to its end', () => {
  assert.deepEqual(followStep(log(1800), { start: 600, answer: 650 }, true), { top: 1300, stops: false });
});

test('a log whose content fits stays at its top', () => {
  assert.deepEqual(followStep(log(300), { start: 120, answer: 170 }, false), { top: 0, stops: false });
});

test('the first turn of a conversation taller than the log stops at its own start', () => {
  assert.deepEqual(followStep(log(2000), { start: 16, answer: 60 }, false), { top: 16, stops: true });
});

test('a question taller than the log is followed to its end while the turn has no answer, so "thinking" shows', () => {
  // A pasted mail of 700 pixels: the question alone passes the log, and the log follows its end.
  assert.deepEqual(followStep(log(1400), { start: 600, answer: null }, false), { top: 900, stops: false });
});

test('under a question taller than the log, the stop shows the answer\'s first lines at the log\'s bottom', () => {
  // The answer starts at 1,300, under a question from 600: the stop is lower than the question's start, at
  // 1,300 + FIRST_LINES - 500, so the end of the question and the answer's first lines show.
  const top = 1300 + FIRST_LINES - 500;
  assert.deepEqual(followStep(log(2400), { start: 600, answer: 1300 }, false), { top, stops: true });
});

test('under a question taller than the log, a short answer is followed to its end', () => {
  // The answer's first lines are not all there yet: the end, 860, is above where the stop would be, 896.
  assert.deepEqual(followStep(log(1360), { start: 600, answer: 1300 }, false), { top: 860, stops: false });
});
