import test from 'node:test';
import assert from 'node:assert/strict';
import { TimerEngine } from '../timer-engine.js';

test('countdown starts, pauses, resumes and completes against the supplied clock', () => {
  const timer = new TimerEngine();
  timer.setDuration(12);
  timer.start(1_000);
  timer.tick(5_000);
  assert.equal(timer.remaining, 8);
  timer.pause(5_000);
  timer.start(50_000);
  timer.tick(57_999);
  assert.equal(timer.remaining, 1);
  timer.tick(58_000);
  assert.equal(timer.status, 'complete');
  assert.deepEqual(timer.consumeEvent(), { type: 'timer-complete' });
});

test('stopwatch keeps elapsed time when it is paused and resumed', () => {
  const timer = new TimerEngine();
  timer.setMode('stopwatch');
  timer.start(10_000);
  timer.tick(14_500);
  assert.equal(timer.elapsed, 4);
  timer.pause(14_500);
  timer.start(30_000);
  timer.tick(32_900);
  assert.equal(timer.elapsed, 6);
});

test('Pomodoro alternates focus and short breaks, then schedules a long break', () => {
  const timer = new TimerEngine({ focusSeconds: 2, shortBreakSeconds: 1, longBreakSeconds: 3, cyclesBeforeLongBreak: 2 });
  timer.setMode('pomodoro');
  timer.start(0);
  timer.tick(2_000);
  assert.equal(timer.phase, 'break');
  assert.equal(timer.remaining, 1);
  assert.equal(timer.consumeEvent().type, 'focus-complete');
  timer.start(3_000);
  timer.tick(4_000);
  assert.equal(timer.phase, 'focus');
  timer.start(5_000);
  timer.tick(7_000);
  assert.equal(timer.phase, 'long-break');
  assert.equal(timer.remaining, 3);
});

test('quick duration is retained when switching modes', () => {
  const timer = new TimerEngine();
  timer.setDuration(1_800);
  timer.setMode('pomodoro');
  timer.setMode('timer');
  assert.equal(timer.duration, 1_800);
  assert.equal(timer.remaining, 1_800);
});

test('duration cannot be changed while running or to a negative value', () => {
  const timer = new TimerEngine();
  timer.start(0);
  assert.equal(timer.setDuration(40), false);
  assert.throws(() => timer.setDuration(-1), RangeError);
});
