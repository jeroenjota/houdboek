const { test } = require("node:test");
const assert = require("node:assert/strict");

const accounts = [
  { id: 1, category: "BALANS", normalSide: "debit", externalRequired: false, active: true, openingBalance: "100.00" },
  { id: 2, category: "BALANS", normalSide: "credit", externalRequired: false, active: true, openingBalance: "100.00" },
  { id: 3, category: "BALANS", normalSide: "debit", externalRequired: true, active: true, openingBalance: "0.00" },
  { id: 4, category: "W&V", normalSide: "credit", externalRequired: false, active: true, openingBalance: "0.00" },
  { id: 5, category: "W&V", normalSide: "debit", externalRequired: false, active: true, openingBalance: "0.00" },
];
const sale = {
  date: "2026-12-01",
  lines: [
    { accountId: 3, externalId: 7, debit: "121.00", credit: "0.00" },
    { accountId: 4, debit: "0.00", credit: "121.00" },
  ],
};
const expense = {
  date: "2026-12-02",
  lines: [
    { accountId: 5, debit: "20.25", credit: "0.00" },
    { accountId: 1, debit: "0.00", credit: "20.25" },
  ],
};
const input = () => ({
  year: 2026,
  accounts: structuredClone(accounts),
  externalOpenings: [],
  entries: [structuredClone(sale), structuredClone(expense)],
  resultAccountId: 2,
});

test("draagt balans en relaties over en boekt winst op de gekozen vermogensrekening", async () => {
  const { calculateFiscalYearClosing } = await import("./fiscalYearClosing.js");
  const result = calculateFiscalYearClosing(input());
  assert.equal(result.profit, "100.75");
  assert.equal(result.nextYear, 2027);
  assert.deepEqual(result.openingBalances, [
    { accountId: 1, amount: "79.75" },
    { accountId: 2, amount: "200.75" },
    { accountId: 3, amount: "121.00" },
  ]);
  assert.deepEqual(result.externalOpenings, [{ accountId: 3, externalId: 7, amount: "121.00" }]);
});

test("verwerkt verlies en saldi met tegengestelde debet- of creditzijde", async () => {
  const { calculateFiscalYearClosing } = await import("./fiscalYearClosing.js");
  const data = input();
  data.entries = [expense];
  data.accounts[0].openingBalance = "10.00";
  data.accounts[1].openingBalance = "10.00";
  const result = calculateFiscalYearClosing(data);
  assert.equal(result.profit, "-20.25");
  assert.deepEqual(result.openingBalances.slice(0, 2), [
    { accountId: 1, amount: "-10.25" },
    { accountId: 2, amount: "-10.25" },
  ]);
});

test("draagt gedeeltelijk betaalde crediteurensaldi per externe over", async () => {
  const { calculateFiscalYearClosing } = await import("./fiscalYearClosing.js");
  const data = input();
  data.accounts[0].openingBalance = "130.00";
  data.accounts.push({
    id: 6, category: "BALANS", normalSide: "credit",
    externalRequired: true, active: true, openingBalance: "30.00",
  });
  data.externalOpenings = [{ accountId: 6, externalId: 8, amount: "30.00" }];
  data.entries = [{
    date: "2026-12-30",
    lines: [
      { accountId: 6, externalId: 8, debit: "12.35", credit: "0.00" },
      { accountId: 1, debit: "0.00", credit: "12.35" },
    ],
  }];
  const result = calculateFiscalYearClosing(data);
  assert.deepEqual(result.externalOpenings, [{ accountId: 6, externalId: 8, amount: "17.65" }]);
  assert.equal(result.openingBalances.find((opening) => opening.accountId === 6).amount, "17.65");
});

test("weigert onvolledige, onevenwichtige of onjuist gedateerde gegevens", async () => {
  const { calculateFiscalYearClosing } = await import("./fiscalYearClosing.js");
  const unbalancedOpening = input();
  unbalancedOpening.accounts[0].openingBalance = "100.01";
  assert.throws(() => calculateFiscalYearClosing(unbalancedOpening), /beginbalans is niet in evenwicht/);

  const missingExternal = input();
  delete missingExternal.entries[0].lines[0].externalId;
  assert.throws(() => calculateFiscalYearClosing(missingExternal), /Externe is ongeldig/);

  const unmatchedExternal = input();
  unmatchedExternal.externalOpenings = [{ accountId: 3, externalId: 7, amount: "0.01" }];
  assert.throws(() => calculateFiscalYearClosing(unmatchedExternal), /externe beginstanden sluiten niet aan/);

  const unbalancedEntry = input();
  unbalancedEntry.entries[0].lines[1].credit = "120.99";
  assert.throws(() => calculateFiscalYearClosing(unbalancedEntry), /journaalpost is niet in evenwicht/);

  const outsideYear = input();
  outsideYear.entries[0].date = "2027-01-01";
  assert.throws(() => calculateFiscalYearClosing(outsideYear), /boekdatum/);

  const invalidResultAccount = input();
  invalidResultAccount.resultAccountId = 4;
  assert.throws(() => calculateFiscalYearClosing(invalidResultAccount), /actieve balansrekening/);
});
