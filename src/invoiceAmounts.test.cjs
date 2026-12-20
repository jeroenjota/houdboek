const { test } = require("node:test");
const assert = require("node:assert/strict");

const helper = import("./invoiceAmounts.mjs");

test("rounds negative half-cent VAT consistently with the invoice API", async () => {
  const { calculateInvoiceLineAmounts } = await helper;
  const line = calculateInvoiceLineAmounts({
    quantity: 3,
    amount: -7.5,
    vatRate: 21,
  });

  assert.deepEqual(
    { net: line.net, vat: line.vat, gross: line.gross },
    { net: -22.5, vat: -4.73, gross: -27.23 },
  );
});

test("keeps a zero-VAT expense line VAT-free", async () => {
  const { calculateInvoiceLineAmounts } = await helper;
  const line = calculateInvoiceLineAmounts({
    quantity: 1,
    amount: 20,
    vatRate: 0,
  });

  assert.deepEqual(
    { net: line.net, vat: line.vat, gross: line.gross },
    { net: 20, vat: 0, gross: 20 },
  );
});

test("calculates percentage and fixed discounts from a positive invoice line", async () => {
  const { calculateInvoiceDiscount, calculateInvoiceLineAmounts } = await helper;
  const source = calculateInvoiceLineAmounts({
    quantity: 3,
    amount: 75,
    vatRate: 21,
  });

  assert.equal(calculateInvoiceDiscount(source.net, "percentage", 10), 22.5);
  assert.equal(calculateInvoiceDiscount(source.net, "fixed", 17.5), 17.5);
  assert.throws(
    () => calculateInvoiceDiscount(source.net, "percentage", 101),
    /hoger zijn dan 100%/,
  );
});
