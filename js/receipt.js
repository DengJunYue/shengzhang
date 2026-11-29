/**
 * 截图账目解析：把 OCR 得到的微信账单文字整理成一笔笔账。
 * 兼容账单列表、转账详情、支付成功页；不依赖任何网络服务。
 */

import { detectAccount, detectCategory, detectDate, detectType, getCategory, toISODate } from './parser.js';

const AMOUNT_RE = /([+\-])?\s*[¥￥]?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/g;

const SKIP_AMOUNT_LINE = /(余额|额度|限额|可用|积分|汇率|手续费|优惠|立减|抵扣|已减|红包抵扣)/;
const SUMMARY_LINE = /^(?:支出|收入|合计|总计|本月支出|本月收入|全部支出|全部收入|账单合计|总支出|总收入)/;
const DATE_TEXT = /(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*[日号]|今天|今日|昨天|昨日|前天|大前天|(?:周|星期)[一二三四五六日天]|\d{4}\s*[-/]\s*\d{1,2}\s*[-/]\s*\d{1,2}/;
const TIME_ONLY = /^\d{1,2}\s*[:：]\s*\d{2}(?:\s*[:：]\s*\d{2})?$/;
const LABEL_ONLY = /^(?:当前状态|支付方式|转账说明|备注|商品说明|订单备注|说明|收款方|付款方|商户全称|商户名称|交易单号|商户单号|转账单号|申请时间|到账时间|标签|分类)\s*[:：]?$/;

const BOILERPLATE = [
  /微信支付/g,
  /微信转账/g,
  /账单详情|转账详情|交易详情/g,
  /支付成功|转账成功|交易成功/g,
  /当前状态|已收款|已转账|对方已收钱|已存入零钱|已到账/g,
  /支付方式|零钱通|零钱|银行卡|信用卡|储蓄卡/g,
  /收款方|付款方|商户全称|商户名称/g,
  /交易单号|商户单号|转账单号|申请时间|到账时间/g,
  /转账说明|商品说明|订单备注|备注|标签|分类/g,
  /全部账单|本月账单|账单|微信支付/g,
];

function normalizeOCR(input) {
  return String(input || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[．]/g, '.')
    .replace(/[￥]/g, '¥')
    .replace(/[—–−]/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function normalizeLine(line) {
  return String(line || '')
    .replace(/(?<=[\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanReceiptNote(line) {
  let note = normalizeLine(line);
  if (!note) return '';
  note = note
    .replace(AMOUNT_RE, ' ')
    .replace(/(?:\d{4}\s*年\s*)?\d{1,2}\s*月\s*\d{1,2}\s*[日号]/g, ' ')
    .replace(/\d{4}\s*[-/]\s*\d{1,2}\s*[-/]\s*\d{1,2}/g, ' ')
    .replace(/\d{1,2}\s*[:：]\s*\d{2}(?:\s*[:：]\s*\d{2})?/g, ' ')
    .replace(/(?:今天|今日|昨天|昨日|前天|大前天)/g, ' ')
    .replace(/[¥￥]/g, ' ');

  for (const pattern of BOILERPLATE) note = note.replace(pattern, ' ');

  note = note
    .replace(/^(?:转账给|转账到|付款给|收款人|付款人|收款方|付款方|商户全称|商户名称|转账说明|商品说明|备注)\s*[:：]?\s*/g, ' ')
    .replace(/^(?:实付|应付|订单金额|支付金额|转账金额|收款金额|到账金额)\s*[:：]?\s*/g, ' ')
    .replace(/(?:向|给)\s*$/g, ' ')
    .replace(/转账$/g, ' ')
    .replace(/\(?\s*尾号\s*\d{3,4}\s*\)?/g, ' ')
    .replace(/[（(]\s*\d{3,4}\s*[）)]/g, ' ')
    .replace(/^\d{6,}$/g, ' ')
    .replace(/[，,。.、:：;；\-—+_/\\|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return note.slice(0, 40);
}

function isDateText(line) {
  return DATE_TEXT.test(line) || TIME_ONLY.test(line);
}

function hasRealDate(line) {
  return DATE_TEXT.test(line);
}

function dateFromLine(line, now) {
  const normalized = normalizeLine(line).replace(
    /(\d{4})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{1,2})/g,
    '$1年$2月$3日',
  );
  return detectDate(normalized, now);
}

function isGoodNote(value, line) {
  if (!value) return false;
  if (value.length > 40) return false;
  if (/^[\d\s.,:：-]+$/.test(value)) return false;
  if (/(银行|储蓄卡|信用卡|余额|零钱|交易单号|商户单号|转账单号|支付方式)/.test(line)) return false;
  if (LABEL_ONLY.test(normalizeLine(line))) return false;
  if (isDateText(value)) return false;
  return true;
}

function extractAmounts(line, lineIndex) {
  if (!line || SKIP_AMOUNT_LINE.test(line) || SUMMARY_LINE.test(line)) return [];
  const hits = [];
  for (const match of line.matchAll(AMOUNT_RE)) {
    const raw = match[0].trim();
    const sign = match[1] || '';
    const integer = match[2].replace(/,/g, '');
    const decimals = match[3] || '';
    const hasCurrency = /[¥￥]/.test(raw);
    if (!decimals && !hasCurrency && !sign) continue;
    if (decimals.length === 1 && !hasCurrency && !sign) continue;
    const amount = Number(`${integer}${decimals ? `.${decimals}` : ''}`);
    if (!Number.isFinite(amount) || amount <= 0 || amount >= 50000000) continue;

    const before = line.slice(0, match.index);
    const after = line.slice(match.index + match[0].length);
    if (!sign && !hasCurrency) {
      if (/(年|月|日|号|[:：]|单号|尾号|卡号|编号|电话|ID|No)/i.test(`${before.slice(-4)}${after.slice(0, 4)}`)) continue;
    }
    if (/[（(]\s*$/.test(before) && /^\s*[）)]/.test(after)) continue;

    hits.push({
      amount: Math.round(amount * 100) / 100,
      raw,
      sign,
      lineIndex,
      index: match.index,
      line,
    });
  }
  return hits;
}

function findDateForRecord(hit, lines, now) {
  if (hasRealDate(hit.line)) return dateFromLine(hit.line, now);

  // 账单列表里，日期有时会紧跟在金额下一行，并带时间。
  for (let offset = 1; offset <= 2; offset += 1) {
    const line = lines[hit.lineIndex + offset];
    if (!line) break;
    if (hasRealDate(line) && /\d{1,2}\s*[:：]\s*\d{2}/.test(line)) {
      return dateFromLine(line, now);
    }
  }

  for (let offset = 1; offset <= 7; offset += 1) {
    const line = lines[hit.lineIndex - offset];
    if (!line) break;
    if (hasRealDate(line)) return dateFromLine(line, now);
  }

  for (let offset = 1; offset <= 4; offset += 1) {
    const line = lines[hit.lineIndex + offset];
    if (!line) break;
    if (hasRealDate(line)) return dateFromLine(line, now);
  }

  return toISODate(now);
}

function findDetailText(lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const inline = line.match(/(?:转账说明|商品说明|订单备注|备注|说明)\s*[:：]\s*(.+)$/);
    if (inline) {
      const value = cleanReceiptNote(inline[1]);
      if (value) return value;
    }
    if (LABEL_ONLY.test(normalizeLine(line)) && /(?:转账说明|商品说明|订单备注|备注|说明)/.test(line)) {
      const next = lines[index + 1];
      if (next) {
        const value = cleanReceiptNote(next);
        if (value && !isDateText(value)) return value;
      }
    }
  }
  return '';
}

function findNote(hit, lines, usedNoteLines) {
  const inline = cleanReceiptNote(hit.line.replace(hit.raw, ' '));
  if (isGoodNote(inline, hit.line)) return inline;

  // 大多数账单是「商户名」在上、「金额」在下。
  for (let offset = 1; offset <= 4; offset += 1) {
    const index = hit.lineIndex - offset;
    const line = lines[index];
    if (!line || usedNoteLines.has(index)) continue;
    if (isDateText(line) || extractAmounts(line, index).length) continue;
    const note = cleanReceiptNote(line);
    if (isGoodNote(note, line)) {
      usedNoteLines.add(index);
      return note;
    }
  }

  // 转账详情/支付成功页，金额下面才是对方或商户。
  for (let offset = 1; offset <= 5; offset += 1) {
    const index = hit.lineIndex + offset;
    const line = lines[index];
    if (!line || usedNoteLines.has(index)) continue;
    if (isDateText(line) || extractAmounts(line, index).length) continue;
    const note = cleanReceiptNote(line);
    if (isGoodNote(note, line)) {
      usedNoteLines.add(index);
      return note;
    }
  }

  return '';
}

/**
 * @returns {{items: Array, text: string, lines: string[]}}
 */
export function parseScreenshotText(input, { now = new Date(), defaultAccount = '微信' } = {}) {
  const text = normalizeOCR(input);
  if (!text) return { items: [], text: '', lines: [] };

  const lines = text.split('\n').map(normalizeLine).filter(Boolean);
  const hits = [];
  lines.forEach((line, index) => {
    hits.push(...extractAmounts(line, index));
  });

  const usedNoteLines = new Set();
  const detail = findDetailText(lines);
  const items = [];

  for (const hit of hits) {
    const note = findNote(hit, lines, usedNoteLines);
    const context = [
      hit.line,
      lines[hit.lineIndex - 1],
      lines[hit.lineIndex + 1],
      note,
      detail,
    ].filter(Boolean).join(' ');

    const type = hit.sign === '+' ? 'income' : hit.sign === '-' ? 'expense' : detectType(context);
    const category = detectCategory(`${note} ${detail} ${context}`, type);
    const account = detectAccount(`${hit.line} ${lines[hit.lineIndex - 1] || ''} ${lines[hit.lineIndex + 1] || ''}`, defaultAccount);
    const date = findDateForRecord(hit, lines, now);
    const confidence = (hit.sign ? 2 : 0) + (note ? 2 : 0) + (hasRealDate(hit.line) ? 1 : 0);

    items.push({
      type,
      amount: hit.amount,
      category: category.id,
      note: [note, detail].filter((part, index, all) => part && all.indexOf(part) === index).join(' · ')
        || getCategory(category.id).name,
      account,
      date,
      confidence: confidence >= 4 ? 'high' : confidence >= 2 ? 'medium' : 'low',
      rawLine: hit.line,
      lineIndex: hit.lineIndex,
    });
  }

  const seen = new Set();
  const unique = items.filter((item) => {
    const key = `${item.date}|${item.type}|${item.amount}|${item.note}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { items: unique.slice(0, 20), text, lines };
}
