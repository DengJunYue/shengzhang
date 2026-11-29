/**
 * 声账 · 中文语音记账解析器
 *
 * 目标：把「昨天中午和同事吃饭花了 128 块 5」这样的一句话，
 * 变成 { 日期, 类型, 分类, 金额, 备注, 账户 }。
 * 解析全部在本地完成，不上传任何文字。
 */

export const EXPENSE_CATEGORIES = [
  { id: 'food', name: '餐饮', icon: 'food', color: '#E2673B', type: 'expense', keywords: ['早饭', '早餐', '午饭', '午餐', '晚饭', '晚餐', '夜宵', '宵夜', '吃饭', '吃了', '吃', '喝', '外卖', '奶茶', '咖啡', '星巴克', '瑞幸', '蜜雪', '火锅', '烧烤', '麻辣烫', '螺蛳粉', '米线', '面条', '拉面', '米饭', '炒菜', '快餐', '汉堡', '披萨', '炸鸡', '寿司', '零食', '水果', '买菜', '菜市场', '食堂', '餐厅', '饭店', '小吃', '包子', '饺子', '面包', '蛋糕', '甜点', '冰淇淋', '饮料', '可乐', '啤酒', '聚餐', '请客吃饭', '便利店', '便当', '盖饭', '牛肉面'] },
  { id: 'transport', name: '交通', icon: 'transport', color: '#3D7EA6', type: 'expense', keywords: ['打车', '滴滴', '出租车', '的士', '网约车', '顺风车', '地铁', '公交', '公交车', '轻轨', '高铁', '火车', '动车', '机票', '飞机', '机场', '加油', '油费', '停车', '停车费', '过路费', '高速费', '共享单车', '单车', '车费', '充电桩', '洗车', '违章', '罚款'] },
  { id: 'shopping', name: '购物', icon: 'shopping', color: '#C95B86', type: 'expense', keywords: ['购物', '买', '购买', '下单', '网购', '淘宝', '天猫', '京东', '拼多多', '抖音商城', '衣服', '裤子', '裙子', '鞋', '外套', '包包', '帽子', '首饰', '化妆品', '护肤', '口红', '面膜', '洗面奶', '日用品', '纸巾', '洗衣液', '牙膏', '毛巾', '数码', '耳机', '手机', '电脑', '平板', '相机', '电器', '家具', '床品', '快递', '超市', '商场', '专柜', '眼镜'] },
  { id: 'home', name: '居住', icon: 'home', color: '#8265B0', type: 'expense', keywords: ['房租', '租房', '水费', '电费', '水电', '物业', '物业费', '燃气', '煤气', '宽带', '网费', '维修', '修理', '家政', '保洁', '房贷', '家居', '装修', '搬家', '住宿', '酒店', '民宿'] },
  { id: 'fun', name: '娱乐', icon: 'fun', color: '#2E9588', type: 'expense', keywords: ['电影', '游戏', '唱歌', 'KTV', '旅游', '旅行', '门票', '景区', '健身', '健身房', '运动', '游泳', '演出', '演唱会', '展览', '按摩', '足疗', '酒吧', '桌游', '剧本杀', '密室', '乐园', '露营', '钓鱼'] },
  { id: 'health', name: '医疗', icon: 'health', color: '#C9504C', type: 'expense', keywords: ['医院', '看病', '挂号', '买药', '药', '药店', '体检', '牙', '牙医', '诊所', '医保', '住院', '疫苗', '口罩', '保健品', '感冒药', '退烧药', '门诊', '手术'] },
  { id: 'study', name: '学习', icon: 'study', color: '#566AC0', type: 'expense', keywords: ['书', '买书', '课程', '学费', '培训', '网课', '考试', '报名', '文具', '资料', '打印', '学习', '教材', '辅导', '家教', '证书'] },
  { id: 'comm', name: '通讯', icon: 'comm', color: '#278FAF', type: 'expense', keywords: ['话费', '流量', '充话费', '手机费', '电话费', '会员', '订阅', '视频会员', '音乐会员', '云盘', 'iCloud', 'Netflix', '爱奇艺', '腾讯视频', '优酷', '网易云'] },
  { id: 'social', name: '人情', icon: 'social', color: '#C75F62', type: 'expense', keywords: ['红包', '礼物', '送礼', '随礼', '份子钱', '份子', '请客', '人情', '孝敬', '给爸妈', '给妈妈', '给爸爸', '转账', '捐款', '捐'] },
  { id: 'other', name: '其他', icon: 'other', color: '#847D6E', type: 'expense', keywords: [] },
];

export const INCOME_CATEGORIES = [
  { id: 'salary', name: '工资', icon: 'salary', color: '#34875C', type: 'income', keywords: ['工资', '薪水', '薪资', '月薪', '底薪', '发薪', '工资条'] },
  { id: 'bonus', name: '奖金', icon: 'bonus', color: '#B8892C', type: 'income', keywords: ['奖金', '年终奖', '提成', '绩效', '奖励', '补贴', '津贴', '分红'] },
  { id: 'refund', name: '报销退款', icon: 'refund', color: '#318D99', type: 'income', keywords: ['报销', '退款', '退钱', '退货', '返现', '退回'] },
  { id: 'invest', name: '理财收益', icon: 'invest', color: '#7760AD', type: 'income', keywords: ['利息', '收益', '理财', '基金', '股票', '股息', '余额宝', '定存'] },
  { id: 'side', name: '兼职外快', icon: 'side', color: '#C5762F', type: 'income', keywords: ['兼职', '外快', '副业', '稿费', '接单', '私活', '外包', '佣金'] },
  { id: 'gift', name: '红包礼金', icon: 'gift', color: '#BD5974', type: 'income', keywords: ['红包', '礼金', '压岁钱', '生日红包', '收红包'] },
  { id: 'other_income', name: '其他收入', icon: 'other-income', color: '#68798C', type: 'income', keywords: ['卖', '出售', '转让', '变现', '中奖', '房租', '收租', '租金'] },
];

export const ALL_CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
export const ACCOUNTS = ['微信', '支付宝', '现金', '银行卡', '信用卡'];

const CATEGORY_INDEX = new Map(ALL_CATEGORIES.map((c) => [c.id, c]));

// 语音识别有时不会加标点：「午饭38打车20」。用较长的分类词作为断句线索，
// 并且只在两边都能找到金额时才切开，避免把「打车去机场86」拆坏。
const ADJACENT_HINTS = Array.from(new Set(
  ALL_CATEGORIES.flatMap((category) => category.keywords).filter((keyword) => keyword.length >= 2),
)).sort((a, b) => b.length - a.length);


export function getCategory(id) {
  return CATEGORY_INDEX.get(id) || EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];
}

export function categoriesFor(type) {
  return type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
}

export function formatMoney(n) {
  const value = Number(n) || 0;
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/* ------------------------------------------------------------------ */
/* 数字                                                                 */
/* ------------------------------------------------------------------ */

const CN_DIGITS = '零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟萬億';
const CN_CLASS = `[${CN_DIGITS}]`;
const CN_DIGIT_MAP = {
  零: 0, 〇: 0, 一: 1, 壹: 1, 二: 2, 两: 2, 贰: 2, 三: 3, 叁: 3,
  四: 4, 肆: 4, 五: 5, 伍: 5, 六: 6, 陆: 6, 七: 7, 柒: 7, 八: 8,
  捌: 8, 九: 9, 玖: 9,
};
const SMALL_UNITS = { 十: 10, 拾: 10, 百: 100, 佰: 100, 千: 1000, 仟: 1000 };
const BIG_UNITS = { 万: 1e4, 萬: 1e4, 亿: 1e8, 億: 1e8 };

function digitValue(ch) {
  if (/^[0-9]$/.test(ch)) return Number(ch);
  return Object.prototype.hasOwnProperty.call(CN_DIGIT_MAP, ch) ? CN_DIGIT_MAP[ch] : null;
}

function cnBasic(s) {
  let total = 0;
  let section = 0;
  let number = 0;
  let seen = false;
  for (const ch of s) {
    const d = CN_DIGIT_MAP[ch];
    if (d !== undefined && ch !== '十' && ch !== '百' && ch !== '千' && ch !== '万' && ch !== '亿') {
      number = d;
      seen = true;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(SMALL_UNITS, ch)) {
      if (number === 0) number = 1;
      section += number * SMALL_UNITS[ch];
      number = 0;
      seen = true;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(BIG_UNITS, ch)) {
      section += number;
      if (section === 0) section = 1;
      total += section * BIG_UNITS[ch];
      section = 0;
      number = 0;
      seen = true;
      continue;
    }
    return null;
  }
  return seen ? total + section + number : null;
}

/**
 * 「三十八」「一百二」「两千五」「一万二」「十五点八」→ number
 * 一百二 = 120，两千五 = 2500，这是口语里最常见的省略说法。
 */
export function cnToNumber(input) {
  if (input === null || input === undefined) return null;
  let s = String(input).trim().replace(/[〇]/g, '零');
  if (!s) return null;
  if (s.includes('点')) {
    const [intPart, decPart] = s.split('点');
    const intVal = intPart ? cnBasic(intPart) : 0;
    if (intVal === null || !decPart || !/^[0-9零一二两三四五六七八九]+$/.test(decPart)) return null;
    const decimals = Array.from(decPart).map(digitValue).join('');
    if (!decimals) return null;
    return Number(`${intVal}.${decimals}`);
  }
  const basic = cnBasic(s);
  if (basic === null) return null;

  const shorthand = s.match(/([百千万亿])([一二两三四五六七八九])$/);
  if (shorthand && !/零$/.test(s.slice(0, -2))) {
    const unitChar = shorthand[1];
    const unit = SMALL_UNITS[unitChar] || BIG_UNITS[unitChar];
    const base = s.slice(0, -1);
    const baseVal = base ? cnBasic(base) : 0;
    if (baseVal !== null && unit) {
      return baseVal + digitValue(shorthand[2]) * (unit / 10);
    }
  }
  return basic;
}

/* ------------------------------------------------------------------ */
/* 归一化与预处理                                                       */
/* ------------------------------------------------------------------ */

export function normalizeText(input) {
  return String(input || '')
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/．/g, '.')
    .replace(/[，、]/g, ',')
    .replace(/[：]/g, ':')
    .replace(/[￥]/g, '¥')
    .replace(/\u3000/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function blank(match) {
  return ' '.repeat(match.length);
}

/** 把日期、时间替换成等长空格，避免把「3月5日」「下午3点」当成金额。 */
function maskDateTime(text) {
  return text
    .replace(/\d{4}\s*年(?:\s*\d{1,2}\s*月)?(?:\s*\d{1,2}\s*[日号])?/g, blank)
    .replace(/\d{1,2}\s*月\s*\d{1,2}\s*[日号]/g, blank)
    .replace(/\d{1,2}\s*月/g, blank)
    .replace(/\d{1,2}\s*[日号]/g, blank)
    .replace(/\d{1,2}\s*[点时:：]\s*\d{0,2}\s*(?:分|半)?/g, blank)
    .replace(/(?:周|星期)[一二三四五六日天]/g, blank)
    .replace(/(?:上午|下午|中午|晚上|早上|凌晨|夜里)\s*[零〇一二两三四五六七八九十]{1,3}\s*点(?:\s*[零〇一二两三四五六七八九十\d]{1,2}\s*分?)?/g, blank)
    .replace(/[零〇一二两三四五六七八九十]{1,3}\s*点(?:半|钟|整)/g, blank);
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* 金额                                                                 */
/* ------------------------------------------------------------------ */

/**
 * 从一句话里找金额。优先带「块 / 元」的说法，其次才是裸数字。
 * 返回 { amount, raw }，raw 用于从备注里删掉这段金额。
 */
export function extractAmount(input) {
  const text = normalizeText(input);
  if (!text) return null;
  const masked = maskDateTime(text);
  let m;

  // 38 块 5 / 38 元 5 角
  m = masked.match(/(\d+(?:\.\d{1,2})?)\s*(?:块|元|圆)\s*([0-9一二两三四五六七八九])\s*(?:毛|角)?\s*(?:钱)?/);
  if (m) {
    return { amount: round2(Number(m[1]) + digitValue(m[2]) / 10), raw: m[0] };
  }

  // 三十八块五 / 十五元八毛
  m = masked.match(new RegExp(`(${CN_CLASS}{1,12})\\s*(?:块|元|圆)\\s*([0-9一二两三四五六七八九])\\s*(?:毛|角)?\\s*(?:钱)?`));
  if (m) {
    const major = cnToNumber(m[1]);
    if (major !== null) {
      return { amount: round2(major + digitValue(m[2]) / 10), raw: m[0] };
    }
  }

  // 三块半 / 38 元半
  m = masked.match(new RegExp(`(\\d+(?:\\.\\d+)?|${CN_CLASS}{1,12})\\s*(?:块|元|圆)\\s*半`));
  if (m) {
    const major = /^\d/.test(m[1]) ? Number(m[1]) : cnToNumber(m[1]);
    if (major !== null && Number.isFinite(major)) {
      return { amount: round2(major + 0.5), raw: m[0] };
    }
  }

  // 三十八点五
  m = masked.match(new RegExp(`(${CN_CLASS}{1,8})\\s*点\\s*([0-9${CN_DIGITS}]{1,2})`));
  if (m) {
    const major = cnToNumber(m[1]);
    const decimals = Array.from(m[2]).map(digitValue).join('');
    if (major !== null && decimals) {
      return { amount: round2(Number(`${major}.${decimals}`)), raw: m[0] };
    }
  }

  // 38 块 / 38.5 元 / 38 人民币
  m = masked.match(/(\d+(?:\.\d{1,2})?)\s*(?:块钱|块|元|圆|rmb|人民币)/i);
  if (m) {
    return { amount: round2(Number(m[1])), raw: m[0] };
  }

  // 三十八块
  m = masked.match(new RegExp(`(${CN_CLASS}{1,12})\\s*(?:块钱|块|元|圆)`));
  if (m) {
    const amount = cnToNumber(m[1]);
    if (amount !== null) return { amount: round2(amount), raw: m[0] };
  }

  // 五毛 / 五角
  m = masked.match(/([0-9一二两三四五六七八九])\s*(?:毛|角)\s*(?:钱)?/);
  if (m) {
    return { amount: round2(digitValue(m[1]) / 10), raw: m[0] };
  }

  // 裸数字：取最后一个看起来像价格的数字（「买了 2 斤苹果 15」取 15）
  const arabicNumbers = [...masked.matchAll(/(?<![\d.])\d+(?:\.\d{1,2})?(?![\d.])/g)];
  for (let i = arabicNumbers.length - 1; i >= 0; i -= 1) {
    const hit = arabicNumbers[i];
    const after = masked.slice(hit.index + hit[0].length);
    if (/^\s*(?:个|杯|斤|公斤|克|人|份|张|只|件|岁|月|日|号|年|点|分|秒|次|天|周|瓶|包|盒|袋|串|碗|双|套|台|本|支|根|颗|粒|箱|桶|升|米|公里|km|g|kg)/i.test(after)) {
      continue;
    }
    const amount = Number(hit[0]);
    if (Number.isFinite(amount) && amount > 0 && amount < 1e8) {
      return { amount: round2(amount), raw: hit[0] };
    }
  }

  // 裸中文数字：只接受出现在句尾的（「午饭三十八」）。
  const cnNumbers = [...masked.matchAll(new RegExp(`${CN_CLASS}+`, 'g'))];
  for (let i = cnNumbers.length - 1; i >= 0; i -= 1) {
    const hit = cnNumbers[i];
    const after = masked.slice(hit.index + hit[0].length).trim();
    if (after && !/^(?:块钱|块|元|圆|钱|毛|角|分|整|左右|吧|呀|啊|呢|了|哦|嘛)+$/.test(after)) continue;
    const before = masked.slice(0, hit.index).trim();
    if (/[年月日号点周星期]$/.test(before)) continue;
    if (/^(?:第|星期|周)/.test(hit[0])) continue;
    const amount = cnToNumber(hit[0]);
    if (amount !== null && amount > 0 && amount < 1e8) {
      return { amount: round2(amount), raw: hit[0] };
    }
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* 日期 / 类型 / 分类 / 账户                                            */
/* ------------------------------------------------------------------ */

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function toISODate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function weekdayIndex(ch) {
  const map = { 一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 日: 6, 天: 6 };
  return map[ch] ?? -1;
}

export function detectDate(input, now = new Date()) {
  const text = normalizeText(input);
  const today = startOfDay(now);
  const d = new Date(today);
  let m;

  if (/大前天/.test(text)) {
    d.setDate(d.getDate() - 3);
    return toISODate(d);
  }
  if (/前天/.test(text)) {
    d.setDate(d.getDate() - 2);
    return toISODate(d);
  }
  if (/(昨天|昨日)/.test(text)) {
    d.setDate(d.getDate() - 1);
    return toISODate(d);
  }
  if (/(今天|今日)/.test(text)) {
    return toISODate(d);
  }

  m = text.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/);
  if (m) {
    d.setFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return toISODate(d);
  }

  m = text.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  if (m) {
    d.setMonth(Number(m[1]) - 1, Number(m[2]));
    if (d > today) d.setFullYear(d.getFullYear() - 1);
    return toISODate(d);
  }

  m = text.match(/上(?:个)?月\s*(\d{1,2})\s*[日号]/);
  if (m) {
    d.setDate(1);
    d.setMonth(d.getMonth() - 1, Number(m[1]));
    return toISODate(d);
  }

  m = text.match(/上周\s*([一二三四五六日天])/);
  if (m) {
    const idx = weekdayIndex(m[1]);
    if (idx >= 0) {
      const mondayOffset = (today.getDay() + 6) % 7;
      const monday = new Date(today);
      monday.setDate(today.getDate() - mondayOffset - 7);
      monday.setDate(monday.getDate() + idx);
      return toISODate(monday);
    }
  }

  m = text.match(/(?:本周|这周|周|星期)\s*([一二三四五六日天])/);
  if (m) {
    const idx = weekdayIndex(m[1]);
    if (idx >= 0) {
      const mondayOffset = (today.getDay() + 6) % 7;
      const monday = new Date(today);
      monday.setDate(today.getDate() - mondayOffset);
      monday.setDate(monday.getDate() + idx);
      if (monday > today) monday.setDate(monday.getDate() - 7);
      return toISODate(monday);
    }
  }

  m = text.match(/(\d{1,2})\s*[日号]/);
  if (m) {
    const day = Number(m[1]);
    const candidate = new Date(today.getFullYear(), today.getMonth(), day);
    if (candidate > today) candidate.setMonth(candidate.getMonth() - 1);
    return toISODate(candidate);
  }

  return toISODate(today);
}

const INCOME_SIGNALS = [
  [/(工资|薪水|薪资|月薪|底薪|发薪)/, 6],
  [/(年终奖|奖金|提成|绩效|奖励)/, 5],
  [/(报销|退款|退钱|退货|返现)/, 6],
  [/(利息|收益|股息|分红)/, 5],
  [/(兼职|外快|副业|稿费|接单|私活|佣金)/, 5],
  [/(卖|出售|转让|变现|中奖)/, 3],
  [/(收到|收了|进账|到账|入账|打款|转入)/, 2],
  [/(红包|礼金|压岁钱)/, 2],
  [/(补贴|津贴)/, 3],
  [/(收入|赚了|挣了|收租|收房租)/, 3],
];

const EXPENSE_SIGNALS = [
  [/(花了|花掉|花费|支付|付了|付款|消费|支出|用了|缴费|交了|缴了|充值|还款|还贷|捐款)/, 3],
  [/(买|购|下单|点外卖|打车|加油|停车|请客|吃|喝|住|租|交|缴)/, 1.5],
  [/(给.*(红包|钱|转账)|发.*红包|红包.*(给|支出))/, 8],
  // 只说「红包 200」时更像是在发红包；收到/收了会另外加分，不会被这条压过去。
  [/(红包|礼金|压岁钱)/, 2],
];

export function detectType(input) {
  const text = normalizeText(input);
  let income = 0;
  let expense = 0;
  for (const [re, weight] of INCOME_SIGNALS) if (re.test(text)) income += weight;
  for (const [re, weight] of EXPENSE_SIGNALS) if (re.test(text)) expense += weight;
  if (/(收.*红包|红包.*(收到|收了))/.test(text)) income += 8;
  return income > expense ? 'income' : 'expense';
}

function keywordScore(text, keyword) {
  if (!keyword) return 0;
  let count = 0;
  let from = 0;
  while (from < text.length) {
    const idx = text.indexOf(keyword, from);
    if (idx === -1) break;
    count += 1;
    from = idx + keyword.length;
  }
  if (!count) return 0;
  return count * (keyword.length * 2 + (keyword.length > 1 ? 1 : 0));
}

export function detectCategory(input, type) {
  const text = normalizeText(input);
  const pool = categoriesFor(type);
  let best = null;
  let bestScore = 0;
  for (const cat of pool) {
    let score = 0;
    for (const kw of cat.keywords) score += keywordScore(text, kw);
    if (score > bestScore) {
      best = cat;
      bestScore = score;
    }
  }
  return best || pool[pool.length - 1];
}

export function detectAccount(input, fallback = '微信') {
  const text = normalizeText(input);
  if (/(信用卡|白条)/.test(text)) return '信用卡';
  if (/(微信|零钱|wechat)/i.test(text)) return '微信';
  if (/(支付宝|花呗|余额宝)/.test(text)) return '支付宝';
  if (/(现金)/.test(text)) return '现金';
  if (/(银行卡|储蓄卡|借记卡|工行|建行|招行|农行|中行|交行|邮储|银行)/.test(text)) return '银行卡';
  return ACCOUNTS.includes(fallback) ? fallback : '微信';
}

function tidyNote(text) {
  return normalizeText(text)
    .replace(/(?:帮我|麻烦你?|请)?(?:记一笔|记一下|记个账|记账|记录一下|记下来|记上)/g, ' ')
    .replace(/(?:一共|总共|合计|总计|统共|大概|大约|差不多|左右)/g, ' ')
    .replace(/[，,、。.！!？?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanNote(text, amountRaw, category) {
  let note = normalizeText(text);
  if (amountRaw) note = note.replace(amountRaw, ' ');
  note = note
    .replace(/(?:今天|今日|昨天|昨日|前天|大前天|明天|上午|下午|中午|晚上|早上|凌晨|刚才|刚刚)/g, ' ')
    .replace(/(?:帮我|麻烦你?|请)?(?:记一笔|记一下|记个账|记账|记录一下|记下来|记上)/g, ' ')
    .replace(/(?:用|通过)?(?:微信|支付宝|现金|银行卡|信用卡|花呗)(?:支付|付款|付|刷|转账)?/g, ' ')
    .replace(/(?:一共|总共|合计|总计|统共|大概|大约|差不多|左右|整|块钱|块|元|圆|人民币|rmb)/gi, ' ')
    .replace(/\d{4}\s*年|\d{1,2}\s*月\s*\d{1,2}\s*[日号]?|\d{1,2}\s*[日号]/g, ' ')
    .replace(/(?:周|星期)[一二三四五六日天]/g, ' ')
    .replace(/(花了|花掉|支付了|付了|付款|消费了|用了|收到|收了|进账|到账|入账|支出|收入)\s*$/g, ' ')
    .replace(/^[我你在用把将了，,、。.！!？?\s]+/g, ' ')
    .replace(/[的了着过，,、。.！!？?\s]+$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return note.slice(0, 40) || category.name;
}

/* ------------------------------------------------------------------ */
/* 主入口                                                               */
/* ------------------------------------------------------------------ */

export function parseEntry(input, { now = new Date(), defaultAccount = '微信' } = {}) {
  const text = normalizeText(input);
  if (!text) return null;
  const amountInfo = extractAmount(text);
  const date = detectDate(text, now);
  const type = detectType(text);
  const category = detectCategory(text, type);
  const account = detectAccount(text, defaultAccount);
  const note = cleanNote(text, amountInfo?.raw || null, category);
  return {
    type,
    amount: amountInfo ? amountInfo.amount : null,
    category: category.id,
    note,
    account,
    date,
    raw: text,
  };
}

/**
 * 一句话可以记多笔：「午饭 38，打车 26，还有一杯奶茶 12」。
 * 没有金额的短句会拼到下一句里，避免「和同事吃饭，花了 120」丢上下文。
 */
function splitAdjacentAmounts(segment) {
  if (!extractAmount(segment)) return [segment];

  let splitIndex = -1;
  for (const hint of ADJACENT_HINTS) {
    let from = 1;
    while (from < segment.length) {
      const index = segment.indexOf(hint, from);
      if (index === -1) break;
      if (splitIndex !== -1 && index >= splitIndex) break;
      const before = segment.slice(0, index).trim();
      const after = segment.slice(index).trim();
      if (before && after && extractAmount(before) && extractAmount(after)) {
        splitIndex = index;
        break;
      }
      from = index + hint.length;
    }
  }

  if (splitIndex > 0) {
    const before = segment.slice(0, splitIndex).trim();
    const after = segment.slice(splitIndex).trim();
    return [before, ...splitAdjacentAmounts(after)];
  }
  return [segment];
}

export function parseText(input, options = {}) {
  const text = normalizeText(input);
  if (!text) return [];

  let parts = text.split(/[，,；;。！!？?\n]+/).map((s) => s.trim()).filter(Boolean);
  const expanded = [];
  for (const part of parts) {
    const sub = part.split(/(?:然后|还有|另外|再加上|以及)/).map((s) => s.trim()).filter(Boolean);
    for (const piece of sub) expanded.push(...splitAdjacentAmounts(piece));
  }
  parts = expanded.length ? expanded : [text];

  const results = [];
  let pending = '';

  for (const part of parts) {
    if (/^(谢谢|好的|嗯|对|没错|可以|行|ok)$/i.test(part)) continue;
    if (results.length && /^(一共|总共|合计|总计|统共)/.test(part)) continue;

    if (!extractAmount(part)) {
      pending = [pending, part].filter(Boolean).join('，');
      continue;
    }

    const combined = pending ? `${pending}，${part}` : part;
    const entry = parseEntry(combined, options);
    if (entry) results.push(entry);
    pending = '';
  }

  if (pending) {
    if (results.length) {
      const last = results[results.length - 1];
      const accountExplicit = /(微信|支付宝|现金|银行卡|信用卡|花呗)/.test(pending);
      const dateExplicit = /(今天|昨日|昨天|前天|大前天|\d{1,2}\s*月\s*\d{1,2}\s*[日号]|(?:周|星期)[一二三四五六日天])/.test(pending);
      if (accountExplicit || dateExplicit) {
        // 「午饭 38，用支付宝」「午饭 38，昨天」这种把账户/日期单独说在后面的情况，
        // 应该补到上一笔上，而不是变成备注。
        const modifier = parseEntry(pending, options);
        if (accountExplicit) results.forEach((result) => { result.account = modifier.account; });
        if (dateExplicit) results.forEach((result) => { result.date = modifier.date; });
      }
      const remainder = pending
        .replace(/(?:用|通过)?(?:微信|支付宝|现金|银行卡|信用卡|花呗)(?:支付|付款|付|刷|转账)?/g, ' ')
        .replace(/(?:今天|今日|昨天|昨日|前天|大前天|上午|下午|中午|晚上|早上|凌晨)/g, ' ')
        .replace(/\d{4}\s*年|\d{1,2}\s*月\s*\d{1,2}\s*[日号]?|\d{1,2}\s*[日号]/g, ' ')
        .replace(/(?:周|星期)[一二三四五六日天]/g, ' ')
        .trim();
      if (remainder) {
        last.note = tidyNote(`${last.note} ${remainder}`) || getCategory(last.category).name;
      }
    } else {
      const entry = parseEntry(pending, options);
      if (entry) results.push(entry);
    }
  }

  const withAmount = results.filter((r) => r.amount !== null && r.amount > 0);
  return (withAmount.length ? withAmount : results).slice(0, 8);
}
