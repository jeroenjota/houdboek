const { test } = require("node:test");
const assert = require("node:assert/strict");

const helper = import("./bankTotals.mjs");

test("berekent openingsaldo en alle geïmporteerde bankregels in centen", async () => {
  const { calculateBankTotals } = await helper;
  const accounts = [{ id: 1, code: "BANK", name: "Bank", category: "BALANS", normalSide: "debit", beginningBalance: 450.28 }];
  const entries = [
    { rekening_iban: "NL00TEST0123456789", bedrag: 0.1, status: "geboekt" },
    { rekening_iban: "NL00TEST0123456789", bedrag: 0.2, status: "geboekt" },
    { rekening_iban: "NL00TEST0123456789", bedrag: -139.52, status: "nieuw" },
  ];
  assert.deepEqual(calculateBankTotals(entries, accounts, "1"), {
    opening: 450.28, debit: 0.3, credit: 139.52, balance: 311.06,
  });
});

test("telt afzonderlijke bankrekeningen en een creditopeningsaldo samen", async () => {
  const { calculateBankTotals } = await helper;
  const accounts = [
    { id: 1, code: "BANK", name: "Bank NL00TEST0123456789", category: "BALANS", normalSide: "debit", beginningBalance: 100 },
    { id: 2, code: "BANK2", name: "Bank NL00TEST0987654321", category: "BALANS", normalSide: "credit", beginningBalance: 20 },
  ];
  const entries = [
    { rekening_iban: "NL00TEST0123456789", bedrag: -3 },
    { rekening_iban: "NL00TEST0987654321", bedrag: 5 },
  ];
  assert.deepEqual(calculateBankTotals(entries, accounts, "1"), {
    opening: 80, debit: 5, credit: 3, balance: 82,
  });
});

test("toont geen saldo bij onduidelijke rekeningkoppelingen of ongeldige bedragen", async () => {
  const { calculateBankTotals } = await helper;
  const accounts = [{ id: 1, code: "BANK", name: "Bank", category: "BALANS", normalSide: "debit", beginningBalance: 100 }];
  const entries = [
    { rekening_iban: "NL00TEST0123456789", bedrag: 5 },
    { rekening_iban: "NL00TEST0987654321", bedrag: -3 },
  ];
  const totals = calculateBankTotals(entries, accounts, "1");
  assert.equal(totals.debit, 5);
  assert.equal(totals.credit, 3);
  assert.equal(totals.balance, undefined);
  assert.match(totals.error, /openingsaldo/i);
  assert.match(calculateBankTotals([{ rekening_iban: "NL00TEST0123456789", bedrag: "ongeldig" }], accounts, "1").error, /ongeldig/);
  assert.match(calculateBankTotals([{ rekening_iban: "NL00TEST0123456789", bedrag: 0.001 }], accounts, "1").error, /ongeldig/);
});
