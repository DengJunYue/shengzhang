/**
 * 本地数据层：所有账目只写入当前浏览器的 localStorage。
 * 不联网、不上传，换设备请用「导出备份」。
 */

import { ACCOUNTS, ALL_CATEGORIES, getCategory, toISODate } from './parser.js';

const VERSION = 1;
const DEFAULT_SETTINGS = {
  budget: 0,
  defaultAccount: '微信',
  continuous: false,
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function freshState() {
  return { version: VERSION, entries: [], settings: { ...DEFAULT_SETTINGS } };
}

function normalizeDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? value : toISODate(new Date());
}

function normalizeEntry(input) {
  if (!input || typeof input !== 'object') return null;
  const type = input.type === 'income' ? 'income' : 'expense';
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const allowedCategories = new Set(ALL_CATEGORIES.filter((c) => c.type === type).map((c) => c.id));
  const category = allowedCategories.has(input.category)
    ? input.category
    : type === 'income' ? 'other_income' : 'other';
  const account = ACCOUNTS.includes(input.account) ? input.account : DEFAULT_SETTINGS.defaultAccount;
  const created = input.createdAt && !Number.isNaN(Date.parse(input.createdAt))
    ? new Date(input.createdAt).toISOString()
    : new Date().toISOString();

  return {
    id: typeof input.id === 'string' && input.id ? input.id.slice(0, 80) : makeId(),
    type,
    amount,
    category,
    note: String(input.note || '').trim().slice(0, 80) || getCategory(category).name,
    account,
    date: normalizeDate(input.date),
    createdAt: created,
    source: ['voice', 'text', 'manual', 'image'].includes(input.source) ? input.source : 'manual',
  };
}

export function createStore({ demo = false } = {}) {
  const key = demo ? 'shengzhang.demo.v1' : 'shengzhang.v1';
  let storageError = false;
  let listeners = [];
  let state;

  try {
    const raw = localStorage.getItem(key);
    state = raw ? JSON.parse(raw) : freshState();
    if (!state || !Array.isArray(state.entries)) state = freshState();
    state.entries = state.entries.map(normalizeEntry).filter(Boolean);
    state.settings = { ...DEFAULT_SETTINGS, ...(state.settings || {}) };
    state.settings.budget = Math.max(0, Number(state.settings.budget) || 0);
    if (!ACCOUNTS.includes(state.settings.defaultAccount)) state.settings.defaultAccount = '微信';
  } catch {
    storageError = true;
    state = freshState();
  }

  function persist() {
    try {
      localStorage.setItem(key, JSON.stringify(state));
      storageError = false;
    } catch {
      storageError = true;
    }
    listeners.forEach((fn) => {
      try { fn(); } catch { /* 单个订阅出错不影响其他订阅 */ }
    });
  }

  function addEntry(input) {
    const entry = normalizeEntry({ ...input, id: undefined });
    if (!entry) return null;
    state.entries.unshift(entry);
    persist();
    return clone(entry);
  }

  function updateEntry(id, patch) {
    const index = state.entries.findIndex((e) => e.id === id);
    if (index === -1) return null;
    const updated = normalizeEntry({ ...state.entries[index], ...patch, id: state.entries[index].id });
    if (!updated) return null;
    state.entries[index] = updated;
    persist();
    return clone(updated);
  }

  function deleteEntry(id) {
    const before = state.entries.length;
    state.entries = state.entries.filter((e) => e.id !== id);
    if (state.entries.length !== before) persist();
    return state.entries.length !== before;
  }

  function deleteMany(ids) {
    const set = new Set(ids);
    const before = state.entries.length;
    state.entries = state.entries.filter((e) => !set.has(e.id));
    if (state.entries.length !== before) persist();
  }

  function updateSettings(patch) {
    state.settings = { ...state.settings, ...patch };
    state.settings.budget = Math.max(0, Number(state.settings.budget) || 0);
    if (!ACCOUNTS.includes(state.settings.defaultAccount)) state.settings.defaultAccount = '微信';
    persist();
    return clone(state.settings);
  }

  function replaceAll(data) {
    const incoming = Array.isArray(data) ? data : data?.entries;
    if (!Array.isArray(incoming)) throw new Error('备份文件格式不正确');
    const normalized = incoming.map(normalizeEntry).filter(Boolean);
    if (!normalized.length) throw new Error('备份里没有可导入的记录');
    state.entries = normalized;
    if (data && !Array.isArray(data) && data.settings) {
      state.settings = { ...DEFAULT_SETTINGS, ...data.settings };
      state.settings.budget = Math.max(0, Number(state.settings.budget) || 0);
      if (!ACCOUNTS.includes(state.settings.defaultAccount)) state.settings.defaultAccount = '微信';
    }
    persist();
    return normalized.length;
  }

  function clearAll() {
    state.entries = [];
    persist();
  }

  function subscribe(fn) {
    listeners.push(fn);
    return () => { listeners = listeners.filter((item) => item !== fn); };
  }

  return {
    get entries() { return state.entries; },
    get settings() { return state.settings; },
    get storageError() { return storageError; },
    addEntry,
    updateEntry,
    deleteEntry,
    deleteMany,
    updateSettings,
    replaceAll,
    clearAll,
    subscribe,
  };
}

export function entriesToCSV(entries) {
  const header = ['日期', '类型', '分类', '金额', '备注', '账户'];
  const lines = [header];
  for (const entry of entries) {
    lines.push([
      entry.date,
      entry.type === 'income' ? '收入' : '支出',
      getCategory(entry.category).name,
      Number(entry.amount).toFixed(2),
      entry.note,
      entry.account,
    ]);
  }
  return `\uFEFF${lines.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

function csvCell(value) {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function backupObject(entries, settings) {
  return {
    app: '声账',
    version: 1,
    exportedAt: new Date().toISOString(),
    entries: entries.map((e) => ({ ...e })),
    settings: { ...settings },
  };
}
