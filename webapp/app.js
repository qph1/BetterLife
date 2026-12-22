/* BetterLife Mini App: локальный клиентский слой до подключения API. */
const tg = window.Telegram?.WebApp;
const STORAGE_KEY = 'betterlife-habits-v3';
const LEGACY_STORAGE_KEY = 'betterlife-habits-v2';
const EMOJIS = ['✨', '💧', '🚶', '📖', '🌿', '🧘', '💪', '🌙', '☀️', '🎯', '🫶', '✍️'];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const today = dayKey(new Date());

let state = loadState();
let selectedDate = today;
let editingId = null;
let manageFilter = 'active';
let statsPeriod = 7;
let toastTimer;

const $ = selector => document.querySelector(selector);

function dayKey(date) {
  const local = new Date(date);
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
}

function parseDay(key) {
  return new Date(`${key}T12:00:00`);
}

function addDays(date, amount) {
  const result = new Date(date);
  result.setDate(result.getDate() + amount);
  return result;
}

function normalizeHabit(habit) {
  return {
    id: String(habit.id || crypto.randomUUID?.() || Date.now()),
    name: String(habit.name || 'Новая привычка').trim().slice(0, 40),
    emoji: habit.emoji || '✨',
    category: habit.category || 'Мой ритм',
    type: habit.type === 'quantity' ? 'quantity' : 'boolean',
    target: Math.max(1, Number(habit.target) || 1),
    unit: String(habit.unit || 'раз').trim().slice(0, 12),
    schedule: normalizeSchedule(habit.schedule),
    archivedAt: habit.archivedAt || null,
    createdAt: habit.createdAt || new Date().toISOString(),
  };
}

function normalizeSchedule(schedule) {
  if (!schedule || schedule.type === 'daily') return { type: 'daily', days: WEEKDAYS.slice() };
  if (schedule.type === 'weekdays') return { type: 'weekdays', days: [1, 2, 3, 4, 5] };
  const days = Array.isArray(schedule.days) ? schedule.days.map(Number).filter(day => WEEKDAYS.includes(day)) : [];
  return { type: 'custom', days: days.length ? [...new Set(days)] : [1] };
}

function normalizeCompletionList(value) {
  if (!Array.isArray(value)) return [];
  return value.map(entry => {
    if (typeof entry === 'string') return { id: entry, value: 1 };
    return { id: String(entry.id), value: Math.max(0, Number(entry.value) || 0) };
  }).filter(entry => entry.id);
}

function normalizeState(saved) {
  const habits = Array.isArray(saved?.habits) ? saved.habits.map(normalizeHabit) : [];
  const completed = {};
  Object.entries(saved?.completed || {}).forEach(([key, entries]) => { completed[key] = normalizeCompletionList(entries); });
  return {
    version: 3,
    habits,
    completed,
    settings: {
      onboardingSeen: Boolean(saved?.settings?.onboardingSeen ?? saved?.onboarded ?? saved),
      remindersEnabled: Boolean(saved?.settings?.remindersEnabled),
      reminderTime: saved?.settings?.reminderTime || '09:00',
      timezone: saved?.settings?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
  };
}

function loadState() {
  try {
    const current = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (current) return normalizeState(current);
    const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY));
    if (legacy) return normalizeState(legacy);
  } catch (error) {
    console.warn('Не удалось прочитать локальные данные BetterLife', error);
  }
  return normalizeState({ habits: [], completed: {}, settings: { onboardingSeen: false } });
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.error(error);
    showToast('Не удалось сохранить данные на устройстве');
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}

function plural(number, one, few, many) {
  const n10 = number % 10;
  const n100 = number % 100;
  return n100 > 10 && n100 < 20 ? many : n10 === 1 ? one : n10 > 1 && n10 < 5 ? few : many;
}

function formatDate(date, options = { weekday: 'short' }) {
  return new Intl.DateTimeFormat('ru-RU', options).format(date);
}

function getCompletionEntries(key) {
  return normalizeCompletionList(state.completed[key]);
}

function getCompletion(key, id) {
  return getCompletionEntries(key).find(entry => entry.id === id) || { id, value: 0 };
}

function isComplete(habit, key) {
  const completion = getCompletion(key, habit.id);
  return habit.type === 'quantity' ? completion.value >= habit.target : completion.value > 0;
}

function getCompletionValue(habit, key) {
  return getCompletion(key, habit.id).value;
}

function setCompletion(habit, key, value) {
  const entries = getCompletionEntries(key).filter(entry => entry.id !== habit.id);
  if (value > 0) entries.push({ id: habit.id, value });
  state.completed[key] = entries;
}

function isPlannedOn(habit, key, includeArchived = false) {
  if (!includeArchived && habit.archivedAt) return false;
  if (includeArchived && habit.archivedAt && habit.archivedAt.slice(0, 10) < key) return false;
  return habit.schedule.days.includes(parseDay(key).getDay());
}

function getActiveHabits() {
  return state.habits.filter(habit => !habit.archivedAt);
}

function getPlannedHabits(key, includeArchived = false) {
  // Архив скрывается из текущего плана, но выполнения до даты архива остаются в истории.
  return state.habits.filter(habit => isPlannedOn(habit, key, includeArchived));
}

function getDayMetrics(key, includeArchived = false) {
  const planned = getPlannedHabits(key, includeArchived);
  const completed = planned.filter(habit => isComplete(habit, key));
  return { planned, completed, done: completed.length, total: planned.length };
}

function getStreak() {
  if (!getActiveHabits().length) return 0;
  let cursor = new Date();
  let streak = 0;
  for (let index = 0; index < 366; index += 1) {
    const key = dayKey(cursor);
    const metrics = getDayMetrics(key);
    if (metrics.total > 0 && metrics.done === metrics.total) streak += 1;
    else break;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

function getBestStreak() {
  let best = 0;
  let current = 0;
  for (let offset = 365; offset >= 0; offset -= 1) {
    const key = dayKey(addDays(new Date(), -offset));
    const metrics = getDayMetrics(key, true);
    if (metrics.total > 0 && metrics.done === metrics.total) current += 1;
    else current = 0;
    best = Math.max(best, current);
  }
  return best;
}

function getPeriodMetrics(days) {
  const result = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = addDays(new Date(), -offset);
    const key = dayKey(date);
    const metrics = getDayMetrics(key, true);
    result.push({ date, key, ...metrics });
  }
  return result;
}

function renderWeek() {
  const strip = $('#weekStrip');
  strip.innerHTML = '';
  for (let offset = -3; offset <= 3; offset += 1) {
    const date = addDays(new Date(), offset);
    const key = dayKey(date);
    const metrics = getDayMetrics(key);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `day-chip${key === selectedDate ? ' selected' : ''}${key === today ? ' current' : ''}`;
    button.setAttribute('aria-pressed', String(key === selectedDate));
    button.innerHTML = `<span class="day-name">${key === today ? 'СЕГ' : escapeHtml(formatDate(date).replace('.', '').toUpperCase())}</span><span class="day-number">${date.getDate()}</span><span class="day-dot ${metrics.total > 0 && metrics.done === metrics.total ? 'complete' : ''}">${metrics.total > 0 && metrics.done === metrics.total ? '✓' : ''}</span>`;
    button.addEventListener('click', () => { selectedDate = key; render(); });
    strip.append(button);
  }
  $('#heroDate').textContent = formatDate(parseDay(selectedDate), { day: 'numeric', month: 'long' });
}

function scheduleLabel(habit) {
  if (habit.schedule.type === 'daily') return 'Каждый день';
  if (habit.schedule.type === 'weekdays') return 'По будням';
  return habit.schedule.days.map(day => WEEKDAY_NAMES[WEEKDAYS.indexOf(day)]).join(', ');
}

function habitCard(habit, key, manageable = false) {
  const done = isComplete(habit, key);
  const value = getCompletionValue(habit, key);
  const progressLabel = habit.type === 'quantity' ? `${value} / ${habit.target} ${escapeHtml(habit.unit)}` : scheduleLabel(habit);
  const element = document.createElement('article');
  element.className = `habit-card${done ? ' done' : ''}`;
  element.innerHTML = `<button class="habit-toggle" type="button" data-toggle="${escapeHtml(habit.id)}" aria-pressed="${done}" aria-label="${done ? 'Снять отметку' : 'Отметить'}: ${escapeHtml(habit.name)}"><span class="habit-icon">${escapeHtml(habit.emoji)}</span><span class="habit-copy"><b>${escapeHtml(habit.name)}</b><small>${escapeHtml(habit.category)} · ${progressLabel}</small></span><span class="checkmark">${done ? '✓' : ''}</span></button>${manageable ? `<button class="more-button" type="button" data-edit="${escapeHtml(habit.id)}" aria-label="Изменить привычку">···</button>` : ''}`;
  if (habit.type === 'quantity') {
    const input = document.createElement('input');
    input.className = 'quantity-input';
    input.type = 'number';
    input.min = '0';
    input.max = String(habit.target);
    input.step = '1';
    input.value = String(value);
    input.dataset.quantity = habit.id;
    input.setAttribute('aria-label', `Прогресс: ${habit.name}`);
    element.append(input);
  }
  return element;
}

function renderToday() {
  const host = $('#todayHabitList');
  host.innerHTML = '';
  const planned = getPlannedHabits(selectedDate);
  if (!planned.length) {
    host.innerHTML = `<div class="empty-state"><span>🌱</span><b>${state.habits.length ? 'На этот день планов нет' : 'Твой план пока пустой'}</b><p>${state.habits.length ? 'Выбери другой день или добавь эту привычку в расписание.' : 'Добавь простую привычку — и начни с неё.'}</p><button type="button" class="empty-add" data-add>Создать привычку <span>＋</span></button></div>`;
  } else planned.forEach(habit => host.append(habitCard(habit, selectedDate)));

  const metrics = getDayMetrics(selectedDate);
  const percent = metrics.total ? Math.round(metrics.done / metrics.total * 100) : 0;
  $('#doneCount').textContent = metrics.done;
  $('#totalCount').textContent = metrics.total;
  $('#progressPercent').textContent = `${percent}%`;
  $('#progressRing').style.setProperty('--progress', `${percent * 3.6}deg`);
  $('#progressRing').setAttribute('aria-label', `Прогресс за день: ${percent}%`);
  $('#progressHint').textContent = percent === 100 && metrics.total ? 'День собран. Ты это сделал.' : metrics.done ? `Осталось ${metrics.total - metrics.done} ${plural(metrics.total - metrics.done, 'привычка', 'привычки', 'привычек')}` : 'Всё начинается с одного раза';
  $('#motivation').textContent = metrics.done === 0 ? 'Можно начать прямо сейчас' : percent === 100 ? 'Ты отлично позаботился о себе' : 'Продолжай в своём ритме';
  $('#streakCount').textContent = getStreak();
  const firstName = tg?.initDataUnsafe?.user?.first_name || 'ты';
  $('#welcomeTitle').innerHTML = `Привет, <span>${escapeHtml(firstName)}.</span>`;
}

function renderManage() {
  const host = $('#manageHabitList');
  host.innerHTML = '';
  const list = state.habits.filter(habit => manageFilter === 'archived' ? habit.archivedAt : !habit.archivedAt);
  const activeCount = getActiveHabits().length;
  $('#manageCount').textContent = `${activeCount} ${plural(activeCount, 'привычка', 'привычки', 'привычек')}`;
  if (!list.length) {
    host.innerHTML = `<div class="empty-state"><span>${manageFilter === 'archived' ? '📦' : '✨'}</span><b>${manageFilter === 'archived' ? 'Архив пока пуст' : 'Здесь скоро появятся твои привычки'}</b><p>${manageFilter === 'archived' ? 'Завершённые привычки будут храниться здесь вместе с историей.' : 'Добавь первую — маленький старт тоже считается.'}</p>${manageFilter === 'active' ? '<button class="empty-add" data-add>Добавить привычку <span>＋</span></button>' : ''}</div>`;
    return;
  }
  list.forEach(habit => {
    const card = habitCard(habit, today, true);
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'archive-button';
    action.dataset.archive = habit.id;
    action.textContent = habit.archivedAt ? 'Вернуть' : 'В архив';
    action.setAttribute('aria-label', `${habit.archivedAt ? 'Вернуть из архива' : 'Переместить в архив'}: ${habit.name}`);
    card.append(action);
    host.append(card);
  });
}

function renderStats() {
  const days = getPeriodMetrics(statsPeriod);
  const done = days.reduce((sum, day) => sum + day.done, 0);
  const possible = days.reduce((sum, day) => sum + day.total, 0);
  $('#weekDone').textContent = done;
  $('#weekRate').textContent = `${possible ? Math.round(done / possible * 100) : 0}%`;
  $('#statsPeriodLabel').textContent = `ЗА ПОСЛЕДНИЕ ${statsPeriod} ${statsPeriod === 1 ? 'ДЕНЬ' : 'ДНЕЙ'}`;

  const chart = $('#weekChart');
  chart.innerHTML = '';
  const visibleDays = statsPeriod <= 7 ? days : days.filter((_, index) => index % Math.ceil(statsPeriod / 7) === 0 || index === days.length - 1).slice(-7);
  const max = Math.max(1, ...visibleDays.map(day => day.done));
  visibleDays.forEach(day => {
    const column = document.createElement('div');
    column.className = 'chart-column';
    const height = day.done ? Math.max(12, day.done / max * 68) : 4;
    column.innerHTML = `<div class="chart-value">${day.done || ''}</div><div class="chart-track"><i class="chart-bar${day.key === today ? ' today-bar' : ''}" style="height:${height}px"></i></div><span>${escapeHtml(formatDate(day.date).replace('.', '').slice(0, 2))}</span>`;
    chart.append(column);
  });

  $('#bestStreak').textContent = getBestStreak();
  $('#allTimeDone').textContent = Object.values(state.completed).reduce((sum, entries) => sum + normalizeCompletionList(entries).filter(entry => entry.value > 0).length, 0);
  const statsHost = $('#habitStatsList');
  statsHost.innerHTML = '';
  const active = getActiveHabits();
  if (!active.length) statsHost.innerHTML = '<div class="empty-state compact-empty"><span>🌱</span><b>Статистика появится после первой привычки</b></div>';
  active.forEach(habit => {
    const habitDone = days.filter(day => day.planned.some(item => item.id === habit.id) && isComplete(habit, day.key)).length;
    const habitPossible = days.filter(day => day.planned.some(item => item.id === habit.id)).length;
    const rate = habitPossible ? Math.round(habitDone / habitPossible * 100) : 0;
    const row = document.createElement('div');
    row.className = 'habit-stat-row';
    row.innerHTML = `<span class="habit-stat-icon">${escapeHtml(habit.emoji)}</span><div class="habit-stat-copy"><b>${escapeHtml(habit.name)}</b><small>${habitDone} из ${habitPossible} · ${rate}%</small><span class="habit-stat-progress"><i style="width:${rate}%"></i></span></div>`;
    statsHost.append(row);
  });

  const history = $('#historyList');
  history.innerHTML = '';
  days.slice(-7).reverse().forEach(day => {
    const row = document.createElement('div');
    row.className = 'history-row';
    row.innerHTML = `<span class="history-date">${day.key === today ? 'Сегодня' : escapeHtml(formatDate(day.date, { day: 'numeric', month: 'long' }))}</span><span class="history-count">${day.done} / ${day.total}</span><span class="history-progress"><i style="width:${day.total ? day.done / day.total * 100 : 0}%"></i></span>`;
    history.append(row);
  });
}

function render() {
  renderWeek();
  renderToday();
  renderManage();
  renderStats();
}

function renderWeekdayPicker(selected = [1]) {
  const host = $('#weekdayPicker');
  host.innerHTML = '';
  WEEKDAYS.forEach((day, index) => {
    const label = document.createElement('label');
    label.className = 'weekday-choice';
    label.innerHTML = `<input type="checkbox" value="${day}" ${selected.includes(day) ? 'checked' : ''}><span>${WEEKDAY_NAMES[index]}</span>`;
    host.append(label);
  });
}

function readSelectedWeekdays() {
  return [...document.querySelectorAll('#weekdayPicker input:checked')].map(input => Number(input.value));
}

function updateScheduleFields() {
  $('#weekdayPicker').classList.toggle('hidden', $('#habitSchedule').value !== 'custom');
}

function updateQuantityFields() {
  $('#quantityFields').classList.toggle('hidden', $('#habitType').value !== 'quantity');
}

function openDialog(id = null, preset = null) {
  editingId = id;
  const habit = state.habits.find(item => item.id === id);
  const source = habit || preset;
  $('#dialogTitle').textContent = habit ? 'Изменить привычку' : 'Новая привычка';
  $('#submitHabit').innerHTML = habit ? 'Сохранить изменения <span>→</span>' : 'Добавить в мой план <span>→</span>';
  $('#deleteHabit').classList.toggle('hidden', !habit);
  $('#habitName').value = source?.name || '';
  $('#habitCategory').value = source?.category || 'Забота о себе';
  $('#habitEmoji').value = source?.emoji || '✨';
  $('#habitType').value = source?.type || 'boolean';
  $('#habitTarget').value = source?.target || 1;
  $('#habitUnit').value = source?.unit || 'раз';
  $('#habitSchedule').value = source?.schedule?.type || 'daily';
  renderWeekdayPicker(source?.schedule?.days || [1]);
  updateScheduleFields();
  updateQuantityFields();
  renderEmojis();
  $('#habitDialog').showModal();
  setTimeout(() => $('#habitName').focus(), 100);
}

function renderEmojis() {
  const host = $('#emojiPicker');
  host.innerHTML = '';
  EMOJIS.forEach(emoji => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `emoji-choice${$('#habitEmoji').value === emoji ? ' chosen' : ''}`;
    button.textContent = emoji;
    button.setAttribute('aria-label', `Выбрать ${emoji}`);
    button.addEventListener('click', () => {
      $('#habitEmoji').value = emoji;
      host.querySelectorAll('.emoji-choice').forEach(item => item.classList.toggle('chosen', item === button));
    });
    host.append(button);
  });
}

function confirmDelete() {
  if (!editingId) return;
  const habit = state.habits.find(item => item.id === editingId);
  if (!habit || !window.confirm(`Удалить «${habit.name}» и всю историю её выполнений?`)) return;
  state.habits = state.habits.filter(item => item.id !== editingId);
  Object.keys(state.completed).forEach(key => { state.completed[key] = getCompletionEntries(key).filter(entry => entry.id !== editingId); });
  save();
  $('#habitDialog').close();
  render();
  showToast('Привычка удалена');
}

function archiveHabit(id) {
  const habit = state.habits.find(item => item.id === id);
  if (!habit) return;
  if (habit.archivedAt) { habit.archivedAt = null; showToast('Привычка возвращена в план'); }
  else { habit.archivedAt = new Date().toISOString(); showToast('Привычка отправлена в архив'); }
  save();
  render();
}

function toggleHabit(id) {
  if (selectedDate > today) { showToast('Будущие дни пока нельзя отмечать'); return; }
  const habit = state.habits.find(item => item.id === id);
  if (!habit || !isPlannedOn(habit, selectedDate)) return;
  const current = getCompletionValue(habit, selectedDate);
  const next = habit.type === 'quantity' ? (current >= habit.target ? 0 : habit.target) : (current > 0 ? 0 : 1);
  setCompletion(habit, selectedDate, next);
  save();
  render();
  tg?.HapticFeedback?.impactOccurred('light');
  const metrics = getDayMetrics(today);
  if (selectedDate === today && next > 0 && metrics.done === metrics.total && metrics.total) showToast('День собран. Красиво! ✨');
}

function showToast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 2600);
}

function showPage(name) {
  document.querySelectorAll('.page').forEach(page => page.classList.toggle('hidden', page.id !== `${name}Page`));
  document.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab.dataset.tab === name));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openSettings() {
  $('#remindersEnabled').checked = state.settings.remindersEnabled;
  $('#reminderTime').value = state.settings.reminderTime;
  $('#settingsDialog').showModal();
}

function openOnboarding() {
  if (!state.settings.onboardingSeen) setTimeout(() => $('#onboardingDialog').showModal(), 350);
}

function finishOnboarding() {
  state.settings.onboardingSeen = true;
  save();
  $('#onboardingDialog').close();
}

function createQuickHabit(value) {
  const [name, emoji, category] = value.split('|');
  finishOnboarding();
  openDialog(null, { name, emoji, category, schedule: { type: 'daily', days: WEEKDAYS.slice() } });
}

$('#greeting').textContent = formatDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();
$('#profileButton .profile-letter').textContent = (tg?.initDataUnsafe?.user?.first_name?.[0] || 'Я').toUpperCase();
$('#addHabit').addEventListener('click', () => openDialog());
$('#addHabitSecondary').addEventListener('click', () => openDialog());
$('#profileButton').addEventListener('click', openSettings);
$('#closeDialog').addEventListener('click', () => $('#habitDialog').close());
$('#closeSettings').addEventListener('click', () => $('#settingsDialog').close());
$('#habitSchedule').addEventListener('change', updateScheduleFields);
$('#habitType').addEventListener('change', updateQuantityFields);
$('#saveSettings').addEventListener('click', () => {
  state.settings.remindersEnabled = $('#remindersEnabled').checked;
  state.settings.reminderTime = $('#reminderTime').value || '09:00';
  save();
  $('#settingsDialog').close();
  showToast('Настройки сохранены');
});
$('#onboardingCustom').addEventListener('click', () => { finishOnboarding(); openDialog(); });
$('#skipOnboarding').addEventListener('click', finishOnboarding);
document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => showPage(tab.dataset.tab)));
document.querySelectorAll('.filter-button').forEach(button => button.addEventListener('click', () => {
  manageFilter = button.dataset.filter;
  document.querySelectorAll('.filter-button').forEach(item => item.classList.toggle('active', item === button));
  renderManage();
}));
document.querySelectorAll('.period-button').forEach(button => button.addEventListener('click', () => {
  statsPeriod = Number(button.dataset.period);
  document.querySelectorAll('.period-button').forEach(item => item.classList.toggle('active', item === button));
  renderStats();
}));
document.addEventListener('click', event => {
  const toggle = event.target.closest('[data-toggle]');
  if (toggle) { toggleHabit(toggle.dataset.toggle); return; }
  const edit = event.target.closest('[data-edit]');
  if (edit) { openDialog(edit.dataset.edit); return; }
  const archive = event.target.closest('[data-archive]');
  if (archive) { archiveHabit(archive.dataset.archive); return; }
  const quick = event.target.closest('[data-quick-habit]');
  if (quick) { createQuickHabit(quick.dataset.quickHabit); return; }
  if (event.target.closest('[data-add]')) { openDialog(); return; }
  const go = event.target.closest('[data-go]');
  if (go) showPage(go.dataset.go);
});
document.addEventListener('change', event => {
  const input = event.target.closest('[data-quantity]');
  if (!input) return;
  const habit = state.habits.find(item => item.id === input.dataset.quantity);
  if (!habit || selectedDate > today) return;
  const value = Math.min(habit.target, Math.max(0, Number(input.value) || 0));
  setCompletion(habit, selectedDate, value);
  save();
  render();
});
$('#habitForm').addEventListener('submit', event => {
  event.preventDefault();
  const name = $('#habitName').value.trim();
  if (!name) { showToast('Напиши название привычки'); return; }
  const type = $('#habitType').value;
  const scheduleType = $('#habitSchedule').value;
  const days = scheduleType === 'daily' ? WEEKDAYS.slice() : scheduleType === 'weekdays' ? [1, 2, 3, 4, 5] : readSelectedWeekdays();
  if (!days.length) { showToast('Выбери хотя бы один день'); return; }
  const values = { name, emoji: $('#habitEmoji').value, category: $('#habitCategory').value, type, target: type === 'quantity' ? Math.max(1, Number($('#habitTarget').value) || 1) : 1, unit: type === 'quantity' ? ($('#habitUnit').value.trim() || 'раз') : '', schedule: { type: scheduleType, days } };
  if (editingId) { state.habits = state.habits.map(habit => habit.id === editingId ? { ...habit, ...values } : habit); showToast('Привычка обновлена'); }
  else { state.habits.push(normalizeHabit({ id: crypto.randomUUID?.() || String(Date.now()), ...values })); showToast('Добавлено в твой план ✨'); }
  save();
  $('#habitDialog').close();
  render();
  tg?.HapticFeedback?.notificationOccurred('success');
});
$('#deleteHabit').addEventListener('click', confirmDelete);
['habitDialog', 'settingsDialog', 'onboardingDialog'].forEach(id => { $(`#${id}`).addEventListener('click', event => { if (event.target === $(`#${id}`)) $(`#${id}`).close(); }); });

if (tg) {
  tg.ready();
  tg.expand();
  tg.setHeaderColor?.('#11130f');
  tg.setBackgroundColor?.('#11130f');
  tg.enableClosingConfirmation?.();
}

render();
openOnboarding();
