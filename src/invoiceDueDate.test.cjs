const { test } = require("node:test");
const assert = require("node:assert/strict");
const helper = import("./invoiceDueDate.mjs");

test("berekent de vervaldatum met de ingestelde betaaltermijn", async () => {
  const { invoiceDueDate } = await helper;
  assert.equal(invoiceDueDate("2026-12-19", 30), "2027-01-18");
  assert.equal(invoiceDueDate("2024-02-28", 1), "2024-02-29");
  assert.equal(invoiceDueDate("2026-03-29", 0), "2026-03-29");
});

test("wijst ongeldige invoer en vervaldata buiten het bereik af", async () => {
  const { invoiceDueDate } = await helper;
  for (const days of [null, "", -1, 1.5, 65536]) {
    assert.throws(() => invoiceDueDate("2026-01-01", days), /betaaltermijn/);
  }
  assert.throws(() => invoiceDueDate("2026-02-30", 30), /factuurdatum/);
  assert.throws(() => invoiceDueDate("9999-12-31", 1), /vervaldatum/);
});
