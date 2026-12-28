import { strict as assert } from "node:assert";
import { test } from "node:test";
import { bankCounterSuggestions, findBankCounterparty } from "./bankProcessing.mjs";

test("herkent een expliciet gekoppelde externe of een unieke IBAN", () => {
  const externals = [
    { id: 1, rekeningnummer: "NL00 TEST 0000 0000 01" },
    { id: 2, rekeningnummer: "NL00TEST0000000002" },
  ];
  assert.equal(findBankCounterparty({ tegenpartij_externe_id: 2, tegenpartij_rekeningnummer: externals[0].rekeningnummer }, externals), externals[1]);
  assert.equal(findBankCounterparty({ tegenpartij_rekeningnummer: "nl00test0000000001" }, externals), externals[0]);
  assert.equal(findBankCounterparty({ tegenpartij_rekeningnummer: "NL00TEST0000000001" }, [...externals, { id: 3, rekeningnummer: externals[0].rekeningnummer }]), null);
  assert.equal(findBankCounterparty({}, externals), null);
});

const accounts = [
  { code: "PIN", category: "BALANS", normalSide: "debit", externalRequired: false },
  { code: "CRED", category: "BALANS", normalSide: "credit", externalRequired: true },
  { code: "KOST", category: "W&V", normalSide: "debit", externalRequired: false },
];
const pinReceipt = {
  id: 1, number: "K1", date: "2026-01-01", description: "Benzine",
  lines: [{ account: "PIN", credit: 121, debit: 0 }, { account: "KOST", debit: 100, credit: 0 }],
};
const invoiceEntry = {
  id: 2, number: "I1", date: "2026-01-01", description: "Factuur",
  lines: [{ account: "CRED", credit: 121, debit: 0, externalId: 7 }],
};
const invoice = { id: 5, journaalpost_id: 2, factuurnummer: "123", leverancier_id: 7, totaal: 121 };

test("een pinbon suggereert de balansrekening op de tegenovergestelde zijde", () => {
  const result = bankCounterSuggestions({ bedrag: -121 }, [pinReceipt], accounts, [], []);
  assert.equal(result.length, 1);
  assert.equal(result[0].account, "PIN");
  assert.equal(result[0].invoice, null);
  assert.equal(bankCounterSuggestions({ bedrag: 121 }, [pinReceipt], accounts, [], []).length, 0);
  assert.equal(bankCounterSuggestions({ bedrag: -120 }, [pinReceipt], accounts, [], []).length, 0);
});

test("een passende open factuur wordt voor daadwerkelijke koppeling aangeboden", () => {
  const result = bankCounterSuggestions({ bedrag: -121, tegenpartij_externe_id: 7 }, [invoiceEntry], accounts, [], [invoice]);
  assert.deepEqual(result[0].invoice, { type: "inkoop", invoiceId: 5, manual: true });
  assert.equal(result[0].externalId, "7");
  assert.equal(bankCounterSuggestions({ bedrag: -121, tegenpartij_externe_id: 8 }, [invoiceEntry], accounts, [], [invoice]).length, 0);
  assert.equal(bankCounterSuggestions({ bedrag: -121 }, [invoiceEntry], accounts, [], [{ ...invoice, betaaldatum: "2026-01-02" }]).length, 0);
  assert.equal(bankCounterSuggestions({ bedrag: -121 }, [invoiceEntry], accounts, [], [{ ...invoice, hasJournalSettlements: true }]).length, 0);
});

test("een ontvangst stelt de debiteurenregel van een open verkoopfactuur voor", () => {
  const debtor = { code: "DEBI", category: "BALANS", normalSide: "debit", externalRequired: true };
  const entry = { id: 3, number: "D1", date: "2026-01-01", description: "Verkoop",
    lines: [{ account: "DEBI", debit: 49.95, credit: 0, externalId: 9 }] };
  const sales = { id: 6, journalEntryId: 3, number: "V1", customerId: 9, amount: 49.95, statusCode: "sent" };
  const suggestions = bankCounterSuggestions({ bedrag: 49.95 }, [entry], [debtor], [sales], []);
  assert.deepEqual(suggestions[0].invoice, { type: "verkoop", invoiceId: 6, manual: true });
  assert.equal(bankCounterSuggestions({ bedrag: 49.95 }, [entry], [debtor], [{ ...sales, statusCode: "paid" }], []).length, 0);
});
