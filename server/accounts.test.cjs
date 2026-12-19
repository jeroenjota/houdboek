const { test } = require("node:test");
const assert = require("node:assert/strict");

test("standaard btw-verzamel- en verrekenrekeningen zijn balansrekeningen", async () => {
  const { dutchLedgerAccounts } = await import("./accounts.js");
  for (const code of ["BTWX", "BTWV"]) {
    const account = dutchLedgerAccounts.find((item) => item[0] === code);
    assert.deepEqual(account.slice(2, 6), ["BALANS", "credit", "Passiva", 0]);
  }
});
