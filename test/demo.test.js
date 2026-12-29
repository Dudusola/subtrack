import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemo } from '../public/demo.js';

test('demo allows local create, edit, and delete without leaking between sessions', () => {
  const a = createDemo('2026-12-29');
  const b = createDemo('2026-12-29');
  assert.equal(a.request('GET', '/api/subs').length, 5);
  const rows = a.request('POST', '/api/subs', { name: 'Sample', price: 35, currency: 'USD', cycle: 'monthly', start: '2027-01-05' });
  const sub = rows.at(-1);
  assert.equal(rows.length, 6);
  assert.equal(a.request('PUT', '/api/subs/' + sub.id, { ...sub, price: 50 }).at(-1).price, 50);
  assert.equal(a.request('DELETE', '/api/subs/' + sub.id).length, 5);
  assert.equal(b.request('GET', '/api/subs').length, 5);
  assert.throws(() => a.request('POST', '/api/scan/imap', {}), /unavailable/);
});

test('sample scan is reproducible and can be dismissed', () => {
  const a = createDemo('2026-12-29');
  assert.equal(a.request('GET', '/api/scan'), null);
  const sample = a.sampleScan();
  assert.equal(sample.found.length, 3);
  assert.equal(sample.found[0].price, 2800);
  assert.deepEqual(a.request('GET', '/api/scan'), sample);
  a.request('DELETE', '/api/scan');
  assert.equal(a.request('GET', '/api/scan'), null);
});
