import { toISODate } from './parser.js';

function dayAgo(now, offset) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
  return d;
}

function createdAt(day, hour, minute = 0) {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).toISOString();
}

export function createDemoEntries(now = new Date()) {
  const rows = [
    [0, 8, 12, 'expense', 'food', 12, '早餐 · 豆浆油条', '微信'],
    [0, 12, 26, 'expense', 'food', 32, '午餐 · 牛肉面', '支付宝'],
    [0, 15, 4, 'expense', 'food', 16.9, '瑞幸咖啡', '微信'],
    [1, 21, 10, 'expense', 'transport', 28.5, '打车回家', '微信'],
    [1, 18, 32, 'expense', 'food', 86.4, '超市 · 买菜和水果', '支付宝'],
    [2, 19, 40, 'expense', 'fun', 78, '电影票 2 张', '微信'],
    [2, 15, 12, 'expense', 'food', 18, '奶茶', '微信'],
    [3, 8, 35, 'expense', 'transport', 6, '地铁', '支付宝'],
    [4, 10, 0, 'expense', 'comm', 100, '话费充值', '支付宝'],
    [5, 20, 18, 'expense', 'shopping', 399, '买了一件外套', '信用卡'],
    [6, 11, 5, 'expense', 'health', 45.8, '药店 · 感冒药', '微信'],
    [7, 9, 30, 'income', 'refund', 320, '报销打车费', '银行卡'],
    [8, 16, 20, 'expense', 'social', 260, '给妈妈买礼物', '微信'],
    [9, 9, 0, 'income', 'salary', 15800, '工资', '银行卡'],
    [10, 10, 0, 'expense', 'home', 2800, '房租', '银行卡'],
    [12, 19, 45, 'expense', 'fun', 299, '健身房月卡', '微信'],
    [13, 14, 8, 'income', 'gift', 200, '朋友生日红包', '微信'],
    [14, 21, 15, 'expense', 'study', 89, '买书 · 两本', '支付宝'],
    [16, 10, 0, 'income', 'invest', 86.2, '理财收益', '银行卡'],
    [18, 9, 20, 'expense', 'home', 126.5, '电费', '支付宝'],
  ];

  return rows.map(([offset, hour, minute, type, category, amount, note, account]) => {
    const day = dayAgo(now, offset);
    return {
      type,
      category,
      amount,
      note,
      account,
      date: toISODate(day),
      createdAt: createdAt(day, hour, minute),
      source: 'manual',
    };
  });
}
