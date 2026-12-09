import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RateBudget, costOf, isMetered } from '../src/chains/rpcBudget';

test('only Alchemy endpoints are metered', () => {
  assert.ok(isMetered('https://eth-mainnet.g.alchemy.com/v2/key'));
  assert.ok(!isMetered('https://rpc.pulsechain.com'));
});

test('a batch costs the sum of its calls', () => {
  assert.equal(costOf({ method: 'eth_call' }), 26);
  assert.equal(costOf([{ method: 'eth_call' }, { method: 'eth_getLogs' }, { method: 'something_new' }]), 26 + 75 + 26);
});

test('the allowance is spent, refused when short, and refills with time', () => {
  const budget = new RateBudget(100);
  assert.ok(budget.take('a', 60, 0));
  assert.ok(!budget.take('a', 60, 0), 'only 40 left');
  assert.ok(budget.take('a', 40, 0));
  assert.ok(!budget.take('a', 30, 200), 'a fifth of a second gives back 20');
  assert.ok(budget.take('a', 30, 300));
  assert.ok(budget.take('b', 100, 0), 'each key has its own allowance');
});

test('a request larger than the whole allowance goes through when the allowance is full', () => {
  const budget = new RateBudget(100);
  assert.ok(budget.take('a', 500, 0));
  assert.ok(!budget.take('a', 500, 500), 'not until it has refilled');
  assert.ok(budget.take('a', 500, 6000));
});
