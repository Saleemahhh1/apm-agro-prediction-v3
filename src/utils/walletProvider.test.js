import test from "node:test";
import assert from "node:assert/strict";
import { assertActiveWallet, setSelectedWalletProvider } from "./walletProvider.js";

const WALLET_A = "0x1111111111111111111111111111111111111111";
const WALLET_B = "0x2222222222222222222222222222222222222222";

test("active wallet guard accepts the expected connected account", async () => {
  setSelectedWalletProvider({ request: async ({ method }) => {
    assert.equal(method, "eth_accounts");
    return [WALLET_A];
  }});
  assert.equal(await assertActiveWallet(WALLET_A), WALLET_A);
});

test("active wallet guard rejects a changed account", async () => {
  setSelectedWalletProvider({ request: async () => [WALLET_B] });
  await assert.rejects(() => assertActiveWallet(WALLET_A), /Wallet changed during this operation/);
});

test("active wallet guard rejects a disconnected or unavailable provider", async () => {
  setSelectedWalletProvider(null);
  await assert.rejects(() => assertActiveWallet(WALLET_A), /active wallet provider is unavailable/);
  setSelectedWalletProvider({ request: async () => [] });
  await assert.rejects(() => assertActiveWallet(WALLET_A), /Wallet changed during this operation/);
  setSelectedWalletProvider(null);
});
