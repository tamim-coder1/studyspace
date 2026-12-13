const MODES = new Set(['timer', 'clock', 'pomodoro', 'stopwatch']);

/**
 * Small clock-driven state machine. It owns timer state, but deliberately does
 * not own an interval so the same implementation can be tested deterministically.
 */
export class TimerEngine {
  constructor({ focusSeconds = 25 * 60, shortBreakSeconds = 5 * 60, longBreakSeconds = 15 * 60, cyclesBeforeLongBreak = 4 } = {}) {
    this.focusSeconds = focusSeconds;
    this.shortBreakSeconds = shortBreakSeconds;
    this.longBreakSeconds = longBreakSeconds;
    this.cyclesBeforeLongBreak = cyclesBeforeLongBreak;
    this.mode = 'timer';
    this.status = 'idle';
    this.timerDuration = focusSeconds;
    this.duration = focusSeconds;
    this.remaining = focusSeconds;
    this.elapsed = 0;
    this.deadline = 0;
    this.phase = 'focus';
    this.cycle = 0;
    this.completedFocusSessions = 0;
    this.lastEvent = null;
  }

  setMode(mode) {
    if (!MODES.has(mode)) throw new RangeError(`Unknown timer mode: ${mode}`);
    this.mode = mode;
    this.status = 'idle';
    this.lastEvent = null;
    this.elapsed = 0;
    this.phase = 'focus';
    this.cycle = 0;
    if (mode === 'pomodoro') {
      this.duration = this.focusSeconds;
      this.remaining = this.focusSeconds;
    } else if (mode === 'stopwatch' || mode === 'clock') {
      this.remaining = 0;
    } else {
      this.duration = this.timerDuration;
      this.remaining = this.timerDuration;
    }
    return this.snapshot();
  }

  setDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Duration must be a non-negative number.');
    if (this.mode !== 'timer' || this.status !== 'idle') return false;
    this.timerDuration = Math.floor(seconds);
    this.duration = this.timerDuration;
    this.remaining = this.duration;
    this.lastEvent = null;
    return true;
  }

  start(now = Date.now()) {
    if (this.mode === 'clock') return this.snapshot();
    if (this.status === 'running') return this.pause(now);
    if (this.status === 'paused') {
      this.deadline = this.mode === 'stopwatch' ? now - this.elapsed * 1000 : now + this.remaining * 1000;
      this.status = 'running';
      return this.snapshot();
    }
    if (this.status === 'complete') this.remaining = this.duration;
    if (this.mode !== 'stopwatch' && this.remaining <= 0) this.remaining = this.duration;
    if (this.mode !== 'stopwatch' && this.remaining <= 0) return this.snapshot();
    this.deadline = this.mode === 'stopwatch' ? now - this.elapsed * 1000 : now + this.remaining * 1000;
    this.status = 'running';
    this.lastEvent = null;
    return this.snapshot();
  }

  pause(now = Date.now()) {
    if (this.status !== 'running') return this.snapshot();
    this.tick(now);
    if (this.status === 'running') this.status = 'paused';
    return this.snapshot();
  }

  tick(now = Date.now()) {
    if (this.status !== 'running') return this.snapshot();
    if (this.mode === 'stopwatch') {
      this.elapsed = Math.max(0, Math.floor((now - this.deadline) / 1000));
      return this.snapshot();
    }
    this.remaining = Math.max(0, Math.ceil((this.deadline - now) / 1000));
    if (this.remaining === 0) this.#completeInterval();
    return this.snapshot();
  }

  reset() {
    this.status = 'idle';
    this.elapsed = 0;
    this.lastEvent = null;
    if (this.mode === 'pomodoro') {
      this.phase = 'focus';
      this.cycle = 0;
      this.duration = this.focusSeconds;
      this.remaining = this.focusSeconds;
    } else if (this.mode === 'stopwatch' || this.mode === 'clock') {
      this.remaining = 0;
    } else {
      this.remaining = this.duration;
    }
    return this.snapshot();
  }

  skipBreak() {
    if (this.mode !== 'pomodoro' || this.phase === 'focus') return false;
    this.status = 'idle';
    this.phase = 'focus';
    this.duration = this.focusSeconds;
    this.remaining = this.focusSeconds;
    this.lastEvent = { type: 'break-skipped' };
    return true;
  }

  consumeEvent() {
    const event = this.lastEvent;
    this.lastEvent = null;
    return event;
  }

  snapshot() {
    return {
      mode: this.mode,
      status: this.status,
      duration: this.duration,
      remaining: this.remaining,
      elapsed: this.elapsed,
      phase: this.phase,
      cycle: this.cycle,
      completedFocusSessions: this.completedFocusSessions,
    };
  }

  #completeInterval() {
    if (this.mode !== 'pomodoro') {
      this.status = 'complete';
      this.lastEvent = { type: 'timer-complete' };
      return;
    }
    this.status = 'idle';
    if (this.phase === 'focus') {
      this.cycle += 1;
      this.completedFocusSessions += 1;
      this.phase = this.cycle % this.cyclesBeforeLongBreak === 0 ? 'long-break' : 'break';
      this.duration = this.phase === 'long-break' ? this.longBreakSeconds : this.shortBreakSeconds;
      this.remaining = this.duration;
      this.lastEvent = { type: 'focus-complete', phase: this.phase, cycle: this.cycle };
      return;
    }
    this.phase = 'focus';
    this.duration = this.focusSeconds;
    this.remaining = this.focusSeconds;
    this.lastEvent = { type: 'break-complete', cycle: this.cycle };
  }
}
