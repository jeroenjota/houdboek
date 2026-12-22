const { test } = require("node:test");
const assert = require("node:assert/strict");
const helper = import("./purchaseBookCode.mjs");

test("stelt de volgende C-boekcode voor op basis van alle journaalposten", async () => {
  const { nextPurchaseBookCode } = await helper;
  assert.equal(nextPurchaseBookCode([]), "C01");
  assert.equal(nextPurchaseBookCode([
    { code: "C07" }, { code: " c37 " }, { code: "D98" },
    { code: "C9" }, { code: null }, { code: "C??" },
  ]), "C38");
  assert.equal(nextPurchaseBookCode([{ code: "C99" }]), null);
});
