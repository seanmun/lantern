import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact, redactText } from '../src/server/redact';

const SAMPLES = [
  '0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39',
  '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
  'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
  'So11111111111111111111111111111111111111112',
  '0x69c4133bae949a29cff4b0edd4da74e544eed35c7835daccce9c4555492c1b5b',
];

test('addresses and hashes are removed from log text', () => {
  for (const sample of SAMPLES) {
    const out = redactText(`request to https://node.example/address/${sample}?x=1 failed`);
    assert.ok(!out.includes(sample), sample);
    assert.ok(out.includes('node.example'));
  }
});

test('errors and nested objects are redacted, short text is kept', () => {
  const error = new Error(`call revert data=0x70a08231000000000000000000000000${SAMPLES[0].slice(2)}`);
  assert.ok(!String(redact(error)).toLowerCase().includes(SAMPLES[0].slice(2).toLowerCase()));
  assert.deepEqual(redact({ chain: 'ethereum', info: { to: SAMPLES[0] }, n: 3 }), { chain: 'ethereum', info: { to: '[redacted]' }, n: 3 });
  assert.equal(redactText('RPC timed out after 45000ms'), 'RPC timed out after 45000ms');
});
