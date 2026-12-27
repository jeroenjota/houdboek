const { test } = require("node:test");
const assert = require("node:assert/strict");

const helper = import("./invoiceAmounts.mjs");

test("herkent uitsluitend een volledige, aan een factuur gekoppelde verkoopboeking", async () => {
  const { matchesInvoicePosting } = await helper;
  const invoice = {
    number: "26-001", customerId: 1, amount: 121,
    lines: [
      { account: "CRED", netAmount: 60, vatRate: 21, vatAmount: 12.6 },
      { account: "TOUR", netAmount: 40, vatRate: 21, vatAmount: 8.4 },
    ],
  };
  const posting = {
    reference: "26-001",
    lines: [
      { account: "DEBI", externalId: 1, debit: 121, credit: 0, description: "Verkoopfactuur 26-001" },
      { account: "CRED", externalId: 1, debit: 0, credit: 60, vatRate: 21, vatAmount: 12.6 },
      { account: "TOUR", externalId: null, debit: 0, credit: 40, vatRate: 21, vatAmount: 8.4 },
      { account: "BTWX", externalId: null, debit: 0, credit: 21 },
    ],
  };
  assert.equal(matchesInvoicePosting(invoice, posting), true);
  assert.equal(matchesInvoicePosting(invoice, { ...posting, reference: "andere factuur" }), false);
  assert.equal(matchesInvoicePosting(invoice, { ...posting, lines: [...posting.lines, posting.lines[1]] }), false);
  assert.equal(matchesInvoicePosting({ ...invoice, amount: 122 }, posting), false);
  const changedLines = structuredClone(posting.lines);
  changedLines[1].externalId = 2;
  assert.equal(matchesInvoicePosting(invoice, { ...posting, lines: changedLines }), false);
});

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
