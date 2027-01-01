const { test } = require("node:test");
const assert = require("node:assert/strict");

const helper = import("./overviewData.mjs");

test("telt debet en credit per maand voor alleen de gekozen rekening en het gekozen boekjaar", async () => {
  const { calculateAccountMonthlyTotals } = await helper;
  const entries = [
    { date: "2026-01-01", lines: [
      { account: "BANK", debit: 0.1 },
      { account: "BANK", debit: 0.2, credit: 0.05 },
      { account: "OMZ", credit: 50 },
    ] },
    { date: "2026-12-31", lines: [{ account: "BANK", credit: "12.34" }] },
    { date: "2025-12-31", lines: [{ account: "BANK", debit: 100 }] },
    { date: "2027-01-01", lines: [{ account: "BANK", credit: 100 }] },
  ];
  const months = calculateAccountMonthlyTotals(entries, "BANK", 2026);
  assert.equal(months.length, 12);
  assert.deepEqual([months[0].key, months[0].debit, months[0].credit], ["2026-01", 0.3, 0.05]);
  assert.deepEqual([months[1].debit, months[1].credit], [0, 0]);
  assert.deepEqual([months[11].key, months[11].debit, months[11].credit], ["2026-12", 0, 12.34]);
  const sales = calculateAccountMonthlyTotals(entries, "OMZ", 2026);
  assert.deepEqual([sales[0].debit, sales[0].credit], [0, 50]);
  assert.throws(() => calculateAccountMonthlyTotals(entries, "BANK", 0), /Ongeldig boekjaar/);
});

test("vergelijkt maanden met dezelfde rekening in het vorige boekjaar", async () => {
  const { calculateAccountYearComparison } = await helper;
  const entries = [
    { date: "2025-01-02", lines: [{ account: "BANK", debit: 12.34, credit: 1 }] },
    { date: "2025-12-30", lines: [{ account: "BANK", credit: 80 }] },
    { date: "2026-01-01", lines: [{ account: "BANK", debit: 0.1 }, { account: "BANK", debit: 0.2 }] },
    { date: "2026-12-31", lines: [{ account: "BANK", credit: 50 }, { account: "OMZ", debit: 500 }] },
    { date: "2024-01-01", lines: [{ account: "BANK", debit: 999 }] },
    { date: "2027-01-01", lines: [{ account: "BANK", debit: 999 }] },
  ];
  const months = calculateAccountYearComparison(entries, "BANK", 2026);
  assert.equal(months.length, 12);
  assert.deepEqual(
    [months[0].previous.key, months[0].previous.debit, months[0].previous.credit,
      months[0].current.key, months[0].current.debit, months[0].current.credit],
    ["2025-01", 12.34, 1, "2026-01", 0.3, 0],
  );
  assert.deepEqual([months[11].previous.credit, months[11].current.credit], [80, 50]);
  assert.deepEqual([months[1].previous.debit, months[1].current.debit], [0, 0]);
  assert.deepEqual([months[0].previous.balance, months[0].current.balance], [11.34, 0.3]);
  assert.deepEqual([months[11].previous.balance, months[11].current.balance], [-80, -50]);
  assert.equal(calculateAccountYearComparison([], "BANK", 1000)[0].previous, null);
});

test("schaalt de grafiek op absolute maandsaldi voor beide jaren", async () => {
  const { calculateAccountYearComparison, calculateAccountChartScale } = await helper;
  const compare = (lines) => calculateAccountYearComparison(
    [{ date: "2025-01-01", lines: [lines[0]] }, { date: "2026-01-01", lines: [lines[1]] }],
    "BANK",
    2026,
  );
  assert.deepEqual(calculateAccountChartScale(compare([
    { account: "BANK", credit: 30 }, { account: "BANK", debit: 10 },
  ])), { min: 0, max: 30, range: 30, zeroPercent: 100 });
  assert.deepEqual(calculateAccountChartScale(compare([
    { account: "BANK", credit: 30 }, { account: "BANK", credit: 10 },
  ])), { min: 0, max: 30, range: 30, zeroPercent: 100 });
  assert.deepEqual(calculateAccountChartScale(compare([
    { account: "BANK", debit: 10 }, { account: "BANK", debit: 5 },
  ])), { min: 0, max: 10, range: 10, zeroPercent: 100 });
  assert.deepEqual(calculateAccountChartScale(compare([
    { account: "BANK" }, { account: "BANK" },
  ])), { min: 0, max: 1, range: 1, zeroPercent: 100 });
});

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

test("classificeert btw op verkoopfacturen met kosten- en balansrekeningen als verkoop-btw", async () => {
  const { calculateOverviewData } = await helper;
  const data = calculateOverviewData({
    fiscalYear: 2026,
    vatPeriod: { year: 2026, quarter: 1 },
    ledgerAccounts: [
      { code: "KOTO", category: "W&V", normalSide: "debit" },
      { code: "TOUR", category: "BALANS", normalSide: "debit" },
      { code: "BTWX", category: "BALANS", normalSide: "credit" },
    ],
    ledgerEntries: [
      {
        date: "2026-01-15",
        entryMode: "invoice",
        lines: [
          { account: "KOTO", credit: 60, vatRate: 21, vatAmount: 12.6 },
          { account: "TOUR", credit: 30, vatRate: 21, vatAmount: 6.3 },
          { account: "KOTO", debit: 10, vatRate: 21, vatAmount: -2.1 },
          { account: "BTWX", credit: 16.8 },
        ],
      },
      {
        date: "2026-01-16",
        entryMode: "journal",
        salesInvoiceForVat: true,
        lines: [
          { account: "TOUR", credit: 10, vatRate: 9, vatAmount: 0.9 },
          { account: "BTWX", credit: 0.9 },
        ],
      },
      {
        date: "2026-02-01",
        entryMode: "journal",
        lines: [
          { account: "KOTO", debit: 20, vatRate: 21, vatAmount: -4.2 },
          { account: "BTWX", debit: 4.2 },
        ],
      },
    ],
  });
  assert.deepEqual([
    data.vatReport.salesHighBase, data.vatReport.salesHighVat,
    data.vatReport.salesLowBase, data.vatReport.salesLowVat,
    data.vatReport.recoverableVat, data.vatReport.netVat,
    data.vatReport.reconciliationDifference,
  ], [80, 16.8, 10, 0.9, 4.2, 13.5, 0]);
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

test("verrekent het BTWX-restant van afgesloten kwartalen eenmalig in het volgende kwartaal", async () => {
  const { calculateOverviewData, createVatQuarterClosingJournal } = await helper;
  const ledgerAccounts = [
    { code: "KST", category: "W&V", normalSide: "debit" },
    ...["BTWX", "BTWV", "X", "VSCH"].map((code) => ({ code, category: "BALANS", normalSide: "credit" })),
  ];
  const cost = (date, vatRate) => ({
    date,
    number: date,
    lines: [
      { account: "KST", debit: 100, credit: 0, vatRate, vatAmount: vatRate ? -21 : null },
      { account: "BTWX", debit: vatRate ? 21 : 1.92, credit: 0 },
    ],
  });
  const ledgerEntries = [
    { date: "2026-03-31", number: "BTW-Q1-2026", lines: [] },
    cost("2026-02-01", 0),
    cost("2026-08-01", 21),
  ];
  const report = (quarter) => calculateOverviewData({
    ledgerAccounts,
    ledgerEntries,
    invoices: [],
    bankTransactions: [],
    vatPeriod: { year: 2026, quarter },
    now: new Date(2027, 0, 2),
  }).vatReport;

  const open = report(3);
  assert.deepEqual(
    [open.carryOver, open.recoverableVat, open.netVatRounded, open.reconciliationDifference],
    [-1.92, 22.92, -23, 0],
  );
  const closing = createVatQuarterClosingJournal(open);
  ledgerEntries.push(closing);

  const closed = report(3);
  assert.deepEqual(
    [closed.carryOver, closed.recoverableVat, closed.reconciliationDifference],
    [-1.92, 22.92, 0],
  );
  assert.equal(report(4).carryOver, 0);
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

test("maakt een bankgrafiek voor het hele boekjaar en sorteert recente bankregels", async () => {
  const { calculateOverviewData } = await helper;
  const data = calculateOverviewData({
    now: new Date(2026, 11, 15),
    bankTransactions: [
      { id: 1, boekdatum: "2026-07-12", bedrag: 125.5 },
      { id: 2, boekdatum: "2026-12-10", bedrag: -25.25, tegenpartij: "Leverancier" },
      { id: 3, boekdatum: "2026-06-30", bedrag: 900 },
      { id: 4, boekdatum: "2027-01-01", bedrag: 1000 },
    ],
  });

  assert.deepEqual(data.months.map((item) => item.key), [
    "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06",
    "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12",
  ]);
  assert.equal(data.months[0].income, 0);
  assert.equal(data.months[5].income, 900);
  assert.equal(data.months[6].income, 125.5);
  assert.equal(data.months[11].expenses, 25.25);
  assert.deepEqual(data.recentTransactions.map((item) => item.id), [2, 1, 3]);
  assert.equal(data.vatReserve, null);
});

test("toont ook begin en einde van een toekomstig boekjaar", async () => {
  const { calculateOverviewData } = await helper;
  const data = calculateOverviewData({
    now: new Date(2026, 0, 1),
    fiscalYear: 2027,
    bankTransactions: [
      { id: 1, boekdatum: "2027-01-01", bedrag: 10 },
      { id: 2, boekdatum: "2027-12-31", bedrag: -5 },
      { id: 3, boekdatum: "2028-01-01", bedrag: 100 },
    ],
  });
  assert.equal(data.months.length, 12);
  assert.equal(data.months[0].key, "2027-01");
  assert.equal(data.months[0].income, 10);
  assert.equal(data.months[11].key, "2027-12");
  assert.equal(data.months[11].expenses, 5);
  assert.equal(data.months.reduce((sum, item) => sum + item.income - item.expenses, 0), 5);
});
