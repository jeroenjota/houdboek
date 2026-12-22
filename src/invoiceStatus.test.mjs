import { test } from "node:test";
import assert from "node:assert/strict";
import { invoiceDisplayStatus } from "./invoiceStatus.mjs";

test("marks unpaid invoices overdue only after their due date", () => {
  assert.equal(invoiceDisplayStatus("open", "2026-12-21", "2026-12-22"), "Te laat");
  assert.equal(invoiceDisplayStatus("sent", "2026-12-22", "2026-12-22"), "Verzonden");
  assert.equal(invoiceDisplayStatus("open", "2026-12-23", "2026-12-22"), "Openstaand");
});

test("paid, draft, and unknown invoices are not made overdue by their due date", () => {
  assert.equal(invoiceDisplayStatus("paid", "2026-12-01", "2026-12-22"), "Betaald");
  assert.equal(invoiceDisplayStatus("draft", "2026-12-01", "2026-12-22"), "Concept");
  assert.equal(invoiceDisplayStatus("unknown", "2026-12-01", "2026-12-22"), "Onbekend");
});
