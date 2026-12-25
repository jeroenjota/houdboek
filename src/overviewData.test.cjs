const { test } = require("node:test");
const assert = require("node:assert/strict");

const helper = import("./overviewData.mjs");

test("begrens het overzicht tot het gekozen boekjaar", async () => {
  const { calculateOverviewData } = await helper;
  const data = calculateOverviewData({
    now: new Date(2027, 2, 1),
    fiscalYear: 2026,
    ledgerAccounts: [
      { code: "BANK", category: "BALANS", normalSide: "debit", beginningBalance: 100 },
      { code: "OMZ", category: "W&V", normalSide: "credit" },
    ],
    ledgerEntries: [
      { date: "2025-12-31", lines: [{ account: "BANK", debit: 10 }] },
      { date: "2026-01-01", lines: [{ account: "BANK", debit: 20 }, { account: "OMZ", credit: 20 }] },
      { date: "2027-01-01", lines: [{ account: "BANK", debit: 30 }, { account: "OMZ", credit: 30 }] },
    ],
    bankTransactions: [
      { id: 1, boekdatum: "2026-12-31", bedrag: 20 },
      { id: 2, boekdatum: "2027-01-01", bedrag: 30 },
    ],
    invoices: [
      { number: "oud", dateIso: "2026-12-31" },
      { number: "nieuw", dateIso: "2027-01-01" },
    ],
  });
  assert.equal(data.yearRevenue, 20);
  assert.equal(data.balanceTotals.currentDebit, 120);
  assert.deepEqual(data.recentTransactions.map((row) => row.id), [1]);
  assert.deepEqual(data.recentInvoices.map((row) => row.number), ["oud"]);
});

test("toont geen balans als het boekjaar nog niet is geïnitialiseerd", async () => {
  const { calculateOverviewData } = await helper;
  const data = calculateOverviewData({
    fiscalYear: 2027,
    openingBalancesAvailable: false,
    ledgerAccounts: [{ code: "BANK", category: "BALANS", normalSide: "debit", beginningBalance: 100 }],
    ledgerEntries: [{ date: "2027-01-01", lines: [{ account: "BANK", debit: 20 }] }],
  });
  assert.equal(data.balanceTotals.beginningDebit, undefined);
  assert.equal(data.balanceTotals.currentDebit, undefined);
});

test("berekent omzet, maanduitgaven, open facturen en btw uit boekingen", async () => {
  const { calculateOverviewData, createVatQuarterClosingJournal } = await helper;
  const data = calculateOverviewData({
    now: new Date(2026, 11, 15),
    ledgerAccounts: [
      { id: 1, code: "OMZ", category: "W&V", normalSide: "credit" },
      { id: 2, code: "KST", category: "W&V", normalSide: "debit" },
      { id: 3, code: "BTWX", category: "BALANS", normalSide: "credit", beginningBalance: 25 },
      { id: 4, code: "BANK", category: "BALANS", normalSide: "debit", beginningBalance: 1000 },
      { id: 5, code: "CRD", category: "BALANS", normalSide: "credit", beginningBalance: 400 },
    ],
    ledgerEntries: [
      {
        date: "2026-12-01",
        lines: [
          { account: "OMZ", credit: 121, debit: 0 },
          { account: "KST", debit: 50, credit: 0 },
          { account: "BTWX", credit: 21, debit: 0 },
          { account: "BANK", debit: 100, credit: 0 },
          { account: "CRD", debit: 0, credit: 100 },
        ],
      },
      {
        date: "2026-11-30",
        lines: [
          { account: "OMZ", credit: 30, debit: 0 },
          { account: "KST", debit: 10, credit: 0 },
          { account: "BTWX", debit: 4, credit: 0 },
          { account: "CRD", debit: 50, credit: 0 },
          { account: "BANK", debit: 0, credit: 50 },
        ],
      },
      {
        date: "2025-12-01",
        lines: [
          { account: "OMZ", credit: 500, debit: 0 },
          { account: "KST", debit: 500, credit: 0 },
          { account: "BTWX", credit: 20, debit: 0 },
          { account: "BANK", debit: 200, credit: 0 },
          { account: "CRD", debit: 0, credit: 200 },
        ],
      },
    ],
    invoices: [
      { amount: 120, status: "Openstaand" },
      { amount: 80, status: "Te laat" },
      { amount: 45, status: "Betaald" },
    ],
    bankTransactions: [],
  });

  assert.equal(data.yearRevenue, 151);
  assert.equal(data.yearExpenses, 60);
  assert.equal(data.provisionalResult, 91);
  assert.equal(data.monthRevenue, 121);
  assert.equal(data.monthExpenses, 50);
  assert.deepEqual(data.balanceTotals, {
    beginningDebit: 1000,
    beginningCredit: 425,
    beginningBalance: 575,
    currentDebit: 1050,
    currentCredit: 492,
    currentBalance: 558,
  });
  assert.equal(data.openAmount, 200);
  assert.equal(data.openInvoiceCount, 2);
  assert.equal(data.overdueInvoiceCount, 1);
  assert.equal(data.vatReserve, 17);
  assert.equal(data.quarterLabel, "Q4 2026");
  assert.equal(data.vatReport.periodEnded, false);
  assert.throws(
    () => createVatQuarterClosingJournal(data.vatReport),
    /loopt nog tot en met/,
  );
});

test("berekent btw-reservering uit BTWX en negeert de kwartaalrekening BTWV", async () => {
  const { calculateOverviewData } = await helper;
  const data = calculateOverviewData({
    now: new Date(2026, 11, 15),
    ledgerAccounts: [
      { id: 1, code: "BTWX", category: "BALANS", normalSide: "credit" },
      { id: 2, code: "BTWV", category: "BALANS", normalSide: "credit" },
    ],
    ledgerEntries: [
      {
        date: "2026-10-01",
        lines: [{ account: "BTWX", credit: 121, debit: 0 }],
      },
      {
        date: "2026-12-01",
        lines: [
          { account: "BTWX", debit: 121, credit: 0 },
          { account: "BTWV", credit: 121, debit: 0 },
        ],
      },
    ],
  });

  assert.equal(data.vatReserve, 0);
});

test("maakt een btw-kwartaalstaat en afsluitingsboeking met afrondingsverschil naar VSCH", async () => {
  const { calculateOverviewData, createVatQuarterClosingJournal } = await helper;
  const data = calculateOverviewData({
    now: new Date(2027, 0, 1),
    vatPeriod: { year: 2026, quarter: 4 },
    ledgerAccounts: [
      { code: "OMZ", category: "W&V", normalSide: "credit" },
      { code: "KST", category: "W&V", normalSide: "debit" },
      { code: "BTWX", category: "BALANS", normalSide: "credit" },
      { code: "BTWV", category: "BALANS", normalSide: "credit" },
      { code: "X", category: "BALANS", normalSide: "debit" },
      { code: "VSCH", category: "W&V", normalSide: "debit" },
    ],
    ledgerEntries: [
      {
        date: "2026-10-10",
        number: "SALES",
        lines: [
          { account: "OMZ", credit: 100.49, debit: 0, vatRate: 21, vatAmount: 21.1 },
          { account: "BTWX", credit: 21.1, debit: 0 },
          { account: "OMZ", credit: 200.51, debit: 0, vatRate: 9, vatAmount: 18.05 },
          { account: "BTWX", credit: 18.05, debit: 0 },
        ],
      },
      {
        date: "2026-11-10",
        number: "PURCHASE",
        lines: [
          { account: "KST", debit: 49.95, credit: 0, vatRate: 21, vatAmount: -10.49 },
          { account: "BTWX", debit: 10.45, credit: 0 },
        ],
      },
    ],
  });

  assert.deepEqual(
    [
      data.vatReport.salesHighBase,
      data.vatReport.salesHighBaseRounded,
      data.vatReport.salesHighBaseRounding,
      data.vatReport.salesHighVat,
      data.vatReport.salesHighVatRounded,
      data.vatReport.salesHighVatRounding,
      data.vatReport.salesLowBase,
      data.vatReport.salesLowBaseRounded,
      data.vatReport.salesLowBaseRounding,
      data.vatReport.salesLowVat,
      data.vatReport.salesLowVatRounded,
      data.vatReport.salesLowVatRounding,
      data.vatReport.recoverableVat,
      data.vatReport.recoverableVatRounded,
      data.vatReport.recoverableVatRounding,
      data.vatReport.netVat,
      data.vatReport.netVatRounded,
      data.vatReport.totalSalesRounding,
      data.vatReport.totalVatRounding,
      data.vatReport.reconciliationDifference,
      data.vatReport.vatSettlementDifference,
    ],
    [
      100.49, 100, -0.49, 21.1, 21, -0.1,
      200.51, 201, 0.49, 18.05, 18, -0.05,
      10.49, 10, -0.49, 28.66, 29, 0, 0.34, 0.04, -0.3,
    ],
  );

  const closing = createVatQuarterClosingJournal(data.vatReport);
  assert.equal(closing.date, "2026-12-31");
  assert.equal(closing.number, "BTW-Q4-2026");
  assert.deepEqual(
    closing.lines
      .filter((line) => line.account === "VSCH")
      .map(({ account, debit, credit }) => ({ account, debit, credit })),
    [{ account: "VSCH", debit: 0.3, credit: 0 }],
  );
  assert.deepEqual(
    closing.lines
      .filter((line) => line.account === "BTWV")
      .map(({ account, debit, credit }) => ({ account, debit, credit })),
    [{ account: "BTWV", debit: 0, credit: 29 }],
  );
  const debitCents = closing.lines.reduce(
    (sum, line) => sum + Math.round(line.debit * 100),
    0,
  );
  const creditCents = closing.lines.reduce(
    (sum, line) => sum + Math.round(line.credit * 100),
    0,
  );
  assert.equal(debitCents, creditCents);
  assert.throws(
    () => createVatQuarterClosingJournal({
      ...data.vatReport,
      reconciliationDifferenceCents: 11,
    }),
    /niet-afgeronde/,
  );

  const closedData = calculateOverviewData({
    now: new Date(2027, 0, 1),
    vatPeriod: { year: 2026, quarter: 4 },
    ledgerAccounts: [
      { code: "OMZ", category: "W&V", normalSide: "credit" },
      { code: "KST", category: "W&V", normalSide: "debit" },
      { code: "BTWX", category: "BALANS", normalSide: "credit" },
      { code: "BTWV", category: "BALANS", normalSide: "credit" },
      { code: "X", category: "BALANS", normalSide: "debit" },
      { code: "VSCH", category: "W&V", normalSide: "debit" },
    ],
    ledgerEntries: [
      {
        date: "2026-10-10",
        number: "SALES",
        lines: [
          { account: "OMZ", credit: 100.49, debit: 0, vatRate: 21, vatAmount: 21.1 },
          { account: "BTWX", credit: 21.1, debit: 0 },
          { account: "OMZ", credit: 200.51, debit: 0, vatRate: 9, vatAmount: 18.05 },
          { account: "BTWX", credit: 18.05, debit: 0 },
        ],
      },
      {
        date: "2026-11-10",
        number: "PURCHASE",
        lines: [
          { account: "KST", debit: 49.95, credit: 0, vatRate: 21, vatAmount: -10.49 },
          { account: "BTWX", debit: 10.45, credit: 0 },
        ],
      },
      {
        date: closing.date,
        number: closing.number,
        lines: closing.lines,
      },
    ],
  });
  assert.equal(closedData.vatReserve, 0);
  assert.equal(closedData.vatReport.closed, true);
  assert.equal(closedData.vatReport.vatSettlementDifferenceCents, -30);
});

test("boekt een netto te ontvangen btw-bedrag debet op BTWV", async () => {
  const { calculateOverviewData, createVatQuarterClosingJournal } = await helper;
  const data = calculateOverviewData({
    now: new Date(2027, 0, 1),
    vatPeriod: { year: 2026, quarter: 4 },
    ledgerAccounts: [
      { code: "OMZ", category: "W&V", normalSide: "credit" },
      { code: "KST", category: "W&V", normalSide: "debit" },
      { code: "BTWX", category: "BALANS", normalSide: "credit" },
      { code: "BTWV", category: "BALANS", normalSide: "credit" },
      { code: "X", category: "BALANS", normalSide: "debit" },
      { code: "VSCH", category: "W&V", normalSide: "debit" },
    ],
    ledgerEntries: [
      {
        date: "2026-10-10",
        lines: [
          { account: "OMZ", credit: 10, debit: 0, vatRate: 21, vatAmount: 2.1 },
          { account: "BTWX", credit: 2.1, debit: 0 },
        ],
      },
      {
        date: "2026-11-10",
        lines: [
          { account: "KST", debit: 102.38, credit: 0, vatRate: 21, vatAmount: -21.5 },
          { account: "BTWX", debit: 21.5, credit: 0 },
        ],
      },
    ],
  });
  const closing = createVatQuarterClosingJournal(data.vatReport);
  assert.deepEqual(
    closing.lines
      .filter((line) => line.account === "BTWV")
      .map(({ account, debit, credit }) => ({ account, debit, credit })),
    [{ account: "BTWV", debit: 20, credit: 0 }],
  );
});

test("maakt een zesmaandelijkse bankgrafiek en sorteert recente bankregels", async () => {
  const { calculateOverviewData } = await helper;
  const data = calculateOverviewData({
    now: new Date(2026, 11, 15),
    bankTransactions: [
      { id: 1, boekdatum: "2026-07-12", bedrag: 125.5 },
      { id: 2, boekdatum: "2026-12-10", bedrag: -25.25, tegenpartij: "Leverancier" },
      { id: 3, boekdatum: "2026-06-30", bedrag: 900 },
    ],
  });

  assert.deepEqual(data.months.map((item) => item.key), [
    "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12",
  ]);
  assert.equal(data.months[0].income, 125.5);
  assert.equal(data.months[5].expenses, 25.25);
  assert.deepEqual(data.recentTransactions.map((item) => item.id), [2, 1, 3]);
  assert.equal(data.vatReserve, null);
});
