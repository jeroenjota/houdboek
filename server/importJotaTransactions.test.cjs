const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildBankImportPlan,
  buildImportPlan,
  parseSemicolonCsv,
  parseTransactionFile,
} = require("./importJotaTransactions.cjs");

const columns = [
  "Date", "Nr", "Doc", "DocInvoice", "Description", "AccountDebit",
  "AccountCredit", "Amount", "VatCode", "Cc1", "Cc1Des", "Cc3",
  "Cc3Des", "VatRate", "VatTaxable", "VatPosted",
];

function row(overrides = {}) {
  return {
    Date: "03-04-2026",
    Nr: "D01",
    Doc: "10",
    DocInvoice: "",
    Description: "Testboeking",
    AccountDebit: "TOUR",
    AccountCredit: "KOTO",
    Amount: "24,00",
    VatCode: "",
    Cc1: "",
    Cc1Des: "",
    Cc3: "",
    Cc3Des: "",
    VatRate: "",
    VatTaxable: "",
    VatPosted: "",
    ...overrides,
  };
}

function context(rows) {
  return {
    rows,
    invoices: [{
      id: 54,
      factuurnummer: "26-101",
      journaalpost_id: 154,
      boekcode: null,
    }],
    invoiceLines: [{
      id: 1,
      factuurnummer: "26-101",
      rekeningcode: "TOUR",
      netto_bedrag: 100,
      btw_bedrag: 0,
    }],
    accounts: [
      { id: 1, rekeningcode: "DEBI", externe_verplicht: 1 },
      { id: 2, rekeningcode: "CRED", externe_verplicht: 1 },
      { id: 3, rekeningcode: "TOUR", externe_verplicht: 0 },
      { id: 4, rekeningcode: "KOTO", externe_verplicht: 0 },
      { id: 5, rekeningcode: "OPBG", externe_verplicht: 0 },
      { id: 6, rekeningcode: "BTWX", externe_verplicht: 0 },
      { id: 7, rekeningcode: "BTWV", externe_verplicht: 0 },
      { id: 8, rekeningcode: "BANK", externe_verplicht: 0 },
    ],
    externals: [
      { id: 12, code: "AMEX", naam: "American Express", relatietype: "klant" },
      { id: 10, code: "TBL", naam: "ToursByLocals", relatietype: "klant" },
      { id: 11, code: "WESTR_ROND", naam: "Westeinder Rondvaart", relatietype: "leverancier" },
      { id: 13, code: "SIMO", naam: "Simone Hoeve", relatietype: "klant" },
      { id: 14, code: "GYG", naam: "GetYourGuide", relatietype: "klant" },
    ],
  };
}

test("parses quoted semicolon data and doubled quotes", () => {
  const parsed = parseSemicolonCsv(
    `${columns.join(";")}\r\n${columns.map((column) => {
      if (column === "Description") return '"Kosten; ""extra"" regel"';
      if (column === "Date") return "03-04-2026";
      if (column === "Amount") return "24,00";
      return "";
    }).join(";")}\r\n`,
  );
  assert.equal(parsed[0].Description, 'Kosten; "extra" regel');
  assert.equal(parsed[0].Amount, "24,00");
});

test("parses the 2025 semicolon export without Cc1 columns and uses J25 book numbers", () => {
  const parsed = parseTransactionFile(
    "Date;Nr;Doc;DocInvoice;Description;AccountDebit;AccountCredit;Amount;VatCode;Cc3;Cc3Des;VatRate;VatTaxable;VatPosted\n" +
    "2025-01-01;D01;1;;TC 37683; Hotelbeds Anne Frank;TOUR;KOTO;19.95;;;;;;\n",
  );
  assert.equal(parsed[0].Date, "2025-01-01");
  assert.equal(parsed[0].Description, "TC 37683; Hotelbeds Anne Frank");
  assert.equal(parsed[0].Cc1, "");
  assert.equal(parsed[0].Cc1Des, "");

  const plan = buildImportPlan({
    ...context([row({
      Date: "01-01-2025",
      Nr: "D01",
      Doc: "1",
      DocInvoice: "25-999",
    })]),
    invoices: [],
    invoiceLines: [],
    year: 2025,
  });
  assert.equal(plan.groups[0].bookNumber, "J25-D01-20250101-1");
  assert.equal(plan.importReference, "Jota2025 import");
  assert.deepEqual(plan.missingInvoices, ["25-999"]);
});

test("excludes invoice source lines and bank groups, imports supplementary D lines and maps counterparties", () => {
  const rows = [
    row({
      DocInvoice: "26-101",
      Description: "Factuurregel",
      AccountDebit: "TBL",
      AccountCredit: "TOUR",
      Amount: "100,00",
    }),
    row({ Description: "Tourkosten" }),
    row({
      Description: "Netto omzet",
      AccountCredit: "OPBG",
      Amount: "121,00",
      VatCode: "-V21",
      VatRate: "-21",
      VatTaxable: "100,00",
      VatPosted: "-21,00",
    }),
    row({
      Date: "04-04-2026",
      Nr: "D??",
      Doc: "11",
      Description: "Westeinder Rondvaart",
      AccountDebit: "KOTO",
      AccountCredit: "CRED",
      Amount: "175,00",
      Cc3: "-WESTR_RONDV",
      Cc3Des: "Westeinder Rondvaart",
    }),
    row({
      Date: "05-04-2026",
      Nr: "B01",
      Doc: "12",
      Description: "Bankregel",
      AccountDebit: "CRED",
      AccountCredit: "BANK",
      Amount: "10,00",
    }),
    row({
      Date: "06-04-2026",
      Nr: "D02",
      Doc: "13",
      Description: "Oude klantrekening",
      AccountDebit: "AMEX",
      AccountCredit: "TOUR",
      Amount: "50,00",
    }),
    row({
      Date: "07-04-2026",
      Nr: "C01",
      Doc: "14",
      Description: "Voorbelasting",
      AccountDebit: "TOUR",
      AccountCredit: "KOTO",
      Amount: "121,00",
      VatCode: "I21",
      VatRate: "21",
      VatTaxable: "100,00",
      VatPosted: "21,00",
    }),
  ];

  const plan = buildImportPlan(context(rows));
  assert.equal(plan.sourceRows, 7);
  assert.equal(plan.matchedInvoiceRows, 1);
  assert.equal(plan.bankRowsExcluded, 1);
  assert.equal(plan.bankGroupsExcluded, 1);
  assert.equal(plan.importedSourceRows, 5);
  assert.equal(plan.dRows, 4);
  assert.equal(plan.vatRows, 2);
  assert.equal(plan.groups.length, 4);
  assert.deepEqual(plan.invoiceCodeUpdates, [{
    invoiceNumber: "26-101",
    postingId: 154,
    code: "D01",
  }]);

  const supplementary = plan.groups.find((group) => group.bookCode === "D01");
  assert.equal(supplementary.lines.length, 5);
  const revenue = supplementary.lines.find((line) => line.accountCode === "OPBG");
  assert.equal(revenue.creditCents, 10000);
  assert.equal(revenue.vatRate, 21);
  assert.equal(revenue.vatAmount, 21);
  assert.equal(supplementary.lines.find((line) => line.accountCode === "BTWX").creditCents, 2100);
  assert.equal(supplementary.lines.some((line) => line.accountCode === "BTWV"), false);

  const supplierPosting = plan.groups.find((group) => group.sourceCode === "D??");
  assert.equal(supplierPosting.bookCode, "D17");
  assert.match(supplierPosting.bookNumber, /J26-DXX-/);
  assert.equal(supplierPosting.lines.find((line) => line.accountCode === "CRED").externalId, 11);

  const legacyCustomerPosting = plan.groups.find((group) => group.bookCode === "D02");
  assert.equal(legacyCustomerPosting.lines[0].accountCode, "DEBI");
  assert.equal(legacyCustomerPosting.lines[0].externalId, 12);

  const inputVatPosting = plan.groups.find((group) => group.bookCode === "C01");
  assert.equal(inputVatPosting.lines.find((line) => line.accountCode === "BTWX").debitCents, 2100);
  assert.equal(inputVatPosting.lines.find((line) => line.accountCode === "TOUR").vatAmount, -21);
});

test("includes bank groups as ordinary journal postings when requested", () => {
  const plan = buildImportPlan({
    ...context([row({
      Nr: "B01",
      Doc: "12",
      Description: "Bankregel",
      AccountDebit: "KOTO",
      AccountCredit: "BANK",
      Amount: "10,00",
    })]),
    includeBankPostings: true,
    existingBookNumbers: ["J26-B01-20260403-12"],
  });

  assert.equal(plan.bankGroupsIncluded, 1);
  assert.equal(plan.bankRowsIncluded, 1);
  assert.equal(plan.bankGroupsExcluded, 0);
  assert.equal(plan.groups.length, 1);
  assert.equal(plan.existingImportBookNumbers, 1);
  assert.equal(plan.unusedImportBookNumbers, 0);
  assert.equal(plan.groups[0].bookNumber, "J26-B01-20260403-12");
  assert.equal(plan.groups[0].lines.find((line) => line.accountCode === "BANK").creditCents, 1000);
});

test("rejects VAT data that does not balance to the source amount", () => {
  const rows = [
    row({
      DocInvoice: "26-101",
      AccountDebit: "TBL",
      AccountCredit: "TOUR",
      Amount: "100,00",
    }),
    row({
      AccountCredit: "OPBG",
      Amount: "121,00",
      VatCode: "V21",
      VatRate: "21",
      VatTaxable: "99,00",
      VatPosted: "-21,00",
    }),
  ];

  assert.throws(() => buildImportPlan(context(rows)), /btw-gegevens komen niet overeen/);
});

test("maps 2025 customer control accounts to DEBI and their external", () => {
  const plan = buildImportPlan({
    ...context([row({
      Date: "10-04-2025",
      Nr: "D04",
      Doc: "1",
      DocInvoice: "25-060",
      AccountDebit: "GYG",
    })]),
    invoiceLines: [],
    invoices: [],
    year: 2025,
  });
  const debtorLine = plan.groups[0].lines.find((line) => line.accountCode === "DEBI");
  assert.equal(debtorLine.externalId, 14);
  assert.equal(debtorLine.debitCents, 2400);
  assert.deepEqual(plan.missingInvoices, ["25-060"]);
});

test("rejects conflicting D-code assignments for one invoice", () => {
  const rows = [
    row({
      DocInvoice: "26-101",
      AccountDebit: "TBL",
      AccountCredit: "TOUR",
      Amount: "100,00",
    }),
    row({
      Nr: "D02",
      Doc: "11",
      DocInvoice: "26-101",
      Amount: "100,00",
    }),
  ];

  assert.throws(() => buildImportPlan(context(rows)), /niet eenduidig gekoppeld/);
});

test("matches bank postings by date, signed cents, preserves VAT splits", () => {
  const plan = buildBankImportPlan({
    ...context([]),
    rows: [row({
      Nr: "B01",
      Doc: "20",
      AccountDebit: "KOTO",
      AccountCredit: "BANK",
      Amount: "121,00",
      VatCode: "I21",
      VatRate: "21",
      VatTaxable: "100,00",
      VatPosted: "21,00",
    })],
    bankTransactions: [{
      id: 400,
      boekdatum: "2026-04-03",
      bedrag: -121,
      status: "nieuw",
      journaalpost_id: null,
    }],
    bankAccountCode: "BANK",
  });

  assert.equal(plan.groups.length, 1);
  assert.equal(plan.groups[0].bankTransactionId, 400);
  assert.equal(plan.groups[0].lines.find((line) => line.accountCode === "BANK").creditCents, 12100);
  assert.equal(plan.groups[0].lines.find((line) => line.accountCode === "BTWX").debitCents, 2100);
  assert.equal(plan.unmatchedBankTransactions, 0);
});

test("maps legacy customer bank counterpart codes to DEBI and their external", () => {
  const plan = buildBankImportPlan({
    ...context([]),
    rows: [row({
      Nr: "B01",
      Doc: "21",
      AccountDebit: "BANK",
      AccountCredit: "SIMO",
      Amount: "50,00",
    })],
    bankTransactions: [{
      id: 401,
      boekdatum: "2026-04-03",
      bedrag: 50,
      status: "nieuw",
      journaalpost_id: null,
    }],
    bankAccountCode: "BANK",
  });

  const debtorLine = plan.groups[0].lines.find((line) => line.accountCode === "DEBI");
  assert.equal(debtorLine.externalId, 13);
  assert.equal(debtorLine.creditCents, 5000);
});

test("leaves ambiguous bank matches and conflicting external mappings for review", () => {
  const sharedRow = (doc) => row({
    Nr: "B01",
    Doc: doc,
    AccountDebit: "TBL",
    AccountCredit: "BANK",
    Amount: "50,00",
  });
  const plan = buildBankImportPlan({
    ...context([]),
    rows: [sharedRow("22"), sharedRow("23")],
    bankTransactions: [
      { id: 402, boekdatum: "2026-04-03", bedrag: -50, status: "nieuw", journaalpost_id: null },
      { id: 403, boekdatum: "2026-04-03", bedrag: -50, status: "nieuw", journaalpost_id: null },
      { id: 404, boekdatum: "2026-04-04", bedrag: -25, status: "nieuw", journaalpost_id: null },
    ],
    bankAccountCode: "BANK",
  });

  assert.equal(plan.groups.length, 0);
  assert.equal(plan.ambiguousSourceGroups, 2);
  assert.equal(plan.unmatchedBankTransactions, 1);
});

test("does not post when the export counterparty conflicts with the bank IBAN match", () => {
  const plan = buildBankImportPlan({
    ...context([]),
    rows: [row({
      Nr: "B01",
      Doc: "24",
      AccountDebit: "BANK",
      AccountCredit: "TBL",
      Amount: "50,00",
    })],
    bankTransactions: [{
      id: 405,
      boekdatum: "2026-04-03",
      bedrag: 50,
      status: "nieuw",
      journaalpost_id: null,
      tegenpartij_externe_id: 12,
    }],
    bankAccountCode: "BANK",
  });

  assert.equal(plan.groups.length, 0);
  assert.equal(plan.externalConflicts, 1);
});
