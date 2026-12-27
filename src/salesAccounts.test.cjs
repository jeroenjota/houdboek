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

test("invoice accounts include costs and clearing accounts but exclude debtor and VAT", async () => {
  const { eligibleInvoiceAccounts } = await import("./salesAccounts.mjs");
  const accounts = [
    { id: 1, code: "DEBI", category: "BALANS" },
    { id: 2, code: "BTWX", category: "BALANS" },
    { id: 3, code: "OMZET", category: "W&V" },
    { id: 4, code: "KOTO", category: "W&V" },
    { id: 5, code: "TOUR", category: "BALANS" },
  ];
  assert.deepEqual(eligibleInvoiceAccounts(accounts, "1", 2).map((account) => account.code), [
    "OMZET", "KOTO", "TOUR",
  ]);
  assert.deepEqual(eligibleInvoiceAccounts(accounts, 1, null).map((account) => account.code), [
    "OMZET", "KOTO", "TOUR",
  ]);
});
