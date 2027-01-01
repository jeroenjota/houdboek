import assert from "node:assert/strict";
import { test } from "node:test";
import { isListedInFiscalYear } from "./fiscalYear.mjs";

test("toont openstaande en dit jaar betaalde facturen uit eerdere boekjaren", () => {
  const listed = (date, open, paymentDate) => isListedInFiscalYear(date, 2027, { open, paymentDate });
  assert.equal(listed("2027-02-01", false, "2027-03-01"), true);
  assert.equal(listed("2026-12-01", true, ""), true);
  assert.equal(listed("2026-12-01", false, "2027-01-10"), true);
  assert.equal(listed("2026-12-01", false, "2026-12-20"), false);
  assert.equal(listed("2028-01-01", true, ""), false);
});
