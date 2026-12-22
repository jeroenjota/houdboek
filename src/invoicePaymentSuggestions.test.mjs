import { test } from "node:test";
import assert from "node:assert/strict";
import {
  findInvoicePaymentSuggestions,
  findManualInvoicePaymentCandidates,
} from "./invoicePaymentSuggestions.mjs";

const salesInvoice = {
  id: 11,
  number: "26-100",
  customerId: 1,
  customer: "Klant",
  amount: 121,
  statusCode: "open",
  journalEntryId: 101,
};
const accounts = [
  { code: "DEBI", category: "BALANS", normalSide: "debit", externalRequired: true },
  { code: "CRED", category: "BALANS", normalSide: "credit", externalRequired: true },
  { code: "VSCH", category: "W&V", normalSide: "debit", externalRequired: false },
];
const salesEntries = [
  { id: 101, lines: [{ account: "DEBI", externalId: 1, debit: 121, credit: 0 }] },
  { id: 201, lines: [{ account: "DEBI", externalId: 1, debit: 0, credit: 121 }] },
];
const salesBankTransaction = {
  id: 201,
  status: "geboekt",
  bedrag: 121,
  tegenpartij_externe_id: 1,
  omschrijving: "Betaling factuur 26-100",
  bank_referentie: "TX-201",
  journaalpost_id: 201,
};

test("suggests a fully booked sales invoice payment with exact reference, amount, and external", () => {
  const suggestions = findInvoicePaymentSuggestions({
    bankTransactions: [salesBankTransaction],
    salesInvoices: [salesInvoice],
    purchaseInvoices: [],
    journalEntries: salesEntries,
    accounts,
  });

  assert.deepEqual(suggestions, [{
    bankTransactionId: 201,
    type: "verkoop",
    invoiceId: 11,
    invoiceNumber: "26-100",
    partyName: "Klant",
    amount: 121,
    bankAmount: 121,
    difference: 0,
    accountCode: "DEBI",
    externalId: 1,
  }]);
});

test("does not suggest a bank payment for an invoice already settled against journal entries", () => {
  const partiallySettledInvoice = {
    ...salesInvoice,
    hasJournalSettlements: true,
  };
  const options = {
    salesInvoices: [partiallySettledInvoice],
    purchaseInvoices: [],
    journalEntries: salesEntries,
    accounts,
  };

  assert.deepEqual(findInvoicePaymentSuggestions({
    bankTransactions: [salesBankTransaction],
    ...options,
  }), []);
  assert.deepEqual(
    findManualInvoicePaymentCandidates(salesBankTransaction, options),
    [],
  );
});

test("does not suggest a substring reference, wrong amount, or unmatched journal line", () => {
  const suggestions = findInvoicePaymentSuggestions({
    bankTransactions: [
      { ...salesBankTransaction, omschrijving: "Betaling factuur 26-1000" },
      { ...salesBankTransaction, id: 202, bedrag: 120, journaalpost_id: 202 },
      {
        ...salesBankTransaction,
        id: 203,
        journaalpost_id: 203,
      },
    ],
    salesInvoices: [salesInvoice],
    purchaseInvoices: [],
    journalEntries: [
      ...salesEntries,
      { id: 202, lines: [{ account: "DEBI", externalId: 1, debit: 0, credit: 120 }] },
      { id: 203, lines: [{ account: "BANK", externalId: 1, debit: 0, credit: 121 }] },
    ],
    accounts,
  });

  assert.deepEqual(suggestions, []);
});

test("suggests a purchase payment only for a unique exact match", () => {
  const purchaseInvoice = {
    id: 31,
    factuurnummer: "LEV-900",
    leverancier_id: 2,
    leverancier_naam: "Leverancier",
    totaal: 121,
    betaaldatum: null,
    journaalpost_id: 301,
  };
  const purchaseBankTransaction = {
    id: 302,
    status: "geboekt",
    bedrag: -121,
    tegenpartij_externe_id: 2,
    omschrijving: "Betaling factuur LEV-900",
    bank_referentie: "TX-302",
    journaalpost_id: 302,
  };
  const journalEntries = [
    { id: 301, lines: [{ account: "CRED", externalId: 2, debit: 0, credit: 121 }] },
    { id: 302, lines: [{ account: "CRED", externalId: 2, debit: 121, credit: 0 }] },
  ];

  const suggestions = findInvoicePaymentSuggestions({
    bankTransactions: [purchaseBankTransaction],
    salesInvoices: [],
    purchaseInvoices: [purchaseInvoice],
    journalEntries,
    accounts,
  });

  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].type, "inkoop");
  assert.equal(suggestions[0].invoiceId, 31);

  const ambiguous = findInvoicePaymentSuggestions({
    bankTransactions: [
      purchaseBankTransaction,
      { ...purchaseBankTransaction, id: 303, journaalpost_id: 303 },
    ],
    salesInvoices: [],
    purchaseInvoices: [purchaseInvoice],
    journalEntries: [
      ...journalEntries,
      { id: 303, lines: [{ account: "CRED", externalId: 2, debit: 121, credit: 0 }] },
    ],
    accounts,
  });

  assert.deepEqual(ambiguous, []);
});

test("manual candidates allow a missing reference but still require exact amount, external, and account", () => {
  const manualTransaction = {
    ...salesBankTransaction,
    omschrijving: "Betaling zonder kenmerk",
  };
  const options = {
    salesInvoices: [salesInvoice],
    purchaseInvoices: [],
    journalEntries: salesEntries,
    accounts,
  };

  assert.deepEqual(findManualInvoicePaymentCandidates(manualTransaction, options), [{
    bankTransactionId: 201,
    type: "verkoop",
    invoiceId: 11,
    invoiceNumber: "26-100",
    partyName: "Klant",
    amount: 121,
    bankAmount: 121,
    difference: 0,
    accountCode: "DEBI",
    externalId: 1,
  }]);
  assert.deepEqual(findManualInvoicePaymentCandidates(
    { ...manualTransaction, bedrag: 120 },
    options,
  ), []);
  assert.deepEqual(findManualInvoicePaymentCandidates(
    { ...manualTransaction, tegenpartij_externe_id: 2 },
    options,
  ), []);
  assert.deepEqual(findManualInvoicePaymentCandidates(manualTransaction, {
    ...options,
    journalEntries: [
      salesEntries[0],
      { id: 201, lines: [{ account: "CRED", externalId: 1, debit: 0, credit: 121 }] },
    ],
  }), []);
});

test("suggests and caps payment differences at ten cents", () => {
  const overpayment = {
    ...salesBankTransaction,
    bedrag: 121.03,
  };
  const overpaymentSuggestions = findInvoicePaymentSuggestions({
    bankTransactions: [overpayment],
    salesInvoices: [salesInvoice],
    purchaseInvoices: [],
    journalEntries: [
      salesEntries[0],
      { id: 201, lines: [{ account: "DEBI", externalId: 1, debit: 0, credit: 121.03 }] },
    ],
    accounts,
  });

  assert.equal(overpaymentSuggestions.length, 1);
  assert.equal(overpaymentSuggestions[0].bankAmount, 121.03);
  assert.equal(overpaymentSuggestions[0].difference, 0.03);

  const underpayment = {
    ...salesBankTransaction,
    bedrag: 120.90,
  };
  const underpaymentSuggestions = findManualInvoicePaymentCandidates(underpayment, {
    salesInvoices: [salesInvoice],
    purchaseInvoices: [],
    journalEntries: [
      salesEntries[0],
      { id: 201, lines: [{ account: "DEBI", externalId: 1, debit: 0, credit: 120.90 }] },
    ],
    accounts,
  });
  assert.equal(underpaymentSuggestions.length, 1);
  assert.equal(underpaymentSuggestions[0].difference, -0.1);

  assert.deepEqual(findManualInvoicePaymentCandidates({
    ...underpayment,
    bedrag: 120.89,
  }, {
    salesInvoices: [salesInvoice],
    purchaseInvoices: [],
    journalEntries: [
      salesEntries[0],
      { id: 201, lines: [{ account: "DEBI", externalId: 1, debit: 0, credit: 120.89 }] },
    ],
    accounts,
  }), []);
});

test("een reeds verdeelde bankbetaling wordt niet opnieuw voorgesteld", () => {
  const transaction = { ...salesBankTransaction, verdeling_actief: true };
  const options = {
    salesInvoices: [salesInvoice],
    purchaseInvoices: [],
    journalEntries: salesEntries,
    accounts,
  };
  assert.deepEqual(findInvoicePaymentSuggestions({
    bankTransactions: [transaction],
    ...options,
  }), []);
  assert.deepEqual(findManualInvoicePaymentCandidates(transaction, options), []);
});
