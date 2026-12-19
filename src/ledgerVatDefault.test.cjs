const { test } = require("node:test");
const assert = require("node:assert/strict");
const helpers = import("./ledgerVatDefault.mjs");

test("stelt het grootboektarief voor, ook bij nul procent", async () => {
  const { applyLedgerVatDefault } = await helpers;
  const line = { vatRate: "21" };
  applyLedgerVatDefault(line, { defaultVatRate: 0 });
  assert.equal(line.vatRate, "0");
  applyLedgerVatDefault(line, { defaultVatRate: 9 });
  assert.equal(line.vatRate, "9");
});

test("behoudt het tarief zonder standaard en bij een gekozen product", async () => {
  const { applyLedgerVatDefault } = await helpers;
  const line = { vatRate: "21" };
  applyLedgerVatDefault(line, { defaultVatRate: null });
  assert.equal(line.vatRate, "21");
  line.productId = 1;
  applyLedgerVatDefault(line, { defaultVatRate: 9 });
  assert.equal(line.vatRate, "21");
});
