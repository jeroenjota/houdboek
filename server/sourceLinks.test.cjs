const { test } = require("node:test");
const assert = require("node:assert/strict");
const helpers = import("./sourceLinks.js");

test("herkent afzonderlijke factuurverwijzingen naast de volledige referentie", async () => {
  const { referenceCandidates } = await helpers;
  assert.deepEqual(referenceCandidates("26-111 / 26-112;26-113"), [
    "26-111 / 26-112;26-113", "26-111", "26-112", "26-113",
  ]);
});

test("beschermt de boekingswaarden van een gekoppelde betaling", async () => {
  const { sameFinancialJournalLines } = await helpers;
  const original = [{ rekeningcode: "DEBI", externe_id: 1, debet_bedrag: "0.00", credit_bedrag: "121.00", btw_percentage: null, btw_bedrag: null }];
  assert.equal(sameFinancialJournalLines(original, [{ ...original[0], externe_id: "1", credit_bedrag: 121, omschrijving: "Nieuwe omschrijving" }]), true);
  for (const change of [{ externe_id: 2 }, { credit_bedrag: 120 }, { rekeningcode: "OPBG" }, { btw_percentage: 0 }]) {
    assert.equal(sameFinancialJournalLines(original, [{ ...original[0], ...change }]), false);
  }
  assert.equal(sameFinancialJournalLines(original, []), false);
});
