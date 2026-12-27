const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const sharp = require("sharp");

test("maakt een leesbare PDF met factuurgegevens en WebP-logo", async (t) => {
  const { createInvoicePdf } = await import("./invoicePdf.js");
  const image = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#4d70e6" } }).webp().toBuffer();
  const invoice = {
    number: "26-123", dateIso: "2026-03-01", dueIso: "2026-03-31",
    statusCode: "draft", amount: 968, isReconstructed: false,
    lines: Array.from({ length: 80 }, (_, i) => ({
      description: `Factuurregel ${i + 1}`, quantity: 1, unit: "uur",
      unitPrice: 10, netAmount: 10, vatRate: 21, vatAmount: 2.1,
    })),
  };
  const pdf = await createInvoicePdf({
    invoice,
    customer: { naam: "Voorbeeld Klant", adres1: "Voorbeeldstraat 1", postcode: "1234 AB", plaats: "Amsterdam", land_code: "NL" },
    company: { bedrijfsnaam: "Voorbeeldbedrijf", iban: "NL00BANK0123456789", bedrijfslogo: `data:image/webp;base64,${image.toString("base64")}` },
    createdAt: new Date("2026-03-01T10:00:00.000Z"),
  });
  const secondPdf = await createInvoicePdf({
    invoice,
    customer: { naam: "Voorbeeld Klant", adres1: "Voorbeeldstraat 1", postcode: "1234 AB", plaats: "Amsterdam", land_code: "NL" },
    company: { bedrijfsnaam: "Voorbeeldbedrijf", iban: "NL00BANK0123456789", bedrijfslogo: `data:image/webp;base64,${image.toString("base64")}` },
    createdAt: new Date("2026-03-01T10:00:00.000Z"),
  });
  assert.deepEqual(pdf, secondPdf);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  const text = spawnSync("pdftotext", ["-layout", "-", "-"], { input: pdf, encoding: "utf8" });
  if (text.error?.code === "ENOENT") return t.skip("pdftotext is niet beschikbaar");
  assert.equal(text.status, 0, text.stderr);
  for (const expected of ["26-123", "Voorbeeld Klant", "Factuurregel 1", "Factuurregel 80", "BTW 21%", "TOTAAL", "968,00"]) {
    assert.ok(text.stdout.includes(expected), `Ontbreekt in PDF: ${expected}`);
  }
});

test("vermeldt bij reconstructies onbekende btw en dat het geen originele factuur is", async (t) => {
  const { createInvoicePdf } = await import("./invoicePdf.js");
  const pdf = await createInvoicePdf({
    invoice: {
      number: "oud", dateIso: "2026-01-01", dueIso: null, amount: 10,
      isReconstructed: true, lines: [{ description: "Historische regel", total: 10 }],
    },
    customer: { naam: "Klant" },
    company: { bedrijfsnaam: "Bedrijf" },
  });
  const text = spawnSync("pdftotext", ["-layout", "-", "-"], { input: pdf, encoding: "utf8" });
  if (text.error?.code === "ENOENT") return t.skip("pdftotext is niet beschikbaar");
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /geen originele factuur/);
  assert.match(text.stdout, /BTW-specificatie: Onbekend/);
  assert.match(text.stdout, /Historische regel/);
});
