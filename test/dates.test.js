import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSince, toUnixSeconds } from '../src/dates.js';

const NOW = new Date('2026-03-15T10:30:00Z');

test('parseSince defaults to 7 days before now', () => {
  assert.equal(parseSince(undefined, NOW).toISOString(), '2026-03-08T10:30:00.000Z');
  assert.equal(parseSince('  ', NOW).toISOString(), '2026-03-08T10:30:00.000Z');
  assert.equal(parseSince(undefined, NOW, 30).toISOString(), '2026-02-13T10:30:00.000Z');
});

test('parseSince reads YYYY-MM-DD as midnight UTC', () => {
  assert.equal(parseSince('2026-01-31', NOW).toISOString(), '2026-01-31T00:00:00.000Z');
  assert.equal(parseSince('2024-02-29', NOW).toISOString(), '2024-02-29T00:00:00.000Z');
});

test('parseSince rejects impossible calendar dates', () => {
  for (const bad of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-04-31']) {
    assert.throws(() => parseSince(bad, NOW), /invalid date/, bad);
  }
});

test('parseSince reads relative days', () => {
  assert.equal(parseSince('1d', NOW).toISOString(), '2026-03-14T10:30:00.000Z');
  assert.equal(parseSince('30D', NOW).toISOString(), '2026-02-13T10:30:00.000Z');
  assert.equal(parseSince('0d', NOW).toISOString(), NOW.toISOString());
});

test('parseSince reads today and yesterday', () => {
  assert.equal(parseSince('today', NOW).toISOString(), '2026-03-15T00:00:00.000Z');
  assert.equal(parseSince('Yesterday', NOW).toISOString(), '2026-03-14T00:00:00.000Z');
});

test('parseSince reads ISO timestamps with offsets', () => {
  assert.equal(parseSince('2026-03-01T05:30:00+05:30', NOW).toISOString(), '2026-03-01T00:00:00.000Z');
});

test('parseSince rejects garbage', () => {
  for (const bad of ['last week', '01/02/2026', '2026-1-5', '7', 'd7', '2026-03-01Tnope']) {
    assert.throws(() => parseSince(bad, NOW), /invalid/, bad);
  }
});

test('toUnixSeconds floors to whole seconds', () => {
  assert.equal(toUnixSeconds(new Date('2026-01-01T00:00:00.999Z')), 1767225600);
});
