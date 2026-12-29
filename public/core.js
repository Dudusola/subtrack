// Pure logic: dates are 'YYYY-MM-DD' strings handled in UTC so time zones never shift a day.

export const CYCLES = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 };

const parse = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m: m - 1, d };
};
const fmt = (date) => date.toISOString().slice(0, 10);

// nth renewal after the anchor date; monthly/yearly clamp to month end (Jan 31 -> Feb 28 -> Mar 31).
export function nthRenewal(start, cycle, n) {
  const { y, m, d } = parse(start);
  if (cycle === 'weekly') return fmt(new Date(Date.UTC(y, m, d + 7 * n)));
  const months = m + n * (cycle === 'yearly' ? 12 : 1);
  const lastDay = new Date(Date.UTC(y, months + 1, 0)).getUTCDate();
  return fmt(new Date(Date.UTC(y, months, Math.min(d, lastDay))));
}

// First renewal on or after `today`.
export function nextRenewal(start, cycle, today) {
  let n = 0;
  while (nthRenewal(start, cycle, n) < today) n++;
  return nthRenewal(start, cycle, n);
}

export const daysUntil = (date, today) =>
  Math.round((Date.parse(date) - Date.parse(today)) / 86400000);

export const monthlyCost = (sub) => sub.price * CYCLES[sub.cycle];

// Totals per currency; we never convert currencies, so mixed lists stay honest.
export function totals(subs) {
  const out = {};
  for (const s of subs) out[s.currency] = (out[s.currency] || 0) + monthlyCost(s);
  return out;
}

export function money(amount, currency) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const esc = (s) => String(s).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');

// One recurring all-day event per subscription with an alarm `remindDays` before each renewal.
export function toICS(subs, remindDays = 3) {
  const freq = { weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' };
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const events = subs.map((s) => {
    const day = s.start.replace(/-/g, '');
    // RFC 5545 skips months without that day (e.g. the 31st); BYMONTHDAY=-1 keeps month-end bills on track.
    const rule = s.cycle === 'monthly' && parse(s.start).d > 28 ? 'FREQ=MONTHLY;BYMONTHDAY=-1' : `FREQ=${freq[s.cycle]}`;
    return [
      'BEGIN:VEVENT',
      `UID:${s.id}@subtrack`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day}`,
      `RRULE:${rule}`,
      `SUMMARY:${esc(`${s.name} renews (${money(s.price, s.currency)})`)}`,
      ...(s.trial ? [`DESCRIPTION:${esc(`Free trial ends ${s.start}. Cancel before then if you don't want to pay.`)}`] : []),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(`${s.name} renews in ${remindDays} days`)}`,
      `TRIGGER:-P${remindDays}D`,
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n');
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//subtrack//EN', ...events, 'END:VCALENDAR', ''].join('\r\n');
}

export const addDays = (date, n) => fmt(new Date(Date.parse(date) + n * 86400000));

// Every charge in [today, today + days), soonest first.
export function upcoming(subs, today, days) {
  const end = addDays(today, days);
  const out = [];
  for (const s of subs) {
    let n = 0;
    while (nthRenewal(s.start, s.cycle, n) < today) n++;
    for (let d; (d = nthRenewal(s.start, s.cycle, n)) < end; n++) out.push({ sub: s, date: d });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.sub.name.localeCompare(b.sub.name));
}

// Projected spend per calendar month, current month first, in one currency.
export function projection(subs, today, months, currency) {
  const { y, m } = parse(today);
  const buckets = Array.from({ length: months }, (_, i) => ({ month: fmt(new Date(Date.UTC(y, m + i, 1))).slice(0, 7), total: 0 }));
  const end = fmt(new Date(Date.UTC(y, m + months, 1)));
  for (const { sub, date } of upcoming(subs.filter((s) => s.currency === currency), today, daysUntil(end, today))) {
    buckets.find((b) => b.month === date.slice(0, 7)).total += sub.price;
  }
  return buckets;
}

// Trust boundary: anything from a client or a backup file goes through here.
export function validSubs(data) {
  if (!Array.isArray(data)) throw new Error('Expected a JSON array of subscriptions');
  return data.filter(
    (s) =>
      s && typeof s.name === 'string' && s.name.trim() && s.name.length <= 80 &&
      Number.isFinite(s.price) && s.price >= 0 && s.price < 1e9 &&
      s.cycle in CYCLES &&
      /^\d{4}-\d{2}-\d{2}$/.test(s.start) && !Number.isNaN(Date.parse(s.start)) &&
      /^[A-Z]{3}$/.test(s.currency)
  ).map((s) => ({
    id: String(s.id || crypto.randomUUID()),
    name: s.name.trim(),
    price: Math.round(s.price * 100) / 100,
    currency: s.currency,
    cycle: s.cycle,
    start: s.start,
    category: typeof s.category === 'string' ? s.category.trim().slice(0, 40) : '',
    trial: s.trial === true || s.trial === 1, // start = the day the trial turns into a paid plan
  }));
}


// Match a scanned merchant to an existing entry conservatively. OpenAI is a
// provider, not a plan: only treat it as a ChatGPT alias when charge details agree.
export function matchTrackedSubscription(subscriptions, candidate) {
  const norm = (name) => String(name).toLowerCase().trim().replace(/[^a-z0-9]+/g, ' ').trim();
  const name = norm(candidate.name);
  if (!name) return null;
  const sameCurrency = subscriptions.filter((s) => s.currency === candidate.currency);
  const exact = sameCurrency.filter((s) => norm(s.name) === name);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const related = sameCurrency.filter((s) => {
    const existing = norm(s.name);
    if ((name === 'openai' && /^chatgpt (plus|pro|go|business|team)$/.test(existing)) ||
        (existing === 'openai' && /^chatgpt (plus|pro|go|business|team)$/.test(name))) {
      return s.cycle === candidate.cycle && Math.abs(s.price - candidate.price) < 0.01;
    }
    // Avoid matching short generic names inside unrelated words.
    return name.length >= 4 && existing.length >= 4 &&
      (existing.startsWith(name + ' ') || name.startsWith(existing + ' '));
  });
  return related.length === 1 ? related[0] : null;
}
