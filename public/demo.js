// A deliberately isolated, in-memory demo. No cookies, real inbox or account writes.
import { addDays, validSubs } from './core.js';

export function createDemo(today) {
  let subs = validSubs([
    { id: 'demo-1', name: 'Music Plus', price: 1900, currency: 'NGN', cycle: 'monthly', start: addDays(today, 2), category: 'Entertainment' },
    { id: 'demo-2', name: 'Cloud Storage', price: 2400, currency: 'NGN', cycle: 'monthly', start: addDays(today, 7), category: 'Utilities' },
    { id: 'demo-3', name: 'Design Studio', price: 5500, currency: 'NGN', cycle: 'monthly', start: addDays(today, 15), category: 'Work' },
    { id: 'demo-4', name: 'Study Tools', price: 120, currency: 'USD', cycle: 'yearly', start: addDays(today, 23), category: 'Education' },
    { id: 'demo-5', name: 'News Weekly', price: 750, currency: 'NGN', cycle: 'weekly', start: addDays(today, 4), category: 'Reading' },
  ]);
  let scan = null;
  const copy = (v) => structuredClone(v);
  const list = (data) => {
    const valid = validSubs(Array.isArray(data) ? data : [data]);
    if (!valid.length) throw new Error('Enter a valid subscription.');
    return valid;
  };
  return {
    sampleScan() {
      scan = {
        scanned: 12,
        found: [
          { name: 'Cloud Storage', price: 2800, currency: 'NGN', cycle: 'monthly', start: addDays(today, -23), receipts: 4, confidence: 'high' },
          { name: 'Language Lessons', price: 3200, currency: 'NGN', cycle: 'monthly', start: addDays(today, -13), receipts: 3, confidence: 'high' },
          { name: 'Photo Library', price: 1500, currency: 'NGN', cycle: 'monthly', start: addDays(today, -5), receipts: 1, confidence: 'low' },
        ],
      };
      return copy(scan);
    },
    request(method, path, data) {
      if (method === 'GET' && path === '/api/subs') return copy(subs);
      if (method === 'GET' && path === '/api/scan') return copy(scan);
      if (method === 'DELETE' && path === '/api/scan') { scan = null; return null; }
      if (method === 'POST' && path === '/api/subs') {
        subs.push(...list(data).map((s) => ({ ...s, id: crypto.randomUUID() })));
        return copy(subs);
      }
      const id = /^\/api\/subs\/([\w-]+)$/.exec(path)?.[1];
      if (id && method === 'PUT') {
        if (!subs.some((s) => s.id === id)) throw new Error('Subscription not found.');
        subs = subs.map((s) => s.id === id ? { ...list(data)[0], id } : s);
        return copy(subs);
      }
      if (id && method === 'DELETE') {
        subs = subs.filter((s) => s.id !== id);
        return copy(subs);
      }
      throw new Error('This action is unavailable in the demo. No real account or mailbox is connected.');
    },
  };
}
