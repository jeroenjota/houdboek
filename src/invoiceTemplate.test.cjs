const { test } = require("node:test");
const assert = require("node:assert/strict");
const helpers = import("./invoiceTemplate.mjs");

test("groepeert de opgeslagen bedragen per btw-tarief in centen", async () => {
  const { invoiceTaxSummary } = await helpers;
  const invoice = {
    amount: 27.1,
    lines: [
      { netAmount: 10, vatAmount: 2.1, vatRate: 21 },
      { netAmount: 10, vatAmount: 0, vatRate: 0 },
      { netAmount: 5, vatAmount: 0, vatRate: 0 },
    ],
  };
  assert.deepEqual(invoiceTaxSummary(invoice), {
    net: 25,
    groups: [{ rate: 0, net: 15, vat: 0 }, { rate: 21, net: 10, vat: 2.1 }],
  });
  assert.equal(invoiceTaxSummary({ ...invoice, amount: 27.11 }), null);
});

test("maakt geen btw-specificatie bij onbekende bedragen of een reconstructie", async () => {
  const { invoiceTaxSummary } = await helpers;
  const invoice = { amount: 10, lines: [{ netAmount: 10, vatAmount: null, vatRate: null }] };
  assert.equal(invoiceTaxSummary(invoice), null);
  assert.equal(invoiceTaxSummary({ ...invoice, isReconstructed: true }), null);
  assert.deepEqual(
    invoiceTaxSummary({ isReconstructed: true, amount: 12.1, lines: [{ netAmount: 10, vatAmount: 2.1, vatRate: 21 }] }),
    { net: 10, groups: [{ rate: 21, net: 10, vat: 2.1 }] },
  );
  assert.equal(invoiceTaxSummary({ amount: 0, lines: [] }), null);
});

test("leidt de betaaltermijn af uit de factuur- en vervaldatum", async () => {
  const { invoicePaymentDays } = await helpers;
  assert.equal(invoicePaymentDays("2026-12-14", "2027-01-13"), 30);
  assert.equal(invoicePaymentDays("2024-02-28", "2024-02-29"), 1);
  assert.equal(invoicePaymentDays("2026-12-14", "2026-12-14"), 0);
  assert.equal(invoicePaymentDays("2026-12-14", null), null);
  assert.equal(invoicePaymentDays("2026-02-30", "2026-03-01"), null);
  assert.equal(invoicePaymentDays("2026-12-14", "2026-12-13"), null);
});
