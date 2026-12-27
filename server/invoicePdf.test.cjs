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
  assert.match(text.stdout, /BTW-specificatie\s+Onbekend/);
  assert.match(text.stdout, /Historische regel/);
});

test("vervangt alleen bij herinneringen de PDF-kop FACTUUR door HERINNERING", async (t) => {
  const { createInvoicePdf } = await import("./invoicePdf.js");
  const invoice = {
    number: "26-123", dateIso: "2026-01-01", amount: 121, isReconstructed: false,
    lines: [{ description: "Dienst", quantity: 1, unitPrice: 100, netAmount: 100, vatRate: 21, vatAmount: 21 }],
  };
  const args = { invoice, customer: { naam: "Klant" }, company: { bedrijfsnaam: "Bedrijf" } };
  for (const [options, heading] of [
    [{}, "FACTUUR"],
    [{ isReminder: true }, "HERINNERING"],
    [{ invoice: { ...invoice, isReconstructed: true }, isReminder: true }, "GERECONSTRUEERDE HERINNERING"],
  ]) {
    const pdf = await createInvoicePdf({ ...args, ...options });
    const text = spawnSync("pdftotext", ["-layout", "-", "-"], { input: pdf, encoding: "utf8" });
    if (text.error?.code === "ENOENT") return t.skip("pdftotext is niet beschikbaar");
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, new RegExp(`^\\s*${heading}\\s*$`, "m"));
    assert.match(text.stdout, /26-123/);
    assert.match(text.stdout, /121,00/);
    if (options.invoice?.isReconstructed) assert.match(text.stdout, /geen originele factuur/);
  }
});

test("gebruikt EB Garamond en geeft de beschrijving meer ruimte", async (t) => {
  const { createInvoicePdf } = await import("./invoicePdf.js");
  const description = "TC 42594 Transfer Balo Travel GmbH — transfer luchthaven naar hotel";
  const pdf = await createInvoicePdf({
    invoice: {
      number: "26-160", dateIso: "2026-12-14", dueIso: "2027-01-13",
      statusCode: "draft", amount: 187.55, isReconstructed: false,
      lines: [{ description, quantity: 2.5, unit: "½ dag", unitPrice: 62, netAmount: 155, vatRate: 21, vatAmount: 32.55 }],
    },
    customer: { naam: "Klant Łódź" },
    company: { bedrijfsnaam: "Voorbeeldbedrijf" },
  });
  const fonts = spawnSync("pdffonts", ["-"], { input: pdf, encoding: "utf8" });
  const text = spawnSync("pdftotext", ["-layout", "-", "-"], { input: pdf, encoding: "utf8" });
  const bbox = spawnSync("pdftotext", ["-bbox", "-", "-"], { input: pdf, encoding: "utf8" });
  if ([fonts, text, bbox].some((result) => result.error?.code === "ENOENT")) {
    return t.skip("pdffonts of pdftotext is niet beschikbaar");
  }
  for (const result of [fonts, text, bbox]) assert.equal(result.status, 0, result.stderr);
  assert.match(fonts.stdout, /EBGaramond-Regular/);
  assert.match(fonts.stdout, /EBGaramond-Bold/);
  assert.match(text.stdout, /Klant Łódź/);
  const line = text.stdout.split("\n").find((value) => value.includes(description));
  assert.ok(line, "De beschrijving moet op één regel passen.");
  assert.match(line, /2,5\s+½ dag/);
  assert.match(line, /155,00/);
  const words = [...bbox.stdout.matchAll(/<word xMin="([\d.]+)"[^>]*>([^<]+)<\/word>/g)];
  const x = (word) => Number(words.find((match) => match[2] === word)?.[1]);
  assert.ok(x("Aantal") - x("Beschrijving") > 260, "Aantal moet rechts van de brede beschrijvingskolom staan.");
  assert.ok(x("Eenheid") > x("Aantal"), "Eenheid moet rechts van Aantal staan.");
});

test("lijnt totaalgegevens uit en tekent blauwe lijnen rond het totaalblok", async (t) => {
  const { createInvoicePdf } = await import("./invoicePdf.js");
  const pdf = await createInvoicePdf({
    invoice: {
      number: "26-160", dateIso: "2026-12-14", dueIso: "2027-01-13",
      statusCode: "draft", amount: 363, isReconstructed: false,
      lines: ["A", "B", "C"].map((letter) => ({
        description: `Regel ${letter}`, quantity: 1, unit: "dag", unitPrice: 100,
        netAmount: 100, vatRate: 21, vatAmount: 21,
      })),
    },
    customer: { naam: "Voorbeeldklant" },
    company: { bedrijfsnaam: "Voorbeeldbedrijf" },
  });
  const svg = spawnSync("pdftocairo", ["-svg", "-", "-"], { input: pdf, encoding: "utf8" });
  if (svg.error?.code === "ENOENT") return t.skip("pdftocairo is niet beschikbaar");
  assert.equal(svg.status, 0, svg.stderr);
  const lines = [...svg.stdout.matchAll(/<path\b[^>]*>/g)].flatMap(([path]) => {
    const color = path.match(/stroke="rgb\(([\d.]+)%,\s*([\d.]+)%,\s*([\d.]+)%\)"/);
    const thickness = path.match(/stroke-width="([\d.]+)"/);
    const coordinates = path.match(/\bd="M ([\d.]+) ([\d.]+) L ([\d.]+) ([\d.]+)/);
    if (!color || !thickness || !coordinates ||
        Math.abs(Number(color[1]) - 30.2) > 0.1 ||
        Math.abs(Number(color[2]) - 43.9) > 0.1 ||
        Math.abs(Number(color[3]) - 90.2) > 0.1) return [];
    const [x1, y1, x2, y2] = coordinates.slice(1).map(Number);
    return Math.abs(y1 - y2) < 0.1
      ? [{ x1, x2, y: y1, thickness: Number(thickness[1]) }]
      : [];
  });
  const rows = lines.filter((line) => line.x1 < 60 && line.x2 > 540 && line.thickness === 0.5);
  assert.equal(rows.length, 4, "De kop en alle drie factuurregels moeten een dunne onderlijn hebben.");
  const totals = lines.filter((line) => line.x1 > 290 && line.x1 < 310 && line.x2 > 540);
  assert.equal(totals.length, 4, "Het totaalblok heeft twee bovenlijnen en een dubbele onderlijn.");
  assert.ok(totals[0].y > rows.at(-1).y);
  assert.equal(totals[0].thickness, 0.5);
  assert.equal(totals[1].thickness, 0.5);
  assert.ok(totals[1].y > totals[0].y);
  assert.ok(totals[2].y > totals[1].y);
  assert.equal(totals[2].thickness, 0.75);
  assert.equal(totals[3].thickness, 0.75);
  assert.ok(totals[3].y - totals[2].y > 1 && totals[3].y - totals[2].y < 3);

  const bbox = spawnSync("pdftotext", ["-bbox", "-", "-"], { input: pdf, encoding: "utf8" });
  if (bbox.error?.code === "ENOENT") return t.skip("pdftotext is niet beschikbaar");
  assert.equal(bbox.status, 0, bbox.stderr);
  const words = [...bbox.stdout.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]+)<\/word>/g)]
    .map((match) => ({ x: Number(match[1]), y: Number(match[2]), right: Number(match[3]), text: match[5] }));
  const find = (text) => words.find((word) => word.text === text);
  const vat = find("BTW");
  const grand = find("TOTAAL");
  const netto = find("netto");
  const subtotalLabel = words.find((word) => word.text === "Totaal" && Math.abs(word.y - netto.y) < 0.1);
  assert.ok(subtotalLabel && vat && grand);
  assert.ok(Math.abs(subtotalLabel.x - vat.x) < 0.1);
  assert.ok(Math.abs(subtotalLabel.x - grand.x) < 0.1);
  assert.ok(subtotalLabel.x > 295 && subtotalLabel.x < 310);
  const netAmount = words.find((word) => word.text === "300,00" && Math.abs(word.y - netto.y) < 0.1);
  const taxableAmount = words.find((word) => word.text === "300,00" && Math.abs(word.y - vat.y) < 0.1);
  const vatAmount = find("63,00");
  const totalAmount = find("363,00");
  assert.ok(netAmount && taxableAmount && vatAmount && totalAmount);
  assert.ok(Math.abs(netAmount.right - vatAmount.right) < 0.1);
  assert.ok(Math.abs(netAmount.right - totalAmount.right) < 0.1);
  assert.ok(taxableAmount.right < vatAmount.x);
});

test("houdt grote bedragen en meerdere btw-tarieven leesbaar in het totaalblok", async (t) => {
  const { createInvoicePdf } = await import("./invoicePdf.js");
  const pdf = await createInvoicePdf({
    invoice: {
      number: "GROOT", dateIso: "2026-01-01", amount: 10770000000000, isReconstructed: false,
      lines: [
        { description: "Hoog tarief", quantity: 1, unitPrice: 8000000000000, netAmount: 8000000000000, vatRate: 21, vatAmount: 1680000000000 },
        { description: "Laag tarief", quantity: 1, unitPrice: 1000000000000, netAmount: 1000000000000, vatRate: 9, vatAmount: 90000000000 },
      ],
    },
    customer: { naam: "Klant" },
    company: { bedrijfsnaam: "Bedrijf" },
  });
  const text = spawnSync("pdftotext", ["-layout", "-", "-"], { input: pdf, encoding: "utf8" });
  if (text.error?.code === "ENOENT") return t.skip("pdftotext is niet beschikbaar");
  assert.equal(text.status, 0, text.stderr);
  const lines = text.stdout.split("\n");
  assert.match(lines.find((line) => line.includes("Totaal netto")) || "", /9\.000\.000\.000\.000,00/);
  assert.match(lines.find((line) => line.includes("BTW 21%")) || "", /8\.000\.000\.000\.000,00\s+€\s*1\.680\.000\.000\.000,00/);
  assert.match(lines.find((line) => line.includes("BTW 9%")) || "", /1\.000\.000\.000\.000,00\s+€\s*90\.000\.000\.000,00/);
  assert.match(lines.find((line) => line.includes("TOTAAL")) || "", /10\.770\.000\.000\.000,00/);
});
