const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { join } = require("node:path");

const helper = readFile(join(__dirname, "journalVat.js"), "utf8")
  .then((source) => import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`));

const accounts = {
  kosten: { code: "kosten", vatDirection: "input" },
  omzet: { code: "omzet", vatDirection: "output" },
  bank: { code: "bank" },
};
const vatAccount = { code: "BTWX" };

async function calculate(lines, amountIncludesVat = false, overrides = {}) {
  const { calculateSplitJournalVat } = await helper;
  return calculateSplitJournalVat({
    lines: lines.map((line) => ({ amountIncludesVat, ...line })),
    accountForCode: (code) => accounts[code],
    vatAccount,
    ...overrides,
  });
}

test("exclusieve kosten met gemengde percentages en een bruto tegenrekening", async () => {
  const result = await calculate([
    { account: "kosten", debit: 100, vatRate: 21 },
    { account: "kosten", debit: 50, vatRate: 9 },
    { account: "kosten", debit: 10, vatRate: 0 },
    { account: "bank", credit: 185.5, vatRate: 0 },
  ]);
  assert.equal(result.error, "");
  assert.deepEqual(result.lines.map((line) => line.vatAmount), [-21, -4.5, undefined, undefined, undefined]);
  assert.deepEqual(result.lines.at(-1), {
    account: "BTWX", debit: 25.5, credit: 0, externalId: "", vatRate: 0, description: "Te vorderen btw",
  });
  assert.equal(result.lines.reduce((sum, line) => sum + line.debit - line.credit, 0), 0);
});

test("inclusieve en exclusieve bedragen kunnen per regel verschillen", async () => {
  const result = await calculate([
    { account: "kosten", debit: 121, vatRate: 21, amountIncludesVat: true },
    { account: "kosten", debit: 50, vatRate: 9, amountIncludesVat: false },
    { account: "kosten", debit: 10, vatRate: 0, amountIncludesVat: true },
    { account: "bank", credit: 185.5, vatRate: 0, amountIncludesVat: false },
  ]);
  assert.equal(result.error, "");
  assert.deepEqual(result.lines.map((line) => [line.debit, line.credit, line.vatAmount]), [
    [100, 0, -21], [50, 0, -4.5], [10, 0, undefined],
    [0, 185.5, undefined], [25.5, 0, undefined],
  ]);
  assert.equal(result.lines.reduce((sum, line) => sum + line.debit - line.credit, 0), 0);
});

test("inclusieve bedragen worden per regel afgerond en omzetcorrecties keren de btw om", async () => {
  const result = await calculate([
    { account: "omzet", credit: 121, vatRate: 21 },
    { account: "omzet", debit: 10.9, vatRate: 9 },
    { account: "bank", debit: 110.1, vatRate: 0 },
  ], true);
  assert.equal(result.error, "");
  assert.deepEqual(result.lines.map((line) => [line.debit, line.credit, line.vatAmount]), [
    [0, 100, 21], [10, 0, -0.9], [110.1, 0, undefined],
    [0, 21, undefined], [0.9, 0, undefined],
  ]);
  assert.deepEqual(result.lines.slice(-2).map((line) => line.account), ["BTWX", "BTWX"]);
  const rounded = await calculate([{ account: "kosten", debit: 0.07, vatRate: 9 }], true);
  assert.equal(rounded.lines[0].debit, 0.06);
  assert.equal(rounded.lines[0].vatAmount, -0.01);
});

test("een kosten-creditcorrectie boekt voorbelasting credit", async () => {
  const result = await calculate([
    { account: "kosten", credit: 100, vatRate: 21 },
    { account: "bank", debit: 121, vatRate: 0 },
  ]);
  assert.equal(result.lines[0].vatAmount, 21);
  assert.equal(result.lines.at(-1).account, "BTWX");
  assert.equal(result.lines.at(-1).credit, 21);
});

test("onjuiste keuzes en dubbele of ontbrekende btw-rekeningen geven een fout", async () => {
  assert.match((await calculate([{ account: "bank", debit: 10, vatRate: 21 }])).error, /geen kosten- of omzetrekening/);
  assert.match((await calculate([{ account: "kosten", debit: 10, vatRate: 6 }])).error, /geldig btw-percentage/);
  assert.match((await calculate([{ account: "kosten", debit: 10, vatRate: 21 }], false, { vatAccount: null })).error, /BTWX ontbreekt/);
  assert.match((await calculate([
    { account: "kosten", debit: 10, vatRate: 21 },
    { account: "BTWX", debit: 2.1, vatRate: 0 },
  ])).error, /geen btw-rekening handmatig/);
});

test("inkoop en verkoop boeken beide naar BTWX, met debet en credit afzonderlijk", async () => {
  const result = await calculate([
    { account: "kosten", debit: 100, vatRate: 21 },
    { account: "omzet", credit: 200, vatRate: 21 },
    { account: "bank", debit: 121, vatRate: 0 },
  ]);
  assert.equal(result.error, "");
  assert.deepEqual(result.lines.slice(-2).map(({ account, debit, credit }) =>
    ({ account, debit, credit })), [
    { account: "BTWX", debit: 21, credit: 0 },
    { account: "BTWX", debit: 0, credit: 42 },
  ]);
});

test("een handmatige overboeking van BTWX naar BTWV met 0% blijft mogelijk", async () => {
  const result = await calculate([
    { account: "BTWV", debit: 100, vatRate: 0 },
    { account: "BTWX", credit: 100, vatRate: 0 },
  ]);
  assert.equal(result.error, "");
  assert.deepEqual(result.lines.map(({ account, debit, credit }) =>
    ({ account, debit, credit })), [
    { account: "BTWV", debit: 100, credit: 0 },
    { account: "BTWX", debit: 0, credit: 100 },
  ]);
});

test("een bankuitgave splitst bruto bedragen per regel en behoudt btw-metadata", async () => {
  const { calculateBankJournalVat } = await helper;
  const result = calculateBankJournalVat({
    transaction: { bedrag: -131.9 },
    bankAccountCode: "bank",
    lines: [
      { account: "kosten", amount: "121", vatRate: "21", description: "Benzine" },
      { account: "kosten", amount: "10.90", vatRate: "9", description: "Overig" },
    ],
    accountForCode: (code) => accounts[code],
    vatAccount,
  });
  assert.equal(result.error, "");
  assert.deepEqual(result.lines.map(({ account, debit, credit, vatRate, vatAmount, description }) =>
    ({ account, debit, credit, vatRate, vatAmount, description })), [
    { account: "bank", debit: 0, credit: 131.9, vatRate: 0, vatAmount: undefined, description: "" },
    { account: "kosten", debit: 100, credit: 0, vatRate: 21, vatAmount: -21, description: "Benzine" },
    { account: "kosten", debit: 10, credit: 0, vatRate: 9, vatAmount: -0.9, description: "Overig" },
    { account: "BTWX", debit: 21.9, credit: 0, vatRate: 0, vatAmount: undefined, description: "Te vorderen btw" },
  ]);
  const { calculateOverviewData } = await import("./overviewData.mjs");
  const report = calculateOverviewData({
    fiscalYear: 2026,
    vatPeriod: { year: 2026, quarter: 1 },
    ledgerAccounts: [
      { code: "bank", category: "BALANS", normalSide: "debit" },
      { code: "kosten", category: "W&V", normalSide: "debit" },
      { code: "BTWX", category: "BALANS", normalSide: "credit" },
    ],
    ledgerEntries: [{ date: "2026-03-01", number: "B01", lines: result.lines }],
  }).vatReport;
  assert.equal(report.recoverableVat, 21.9);
  assert.equal(report.reconciliationDifference, 0);
});

test("een bankontvangst boekt omzet en btw op de creditzijde", async () => {
  const { calculateBankJournalVat } = await helper;
  const result = calculateBankJournalVat({
    transaction: { bedrag: 121 },
    bankAccountCode: "bank",
    lines: [{ account: "omzet", amount: 121, vatRate: 21, description: "" }],
    accountForCode: (code) => accounts[code],
    vatAccount,
  });
  assert.equal(result.error, "");
  assert.deepEqual(result.lines.map(({ account, debit, credit, vatAmount }) =>
    ({ account, debit, credit, vatAmount })), [
    { account: "bank", debit: 121, credit: 0, vatAmount: undefined },
    { account: "omzet", debit: 0, credit: 100, vatAmount: 21 },
    { account: "BTWX", debit: 0, credit: 21, vatAmount: undefined },
  ]);
  const { calculateOverviewData } = await import("./overviewData.mjs");
  const report = calculateOverviewData({
    fiscalYear: 2026,
    vatPeriod: { year: 2026, quarter: 1 },
    ledgerAccounts: [
      { code: "bank", category: "BALANS", normalSide: "debit" },
      { code: "omzet", category: "W&V", normalSide: "credit" },
      { code: "BTWX", category: "BALANS", normalSide: "credit" },
    ],
    ledgerEntries: [{ date: "2026-03-01", number: "B02", lines: result.lines }],
  }).vatReport;
  assert.equal(report.salesHighBase, 100);
  assert.equal(report.salesHighVat, 21);
  assert.equal(report.reconciliationDifference, 0);
});

test("factuurbetalingen en balansrekeningen krijgen geen extra btw", async () => {
  const { calculateBankJournalVat } = await helper;
  const args = {
    transaction: { bedrag: 121 },
    bankAccountCode: "bank",
    lines: [{ account: "bank", amount: 121, vatRate: 21, description: "" }],
    accountForCode: (code) => accounts[code],
    vatAccount,
  };
  assert.match(calculateBankJournalVat({ ...args, invoice: { invoiceId: 1 } }).error, /factuurbetaling/);
  assert.match(calculateBankJournalVat(args).error, /geen kosten- of omzetrekening/);
  assert.match(calculateBankJournalVat({ ...args, lines: [{ ...args.lines[0], account: "kosten" }], vatAccount: null }).error, /BTWX ontbreekt/);
});
