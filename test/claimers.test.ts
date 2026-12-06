import { test } from 'node:test';
import assert from 'node:assert/strict';
import { btcAddress } from '../scripts/claimers/lib';

// HEX claim flags: bit 1 compressed key, bit 2 P2WPKH-in-P2SH, bit 3 bech32

test('a legacy claim becomes a 1… address', () => {
  // The genesis block's address
  assert.equal(btcAddress('0x62e907b15cbf27d5425399ebf6f0fb50ebb88f18', 0), '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa');
});

test('a bech32 claim becomes a bc1q… address', () => {
  // BIP173's example for this key hash
  assert.equal(btcAddress('0x751e76e8199196d454941c45d1b3a323f1433bd6', 0b1010), 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4');
});

test('a P2SH-wrapped claim becomes a 3… address, and leading zero bytes survive', () => {
  assert.match(btcAddress('0x751e76e8199196d454941c45d1b3a323f1433bd6', 0b0110), /^3[1-9A-HJ-NP-Za-km-z]{33}$/);
  assert.match(btcAddress('0x0000000000000000000000000000000000000000', 0), /^1111111111111111111114oLvT2$/);
});
