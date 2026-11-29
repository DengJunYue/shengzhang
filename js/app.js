import {
  ACCOUNTS,
  categoriesFor,
  getCategory,
  formatMoney,
  parseText,
  toISODate,
} from './parser.js';
import { createStore, entriesToCSV, backupObject } from './store.js';
import { createDemoEntries } from './demo.js';
import { parseScreenshotText } from './receipt.js';

/* ------------------------------------------------------------------ */
/* 启动与全局状态                                                       */
/* ------------------------------------------------------------------ */

const params = new URLSearchParams(location.search);
const demoMode = params.get('demo') === '1';
const devMode = params.get('dev') === '1';
const store = createStore({ demo: demoMode });

if (demoMode) {
  const badge = document.querySelector('#demoBadge');
  if (badge) badge.hidden = false;
  if (store.entries.length === 0) {
    for (const entry of createDemoEntries()) store.addEntry(entry);
    store.updateSettings({ budget: 6000 });
  }
}

const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition || null;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const views = ['home', 'detail', 'stats', 'settings'];
const todayISO = () => toISODate(new Date());
const currentMonthKey = () => todayISO().slice(0, 7);
const weekdayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

let currentView = 'home';
let activeMonth = currentMonthKey();
let detailFilter = 'all';
let searchQuery = '';

let editingId = null;
let editType = 'expense';
let editCategory = 'food';
let editSource = 'manual';
let openSheetEl = null;
let lastSheetFocus = null;

let toastTimer = null;
let storageWarningShown = false;
let deferredInstallPrompt = null;

let scanBusy = false;
let scanJobId = 0;
let scanPreviewUrl = '';
let scanOcrWorker = null;
let scanScriptPromise = null;
let scanLastRaw = '';

const SWIPE_WIDTH = 78;
let activeSwipe = null;
let swipeSuppressClickUntil = 0;

const voice = {
  open: false,
  listening: false,
  continuous: false,
  recognition: null,
  finalReceived: false,
  sessionAdded: [],
  count: 0,
  stopping: false,
  started: false,
  ended: false,
  retryCount: 0,
  sessionToken: null,
  singleton: null,
  micWarmed: false,
  lastText: '',
  lastFocus: null,
  startTimer: null,
  restartTimer: null,
  clearTimer: null,
  closeTimer: null,
  resultTimer: null,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

/* ------------------------------------------------------------------ */
/* 小工具                                                               */
/* ------------------------------------------------------------------ */

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function icon(name, className = '') {
  return `<svg class="icon ${className}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function money(value) {
  const number = Number(value) || 0;
  return `${number < 0 ? '-' : ''}¥${formatMoney(Math.abs(number))}`;
}

function compactMoney(value) {
  const number = Math.abs(Number(value) || 0);
  if (number >= 10000) {
    const wan = number / 10000;
    return `¥${wan >= 10 ? Math.round(wan) : wan.toFixed(1).replace(/\.0$/, '')}万`;
  }
  return `¥${Math.round(number).toLocaleString('zh-CN')}`;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function monthKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

function monthLabel(key) {
  const [year, month] = key.split('-').map(Number);
  return `${year}年${month}月`;
}

function shiftMonthKey(key, delta) {
  const [year, month] = key.split('-').map(Number);
  const date = new Date(year, month - 1 + delta, 1);
  return monthKey(date);
}

function sortEntries(entries) {
  return [...entries].sort((a, b) => {
    const byDate = b.date.localeCompare(a.date);
    if (byDate !== 0) return byDate;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
}

function entriesOfMonth(key) {
  return sortEntries(store.entries.filter((entry) => entry.date.startsWith(key)));
}

function sum(entries, type) {
  return entries
    .filter((entry) => entry.type === type)
    .reduce((total, entry) => total + Number(entry.amount), 0);
}

function timeLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function dayHeadLabel(iso) {
  const today = todayISO();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = toISODate(yesterdayDate);
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (iso === today) return `今天 · ${weekdayNames[date.getDay()]}`;
  if (iso === yesterday) return `昨天 · ${weekdayNames[date.getDay()]}`;
  return `${month}月${day}日 · ${weekdayNames[date.getDay()]}`;
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

function setBigAmount(value) {
  const [integer, decimal] = Math.abs(Number(value) || 0).toFixed(2).split('.');
  $('#monthExpenseInt').textContent = Number(integer).toLocaleString('zh-CN');
  $('#monthExpenseDec').textContent = `.${decimal}`;
}

function categoryStyle(category) {
  return `--cat-color:${category.color};--cat-soft:${category.color}18`;
}

/* ------------------------------------------------------------------ */
/* 首页                                                                 */
/* ------------------------------------------------------------------ */

function renderHome() {
  const [year, month, day] = todayISO().split('-').map(Number);
  const date = new Date(year, month - 1, day);
  $('#todayDate').textContent = `${month}月${day}日 ${weekdayNames[date.getDay()]}`;
  $('#greetingText').textContent = greeting();
  $('#monthLabel').textContent = monthLabel(currentMonthKey());

  const entries = entriesOfMonth(currentMonthKey());
  const expense = sum(entries, 'expense');
  const income = sum(entries, 'income');
  const balance = income - expense;

  setBigAmount(expense);
  $('#monthIncome').textContent = money(income);
  const balanceElement = $('#monthBalance');
  balanceElement.textContent = money(balance);
  balanceElement.classList.toggle('is-negative', balance < 0);
  $('#monthCount').textContent = `${entries.length}`;

  const budget = Number(store.settings.budget) || 0;
  const budgetBlock = $('#budgetBlock');
  if (budget > 0) {
    budgetBlock.hidden = false;
    const ratio = expense / budget;
    const percent = Math.round(ratio * 100);
    $('#budgetText').textContent = ratio > 1 ? `超支 ${money(expense - budget)}` : `已用 ${percent}%`;
    const fill = $('#budgetFill');
    fill.style.width = `${Math.min(100, Math.max(ratio * 100, expense > 0 ? 2 : 0))}%`;
    fill.classList.toggle('is-over', ratio > 1);
  } else {
    budgetBlock.hidden = true;
  }

  renderToday(entries);
}

function renderToday(monthEntries) {
  const today = todayISO();
  const entries = sortEntries(monthEntries.filter((entry) => entry.date === today));
  const summary = $('#todaySummary');
  if (!entries.length) {
    summary.textContent = '还没有记录';
  } else {
    const expense = sum(entries, 'expense');
    const income = sum(entries, 'income');
    summary.textContent = `${entries.length} 笔 · 支出 ${money(expense)}${income > 0 ? ` · 收入 ${money(income)}` : ''}`;
  }

  const list = $('#todayList');
  if (!entries.length) {
    list.innerHTML = emptyState(
      '今天还没有记账',
      '点上面的麦克风，说一句「午饭 38」就记好了。',
    );
    return;
  }
  list.innerHTML = entries.map(entryRowHTML).join('');
}

function entryRowHTML(entry) {
  const category = getCategory(entry.category);
  const sign = entry.type === 'income' ? '+' : '-';
  return `
    <div class="swipe-row" data-swipe-row>
      <button class="swipe-delete" type="button" data-delete-id="${esc(entry.id)}" aria-label="删除${esc(entry.note)}" aria-hidden="true" tabindex="-1">
        ${icon('trash')}<span>删除</span>
      </button>
      <button class="entry-row" type="button" data-entry-id="${esc(entry.id)}">
        <span class="cat-icon" style="${categoryStyle(category)}">${icon(category.icon)}</span>
        <span class="entry-main">
          <span class="entry-title">${esc(entry.note)}</span>
          <span class="entry-sub">${esc(category.name)} · ${esc(entry.account)} · ${esc(timeLabel(entry.createdAt))}</span>
        </span>
        <span class="entry-amt ${entry.type}">${sign}¥${formatMoney(entry.amount)}</span>
      </button>
    </div>`;
}

function detailRowHTML(entry) {
  const category = getCategory(entry.category);
  const sign = entry.type === 'income' ? '+' : '-';
  return `
    <div class="swipe-row day-swipe" data-swipe-row>
      <button class="swipe-delete" type="button" data-delete-id="${esc(entry.id)}" aria-label="删除${esc(entry.note)}" aria-hidden="true" tabindex="-1">
        ${icon('trash')}<span>删除</span>
      </button>
      <button class="day-row" type="button" data-entry-id="${esc(entry.id)}">
        <span class="cat-icon" style="${categoryStyle(category)}">${icon(category.icon)}</span>
        <span class="entry-main">
          <span class="entry-title">${esc(entry.note)}</span>
          <span class="entry-sub">${esc(category.name)} · ${esc(entry.account)} · ${esc(timeLabel(entry.createdAt))}</span>
        </span>
        <span class="entry-amt ${entry.type}">${sign}¥${formatMoney(entry.amount)}</span>
      </button>
    </div>`;
}

function emptyState(title, description, action) {
  return `
    <div class="empty-state">
      <span class="empty-icon">${icon('receipt')}</span>
      <strong>${esc(title)}</strong>
      <p>${esc(description)}</p>
      ${action ? `<button class="btn btn-primary" type="button" data-action="${esc(action.name)}">${esc(action.label)}</button>` : ''}
    </div>`;
}

/* ------------------------------------------------------------------ */
/* 左滑删除                                                             */
/* ------------------------------------------------------------------ */

function setSwipeOpen(wrapper, open, { animate = true } = {}) {
  if (!wrapper) return;
  wrapper.classList.toggle('is-open', open);
  const deleteButton = wrapper.querySelector('.swipe-delete');
  if (!deleteButton) return;
  deleteButton.style.transition = animate ? '' : 'none';
  deleteButton.style.transform = open ? 'translate3d(0, 0, 0)' : 'translate3d(100%, 0, 0)';
  if (!animate) {
    window.requestAnimationFrame(() => {
      deleteButton.style.transition = '';
    });
  }
  deleteButton.tabIndex = open ? 0 : -1;
  deleteButton.setAttribute('aria-hidden', open ? 'false' : 'true');
}

function closeSwipes(except = null) {
  $$('.swipe-row.is-open').forEach((wrapper) => {
    if (wrapper === except) return;
    setSwipeOpen(wrapper, false);
  });
}

function deleteEntryQuick(id) {
  const entry = store.entries.find((item) => item.id === id);
  if (!entry) return;
  closeSwipes();
  store.deleteEntry(id);
  swipeSuppressClickUntil = Date.now() + 400;
  renderAll();
  showToast(`已删除「${entry.note}」`, {
    actionLabel: '撤销',
    duration: 6500,
    onAction: () => {
      const restored = store.addEntry({ ...entry });
      renderAll();
      if (restored) showToast('已恢复这笔记录');
    },
  });
}

function beginSwipe(event) {
  if (activeSwipe) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (event.target.closest('[data-delete-id]')) return;

  const row = event.target.closest('.entry-row[data-entry-id], .day-row[data-entry-id]');
  if (!row) {
    closeSwipes();
    return;
  }
  const wrapper = row.closest('.swipe-row');
  if (!wrapper) return;

  closeSwipes(wrapper);
  const wasOpen = wrapper.classList.contains('is-open');
  activeSwipe = {
    pointerId: event.pointerId,
    row,
    wrapper,
    deleteButton: wrapper.querySelector('.swipe-delete'),
    startX: event.clientX,
    startY: event.clientY,
    startTranslate: wasOpen ? 0 : SWIPE_WIDTH,
    wasOpen,
    horizontal: false,
    cancelled: false,
    moved: false,
  };
  wrapper.classList.add('is-swiping');
}

function moveSwipe(event) {
  if (!activeSwipe || event.pointerId !== activeSwipe.pointerId) return;
  const dx = event.clientX - activeSwipe.startX;
  const dy = event.clientY - activeSwipe.startY;

  if (!activeSwipe.horizontal) {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
    if (Math.abs(dy) > Math.abs(dx)) {
      activeSwipe.cancelled = true;
      return;
    }
    activeSwipe.horizontal = true;
  }
  if (activeSwipe.cancelled || !activeSwipe.deleteButton) return;

  if (event.cancelable) event.preventDefault();
  const next = Math.max(0, Math.min(SWIPE_WIDTH, activeSwipe.startTranslate + dx));
  activeSwipe.deleteButton.style.transform = `translate3d(${next}px, 0, 0)`;
  activeSwipe.moved = activeSwipe.moved || Math.abs(dx) > 5;
}

function endSwipe(event) {
  if (!activeSwipe) return;
  if (event && event.pointerId !== activeSwipe.pointerId) return;
  const swipe = activeSwipe;
  activeSwipe = null;
  swipe.wrapper.classList.remove('is-swiping');

  const dx = (event?.clientX ?? swipe.startX) - swipe.startX;
  const translate = Math.max(0, Math.min(SWIPE_WIDTH, swipe.startTranslate + dx));
  let open;
  if (swipe.cancelled) open = swipe.wasOpen;
  else if (!swipe.horizontal || Math.abs(dx) < 6) open = false;
  else open = translate < SWIPE_WIDTH * 0.55;

  setSwipeOpen(swipe.wrapper, open);
  if (swipe.moved || swipe.wasOpen || swipe.cancelled) {
    swipeSuppressClickUntil = Date.now() + 400;
  }
}

function cancelSwipe() {
  if (!activeSwipe) return;
  const swipe = activeSwipe;
  activeSwipe = null;
  swipe.wrapper.classList.remove('is-swiping');
  setSwipeOpen(swipe.wrapper, swipe.wasOpen);
}

/* ------------------------------------------------------------------ */
/* 明细                                                                 */
/* ------------------------------------------------------------------ */

function renderDetail() {
  const entries = entriesOfMonth(activeMonth);
  const expense = sum(entries, 'expense');
  const income = sum(entries, 'income');

  $('#detailMonth').textContent = monthLabel(activeMonth);
  $('#detailExpense').textContent = money(expense);
  $('#detailIncome').textContent = money(income);
  const detailBalance = $('#detailBalance');
  detailBalance.textContent = money(income - expense);
  detailBalance.classList.toggle('is-negative', income - expense < 0);

  const next = $('#detailNext');
  next.disabled = activeMonth >= currentMonthKey();

  $$('#detailFilters .filter-pill').forEach((pill) => {
    pill.classList.toggle('is-active', pill.dataset.filter === detailFilter);
  });

  const search = $('#detailSearch');
  if (document.activeElement !== search) search.value = searchQuery;
  renderDetailList();
}

function renderDetailList() {
  const all = entriesOfMonth(activeMonth);
  const query = searchQuery.trim().toLowerCase();
  let filtered = all;
  if (detailFilter !== 'all') filtered = filtered.filter((entry) => entry.type === detailFilter);
  if (query) {
    filtered = filtered.filter((entry) => {
      const category = getCategory(entry.category);
      return [entry.note, category.name, entry.account, entry.date]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }

  $('#detailCount').textContent = `${filtered.length} 笔`;
  const list = $('#detailList');

  if (!filtered.length) {
    list.innerHTML = all.length
      ? emptyState('没有找到匹配的记录', '换个关键词，或者切换上面的筛选条件。')
      : emptyState('这个月还没有记账', '说一句「昨天打车 26」，会自动记到昨天。', { name: 'open-voice', label: '说一句' });
    return;
  }

  const groups = new Map();
  for (const entry of filtered) {
    if (!groups.has(entry.date)) groups.set(entry.date, []);
    groups.get(entry.date).push(entry);
  }

  list.innerHTML = Array.from(groups.entries()).map(([date, items]) => {
    const expense = sum(items, 'expense');
    const income = sum(items, 'income');
    const totals = [];
    if (expense > 0) totals.push(`支出 ${money(expense)}`);
    if (income > 0) totals.push(`收入 ${money(income)}`);
    return `
      <section class="day-group">
        <div class="day-head">
          <strong>${esc(dayHeadLabel(date))}</strong>
          <span>${totals.join(' · ') || `${items.length} 笔`}</span>
        </div>
        <div class="day-rows">${items.map(detailRowHTML).join('')}</div>
      </section>`;
  }).join('');
}

/* ------------------------------------------------------------------ */
/* 统计                                                                 */
/* ------------------------------------------------------------------ */

function renderStats() {
  const entries = entriesOfMonth(activeMonth);
  const expenseEntries = entries.filter((entry) => entry.type === 'expense');
  const incomeEntries = entries.filter((entry) => entry.type === 'income');
  const totalExpense = sum(entries, 'expense');
  const totalIncome = sum(entries, 'income');

  $('#statsMonth').textContent = monthLabel(activeMonth);
  $('#statsNext').disabled = activeMonth >= currentMonthKey();
  $('#chartTotal').textContent = money(totalExpense);
  $('#donutTotal').textContent = compactMoney(totalExpense);

  const byCategory = new Map();
  for (const entry of expenseEntries) {
    const current = byCategory.get(entry.category) || 0;
    byCategory.set(entry.category, current + Number(entry.amount));
  }
  const data = Array.from(byCategory.entries())
    .map(([id, value]) => {
      const category = getCategory(id);
      return { ...category, value, percent: totalExpense ? value / totalExpense : 0 };
    })
    .sort((a, b) => b.value - a.value);

  renderDonut(data, totalExpense);
  renderLegend(data, totalExpense);
  renderWeekBars(activeMonth === currentMonthKey() ? store.entries : entries);
  renderIncome(incomeEntries, totalIncome);

  if (data.length) {
    const top = data[0];
    $('#chartSub').textContent = `${top.name}最多 · 占 ${Math.round(top.percent * 100)}%`;
  } else {
    $('#chartSub').textContent = '记下第一笔，就能看到构成';
  }
}

function renderDonut(data, total) {
  const svg = $('#donut');
  const radius = 55;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = [];

  if (total > 0) {
    for (const item of data) {
      const length = item.percent * circumference;
      const draw = Math.max(length - 2.4, 0.6);
      const start = offset + Math.min(1.2, length / 2);
      segments.push(
        `<circle cx="70" cy="70" r="${radius}" fill="none" stroke="${item.color}" stroke-width="14" stroke-dasharray="${draw.toFixed(2)} ${(circumference - draw).toFixed(2)}" stroke-dashoffset="${(-start).toFixed(2)}" stroke-linecap="butt"></circle>`,
      );
      offset += length;
    }
  }

  svg.innerHTML = `
    <circle cx="70" cy="70" r="${radius}" fill="none" stroke="#EEE8DB" stroke-width="14"></circle>
    ${segments.join('')}`;
  svg.setAttribute('aria-label', total > 0 ? `本月支出 ${money(total)}，共 ${data.length} 个分类` : '本月还没有支出');
}

function renderLegend(data, total) {
  const legend = $('#categoryLegend');
  if (!data.length) {
    legend.innerHTML = '<p class="income-empty">还没有支出记录</p>';
    return;
  }
  legend.innerHTML = data.map((item) => `
    <div class="legend-row">
      <span class="legend-dot" style="--dot:${item.color}"></span>
      <span class="legend-name">${esc(item.name)}</span>
      <span class="legend-pct">${Math.round(item.percent * 100)}%</span>
      <span class="legend-amt">${money(item.value)}</span>
    </div>`).join('');
}

function renderWeekBars(entries) {
  let end;
  if (activeMonth === currentMonthKey()) {
    end = new Date();
  } else {
    const [year, month] = activeMonth.split('-').map(Number);
    end = new Date(year, month, 0);
  }

  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    days.push(new Date(end.getFullYear(), end.getMonth(), end.getDate() - i));
  }

  const totals = days.map((day) => {
    const iso = toISODate(day);
    return entries
      .filter((entry) => entry.type === 'expense' && entry.date === iso)
      .reduce((total, entry) => total + Number(entry.amount), 0);
  });
  const max = Math.max(...totals, 1);
  const weekTotal = totals.reduce((total, value) => total + value, 0);

  $('#weekTotal').textContent = money(weekTotal);
  $('#weekBars').innerHTML = days.map((day, index) => {
    const value = totals[index];
    const isToday = toISODate(day) === todayISO();
    const height = value > 0 ? Math.max(4, Math.round((value / max) * 100)) : 0;
    const label = isToday ? '今天' : `周${'日一二三四五六'[day.getDay()]}`;
    const title = `${day.getMonth() + 1}月${day.getDate()}日 ${money(value)}`;
    return `
      <div class="week-col ${isToday ? 'is-today' : ''}" title="${esc(title)}">
        <div class="week-track"><i class="week-fill" style="height:${height}%"></i></div>
        <span class="week-label">${label}</span>
      </div>`;
  }).join('');
}

function renderIncome(entries, total) {
  $('#incomeTotal').textContent = money(total);
  const list = $('#incomeList');
  if (!total) {
    list.innerHTML = '<p class="income-empty">这个月还没有收入记录</p>';
    return;
  }
  const map = new Map();
  for (const entry of entries) {
    map.set(entry.category, (map.get(entry.category) || 0) + Number(entry.amount));
  }
  const rows = Array.from(map.entries())
    .map(([id, value]) => ({ category: getCategory(id), value }))
    .sort((a, b) => b.value - a.value);
  list.innerHTML = rows.map((row) => `
    <div class="income-row">
      <span class="legend-dot"></span>
      <span class="legend-name">${esc(row.category.name)}</span>
      <span class="legend-amt">+${money(row.value)}</span>
    </div>`).join('');
}

/* ------------------------------------------------------------------ */
/* 设置与数据                                                           */
/* ------------------------------------------------------------------ */

function renderSettings() {
  const settings = store.settings;
  const account = $('#settingAccount');
  if (account.value !== settings.defaultAccount) account.value = settings.defaultAccount;
  $('#settingContinuous').checked = Boolean(settings.continuous);
  const budgetInput = $('#settingBudget');
  if (document.activeElement !== budgetInput) {
    budgetInput.value = settings.budget ? String(settings.budget) : '';
  }
  updateSpeechStatus();
  updateInstallCard();
}

function updateSpeechStatus() {
  const dot = $('#speechDot');
  const text = $('#speechStatus');
  dot.classList.remove('ok', 'error');

  if (!window.isSecureContext) {
    dot.classList.add('error');
    text.textContent = '当前地址不是 HTTPS，浏览器会禁用麦克风。电脑端请用 localhost 打开；手机端请部署到 HTTPS 后再添加到主屏幕。';
    return;
  }
  if (!SpeechRecognitionClass) {
    dot.classList.add('error');
    text.textContent = '当前浏览器不支持语音识别。建议使用 Chrome 或 Edge；也可以直接打字，识别规则完全一样。';
    return;
  }
  dot.classList.add('ok');
  text.textContent = '当前浏览器支持语音识别。首次点麦克风时，请允许麦克风权限。';
}

function isStandaloneApp() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: minimal-ui)').matches
    || window.navigator.standalone === true;
}

function updateInstallCard() {
  const card = $('#installCard');
  if (!card) return;
  const title = $('#installTitle');
  const description = $('#installDesc');
  const steps = $('#installSteps');
  const button = $('#installBtn');
  const hint = $('#installHint');

  if (isStandaloneApp()) {
    title.textContent = '已作为 App 运行';
    description.textContent = '现在没有浏览器地址栏，和原生 App 一样使用';
    steps.innerHTML = '<p>从主屏幕图标打开即可。语音和截图识别都可以正常使用。</p>';
    button.hidden = true;
    hint.textContent = '账目仍然只保存在这台手机，记得定期导出备份。';
    return;
  }

  if (!window.isSecureContext) {
    title.textContent = '当前地址不能安装';
    description.textContent = 'PWA 安装需要 HTTPS 地址';
    steps.innerHTML = '<p>请用 HTTPS 链接打开，或者让电脑端开启 Cloudflare Tunnel 后再试。</p>';
    button.hidden = true;
    hint.textContent = '';
    return;
  }

  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);

  title.textContent = '像 App 一样使用';
  description.textContent = '添加到主屏幕，打开后没有浏览器地址栏';

  if (ios) {
    steps.innerHTML = '<p><b>iPhone / iPad</b> 请用 Safari 打开本页。</p><p>点底部「分享」按钮，选择「添加到主屏幕」。</p>';
  } else if (android) {
    steps.innerHTML = '<p><b>Android</b> 用 Chrome 或 Edge 打开本页。</p><p>点右上角「⋮」→「安装应用」或「添加到主屏幕」。</p>';
  } else {
    steps.innerHTML = '<p>手机上打开本页：iPhone 用 Safari，Android 用 Chrome / Edge。</p><p>再从浏览器菜单选择「安装应用 / 添加到主屏幕」。</p>';
  }

  button.hidden = !deferredInstallPrompt;
  hint.textContent = '安装不会上传你的账目，数据仍只保存在这台手机。';
}

/* ------------------------------------------------------------------ */
/* 视图切换                                                             */
/* ------------------------------------------------------------------ */

function showView(name) {
  if (!views.includes(name)) name = 'home';
  closeSwipes();
  currentView = name;
  document.body.dataset.view = name;

  $$('.view').forEach((view) => {
    view.classList.toggle('is-active', view.dataset.view === name);
  });
  $$('.tab').forEach((tab) => {
    tab.classList.toggle('is-active', tab.dataset.tab === name);
  });

  if (name === 'home') renderHome();
  if (name === 'detail') renderDetail();
  if (name === 'stats') renderStats();
  if (name === 'settings') renderSettings();

  window.scrollTo({ top: 0, behavior: 'auto' });
}

function navigate(name) {
  if (location.hash === `#${name}`) {
    showView(name);
    return;
  }
  location.hash = name;
}

function viewFromHash() {
  const value = location.hash.replace(/^#/, '');
  return views.includes(value) ? value : 'home';
}

/* ------------------------------------------------------------------ */
/* 底部面板                                                             */
/* ------------------------------------------------------------------ */

function openSheet(sheet, focusTarget) {
  if (!sheet) return;
  lastSheetFocus = document.activeElement;
  openSheetEl = sheet;
  $('#scrim').classList.add('is-open');
  sheet.classList.add('is-open');
  sheet.setAttribute('aria-hidden', 'false');
  document.body.classList.add('sheet-open');
  hideToast();
  if (focusTarget) {
    window.setTimeout(() => {
      try {
        focusTarget.focus({ preventScroll: true });
        if (focusTarget.select) focusTarget.select();
      } catch {
        /* 忽略焦点异常 */
      }
    }, 300);
  }
}

function closeSheet() {
  if (!openSheetEl) return;
  if (openSheetEl === $('#scanSheet') && scanBusy) cancelOcr();
  openSheetEl.classList.remove('is-open');
  openSheetEl.setAttribute('aria-hidden', 'true');
  $('#scrim').classList.remove('is-open');
  document.body.classList.remove('sheet-open');
  openSheetEl = null;
  if (lastSheetFocus && typeof lastSheetFocus.focus === 'function') {
    try { lastSheetFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  lastSheetFocus = null;
}

function fillAccountSelects() {
  const options = ACCOUNTS.map((account) => `<option value="${esc(account)}">${esc(account)}</option>`).join('');
  $('#settingAccount').innerHTML = options;
  $('#entryAccount').innerHTML = options;
}

/* ------------------------------------------------------------------ */
/* 编辑 / 手动记账                                                       */
/* ------------------------------------------------------------------ */

function syncTypeToggle() {
  $$('#entryTypeToggle button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.type === editType);
  });
}

function renderCategoryGrid() {
  const categories = categoriesFor(editType);
  if (!categories.some((category) => category.id === editCategory)) {
    editCategory = editType === 'income' ? 'other_income' : 'other';
  }
  $('#entryCategories').innerHTML = categories.map((category) => `
    <button class="cat-option ${category.id === editCategory ? 'is-active' : ''}" type="button" data-cat="${esc(category.id)}" style="${categoryStyle(category)}">
      <span>${icon(category.icon)}</span>
      <small>${esc(category.name)}</small>
    </button>`).join('');
}

function setEditType(type) {
  editType = type === 'income' ? 'income' : 'expense';
  syncTypeToggle();
  renderCategoryGrid();
}

function openEntrySheet({ entry = null, prefill = null } = {}) {
  editingId = entry?.id || null;
  editSource = entry?.source || prefill?.source || 'manual';
  editType = entry?.type || prefill?.type || 'expense';
  editCategory = entry?.category || prefill?.category || (editType === 'income' ? 'other_income' : 'food');

  $('#entryTitle').textContent = entry ? '编辑记录' : '记一笔';
  $('#entryDelete').hidden = !entry;
  $('#entryAmount').value = entry ? String(entry.amount) : prefill?.amount ? String(prefill.amount) : '';
  $('#entryNote').value = entry?.note || prefill?.note || '';
  $('#entryDate').value = entry?.date || prefill?.date || todayISO();
  $('#entryAccount').value = entry?.account || prefill?.account || store.settings.defaultAccount;

  $('#entryAmount').classList.remove('is-invalid');
  syncTypeToggle();
  renderCategoryGrid();
  openSheet($('#entrySheet'), $('#entryAmount'));
}

function openEntrySheetById(id) {
  closeSwipes();
  const entry = store.entries.find((item) => item.id === id);
  if (entry) openEntrySheet({ entry });
}

function saveEntry() {
  const amountInput = $('#entryAmount');
  const amount = Math.round(Number(String(amountInput.value).replace(/,/g, '')) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    amountInput.classList.add('is-invalid');
    amountInput.focus();
    window.setTimeout(() => amountInput.classList.remove('is-invalid'), 900);
    showToast('请先填写一个大于 0 的金额');
    return;
  }

  const category = getCategory(editCategory);
  const payload = {
    type: editType,
    amount,
    category: categoriesFor(editType).some((item) => item.id === editCategory)
      ? editCategory
      : editType === 'income' ? 'other_income' : 'other',
    note: $('#entryNote').value.trim() || category.name,
    date: $('#entryDate').value || todayISO(),
    account: $('#entryAccount').value || store.settings.defaultAccount,
  };

  if (editingId) {
    const updated = store.updateEntry(editingId, payload);
    closeSheet();
    renderAll();
    if (updated) showToast('这笔记录已更新');
    else showToast('保存失败了，请再试一次');
  } else {
    const added = store.addEntry({ ...payload, source: editSource });
    closeSheet();
    renderAll();
    if (added) showAddedToast([added]);
  }
}

function deleteEditingEntry() {
  if (!editingId) return;
  const entry = store.entries.find((item) => item.id === editingId);
  if (!entry) return;
  if (!window.confirm(`删除「${entry.note}」这笔记录？`)) return;
  store.deleteEntry(editingId);
  closeSheet();
  renderAll();
  showToast('已删除这笔记录');
}

/* ------------------------------------------------------------------ */
/* 打字记账                                                             */
/* ------------------------------------------------------------------ */

function openQuickSheet(prefill = '') {
  $('#quickText').value = prefill;
  updateQuickPreview();
  openSheet($('#quickSheet'), $('#quickText'));
}

function updateQuickPreview() {
  const text = $('#quickText').value.trim();
  const preview = $('#quickPreview');
  if (!text) {
    preview.innerHTML = '<span class="preview-empty">会自动识别金额、分类和日期</span>';
    return;
  }
  const items = parseText(text, { defaultAccount: store.settings.defaultAccount });
  const ready = items.filter((item) => item.amount > 0);
  if (!ready.length) {
    preview.innerHTML = '<span class="preview-empty">还差一个金额，比如「午饭 38」</span>';
    return;
  }
  preview.innerHTML = `<div class="preview-list">${ready.slice(0, 4).map((item) => {
    const category = getCategory(item.category);
    const date = item.date === todayISO() ? '今天' : `${Number(item.date.slice(5, 7))}月${Number(item.date.slice(8, 10))}日`;
    return `
      <div class="preview-item">
        <span class="preview-badge ${item.type}">${item.type === 'income' ? '收入' : '支出'}</span>
        <span class="preview-cat">${esc(category.name)}</span>
        <span class="preview-date">${date}</span>
        <span class="preview-amount">${money(item.amount)}</span>
      </div>`;
  }).join('')}</div>`;
}

function addParsedItems(items, source) {
  const added = [];
  for (const item of items) {
    const entry = store.addEntry({
      type: item.type,
      amount: item.amount,
      category: item.category,
      note: item.note,
      account: item.account,
      date: item.date,
      source,
    });
    if (entry) added.push(entry);
  }
  return added;
}

function submitQuickEntry() {
  const text = $('#quickText').value.trim();
  if (!text) {
    showToast('先写一句，比如「午饭 38」');
    $('#quickText').focus();
    return;
  }
  const items = parseText(text, { defaultAccount: store.settings.defaultAccount });
  const ready = items.filter((item) => item.amount > 0);
  if (!ready.length) {
    const first = items[0] || {};
    closeSheet();
    openEntrySheet({
      prefill: {
        type: first.type || 'expense',
        category: first.category || 'other',
        note: text,
        date: first.date || todayISO(),
        account: first.account || store.settings.defaultAccount,
        source: 'text',
      },
    });
    showToast('没识别到金额，补一下就能记好');
    return;
  }
  const added = addParsedItems(ready, 'text');
  closeSheet();
  renderAll();
  showAddedToast(added);
}

/* ------------------------------------------------------------------ */
/* 截图识别                                                             */
/* ------------------------------------------------------------------ */

function setScanView(view) {
  const views = {
    pick: $('#scanPickView'),
    progress: $('#scanProgressView'),
    result: $('#scanResultView'),
    error: $('#scanErrorView'),
  };
  for (const [name, element] of Object.entries(views)) {
    element.hidden = name !== view;
  }
  const body = $('#scanSheet .sheet-body');
  if (body) body.scrollTop = 0;
}

function resetScanView() {
  if (scanPreviewUrl) {
    URL.revokeObjectURL(scanPreviewUrl);
    scanPreviewUrl = '';
  }
  scanLastRaw = '';
  $('#scanFile').value = '';
  $('#scanPreview').removeAttribute('src');
  $('#scanRawText').textContent = '';
  $('#scanErrorRaw').textContent = '';
  $('#scanList').replaceChildren();
  $('#scanProgressBar').style.width = '2%';
  $('#scanPercent').textContent = '0%';
  $('#scanStatus').textContent = '正在准备识别…';
  $('#scanProgressTip').textContent = '首次使用需要加载中文识别模型，网络慢时约 1 分钟';
  $('#scanSave').textContent = '记入所选';
  setScanView('pick');
}

function openScanSheet() {
  if (scanBusy) cancelOcr();
  resetScanView();
  openSheet($('#scanSheet'));
}

function updateScanProgress(status, progress, tip) {
  const percent = Math.max(0, Math.min(100, Math.round((Number(progress) || 0) * 100)));
  $('#scanStatus').textContent = status;
  $('#scanPercent').textContent = `${percent}%`;
  $('#scanProgressBar').style.width = `${Math.max(percent, 2)}%`;
  if (tip) $('#scanProgressTip').textContent = tip;
}

function scanLogger() {
  return (message) => {
    if (!scanBusy) return;
    const status = String(message?.status || '');
    const progress = Number(message?.progress) || 0;
    if (/loading language/i.test(status)) {
      const fromCache = /cache/i.test(status);
      updateScanProgress(
        fromCache ? '正在读取中文识别模型…' : '正在加载中文识别模型…',
        progress,
        fromCache ? '模型已缓存，很快就绪' : '首次使用需要加载约 16MB，网络慢时约 1 分钟，之后会从本地缓存读取',
      );
    } else if (/initializing/i.test(status)) {
      updateScanProgress('正在准备识别…', progress, '马上开始读取截图文字');
    } else if (/recognizing/i.test(status)) {
      updateScanProgress('正在识别账单文字…', progress, '识别完成后可以逐笔核对');
    } else if (status) {
      updateScanProgress('正在处理截图…', progress);
    }
  };
}

function loadOcrScript() {
  if (window.Tesseract) return Promise.resolve();
  if (scanScriptPromise) return scanScriptPromise;
  scanScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './vendor/ocr/tesseract.min.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('OCR 引擎加载失败'));
    document.head.append(script);
  }).catch((error) => {
    scanScriptPromise = null;
    throw error;
  });
  return scanScriptPromise;
}

async function getOcrWorker(jobId) {
  if (scanOcrWorker) return scanOcrWorker;
  await loadOcrScript();
  if (jobId !== scanJobId) return null;

  const base = new URL('./vendor/ocr/', location.href).href;
  const worker = await window.Tesseract.createWorker('chi_sim+eng', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}core`,
    langPath: `${base}lang`,
    workerBlobURL: false,
    logger: scanLogger(),
  });

  if (jobId !== scanJobId) {
    try { await worker.terminate(); } catch { /* ignore */ }
    return null;
  }

  await worker.setParameters({
    tessedit_pageseg_mode: '6',
    preserve_interword_spaces: '1',
    user_defined_dpi: '300',
  });
  scanOcrWorker = worker;
  return worker;
}

async function prepareScanImage(file) {
  let source;
  let width;
  let height;
  let cleanup = () => {};

  if ('createImageBitmap' in window) {
    try {
      source = await createImageBitmap(file);
      width = source.width;
      height = source.height;
      cleanup = () => { if (source.close) source.close(); };
    } catch {
      source = null;
    }
  }

  if (!source) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('这张图片打不开'));
    });
    source = image;
    width = image.naturalWidth;
    height = image.naturalHeight;
    cleanup = () => URL.revokeObjectURL(url);
  }

  if (!width || !height) {
    cleanup();
    throw new Error('图片尺寸为空');
  }

  const scale = Math.max(0.25, Math.min(3, 2200 / width, 3000 / height, Math.max(1, 1200 / width)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  cleanup();

  try {
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = imageData.data;
    const histogram = new Array(256).fill(0);
    let luminanceSum = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      luminanceSum += pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114;
    }
    const average = luminanceSum / (pixels.length / 4);
    const invert = average < 108;
    const contrast = 1.18;
    const values = new Uint8Array(pixels.length / 4);

    for (let index = 0, pixel = 0; index < pixels.length; index += 4, pixel += 1) {
      let value = pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114;
      value = 128 + (value - 128) * contrast;
      if (invert) value = 255 - value;
      value = Math.max(0, Math.min(255, Math.round(value)));
      values[pixel] = value;
      histogram[value] += 1;
    }

    // 亮色截图保留灰度（实测对微信账单字体的识别更稳）；
    // 暗色截图先反色，再做 Otsu 二值化，提升白字黑底的对比度。
    let cutoff = -1;
    if (invert) {
      const total = values.length;
      let sum = 0;
      for (let level = 0; level < 256; level += 1) sum += level * histogram[level];
      let sumBackground = 0;
      let weightBackground = 0;
      let maxVariance = -1;
      let threshold = 160;
      for (let level = 0; level < 256; level += 1) {
        weightBackground += histogram[level];
        if (!weightBackground) continue;
        const weightForeground = total - weightBackground;
        if (!weightForeground) break;
        sumBackground += level * histogram[level];
        const meanBackground = sumBackground / weightBackground;
        const meanForeground = (sum - sumBackground) / weightForeground;
        const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
        if (variance > maxVariance) {
          maxVariance = variance;
          threshold = level;
        }
      }
      cutoff = Math.max(80, Math.min(225, threshold));
    }

    for (let index = 0, pixel = 0; index < pixels.length; index += 4, pixel += 1) {
      const value = cutoff >= 0 ? (values[pixel] > cutoff ? 255 : 0) : values[pixel];
      pixels[index] = value;
      pixels[index + 1] = value;
      pixels[index + 2] = value;
      pixels[index + 3] = 255;
    }
    context.putImageData(imageData, 0, 0);
  } catch {
    // 某些浏览器会限制读取画布；直接用原图也能识别。
  }

  return canvas;
}

function cancelOcr() {
  scanJobId += 1;
  scanBusy = false;
  if (scanOcrWorker) {
    const worker = scanOcrWorker;
    scanOcrWorker = null;
    try {
      const terminated = worker.terminate();
      if (terminated && typeof terminated.catch === 'function') terminated.catch(() => {});
    } catch {
      /* ignore */
    }
  }
}

async function runScanOcr(file) {
  if (!file) return;
  if (!file.type || !file.type.startsWith('image/')) {
    showToast('请选择一张图片');
    return;
  }
  if (file.size > 25 * 1024 * 1024) {
    showToast('图片太大了，请换一张小于 25MB 的截图');
    return;
  }

  if (scanBusy) cancelOcr();
  const jobId = ++scanJobId;
  scanBusy = true;
  if (scanPreviewUrl) URL.revokeObjectURL(scanPreviewUrl);
  scanPreviewUrl = URL.createObjectURL(file);
  $('#scanPreview').src = scanPreviewUrl;
  $('#scanProgressBar').style.width = '2%';
  $('#scanPercent').textContent = '0%';
  $('#scanStatus').textContent = '正在准备图片…';
  $('#scanProgressTip').textContent = '首次使用需要加载中文识别模型，网络慢时约 1 分钟';
  setScanView('progress');

  try {
    updateScanProgress('正在优化截图…', 0.02, '正在调整清晰度和对比度');
    const canvas = await prepareScanImage(file);
    if (jobId !== scanJobId) return;

    updateScanProgress('正在准备识别…', 0.04, '首次使用需要加载约 16MB 的中文模型');
    const worker = await getOcrWorker(jobId);
    if (!worker || jobId !== scanJobId) return;

    updateScanProgress('正在识别账单文字…', 0.1, '识别完成后可以逐笔核对');
    const { data } = await worker.recognize(canvas);
    if (jobId !== scanJobId) return;

    scanBusy = false;
    const recognizedText = String(data?.text || '').trim();
    const result = parseScreenshotText(recognizedText, {
      defaultAccount: store.settings.defaultAccount,
    });

    if (result.items.length) {
      showScanResults(result);
    } else {
      showScanError(
        recognizedText,
        '没识别到账目',
        '可能是截图不够清晰，或者这不是一张账单截图。换一张试试，也可以把识别到的文字放进打字框修改。',
      );
    }
  } catch (error) {
    if (jobId !== scanJobId) return;
    scanBusy = false;
    const message = /OCR 引擎|fetch|worker|wasm|network/i.test(String(error?.message))
      ? '识别模型没有加载成功，请检查文件是否完整，然后重试。'
      : '这张截图没有识别成功，换一张更清晰的图片试试。';
    showScanError('', '识别失败了', message);
  }
}

function scanCategoryOptions(type, selected) {
  return categoriesFor(type).map((category) => (
    `<option value="${esc(category.id)}" ${category.id === selected ? 'selected' : ''}>${esc(category.name)}</option>`
  )).join('');
}

function scanItemHTML(item) {
  const type = item.type === 'income' ? 'income' : 'expense';
  const note = esc(item.note || getCategory(item.category).name);
  const amount = Number(item.amount).toFixed(2);
  return `
    <div class="scan-item">
      <label class="scan-check">
        <input type="checkbox" checked aria-label="选择这笔">
        <i aria-hidden="true"></i>
      </label>
      <div class="scan-item-body">
        <div class="scan-item-row">
          <input class="scan-note-input" value="${note}" maxlength="60" aria-label="备注">
          <label class="scan-money"><span>¥</span><input class="scan-amount" value="${amount}" inputmode="decimal" aria-label="金额"></label>
        </div>
        <div class="scan-item-meta">
          <select class="scan-type" aria-label="收支类型">
            <option value="expense" ${type === 'expense' ? 'selected' : ''}>支出</option>
            <option value="income" ${type === 'income' ? 'selected' : ''}>收入</option>
          </select>
          <select class="scan-cat" aria-label="分类">${scanCategoryOptions(type, item.category)}</select>
          <input type="date" class="scan-date" value="${esc(item.date)}" aria-label="日期">
          <select class="scan-account" aria-label="账户">
            ${ACCOUNTS.map((account) => `<option value="${esc(account)}" ${account === item.account ? 'selected' : ''}>${esc(account)}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>`;
}

function updateScanSelection() {
  const cards = $$('.scan-item', $('#scanList'));
  const checked = cards.filter((card) => $('.scan-check input', card).checked);
  $('#scanSelectAll').textContent = cards.length && checked.length === cards.length ? '取消全选' : '全选';
  $('#scanSave').textContent = checked.length ? `记入所选 (${checked.length})` : '记入所选';
}

function showScanResults(result) {
  scanLastRaw = result.text;
  $('#scanResultTitle').textContent = `识别到 ${result.items.length} 笔`;
  $('#scanResultSub').textContent = '核对金额和分类，再记入';
  $('#scanList').innerHTML = result.items.map(scanItemHTML).join('');
  $('#scanRawText').textContent = result.text;
  setScanView('result');
  updateScanSelection();
}

function showScanError(rawText, title, description) {
  scanLastRaw = rawText || '';
  $('#scanErrorTitle').textContent = title;
  $('#scanErrorDesc').textContent = description;
  $('#scanErrorRaw').textContent = rawText || '（没有识别到文字）';
  setScanView('error');
}

function saveScanItems() {
  const cards = $$('.scan-item', $('#scanList'));
  const selected = cards.filter((card) => $('.scan-check input', card).checked);
  if (!selected.length) {
    showToast('先勾选要记入的账目');
    return;
  }

  const payloads = [];
  for (const card of selected) {
    const amountInput = $('.scan-amount', card);
    const amount = Math.round(Number(amountInput.value) * 100) / 100;
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('有一笔金额不正确，请检查');
      amountInput.focus();
      return;
    }
    const type = $('.scan-type', card).value === 'income' ? 'income' : 'expense';
    let category = $('.scan-cat', card).value;
    if (!categoriesFor(type).some((item) => item.id === category)) {
      category = type === 'income' ? 'other_income' : 'other';
    }
    const note = $('.scan-note-input', card).value.trim();
    const date = $('.scan-date', card).value || todayISO();
    const account = $('.scan-account', card).value || store.settings.defaultAccount;
    payloads.push({
      type,
      amount,
      category,
      note: note || getCategory(category).name,
      date,
      account,
      source: 'image',
    });
  }

  const added = [];
  for (const payload of payloads) {
    const entry = store.addEntry(payload);
    if (entry) added.push(entry);
  }
  closeSheet();
  renderAll();
  if (added.length) showAddedToast(added);
  else showToast('没有记入任何账目');
}

function scanTextFallback() {
  const raw = scanLastRaw.trim();
  closeSheet();
  window.setTimeout(() => {
    openQuickSheet(raw.slice(0, 1200));
    if (raw) showToast('已把识别文字放进输入框，改一下金额就能记');
  }, 220);
}

/* ------------------------------------------------------------------ */
/* 语音记账                                                             */
/* ------------------------------------------------------------------ */

function openVoiceOverlay() {
  voice.lastFocus = document.activeElement;
  const overlay = $('#voiceOverlay');
  overlay.classList.add('is-open');
  overlay.classList.remove('is-error', 'is-idle');
  overlay.setAttribute('aria-hidden', 'false');
  document.body.classList.add('voice-open');
  $('#voiceStatus').textContent = '正在听…';
  $('#voiceTranscript').textContent = '说吧，我在听';
  $('#voiceTranscript').classList.add('is-placeholder');
  $('#voiceTip').textContent = '说完会自动入账，不用再点';
  $('#voiceStop').textContent = voice.continuous ? '结束' : '说完了';
  $('#voiceType').hidden = false;
}

function startRecognition() {
  if (!voice.open || !voice.listening) return;
  window.clearTimeout(voice.resultTimer);
  let recognition;
  try {
    if (isIOS) {
      if (!voice.singleton) voice.singleton = new SpeechRecognitionClass();
      recognition = voice.singleton;
    } else {
      recognition = new SpeechRecognitionClass();
    }
  } catch {
    showVoiceError('语音启动失败', '请检查浏览器麦克风权限，或者改用打字。');
    return;
  }

  const sessionToken = Symbol('voice-session');
  voice.sessionToken = sessionToken;
  recognition.lang = 'zh-CN';
  recognition.interimResults = true;
  recognition.continuous = voice.continuous;
  recognition.maxAlternatives = 1;
  voice.recognition = recognition;
  voice.started = false;
  voice.ended = false;

  recognition.onstart = () => {
    if (voice.sessionToken !== sessionToken || voice.recognition !== recognition || !voice.open) return;
    voice.started = true;
    window.clearTimeout(voice.startTimer);
    $('#voiceStatus').textContent = voice.count > 0 ? '继续听…' : '正在听…';
    $('#voiceOverlay').classList.remove('is-idle');

    window.clearTimeout(voice.resultTimer);
    voice.resultTimer = window.setTimeout(() => {
      if (voice.sessionToken !== sessionToken || !voice.open || voice.recognition !== recognition || !voice.listening || voice.finalReceived || voice.stopping) return;
      $('#voiceStatus').textContent = '没有收到声音，重新连接…';
      try { recognition.abort(); } catch { /* ignore */ }
    }, 7000);
  };

  recognition.onresult = (event) => {
    if (voice.sessionToken !== sessionToken || voice.recognition !== recognition) return;
    voice.started = true;
    window.clearTimeout(voice.startTimer);
    window.clearTimeout(voice.resultTimer);
    let finalText = '';
    let interimText = '';
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      const transcript = result[0]?.transcript || '';
      if (result.isFinal) finalText += transcript;
      else interimText += transcript;
    }
    if (!voice.open) return;

    if (interimText) {
      const transcript = $('#voiceTranscript');
      transcript.textContent = interimText;
      transcript.classList.remove('is-placeholder');
    }
    if (finalText.trim()) {
      const transcript = $('#voiceTranscript');
      transcript.textContent = finalText.trim();
      transcript.classList.remove('is-placeholder');
      handleVoiceFinal(finalText.trim());
    }
  };

  recognition.onerror = (event) => {
    if (voice.sessionToken !== sessionToken || voice.recognition !== recognition) return;
    window.clearTimeout(voice.startTimer);
    window.clearTimeout(voice.resultTimer);
    if (!voice.open) return;
    const error = event.error || '';
    if (error === 'aborted') return;
    if (error === 'no-speech') {
      if (voice.continuous && voice.listening) {
        $('#voiceStatus').textContent = '没听清，继续…';
        return;
      }
      // 不在这里直接失败：交给 onend 自动换一个识别实例重试。
      $('#voiceStatus').textContent = '没听清，准备重试…';
      window.clearTimeout(voice.restartTimer);
      voice.restartTimer = window.setTimeout(() => {
        if (voice.sessionToken === sessionToken && voice.open && voice.recognition === recognition && voice.listening && !voice.ended) {
          try { recognition.abort(); } catch { /* ignore */ }
        }
      }, 1200);
      return;
    }
    if (error === 'not-allowed' || error === 'service-not-allowed') {
      showVoiceError('麦克风没有打开', '请在浏览器地址栏允许麦克风权限，然后再点一次麦克风。');
      return;
    }
    if (error === 'audio-capture') {
      showVoiceError('没有找到麦克风', '检查一下设备麦克风，或者直接用键盘输入。');
      return;
    }
    if (error === 'network') {
      showVoiceError('语音服务连接失败', '检查网络后再试，或改用打字，识别规则完全一样。');
      return;
    }
    showVoiceError('这次没听清', '再试一次，或者改用打字。');
  };

  recognition.onend = () => {
    if (voice.sessionToken !== sessionToken || voice.recognition !== recognition) return;
    voice.ended = true;
    window.clearTimeout(voice.startTimer);
    window.clearTimeout(voice.resultTimer);
    if (!voice.open) return;
    if (voice.stopping) {
      if (!voice.finalReceived) {
        closeVoice({ notify: false });
        showToast('没有听到内容，再试一次吧');
      }
      return;
    }
    if (voice.listening && voice.continuous) {
      voice.restartTimer = window.setTimeout(() => {
        if (voice.open && voice.listening && !voice.stopping) startRecognition();
      }, 320);
      return;
    }
    if (voice.listening && !voice.continuous && !voice.finalReceived) {
      if (voice.retryCount < 1) {
        voice.retryCount += 1;
        voice.listening = true;
        $('#voiceStatus').textContent = '重新连接麦克风…';
        $('#voiceTranscript').textContent = '这次没有收到声音，正在自动重试';
        $('#voiceTranscript').classList.add('is-placeholder');
        $('#voiceTip').textContent = '请再说一次，我在重新听';
        window.clearTimeout(voice.restartTimer);
        voice.restartTimer = window.setTimeout(() => {
          if (!voice.open || !voice.listening || voice.stopping) return;
          const transcript = $('#voiceTranscript');
          transcript.textContent = '说吧，我在听';
          transcript.classList.add('is-placeholder');
          startRecognition();
        }, 500);
        return;
      }
      voice.listening = false;
      showVoiceError('没有听到内容', '再说一次；也可以直接改用打字。');
      window.setTimeout(() => {
        if (voice.open) closeVoice({ notify: false });
      }, 2200);
    }
  };

  // 某些手机浏览器会「静默失败」：start() 不报错，但既不触发 onstart 也不触发 onerror。
  // 没有这个看门狗，浮层会一直停在「正在听」，第二次点麦克风也会被 voice.open 挡住。
  window.clearTimeout(voice.startTimer);
  voice.startTimer = window.setTimeout(() => {
    if (voice.sessionToken !== sessionToken || !voice.open || voice.recognition !== recognition || voice.started) return;
    showVoiceError('麦克风没有响应', '再点一次麦克风试试，或者改用打字。');
    showToast('没有收到麦克风响应，请再试一次');
    window.setTimeout(() => {
      if (voice.open) closeVoice({ notify: false });
    }, 3000);
  }, 5000);

  try {
    recognition.start();
  } catch (error) {
    window.clearTimeout(voice.startTimer);
    if (isIOS && error?.name === 'InvalidStateError') {
      voice.sessionToken = null;
      try { recognition.abort(); } catch { /* ignore */ }
      voice.singleton = null;
      voice.ended = true;
      window.setTimeout(() => {
        if (voice.open && voice.listening && !voice.stopping) startRecognition();
      }, 500);
      return;
    }
    showVoiceError('语音启动失败', '请稍等一下再点麦克风，或者改用打字。');
    window.setTimeout(() => {
      if (voice.open) closeVoice({ notify: false });
    }, 2600);
  }
}

async function startVoice() {
  if (!SpeechRecognitionClass) {
    openQuickSheet('');
    showToast('这个浏览器不支持语音识别，先打字记吧');
    return;
  }
  if (!window.isSecureContext) {
    openQuickSheet('');
    showToast('当前地址不允许使用麦克风，请用 localhost 或 HTTPS 打开');
    return;
  }
  if (voice.open) return;

  closeSheet();
  hideToast();
  window.clearTimeout(voice.startTimer);
  voice.open = true;
  voice.listening = true;
  voice.continuous = Boolean(store.settings.continuous);
  voice.recognition = null;
  voice.finalReceived = false;
  voice.sessionAdded = [];
  voice.count = 0;
  voice.stopping = false;
  voice.started = false;
  voice.ended = false;
  voice.retryCount = 0;
  voice.lastText = '';
  voice.lastFocus = null;
  openVoiceOverlay();

  // iOS 的 Web Speech 需要先把麦克风音频会话唤醒，否则经常出现「打开了但收不到声音」。
  if (isIOS && !voice.micWarmed && navigator.mediaDevices?.getUserMedia) {
    $('#voiceStatus').textContent = '正在打开麦克风…';
    $('#voiceTip').textContent = '第一次使用需要允许麦克风权限';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      voice.micWarmed = true;
    } catch {
      showVoiceError('麦克风没有打开', '请在 iPhone 设置或 Safari 地址栏允许麦克风，然后重新点麦克风。');
      window.setTimeout(() => {
        if (voice.open) closeVoice({ notify: false });
      }, 2800);
      return;
    }
    if (!voice.open || !voice.listening) return;
    $('#voiceStatus').textContent = '正在听…';
    $('#voiceTip').textContent = '说完会自动入账，不用再点';
  }

  startRecognition();
}

function handleVoiceFinal(text) {
  if (!text) return;
  voice.lastText = text;
  const items = parseText(text, { defaultAccount: store.settings.defaultAccount });
  const ready = items.filter((item) => item.amount > 0);

  if (!ready.length) {
    voice.listening = false;
    voice.finalReceived = true;
    showVoiceError('没听清金额', '补一个金额就能记好，比如「38块5」。');
    window.setTimeout(() => {
      const first = items[0] || {};
      const prefill = {
        type: first.type || 'expense',
        category: first.category || 'other',
        note: first.note || text,
        date: first.date || todayISO(),
        account: first.account || store.settings.defaultAccount,
        source: 'voice',
      };
      closeVoice({ notify: false });
      openEntrySheet({ prefill });
      showToast('帮你把内容填好了，补个金额就行');
    }, 950);
    return;
  }

  voice.finalReceived = true;
  const added = addParsedItems(ready, 'voice');
  if (!added.length) {
    showVoiceError('这笔没有记上', '再试一次，或者改用打字。');
    return;
  }
  voice.sessionAdded.push(...added);
  renderAll();

  if (voice.continuous) {
    voice.count += added.length;
    voice.finalReceived = false;
    $('#voiceStatus').textContent = `已记 ${voice.count} 笔`;
    $('#voiceTranscript').textContent = voiceSummary(added);
    $('#voiceTranscript').classList.remove('is-placeholder');
    $('#voiceTip').textContent = '继续说下一笔，或点「结束」';
    $('#voiceOverlay').classList.remove('is-error');
    window.clearTimeout(voice.clearTimer);
    voice.clearTimer = window.setTimeout(() => {
      if (!voice.open || !voice.listening) return;
      const transcript = $('#voiceTranscript');
      transcript.textContent = '继续说，我在听';
      transcript.classList.add('is-placeholder');
      $('#voiceStatus').textContent = '继续听…';
    }, 1700);
    return;
  }

  voice.listening = false;
  $('#voiceStatus').textContent = '记好了';
  $('#voiceTranscript').textContent = voiceSummary(added);
  $('#voiceTranscript').classList.remove('is-placeholder');
  $('#voiceTip').textContent = '已自动入账，正在为你收起';
  $('#voiceOverlay').classList.add('is-idle');
  window.clearTimeout(voice.closeTimer);
  voice.closeTimer = window.setTimeout(() => closeVoice({ notify: true }), 1000);
}

function voiceSummary(items) {
  if (items.length === 1) {
    return `${getCategory(items[0].category).name} · ${money(items[0].amount)}`;
  }
  const total = items.reduce((value, item) => value + Number(item.amount), 0);
  return `${items.length} 笔 · 共 ${money(total)}`;
}

function showVoiceError(status, tip) {
  window.clearTimeout(voice.startTimer);
  window.clearTimeout(voice.resultTimer);
  voice.started = false;
  voice.listening = false;
  const overlay = $('#voiceOverlay');
  overlay.classList.add('is-error', 'is-idle');
  $('#voiceStatus').textContent = status;
  $('#voiceTranscript').textContent = tip;
  $('#voiceTranscript').classList.add('is-placeholder');
  $('#voiceTip').textContent = '也可以点「改用打字」，识别规则完全一样';
  $('#voiceStop').textContent = '知道了';
}

function stopVoice() {
  if (!voice.open) return;
  window.clearTimeout(voice.startTimer);
  window.clearTimeout(voice.resultTimer);
  if (!voice.listening) {
    closeVoice({ notify: voice.sessionAdded.length > 0 });
    return;
  }
  if (voice.continuous) {
    closeVoice({ notify: true });
    return;
  }
  voice.stopping = true;
  $('#voiceStatus').textContent = '正在整理…';
  $('#voiceTip').textContent = '马上就好';
  try { voice.recognition?.stop(); } catch { /* ignore */ }
  window.clearTimeout(voice.closeTimer);
  voice.closeTimer = window.setTimeout(() => {
    if (voice.open) closeVoice({ notify: true });
  }, 1800);
}

function closeVoice({ notify = true } = {}) {
  window.clearTimeout(voice.startTimer);
  window.clearTimeout(voice.resultTimer);
  window.clearTimeout(voice.restartTimer);
  window.clearTimeout(voice.clearTimer);
  window.clearTimeout(voice.closeTimer);
  voice.open = false;
  voice.listening = false;
  voice.stopping = true;
  voice.started = false;
  const wasEnded = voice.ended;
  voice.ended = false;
  voice.sessionToken = null;
  const recognition = voice.recognition;
  voice.recognition = null;
  if (recognition && !wasEnded) {
    try { recognition.abort(); } catch { /* ignore */ }
    if (isIOS) voice.singleton = null;
  }

  const overlay = $('#voiceOverlay');
  overlay.classList.remove('is-open');
  overlay.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('voice-open');

  const added = voice.sessionAdded.splice(0);
  voice.count = 0;
  if (notify && added.length) {
    window.setTimeout(() => showAddedToast(added), 260);
  }
  if (voice.lastFocus && typeof voice.lastFocus.focus === 'function') {
    try { voice.lastFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  voice.lastFocus = null;
}

/* ------------------------------------------------------------------ */
/* 提示 / 导出                                                          */
/* ------------------------------------------------------------------ */

function hideToast() {
  window.clearTimeout(toastTimer);
  $('#toast').classList.remove('is-open');
}

function showToast(message, { actionLabel = '', onAction = null, duration = 4000, iconName = 'check' } = {}) {
  window.clearTimeout(toastTimer);
  const toast = $('#toast');
  toast.replaceChildren();

  if (iconName) {
    const iconWrap = document.createElement('span');
    iconWrap.className = 'toast-icon';
    iconWrap.innerHTML = icon(iconName);
    toast.append(iconWrap);
  }

  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;
  toast.append(text);

  if (actionLabel && onAction) {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'toast-action';
    action.textContent = actionLabel;
    action.addEventListener('click', () => {
      hideToast();
      onAction();
    }, { once: true });
    toast.append(action);
  }

  toast.classList.add('is-open');
  toastTimer = window.setTimeout(hideToast, duration);
}

function showAddedToast(added) {
  if (!added.length) return;
  let message;
  if (added.length === 1) {
    const entry = added[0];
    message = `已记 · ${getCategory(entry.category).name} ${money(entry.amount)}`;
  } else {
    message = `已记 ${added.length} 笔`;
  }
  const ids = added.map((entry) => entry.id);
  showToast(message, {
    actionLabel: '撤销',
    duration: 6500,
    onAction: () => {
      store.deleteMany(ids);
      renderAll();
      showToast('已撤销这笔记账');
    },
  });
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function exportCSV() {
  if (!store.entries.length) {
    showToast('还没有记录可以导出');
    return;
  }
  const entries = [...store.entries].sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt)));
  downloadFile(`声账-${todayISO()}.csv`, entriesToCSV(entries), 'text/csv;charset=utf-8');
  showToast('CSV 已导出');
}

function exportJSON() {
  if (!store.entries.length) {
    showToast('还没有记录可以备份');
    return;
  }
  const data = backupObject(store.entries, store.settings);
  downloadFile(`声账备份-${todayISO()}.json`, JSON.stringify(data, null, 2), 'application/json;charset=utf-8');
  showToast('完整备份已导出');
}

async function importJSONFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    const incoming = Array.isArray(data) ? data : data?.entries;
    if (!Array.isArray(incoming) || !incoming.length) throw new Error('文件里没有记录');
    if (!window.confirm(`将导入 ${incoming.length} 笔记录，并替换当前所有记录。确定继续吗？`)) return;
    const count = store.replaceAll(data);
    activeMonth = currentMonthKey();
    renderAll();
    showToast(`已导入 ${count} 笔记录`);
  } catch (error) {
    showToast(`导入失败：${error.message || '文件格式不正确'}`);
  }
}

/* ------------------------------------------------------------------ */
/* 渲染全部                                                             */
/* ------------------------------------------------------------------ */

function renderAll() {
  renderHome();
  renderDetail();
  renderStats();
  renderSettings();
}

/* ------------------------------------------------------------------ */
/* 事件绑定                                                             */
/* ------------------------------------------------------------------ */

function bindEvents() {
  $('#micBtn').addEventListener('click', startVoice);
  $('#textEntryBtn').addEventListener('click', () => openQuickSheet(''));
  $('#scanEntryBtn').addEventListener('click', openScanSheet);
  $('#openSettings').addEventListener('click', () => navigate('settings'));
  $('#goStats').addEventListener('click', () => navigate('stats'));
  $('#viewAll').addEventListener('click', () => navigate('detail'));

  $$('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      if (currentView === tab.dataset.tab) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });

  $('#detailPrev').addEventListener('click', () => {
    activeMonth = shiftMonthKey(activeMonth, -1);
    renderDetail();
  });
  $('#detailNext').addEventListener('click', () => {
    const next = shiftMonthKey(activeMonth, 1);
    if (next <= currentMonthKey()) {
      activeMonth = next;
      renderDetail();
    }
  });
  $('#detailMonth').addEventListener('click', () => {
    activeMonth = currentMonthKey();
    renderDetail();
  });

  $('#statsPrev').addEventListener('click', () => {
    activeMonth = shiftMonthKey(activeMonth, -1);
    renderStats();
  });
  $('#statsNext').addEventListener('click', () => {
    const next = shiftMonthKey(activeMonth, 1);
    if (next <= currentMonthKey()) {
      activeMonth = next;
      renderStats();
    }
  });
  $('#statsMonth').addEventListener('click', () => {
    activeMonth = currentMonthKey();
    renderStats();
  });

  $('#detailFilters').addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    detailFilter = button.dataset.filter;
    $$('#detailFilters .filter-pill').forEach((pill) => {
      pill.classList.toggle('is-active', pill.dataset.filter === detailFilter);
    });
    renderDetailList();
  });

  $('#detailSearch').addEventListener('input', (event) => {
    searchQuery = event.target.value;
    renderDetailList();
  });

  $('#entryCancel').addEventListener('click', closeSheet);
  $('#entrySave').addEventListener('click', saveEntry);
  $('#entryDelete').addEventListener('click', deleteEditingEntry);
  $('#entryTypeToggle').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-type]');
    if (!button) return;
    setEditType(button.dataset.type);
  });
  $('#entryCategories').addEventListener('click', (event) => {
    const button = event.target.closest('[data-cat]');
    if (!button) return;
    editCategory = button.dataset.cat;
    renderCategoryGrid();
  });

  $('#entryAmount').addEventListener('input', (event) => {
    const input = event.target;
    let value = input.value.replace(/[^\d.]/g, '');
    const dot = value.indexOf('.');
    if (dot !== -1) {
      value = `${value.slice(0, dot + 1)}${value.slice(dot + 1).replace(/\./g, '')}`;
      const [integer, decimal] = value.split('.');
      value = `${integer.slice(0, 8)}.${decimal.slice(0, 2)}`;
    } else {
      value = value.slice(0, 8);
    }
    if (value !== input.value) input.value = value;
    input.classList.remove('is-invalid');
  });

  $('#quickCancel').addEventListener('click', closeSheet);
  $('#quickParse').addEventListener('click', submitQuickEntry);
  $('#quickText').addEventListener('input', updateQuickPreview);

  $('#scanCancel').addEventListener('click', closeSheet);
  $('#scanPickBtn').addEventListener('click', () => $('#scanFile').click());
  $('#scanDrop').addEventListener('click', (event) => {
    if (event.target.closest('button')) return;
    $('#scanFile').click();
  });
  $('#scanFile').addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) runScanOcr(file);
  });
  $('#scanOcrCancel').addEventListener('click', () => {
    cancelOcr();
    resetScanView();
  });
  $('#scanAgain').addEventListener('click', resetScanView);
  $('#scanAgainError').addEventListener('click', resetScanView);
  $('#scanSelectAll').addEventListener('click', () => {
    const cards = $$('.scan-item', $('#scanList'));
    const allChecked = cards.length > 0 && cards.every((card) => $('.scan-check input', card).checked);
    cards.forEach((card) => {
      $('.scan-check input', card).checked = !allChecked;
      card.classList.toggle('is-unchecked', allChecked);
    });
    updateScanSelection();
  });
  $('#scanList').addEventListener('change', (event) => {
    const typeSelect = event.target.closest('.scan-type');
    if (typeSelect) {
      const card = typeSelect.closest('.scan-item');
      const categorySelect = $('.scan-cat', card);
      const current = categorySelect.value;
      categorySelect.innerHTML = scanCategoryOptions(typeSelect.value, current);
      if (!categoriesFor(typeSelect.value).some((category) => category.id === current)) {
        categorySelect.value = typeSelect.value === 'income' ? 'other_income' : 'other';
      }
    }
    const checkbox = event.target.closest('.scan-check input');
    if (checkbox) {
      checkbox.closest('.scan-item').classList.toggle('is-unchecked', !checkbox.checked);
      updateScanSelection();
    }
  });
  $('#scanList').addEventListener('input', (event) => {
    if (!event.target.classList.contains('scan-amount')) return;
    const input = event.target;
    let value = input.value.replace(/[^\d.]/g, '');
    const dot = value.indexOf('.');
    if (dot !== -1) {
      value = `${value.slice(0, dot + 1)}${value.slice(dot + 1).replace(/\./g, '')}`;
      const [integer, decimal] = value.split('.');
      value = `${integer.slice(0, 8)}.${decimal.slice(0, 2)}`;
    } else {
      value = value.slice(0, 8);
    }
    if (value !== input.value) input.value = value;
  });
  $('#scanSave').addEventListener('click', saveScanItems);
  $('#scanTextFallback').addEventListener('click', scanTextFallback);

  const scanDrop = $('#scanDrop');
  ['dragenter', 'dragover'].forEach((name) => {
    scanDrop.addEventListener(name, (event) => {
      event.preventDefault();
      event.stopPropagation();
      scanDrop.classList.add('is-dragging');
    });
  });
  ['dragleave', 'dragend'].forEach((name) => {
    scanDrop.addEventListener(name, () => scanDrop.classList.remove('is-dragging'));
  });
  scanDrop.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    scanDrop.classList.remove('is-dragging');
    const file = event.dataTransfer?.files?.[0];
    if (file) runScanOcr(file);
  });
  document.addEventListener('dragover', (event) => {
    if (openSheetEl === $('#scanSheet')) event.preventDefault();
  });
  document.addEventListener('drop', (event) => {
    if (openSheetEl === $('#scanSheet')) event.preventDefault();
  });
  document.addEventListener('paste', (event) => {
    if (openSheetEl !== $('#scanSheet') || scanBusy) return;
    const items = Array.from(event.clipboardData?.items || []);
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    if (!imageItem) return;
    const file = imageItem.getAsFile();
    if (!file) return;
    event.preventDefault();
    runScanOcr(file);
  });

  $('#voiceClose').addEventListener('click', () => closeVoice({ notify: true }));
  $('#voiceStop').addEventListener('click', stopVoice);
  $('#voiceType').addEventListener('click', () => {
    const text = voice.lastText;
    closeVoice({ notify: true });
    window.setTimeout(() => openQuickSheet(text), 220);
  });
  $('#voiceOverlay').addEventListener('click', (event) => {
    if (event.target === $('#voiceOverlay')) closeVoice({ notify: true });
  });

  $('#scrim').addEventListener('click', closeSheet);

  $('#settingAccount').addEventListener('change', (event) => {
    store.updateSettings({ defaultAccount: event.target.value });
    showToast(`默认账户已设为${event.target.value}`);
  });
  $('#settingContinuous').addEventListener('change', (event) => {
    store.updateSettings({ continuous: event.target.checked });
    showToast(event.target.checked ? '连续语音已打开：说完一笔会继续听' : '连续语音已关闭');
  });
  $('#settingBudget').addEventListener('change', (event) => {
    const value = Math.max(0, Number(event.target.value) || 0);
    store.updateSettings({ budget: value });
    renderHome();
    renderStats();
    renderSettings();
    showToast(value > 0 ? `月预算已设为 ${money(value)}` : '已取消月预算');
  });

  $('#installBtn').addEventListener('click', async () => {
    if (!deferredInstallPrompt) {
      showToast('请按上面的步骤从浏览器菜单添加到主屏幕');
      return;
    }
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === 'accepted') showToast('正在安装到主屏幕…');
      else showToast('已取消安装');
    } catch {
      showToast('安装没有完成，可以按上面的步骤手动添加');
    }
    updateInstallCard();
  });

  $('#exportCsv').addEventListener('click', exportCSV);
  $('#exportJson').addEventListener('click', exportJSON);
  $('#importJson').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    await importJSONFile(file);
  });
  $('#clearAll').addEventListener('click', () => {
    if (!store.entries.length) {
      showToast('现在还没有记录');
      return;
    }
    if (!window.confirm(`确定清空全部 ${store.entries.length} 笔记录吗？此操作不可恢复，建议先导出备份。`)) return;
    store.clearAll();
    renderAll();
    showToast('所有记录已清空');
  });

  document.addEventListener('click', (event) => {
    const deleteButton = event.target.closest('[data-delete-id]');
    if (deleteButton) {
      deleteEntryQuick(deleteButton.dataset.deleteId);
      return;
    }

    if (Date.now() < swipeSuppressClickUntil) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    if (!event.target.closest('.swipe-row')) closeSwipes();

    const voiceButton = event.target.closest('[data-voice]');
    if (voiceButton) {
      startVoice();
      return;
    }

    const example = event.target.closest('[data-example]');
    if (example) {
      openQuickSheet(example.dataset.example || '');
      return;
    }

    const action = event.target.closest('[data-action]');
    if (action) {
      if (action.dataset.action === 'open-voice') startVoice();
      if (action.dataset.action === 'open-quick') openQuickSheet('');
      if (action.dataset.action === 'open-scan') openScanSheet();
      return;
    }

    const row = event.target.closest('[data-entry-id]');
    if (row) openEntrySheetById(row.dataset.entryId);
  });

  document.addEventListener('pointerdown', beginSwipe, { passive: true });
  window.addEventListener('pointermove', moveSwipe, { passive: false });
  window.addEventListener('pointerup', endSwipe);
  window.addEventListener('pointercancel', cancelSwipe);
  window.addEventListener('scroll', () => {
    if (!activeSwipe) closeSwipes();
  }, { passive: true });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (voice.open) {
      closeVoice({ notify: true });
      return;
    }
    if (openSheetEl) closeSheet();
  });

  window.addEventListener('hashchange', () => {
    if (openSheetEl) closeSheet();
    if (voice.open) closeVoice({ notify: false });
    showView(viewFromHash());
  });
}

/* ------------------------------------------------------------------ */
/* 初始化                                                               */
/* ------------------------------------------------------------------ */

function registerServiceWorker() {
  if (devMode) return;
  if (!('serviceWorker' in navigator)) return;
  if (!window.isSecureContext) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* 离线缓存失败不影响记账 */
    });
  });
}

function init() {
  fillAccountSelects();
  bindEvents();
  registerServiceWorker();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    updateInstallCard();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallCard();
    showToast('已安装到主屏幕，可以从桌面图标打开');
  });

  const initialView = location.hash ? viewFromHash() : 'home';
  if (!location.hash) history.replaceState(null, '', '#home');
  showView(initialView);
  renderAll();

  window.setTimeout(() => {
    if (store.storageError && !storageWarningShown) {
      storageWarningShown = true;
      showToast('浏览器禁止了本地存储，这次记录可能不会被保存', { duration: 7000, iconName: 'receipt' });
    }
  }, 900);
}

init();
