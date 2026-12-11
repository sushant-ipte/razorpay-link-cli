import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMinor, grossUp, toMinorUnits } from '../src/fee.js';

test('toMinorUnits converts major units to integer minor units', () => {
  assert.equal(toMinorUnits('499'), 49900);
  assert.equal(toMinorUnits('499.5'), 49950);
  assert.equal(toMinorUnits('0.07'), 7);
  assert.equal(toMinorUnits(12), 1200);
});

test('toMinorUnits rejects bad input', () => {
  for (const bad of ['', 'abc', '-5', '1.234', '1e3', '1,000']) {
    assert.throws(() => toMinorUnits(bad), /invalid amount/, bad);
  }
});

test('formatMinor drops .00 and pads paise', () => {
  assert.equal(formatMinor(49900), '499');
  assert.equal(formatMinor(49905), '499.05');
  assert.equal(formatMinor(-150), '-1.50');
});

test('grossUp with default 2% + 18% tax rounds up to a whole unit', () => {
  // 2999 / (1 - 0.02 * 1.18) = 3071.48... -> 3072
  assert.deepEqual(grossUp(299900), { gross: 307200, fee: 7300 });
  // 1000 / 0.9764 = 1024.17... -> 1025
  assert.deepEqual(grossUp(100000), { gross: 102500, fee: 2500 });
});

test('grossUp: merchant always nets at least the requested amount', () => {
  const feeRate = 0.02;
  const feeTaxRate = 0.18;
  for (let net = 100; net <= 2_000_000; net += 7_919) {
    const { gross } = grossUp(net, { feeRate, feeTaxRate, roundTo: 1 });
    const deducted = gross * feeRate * (1 + feeTaxRate);
    assert.ok(gross - deducted >= net - 1e-6, `net ${net} gross ${gross}`);
    // and it is the smallest such gross at unit precision
    const smaller = gross - 1;
    assert.ok(smaller - smaller * feeRate * (1 + feeTaxRate) < net, `net ${net} not minimal`);
  }
});

test('grossUp does not overshoot when the division is exact', () => {
  // 10% fee, no tax: 900 / 0.9 = 1000 exactly, must stay 1000 not 1001
  assert.deepEqual(grossUp(90000, { feeRate: 0.1, feeTaxRate: 0, roundTo: 1 }), { gross: 100000, fee: 10000 });
});

test('grossUp honours custom rates and rounding', () => {
  // 3% fee, 18% tax: 500 / (1 - 0.0354) = 518.35 -> 518.35 at paise precision
  assert.deepEqual(grossUp(50000, { feeRate: 0.03, roundTo: 1 }), { gross: 51835, fee: 1835 });
  assert.deepEqual(grossUp(50000, { feeRate: 0.03, roundTo: 1000 }), { gross: 52000, fee: 2000 });
});

test('grossUp with zero fee is a no-op', () => {
  assert.deepEqual(grossUp(12345, { feeRate: 0 }), { gross: 12345, fee: 0 });
});

test('grossUp validates its inputs', () => {
  assert.throws(() => grossUp(0), /positive integer/);
  assert.throws(() => grossUp(10.5), /positive integer/);
  assert.throws(() => grossUp(100, { feeRate: 1 }), /fee rate/);
  assert.throws(() => grossUp(100, { feeRate: -0.1 }), /fee rate/);
  assert.throws(() => grossUp(100, { feeRate: 0.9, feeTaxRate: 0.2 }), /below 100%/);
  assert.throws(() => grossUp(100, { roundTo: 0 }), /roundTo/);
});
