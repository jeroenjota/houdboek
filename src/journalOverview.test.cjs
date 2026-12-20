const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { join } = require("node:path");

const helper = readFile(join(__dirname, "journalOverview.js"), "utf8")
  .then((source) => import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`));

test("combineert debet en credit zonder de afzonderlijke regels te verliezen", async () => {
  const { groupJournalRows } = await helper;
  const rows = [
    { number: "A", key: "A-0", debit: 100, credit: 0, vatRate: 21, vatAmount: -21 },
    { number: "A", key: "A-1", debit: 0, credit: 121, vatRate: 0 },
    { number: "B", key: "B-0", debit: 50, credit: 0, vatRate: 0 },
    { number: "B", key: "B-1", debit: 0, credit: 50, vatRate: 0 },
  ];
  const [first, second] = groupJournalRows(rows);
  assert.equal(first.debitLines[0].key, "A-0");
  assert.equal(first.creditLines[0].key, "A-1");
  assert.deepEqual([first.debit, first.credit, first.vatRate, first.vatAmount], [100, 121, 21, -21]);
  assert.equal(first.hasDetails, false);
  assert.equal(second.number, "B");
});

test("toont het factuurtotaal in de samenvatting en behoudt journaaltotalen in de details", async () => {
  const { groupJournalRows } = await helper;
  const [group] = groupJournalRows([
    { number: "VF-1", debit: 300, invoiceSummaryAmount: 300 },
    { number: "VF-1", debit: 100, invoiceSummaryAmount: 300 },
    { number: "VF-1", credit: 400, invoiceSummaryAmount: 300 },
  ]);
  assert.deepEqual([group.debit, group.credit], [300, 300]);
  assert.deepEqual(
    [
      group.lines.reduce((sum, line) => sum + Number(line.debit || 0), 0),
      group.lines.reduce((sum, line) => sum + Number(line.credit || 0), 0),
    ],
    [400, 400],
  );
});

test("splitsingen en geselecteerde automatische btw blijven als details beschikbaar", async () => {
  const { groupJournalRows } = await helper;
  const [group] = groupJournalRows([
    { number: "A", key: "A-0", debit: 0.1, vatRate: 0, vatRateRelevant: true, vatAmount: 0 },
    { number: "A", key: "A-1", debit: 0.2, vatRate: 21, vatRateRelevant: true, vatAmount: -0.04 },
    { number: "A", key: "A-2", debit: 0.05, vatRate: 0, isAutomaticVatLine: true },
    { number: "A", key: "A-3", credit: 0.35, vatRate: 0 },
  ]);
  assert.equal(group.hasDetails, true);
  assert.equal(group.lines[2].key, "A-2");
  assert.deepEqual([group.debit, group.credit, group.vatRate, group.vatAmount], [0.3, 0.35, "Gemengd", -0.04]);
});

test("handmatige btw-boeking en nulregels blijven zichtbaar", async () => {
  const { groupJournalRows } = await helper;
  const [group] = groupJournalRows([
    { number: "B", account: "BTWX", debit: 27 },
    { number: "B", account: "BTWV", credit: 27 },
    { number: "B", account: "OVERIG", debit: 0, credit: 0 },
  ]);
  assert.equal(group.debitLines[0].account, "BTWX");
  assert.equal(group.creditLines[0].account, "BTWV");
  assert.equal(group.hasDetails, true);
  assert.equal(group.lines[2].account, "OVERIG");
});

test("verzamelt unieke externen van beide zijden zonder verborgen btw-regels", async () => {
  const { groupJournalRows } = await helper;
  const [group] = groupJournalRows([
    { number: "C", debit: 100, externalId: 1, externalName: "Klant", externalCode: "KLANT" },
    { number: "C", credit: 70, externalId: "1", externalName: "Klant", externalCode: "KLANT" },
    { number: "C", credit: 30, externalId: 2, externalName: "Leverancier", externalCode: "LEV" },
    { number: "C", debit: 0, externalId: 3, externalName: "BTW", isAutomaticVatLine: true },
  ]);
  assert.deepEqual(group.externalLines.map((line) => line.externalCode), ["KLANT", "LEV"]);
});
