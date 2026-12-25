const { test } = require("node:test");
const assert = require("node:assert/strict");

test("eligible sales accounts are W&V credit accounts", async () => {
  const { eligibleSalesAccounts } = await import("./salesAccounts.mjs");
  const accounts = [
    { id: 1, category: "W&V", normalSide: "credit", externalRequired: false },
    { id: 2, category: "W&V", normalSide: "debit", externalRequired: false },
    { id: 3, category: "BALANS", normalSide: "credit", externalRequired: false },
    { id: 4, category: "W&V", normalSide: "credit", externalRequired: true },
  ];

  assert.deepEqual(eligibleSalesAccounts(accounts).map((account) => account.id), [1, 4]);
});
