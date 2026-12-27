import { test } from "node:test";
import assert from "node:assert/strict";
import { sortInvoices } from "./invoiceSorting.mjs";

test("sorteert verkoopfacturen natuurlijk, numeriek en op ISO-datum zonder invoer te wijzigen", () => {
  const rows = [
    { number: "F10", customer: "Zulu", dateIso: "2026-02-01", amount: 10, status: "Openstaand" },
    { number: "F2", customer: "Alfa", dateIso: "2026-11-01", amount: -2, status: "Betaald" },
    { number: "F1", customer: "Beta", dateIso: "2026-01-15", amount: 100, status: "Concept" },
  ];
  const numbers = (column, direction) =>
    sortInvoices(rows, "verkoop", column, direction).map((invoice) => invoice.number);

  assert.deepEqual(numbers("number", "asc"), ["F1", "F2", "F10"]);
  assert.deepEqual(numbers("party", "desc"), ["F10", "F1", "F2"]);
  assert.deepEqual(numbers("date", "asc"), ["F1", "F10", "F2"]);
  assert.deepEqual(numbers("amount", "asc"), ["F2", "F10", "F1"]);
  assert.deepEqual(numbers("status", "desc"), ["F10", "F1", "F2"]);
  assert.deepEqual(rows.map((invoice) => invoice.number), ["F10", "F2", "F1"]);
  assert.deepEqual(numbers("", "asc"), ["F10", "F2", "F1"]);
});

test("sorteert inkoopfacturen op de getoonde status en numerieke bedragen", () => {
  const rows = [
    { factuurnummer: "I10", leverancier_naam: "Zulu", totaal: "12.50", betaaldatum: "2026-01-01", vervaldatum: "2099-01-01" },
    { factuurnummer: "I2", leverancier_naam: "Alfa", totaal: "2.00", betaaldatum: null, vervaldatum: "2099-01-02" },
  ];
  const numbers = (column, direction) =>
    sortInvoices(rows, "inkoop", column, direction).map((invoice) => invoice.factuurnummer);

  assert.deepEqual(numbers("number", "asc"), ["I2", "I10"]);
  assert.deepEqual(numbers("party", "asc"), ["I2", "I10"]);
  assert.deepEqual(numbers("amount", "desc"), ["I10", "I2"]);
  assert.deepEqual(numbers("status", "asc"), ["I10", "I2"]);
});

test("plaatst ontbrekende vervaldata achteraan in beide richtingen", () => {
  const rows = [
    { number: "zonder", dueIso: null },
    { number: "laat", dueIso: "2026-12-01" },
    { number: "vroeg", dueIso: "2026-01-01" },
  ];
  assert.deepEqual(sortInvoices(rows, "verkoop", "due", "asc").map((row) => row.number),
    ["vroeg", "laat", "zonder"]);
  assert.deepEqual(sortInvoices(rows, "verkoop", "due", "desc").map((row) => row.number),
    ["laat", "vroeg", "zonder"]);
});
