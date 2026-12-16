import { TimerEngine } from './timer-engine.js';
import { supabase } from './supabase-client.js';
import { initAccounts } from './accounts.js';
import { initRooms } from './rooms.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const engine = new TimerEngine();

const ui = {
  modeButtons: $$('.mode-button'),
  timerLabel: $('#timerLabel'),
  phaseBadge: $('#phaseBadge'),
  display: $('#timeDisplay'),
  hours: $('#hoursDisplay'),
  minutes: $('#minutesDisplay'),
  seconds: $('#secondsDisplay'),
  units: $('#timeUnits'),
  clockDate: $('#clockDate'),
  editor: $('#durationEditor'),
  hourInput: $('#hoursInput'),
  minuteInput: $('#minutesInput'),
  secondInput: $('#secondsInput'),
  presets: $$('.preset-button'),
  note: $('#sessionNote'),
  start: $('#startButton'),
  reset: $('#resetButton'),
  skip: $('#skipButton'),
  sessionCount: $('#sessionCount'),
  tasksButton: $('#tasksButton'),
  taskCount: $('#taskCount'),
  soundButton: $('#soundButton'),
  soundState: $('#soundState'),
  flipButton: $('#flipButton'),
  appearanceButton: $('#appearanceButton'),
  appearanceMenu: $('#appearanceMenu'),
  themeOptions: $$('.theme-option'),
  miniButton: $('#miniButton'),
  miniExitButton: $('#miniExitButton'),
  fullscreenButton: $('#fullscreenButton'),
  dialog: $('#tasksDialog'),
  closeTasks: $('#closeTasks'),
  taskForm: $('#taskForm'),
  taskInput: $('#taskInput'),
  taskList: $('#taskList'),
  toast: $('#toast'),
};

const safeGet = (key, fallback = null) => {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
};
const safeSet = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* storage is optional */ }
};
const asNumber = (value) => Number.parseInt(value, 10) || 0;
const pad2 = (value) => String(value).padStart(2, '0');
let activeMode = 'timer';
let flipEnabled = safeGet('studyspace-flip', 'false') === 'true';
let soundEnabled = safeGet('studyspace-sound', 'false') === 'true';
let toastTimeout = 0;
let timerInterval = 0;
let tasks = readTasks();
let completedSessions = Number(safeGet('studyspace-sessions', '0')) || 0;

function readTasks() {
  try {
    const value = JSON.parse(safeGet('studyspace-tasks', '[]'));
    return Array.isArray(value) ? value.filter((task) => task && typeof task.text === 'string') : [];
  } catch {
    return [];
  }
}

function durationFromInputs() {
  return asNumber(ui.hourInput.value) * 3600 + asNumber(ui.minuteInput.value) * 60 + asNumber(ui.secondInput.value);
}

function writeDurationInputs(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  ui.hourInput.value = total >= 3600 ? String(Math.floor(total / 3600)) : '';
  ui.minuteInput.value = String(Math.floor((total % 3600) / 60) || '');
  ui.secondInput.value = String(total % 60 || '');
}

function setGroup(group, value) {
  const digits = String(value).padStart(2, '0');
  if (!flipEnabled) {
    group.className = 'digit-group';
    group.textContent = digits;
    delete group.dataset.flipReady;
    return;
  }

  group.className = 'digit-group';
  if (group.dataset.flipReady !== 'true' || group.children.length !== 2) {
    group.replaceChildren(...[...digits].map(createFlipDigit));
    group.dataset.flipReady = 'true';
    return;
  }

  [...group.children].forEach((card, index) => {
    const next = digits[index];
    const current = card.dataset.value;
    if (current === next) return;

    // Keep the old lower half visible while the old top flips away; then flip
    // the new lower half into place. This produces a real split-flap motion.
    card.dataset.value = next;
    setFlipFace(card, '.flip-static-top', next);
    setFlipFace(card, '.flip-static-bottom', current);
    setFlipFace(card, '.flip-flap-top', current);
    setFlipFace(card, '.flip-flap-bottom', next);
    card.classList.remove('is-turning');
    void card.offsetWidth;
    card.classList.add('is-turning');
  });
}

function createFlipDigit(digit) {
  const card = document.createElement('span');
  card.className = 'flip-digit';
  card.dataset.value = digit;
  card.setAttribute('aria-hidden', 'true');
  card.append(
    createFlipFace('flip-static-top', digit),
    createFlipFace('flip-static-bottom', digit),
    createFlipFace('flip-flap-top', digit),
    createFlipFace('flip-flap-bottom', digit),
  );
  card.querySelector('.flip-flap-bottom').addEventListener('animationend', (event) => {
    if (event.animationName !== 'flip-bottom-in') return;
    const value = card.dataset.value;
    setFlipFace(card, '.flip-static-bottom', value);
    card.classList.remove('is-turning');
  });
  return card;
}

function createFlipFace(className, digit) {
  const face = document.createElement('span');
  face.className = `flip-face ${className}`;
  const glyph = document.createElement('span');
  glyph.className = 'flip-glyph';
  glyph.textContent = digit;
  face.append(glyph);
  return face;
}

function setFlipFace(card, selector, digit) {
  card.querySelector(`${selector} .flip-glyph`).textContent = digit;
}

function renderTime(totalSeconds) {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  ui.display.classList.toggle('is-flip', flipEnabled);
  setGroup(ui.hours, pad2(hours));
  setGroup(ui.minutes, pad2(minutes));
  setGroup(ui.seconds, pad2(seconds));
  ui.display.setAttribute('aria-label', `${hours} hours, ${minutes} minutes, ${seconds} seconds`);
}

function renderClock() {
  const now = new Date();
  renderTime(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds());
  ui.clockDate.textContent = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(now);
}

function render() {
  const state = engine.snapshot();
  ui.modeButtons.forEach((button) => {
    const isActive = button.dataset.mode === activeMode;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-selected', String(isActive));
    button.tabIndex = isActive ? 0 : -1;
  });

  const isClock = activeMode === 'clock';
  const isStopwatch = activeMode === 'stopwatch';
  const isPomodoro = activeMode === 'pomodoro';
  ui.editor.hidden = isClock || isStopwatch || isPomodoro || state.status !== 'idle';
  ui.units.hidden = isClock || flipEnabled;
  ui.clockDate.hidden = !isClock;
  ui.reset.hidden = isClock || state.status === 'idle';
  ui.skip.hidden = !(isPomodoro && state.phase !== 'focus' && state.status !== 'running');
  ui.phaseBadge.hidden = !isPomodoro;
  ui.phaseBadge.textContent = `${state.phase === 'focus' ? 'FOCUS' : state.phase === 'break' ? 'SHORT BREAK' : 'LONG BREAK'}${state.phase === 'focus' ? ` ${state.cycle + 1} / 4` : ''}`;

  if (isClock) {
    ui.timerLabel.textContent = 'Local time';
    ui.note.textContent = 'A quiet moment, right where you are.';
    ui.start.hidden = true;
    renderClock();
  } else {
    ui.start.hidden = false;
    ui.timerLabel.textContent = isStopwatch ? 'Stopwatch' : state.status === 'running' ? 'Time remaining' : isPomodoro ? 'Pomodoro session' : 'Set duration';
    const startLabel = state.status === 'running' ? 'Pause session' : state.status === 'paused' ? 'Resume session' : isStopwatch ? 'Start stopwatch' : isPomodoro ? (state.phase === 'focus' ? 'Start focus' : 'Start break') : state.status === 'complete' ? 'Start again' : 'Start focus';
    ui.start.querySelector('span:last-child').textContent = startLabel;
    ui.start.setAttribute('aria-label', startLabel);
    ui.start.title = startLabel;
    ui.start.classList.toggle('is-pause', state.status === 'running');
    if (isStopwatch) {
      renderTime(state.elapsed);
      ui.note.textContent = state.status === 'running' ? 'Stay present. Your time is counting.' : 'Count up, at your own pace.';
    } else {
      renderTime(state.remaining);
      ui.note.textContent = state.status === 'running' ? (isPomodoro ? 'One focused block at a time.' : 'Your time is yours. Keep going.') : isPomodoro ? `${state.phase === 'focus' ? '25 min focus' : state.phase === 'break' ? '5 min reset' : '15 min long break'} · gentle rhythm, steady progress` : 'Make this block yours.';
    }
  }

  const count = completedSessions;
  ui.sessionCount.textContent = count === 0 ? 'Ready when you are' : `${count} focused ${count === 1 ? 'session' : 'sessions'} completed`;
  ui.flipButton.setAttribute('aria-pressed', String(flipEnabled));
  ui.soundButton.setAttribute('aria-pressed', String(soundEnabled));
  ui.soundState.textContent = soundEnabled ? 'On' : 'Off';
  ui.taskCount.textContent = tasks.some((task) => !task.done) ? String(tasks.filter((task) => !task.done).length) : '';
}

function showToast(message) {
  ui.toast.textContent = message;
  ui.toast.hidden = false;
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => { ui.toast.hidden = true; }, 2400);
}

function playChime() {
  if (!soundEnabled) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    const context = new AudioContextClass();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 740;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.62);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.64);
    oscillator.onended = () => context.close();
  } catch { /* audio is an optional enhancement */ }
}

function handleEngineEvent(event) {
  if (!event) return;
  if (event.type === 'timer-complete' || event.type === 'focus-complete') {
    completedSessions += 1;
    safeSet('studyspace-sessions', String(completedSessions));
    playChime();
    showToast(event.type === 'focus-complete' ? 'Focus block complete. Take a mindful break.' : 'Session complete. Beautifully done.');
  } else if (event.type === 'break-complete') {
    playChime();
    showToast('Break complete. Ready when you are.');
  }
}

function syncInterval() {
  if (engine.status === 'running' && !timerInterval) {
    timerInterval = window.setInterval(() => {
      engine.tick(Date.now());
      handleEngineEvent(engine.consumeEvent());
      if (engine.status !== 'running') {
        window.clearInterval(timerInterval);
        timerInterval = 0;
      }
      render();
    }, 200);
  } else if (engine.status !== 'running' && timerInterval) {
    window.clearInterval(timerInterval);
    timerInterval = 0;
  }
}

function setMode(mode) {
  if (mode === activeMode) return;
  activeMode = mode;
  // A mode switch is a new time source (clock, countdown, stopwatch, or Pomodoro).
  // Repaint the cards instead of animating stale digits from the previous mode.
  [ui.hours, ui.minutes, ui.seconds].forEach((group) => { delete group.dataset.flipReady; });
  engine.setMode(mode);
  if (mode === 'timer') writeDurationInputs(engine.duration);
  if (mode === 'pomodoro') writeDurationInputs(25 * 60);
  syncInterval();
  render();
}

ui.modeButtons.forEach((button) => button.addEventListener('click', () => setMode(button.dataset.mode)));

[ui.hourInput, ui.minuteInput, ui.secondInput].forEach((input) => {
  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '').slice(0, 2);
    const seconds = durationFromInputs();
    engine.setDuration(seconds);
    ui.presets.forEach((preset) => preset.classList.remove('is-selected'));
    renderTime(seconds);
  });
});

ui.presets.forEach((button) => button.addEventListener('click', () => {
  const seconds = Number(button.dataset.minutes) * 60;
  engine.setDuration(seconds);
  writeDurationInputs(seconds);
  ui.presets.forEach((preset) => preset.classList.toggle('is-selected', preset === button));
  render();
}));

ui.start.addEventListener('click', () => {
  if (activeMode === 'timer' && engine.status === 'idle') {
    const seconds = durationFromInputs();
    if (!seconds) { showToast('Choose a session length first.'); return; }
    engine.setDuration(seconds);
  }
  engine.start(Date.now());
  syncInterval();
  render();
});

ui.reset.addEventListener('click', () => {
  engine.reset();
  syncInterval();
  render();
});
ui.skip.addEventListener('click', () => {
  if (!engine.skipBreak()) return;
  showToast('Back to your next focus block.');
  render();
});

ui.flipButton.addEventListener('click', () => {
  flipEnabled = !flipEnabled;
  safeSet('studyspace-flip', String(flipEnabled));
  [ui.hours, ui.minutes, ui.seconds].forEach((group) => { delete group.dataset.flipReady; });
  render();
});

ui.soundButton.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  safeSet('studyspace-sound', String(soundEnabled));
  render();
  showToast(soundEnabled ? 'Gentle timer sound enabled.' : 'Timer sound muted.');
});

ui.appearanceButton.addEventListener('click', () => {
  const willOpen = ui.appearanceMenu.hidden;
  ui.appearanceMenu.hidden = !willOpen;
  ui.appearanceButton.setAttribute('aria-expanded', String(willOpen));
});

function applyTheme(theme) {
  if (theme === 'black') document.body.removeAttribute('data-theme');
  else document.body.dataset.theme = theme;
  if (theme === 'flip-noir') {
    flipEnabled = true;
    safeSet('studyspace-flip', 'true');
    [ui.hours, ui.minutes, ui.seconds].forEach((group) => { delete group.dataset.flipReady; });
  }
  safeSet('studyspace-theme', theme);
  ui.themeOptions.forEach((option) => option.classList.toggle('is-current', option.dataset.theme === theme));
}
ui.themeOptions.forEach((option) => option.addEventListener('click', () => {
  applyTheme(option.dataset.theme);
  ui.appearanceMenu.hidden = true;
  ui.appearanceButton.setAttribute('aria-expanded', 'false');
  render();
}));
document.addEventListener('click', (event) => {
  if (!event.target.closest('.appearance-wrap')) {
    ui.appearanceMenu.hidden = true;
    ui.appearanceButton.setAttribute('aria-expanded', 'false');
  }
});

function setMiniMode(active) {
  document.body.classList.toggle('is-mini', active);
  ui.miniButton.setAttribute('aria-pressed', String(active));
  ui.miniExitButton.hidden = !active;
  if (active) ui.miniExitButton.focus({ preventScroll: true });
}
ui.miniButton.addEventListener('click', () => {
  const active = !document.body.classList.contains('is-mini');
  setMiniMode(active);
  showToast(active ? 'Mini view enabled. Press Escape or use Exit mini mode to return.' : 'Full view restored.');
});
ui.miniExitButton.addEventListener('click', () => {
  setMiniMode(false);
  ui.miniButton.focus({ preventScroll: true });
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && document.body.classList.contains('is-mini') && !ui.dialog.open) {
    setMiniMode(false);
    ui.miniButton.focus({ preventScroll: true });
  }
});

ui.fullscreenButton.addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch {
    document.body.classList.toggle('is-fullscreen');
  }
});
document.addEventListener('fullscreenchange', () => {
  const active = Boolean(document.fullscreenElement);
  document.body.classList.toggle('is-fullscreen', active);
  ui.fullscreenButton.setAttribute('aria-pressed', String(active));
});

ui.tasksButton.addEventListener('click', () => {
  if (typeof ui.dialog.showModal === 'function') ui.dialog.showModal();
  else ui.dialog.setAttribute('open', '');
  window.setTimeout(() => ui.taskInput.focus(), 20);
});
ui.closeTasks.addEventListener('click', () => ui.dialog.close());
ui.taskForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const text = ui.taskInput.value.trim();
  if (!text) return;
  tasks.push({ id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, text, done: false });
  ui.taskInput.value = '';
  saveTasks();
});

function saveTasks() {
  safeSet('studyspace-tasks', JSON.stringify(tasks));
  renderTasks();
  render();
}
function renderTasks() {
  ui.taskList.replaceChildren();
  if (!tasks.length) {
    const empty = document.createElement('li');
    empty.className = 'task-empty';
    empty.textContent = 'A clear next step makes it easier to begin.';
    ui.taskList.append(empty);
    return;
  }
  tasks.forEach((task) => {
    const item = document.createElement('li');
    item.classList.toggle('is-done', Boolean(task.done));
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(task.done);
    checkbox.setAttribute('aria-label', `Mark ${task.text} complete`);
    checkbox.addEventListener('change', () => {
      task.done = checkbox.checked;
      saveTasks();
    });
    const label = document.createElement('span');
    label.className = 'task-text';
    label.textContent = task.text;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'task-delete';
    remove.setAttribute('aria-label', `Delete ${task.text}`);
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      tasks = tasks.filter((candidate) => candidate.id !== task.id);
      saveTasks();
    });
    item.append(checkbox, label, remove);
    ui.taskList.append(item);
  });
}

const accountController = initAccounts(supabase);
initRooms(supabase, accountController);
window.setInterval(() => { if (activeMode === 'clock') renderClock(); }, 500);

const savedTheme = safeGet('studyspace-theme', 'black');
applyTheme(['black', 'violet', 'sage', 'amber', 'flip-noir'].includes(savedTheme) ? savedTheme : 'black');
writeDurationInputs(engine.duration);
renderTasks();
render();
