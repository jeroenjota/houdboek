const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");

const line = (overrides = {}) => ({
  postingId: 1, date: "2026-03-01", code: "D17", sequence: 2,
  description: "Voorbeeldboeking", invoiceNumber: "26-123",
  accountId: 1, accountCode: "OMZ", accountNumber: "8000", accountName: "Omzet",
  externalName: "", debit: 0, credit: 100, vatRate: 21, vatAmount: 21,
  ...overrides,
});

test("groepeert alle geboekte regels per rekening, inclusief meerdere tegenrekeningen", async () => {
  const { groupLedgerReportRows } = await import("./ledgerReportPdf.js");
  const rows = [
    line(),
    line({ accountId: 2, accountCode: "DEB", accountNumber: "1300", accountName: "Debiteuren", debit: 60, credit: 0, externalName: "Klant", vatRate: null, vatAmount: null }),
    line({ accountId: 3, accountCode: "BANK", accountNumber: "1100", accountName: "Bank", debit: 40, credit: 0, vatRate: null, vatAmount: null }),
    line({ accountId: 4, accountCode: "LEEG", debit: 0, credit: 0 }),
    line({ postingId: 2, date: "2026-01-02", code: "B01", sequence: 1, debit: 10, credit: 0 }),
  ];
  const accounts = groupLedgerReportRows(rows);
  assert.deepEqual(accounts.map((account) => account.code), ["BANK", "DEB", "OMZ"]);
  const omzet = accounts[2].rows;
  assert.deepEqual(omzet.map((row) => row.date), ["2026-01-02", "2026-03-01"]);
  assert.equal(omzet[1].amount, -100);
  assert.equal(omzet[1].counterpart, "DEB, BANK");
  assert.equal(omzet[1].externalName, "Klant");
  assert.equal(accounts[1].rows[0].counterpart, "OMZ");
});

test("berekent begin- en eindstand met debet positief en credit negatief", async () => {
  const { groupLedgerReportRows } = await import("./ledgerReportPdf.js");
  const [credit] = groupLedgerReportRows([
    line({ normalSide: "credit", openingBalance: 500 }),
    line({ postingId: 2, debit: 25.1, credit: 0, normalSide: "credit", openingBalance: 500 }),
  ]);
  assert.equal(credit.openingCents, -50000);
  assert.equal(credit.closingCents, -57490);
});

test("maakt pagina's per rekening met herhaalde kop en één regel per boeking", async (t) => {
  const { createLedgerReportPdf } = await import("./ledgerReportPdf.js");
  const rows = Array.from({ length: 60 }, (_, index) => line({
    postingId: index + 1, sequence: index + 1,
    description: `Boeking${index + 1} ${"zeer lange omschrijving ".repeat(10)}`,
  }));
  rows[0].invoiceNumber = "FACTUURNUMMER-DAT-NIET-MAG-WORDEN-AFGEKAPT";
  rows[0].externalName = "Een bijzonder lange externe naam die volledig moet blijven";
  rows.push(line({
    postingId: 100, accountId: 2, accountCode: "BANK", accountNumber: "1100",
    accountName: "Bank", debit: 121, credit: 0, description: "Bankboeking",
    vatRate: null, vatAmount: null,
  }));
  const pdf = await createLedgerReportPdf({ year: 2026, rows, createdAt: new Date("2027-01-01T12:27:00Z") });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  const text = spawnSync("pdftotext", ["-layout", "-", "-"], { input: pdf, encoding: "utf8" });
  if (text.error?.code === "ENOENT") return t.skip("pdftotext is niet beschikbaar");
  assert.equal(text.status, 0, text.stderr);
  const pages = text.stdout.split("\f").filter((page) => page.trim());
  assert.equal(pages.length, 4);
  assert.match(pages[0], /1100 BANK - Bank/);
  assert.match(pages[1], /8000 OMZ - Omzet/);
  assert.match(pages[2], /8000 OMZ - Omzet \(vervolg\)/);
  assert.match(pages[2], /Boekcode/);
  assert.match(pages[0], /Beginstand: 0,00\s+Eindstand: 121,00\s+Pagina 1\/1/);
  assert.match(pages[1], /Eindstand: -6\.000,00\s+Pagina 1\/3/);
  assert.match(pages[3], /Eindstand: -6\.000,00\s+Pagina 3\/3/);
  pages.forEach((page, index) => assert.match(page.trimEnd(), new RegExp(`01-01-2027,? (om )?13:27\\s+Pagina ${index + 1}/4$`)));
  for (const index of [1, 60]) {
    const row = text.stdout.split("\n").find((value) => value.includes(`Boeking${index} `));
    assert.ok(row, `Boeking ${index} ontbreekt`);
    assert.match(row, /D17/);
    assert.match(row, index === 1 ? /FACTUURNUMMER-DAT-NIET-MAG-WORDEN-AFGEKAPT/ : /26-123/);
    assert.match(row, /-100,00/);
    assert.match(row, /21%/);
    assert.match(row, /21,00/);
  }
  assert.match(text.stdout, /Een bijzonder lange externe naam die volledig moet blijven/);
});

test("vermeldt een leeg boekjaar zonder lege rekeningpagina's", async (t) => {
  const { createLedgerReportPdf } = await import("./ledgerReportPdf.js");
  const pdf = await createLedgerReportPdf({ year: 2026, rows: [] });
  const text = spawnSync("pdftotext", ["-", "-"], { input: pdf, encoding: "utf8" });
  if (text.error?.code === "ENOENT") return t.skip("pdftotext is niet beschikbaar");
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Geen boekingen in dit boekjaar/);
});
