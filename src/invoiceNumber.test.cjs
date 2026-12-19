const { test } = require("node:test");
const assert = require("node:assert/strict");
const helper = import("./invoiceNumber.mjs");

test("start bij het ingestelde nummer met het jaar van de factuurdatum", async () => {
  const { nextInvoiceNumber } = await helper;
  assert.equal(nextInvoiceNumber("2026-04-18", 111, []), "26-111");
  assert.equal(nextInvoiceNumber("2027-01-01", 1, []), "27-001");
});

test("telt verder na bestaande en oudere viercijferige nummers van hetzelfde jaar", async () => {
  const { nextInvoiceNumber } = await helper;
  const numbers = ["26-117", "26-160", "2026-159", "27-999", "anders"];
  assert.equal(nextInvoiceNumber("2026-12-01", 111, numbers), "26-161");
  assert.equal(nextInvoiceNumber("2027-01-01", 111, numbers), "27-1000");
  assert.equal(nextInvoiceNumber("2026-12-01", 200, numbers), "26-200");
  assert.equal(nextInvoiceNumber("2026-12-01", 1, ["2026-170"]), "26-171");
});

test("wijst ongeldige datums en startnummers af", async () => {
  const { nextInvoiceNumber } = await helper;
  assert.throws(() => nextInvoiceNumber("2026-02-30", 1, []), /factuurdatum/);
  assert.throws(() => nextInvoiceNumber("", 1, []), /factuurdatum/);
  assert.throws(() => nextInvoiceNumber("2026-01-01", 0, []), /startfactuurnummer/);
});
