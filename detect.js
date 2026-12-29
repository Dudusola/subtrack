// Turns receipt-like emails into subscription candidates.
// Input: [{ from, subject, date: 'YYYY-MM-DD', snippet }]. Pure, so it is tested without Gmail.
import { daysUntil } from './public/core.js';

const RECEIPT = /\b(receipt|invoice|subscription|renew(al|s|ed)?|payment|charged|billed|billing|membership|your plan|trial)\b/i;
const NOISE = /\b(shipped|delivered|delivery|refund(ed)?|password|verify|verification|sign[- ]?in|security alert|webinar|newsletter|% off|sale ends|order #?\d+ (has )?shipped)\b/i;
// Generic payments matching a calendar interval are not proof of a subscription.
const EXPLICIT_RENEWAL = /\b(subscription|renew(?:al|s|ed|ing)?|membership|auto[- ]?renew|recurring (?:payment|charge|billing)|billed every|charged every)\b/i;
const RECURRING = /\b(subscription|renew(al|s|ed)?|membership|plan|monthly|annual|yearly|per month|per year|auto-?pay)\b/i;
const CODES = 'USD|EUR|GBP|NGN|INR|CAD|AUD|JPY|ZAR|KES|GHS|BRL|MXN';
const SYMBOLS = { $: 'USD', US$: 'USD', CA$: 'CAD', A$: 'AUD', '€': 'EUR', '£': 'GBP', '₦': 'NGN', '₹': 'INR', '¥': 'JPY' };
const NUM = '((?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?)(?!\\d|[.,]\\d)';
const AMOUNT = new RegExp(`(US\\$|CA\\$|A\\$|[$€£₦₹¥])\\s?${NUM}|\\b(${CODES})\\s?${NUM}|${NUM}\\s?(${CODES})\\b`, 'g');
// A settled charge is stronger evidence than an amount due, subtotal or listed price.
const PAID = /\b(?:total (?:charged|paid)|amount (?:charged|paid)|charged|paid|billed|payment of)\b[^0-9]{0,24}$/i;
const TOTAL = /\b(?:grand total|total|amount due|amount|price|you pay)\b[^0-9]{0,24}$/i;
const EXCLUDE = /\b(?:subtotal|sub-total|tax|discount|savings|vat)\b[^0-9]{0,24}$/i;

// Full receipts list tax, subtotals and totals; prefer the amount labelled as what was charged.
export function parseAmount(text) {
  const found = [];
  for (const m of text.matchAll(AMOUNT)) {
    const [currency, num] = m[1] ? [SYMBOLS[m[1]], m[2]] : m[3] ? [m[3], m[4]] : [m[6], m[5]];
    const price = Number(num.replace(/,/g, ''));
    if (price > 0 && Number.isFinite(price)) {
      const label = text.slice(Math.max(0, m.index - 40), m.index);
      found.push({ price, currency, rank: PAID.test(label) ? 3 : EXCLUDE.test(label) ? 0 : TOTAL.test(label) ? 2 : 1 });
    }
  }
  const best = found.filter((f) => f.rank > 0).sort((a, b) => b.rank - a.rank)[0];
  return best ? { price: best.price, currency: best.currency } : null;
}

// Groups mail by the sender's registrable domain, so billing.x.com and x.com are one merchant.
export function merchant(from) {
  const email = (/<([^>]+)>/.exec(from)?.[1] || from).trim().toLowerCase();
  const labels = email.split('@')[1]?.split('.') || [];
  const take = labels.length > 2 && labels.at(-2).length <= 3 && labels.at(-1).length === 2 ? 3 : 2; // co.uk, com.ng
  const key = labels.slice(-take).join('.');
  const display = (/^\s*"?([^"<]+?)"?\s*</.exec(from)?.[1] || '')
    .replace(/\b(receipts?|billing|payments?|team|support|no-?reply|notifications?|accounts?|invoices?)\b/gi, '')
    .replace(/\s+(via|from)\s+.*$/i, '')
    .replace(/[\s,|·-]+$/, '')
    .trim();
  const fallback = labels.at(-take) || key;
  return { key, name: display || fallback.charAt(0).toUpperCase() + fallback.slice(1) };
}

function cycleFromGaps(dates) {
  if (dates.length < 2) return null;
  const gaps = dates.slice(1).map((d, i) => daysUntil(d, dates[i])).sort((a, b) => a - b);
  const g = gaps[Math.floor(gaps.length / 2)];
  if (g >= 5 && g <= 10) return 'weekly';
  if (g >= 25 && g <= 35) return 'monthly';
  if (g >= 330 && g <= 400) return 'yearly';
  return null;
}

function cycleFromText(text) {
  if (/\b(annual(ly)?|yearly|per year|\/\s?yr|\/\s?year|12 months)\b/i.test(text)) return 'yearly';
  if (/\b(weekly|per week|\/\s?wk)\b/i.test(text)) return 'weekly';
  if (/\b(monthly|per month|\/\s?mo(nth)?)\b/i.test(text)) return 'monthly';
  return null;
}

export function detect(messages) {
  const groups = new Map();
  for (const msg of messages) {
    const text = `${msg.subject} ${msg.snippet}`;
    if (!RECEIPT.test(text) || NOISE.test(text)) continue;
    const { key, name } = merchant(msg.from);
    if (!key) continue;
    // A provider can sell several distinct products; identify explicit ChatGPT plan names.
    const product = key === 'openai.com' && /\bChatGPT (?:Plus|Pro|Go|Business|Team)\b/i.exec(text)?.[0];
    const groupKey = product ? key + ':' + product.toLowerCase() : key;
    const g = groups.get(groupKey) || { key: groupKey, name: product || name, charges: [], text: '' };
    const amount = parseAmount(text);
    if (amount) g.charges.push({ ...amount, date: msg.date, subject: msg.subject });
    g.text += ' ' + text;
    groups.set(groupKey, g);
  }

  const found = [];
  for (const g of groups.values()) {
    if (!g.charges.length) continue;
    g.charges.sort((a, b) => a.date.localeCompare(b.date));
    // Receipt + "payment received" for one charge arrive days apart; count each billing once.
    const dates = g.charges.map((c) => c.date).filter((d, i, all) => i === 0 || daysUntil(d, all[i - 1]) > 3);
    const last = g.charges.at(-1);
    let cycle = cycleFromGaps(dates);
    const explicit = EXPLICIT_RENEWAL.test(g.text);
    // A two-date gap is weak evidence, and even many ordinary payments can coincide.
    let confidence = explicit ? (dates.length >= 3 ? 'high' : 'medium') : 'low';
    if (!cycle) {
      cycle = cycleFromText(g.text);
      confidence = explicit ? 'medium' : 'low';
    }
    if (!cycle && RECURRING.test(g.text)) {
      cycle = 'monthly';
      confidence = 'low';
    }
    if (!cycle) continue;
    found.push({
      key: g.key,
      name: g.name,
      price: last.price,
      currency: last.currency,
      cycle,
      start: last.date,
      category: '',
      confidence,
      receipts: dates.length,
      lastSubject: last.subject.slice(0, 120),
    });
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return found.sort((a, b) => rank[a.confidence] - rank[b.confidence] || b.receipts - a.receipts);
}
