import PDFDocument from "pdfkit";
import sharp from "sharp";
import { createRequire } from "node:module";
import { invoicePaymentDays, invoiceTaxSummary } from "../src/invoiceTemplate.mjs";

const require = createRequire(import.meta.url);
const regularFont = require.resolve("@expo-google-fonts/eb-garamond/400Regular/EBGaramond_400Regular.ttf");
const boldFont = require.resolve("@expo-google-fonts/eb-garamond/700Bold/EBGaramond_700Bold.ttf");
const currency = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });
const quantity = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 3 });
const dateFormat = new Intl.DateTimeFormat("nl-NL", { timeZone: "UTC" });
const money = (value) => value == null || value === "" || !Number.isFinite(Number(value))
  ? "Onbekend"
  : currency.format(Number(value));
const date = (value) => value ? dateFormat.format(new Date(`${String(value).slice(0, 10)}T00:00:00Z`)) : "Onbekend";

export async function logoPng(logo, { width = 800, height = 400 } = {}) {
  if (!logo) return null;
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(logo);
  if (!match) throw new Error("Het opgeslagen bedrijfslogo heeft een ongeldig formaat.");
  const image = Buffer.from(match[1], "base64");
  if (image.length > 1024 * 1024) throw new Error("Het opgeslagen bedrijfslogo is groter dan 1 MB.");
  return sharp(image, { limitInputPixels: 16000000 })
    .resize({ width, height, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
}

export async function createInvoicePdf({ invoice, customer, company, createdAt = new Date(), isReminder = false }) {
  if (!company?.bedrijfsnaam?.trim()) throw new Error("Vul eerst de bedrijfsnaam in bij Instellingen.");
  const logo = await logoPng(company.bedrijfslogo);
  const summary = invoiceTaxSummary(invoice);
  const detailed = !invoice.isReconstructed || Boolean(summary);
  const companyAddress = [
    [company.straat, company.huisnummer].filter(Boolean).join(" "),
    [company.postcode, company.plaats].filter(Boolean).join(" "),
    company.land && company.land.toLowerCase() !== "nederland" ? company.land : "",
    company.telefoon ? `Telefoon: ${company.telefoon}` : "",
    company.emailadres ? `E-mail: ${company.emailadres}` : "",
    company.iban ? `IBAN: ${company.iban}` : "",
    company.btw_nummer ? `BTW-nr: ${company.btw_nummer}` : "",
    company.kvk_nummer ? `KvK-nr: ${company.kvk_nummer}` : "",
  ].filter(Boolean);
  const customerAddress = [
    customer.naam, customer.adres1, customer.adres2,
    [customer.postcode, customer.plaats].filter(Boolean).join(" "),
    customer.land_code && customer.land_code !== "NL" ? customer.land_code : "",
  ].filter(Boolean);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4", margin: 45, bufferPages: false, info: { CreationDate: createdAt },
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.registerFont("regular", regularFont);
    doc.registerFont("bold", boldFont);
    const left = 45;
    const right = doc.page.width - 45;
    const width = right - left;
    const ensure = (height) => {
      if (doc.y + height > doc.page.height - 45) doc.addPage();
    };
    const blueLine = (start, end, y, thickness = 0.5) => {
      doc.lineWidth(thickness).strokeColor("#4d70e6")
        .moveTo(start, y).lineTo(end, y).stroke();
    };

    doc.font("regular").fontSize(9);
    if (logo) doc.image(logo, left, 45, { fit: [155, 70] });
    const companyText = [company.bedrijfsnaam, ...companyAddress].join("\n");
    doc.text(companyText, right - 245, 45, { width: 245, align: "right" });
    doc.y = Math.max(125, doc.y + 12);
    doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor("#4d70e6").stroke();
    doc.moveDown(0.7);
    const title = `${invoice.isReconstructed ? "GERECONSTRUEERDE " : ""}${isReminder ? "HERINNERING" : "FACTUUR"}`;
    doc.font("bold").fontSize(16).text(title, left, doc.y, { width, align: "center" });
    doc.moveDown(0.5);
    if (invoice.isReconstructed) {
      doc.font("regular").fontSize(9).fillColor("#8a5a16").text(
        "Reconstructie uit boekingen: dit overzicht is geen originele factuur en vervangt die niet. De datum is de boekdatum.",
        left, doc.y, { width },
      );
      doc.fillColor("black").moveDown(0.5);
    } else if (!summary) {
      doc.font("regular").fontSize(9).fillColor("#8a5a16").text(
        "De btw-specificatie is niet beschikbaar of sluit niet aan op het factuurtotaal.", left, doc.y, { width },
      );
      doc.fillColor("black").moveDown(0.5);
    }

    const addressY = doc.y;
    doc.font("regular").fontSize(10).text(customerAddress.join("\n") || "Adres niet beschikbaar", left, addressY, { width: 245 });
    const addressBottom = doc.y;
    doc.fontSize(10).text(
      `Factuurnr: ${invoice.number}\n${invoice.isReconstructed ? "Boekdatum" : "Datum"}: ${date(invoice.dateIso)}\nVervaldatum: ${date(invoice.dueIso)}`,
      left + 270, addressY, { width: width - 270 },
    );
    doc.y = Math.max(addressBottom, doc.y) + 22;

    const columns = detailed
      ? [{ label: "Beschrijving", width: width * 0.545 }, { label: "Aantal", width: width * 0.07 },
          { label: "Eenheid", width: width * 0.085 }, { label: "Prijs", width: width * 0.15 },
          { label: "Totaal", width: width * 0.15 }]
      : [{ label: "Beschrijving", width: width - 110 }, { label: "Bedrag", width: 110 }];
    const row = (cells, heading = false) => {
      doc.font(heading ? "bold" : "regular").fontSize(9);
      const height = Math.max(...cells.map((cell, index) =>
        doc.heightOfString(String(cell), { width: columns[index].width - 6 }),
      )) + 8;
      ensure(height);
      const y = doc.y;
      let x = left;
      cells.forEach((cell, index) => {
        doc.text(String(cell), x + 3, y + 4, {
          width: columns[index].width - 6,
          align: index && (columns[index].label !== "Eenheid") ? "right" : "left",
        });
        x += columns[index].width;
      });
      doc.y = y + height;
      blueLine(left, right, doc.y);
    };
    row(columns.map((column) => column.label), true);
    for (const line of invoice.lines) {
      row(detailed
        ? [line.description || "", line.quantity == null ? "—" : quantity.format(Number(line.quantity)),
            line.unit || "", money(line.unitPrice), money(line.netAmount)]
        : [line.description || "", money(line.total)]);
    }
    if (!invoice.lines.length) row(detailed ? ["Geen factuurregels beschikbaar.", "", "", "", ""] : ["Geen factuurregels beschikbaar.", ""]);
    doc.font("regular").fontSize(10);
    const totalsLines = summary
      ? [{ label: "Totaal netto", base: "", amount: money(summary.net) }, ...summary.groups.map((group) => ({
          label: `BTW ${quantity.format(group.rate)}% over`,
          base: money(group.net),
          amount: money(group.vat),
        }))]
      : [{ label: "BTW-specificatie", base: "", amount: "Onbekend" }];
    const total = { label: "TOTAAL", base: "", amount: money(invoice.amount) };
    const padding = 3;
    const gap = 8;
    const baseWidth = Math.max(0, ...totalsLines.map((line) => doc.widthOfString(line.base))) + 1;
    const labelWidth = Math.max(...totalsLines.map((line) => doc.widthOfString(line.label))) + 1;
    const amountWidth = Math.max(
      ...totalsLines.map((line) => doc.widthOfString(line.amount)),
      doc.font("bold").widthOfString(total.amount),
    ) + 1;
    const totalsLeft = Math.max(left, Math.min(
      left + width * 0.5,
      right - 2 * padding - 2 * gap - labelWidth - baseWidth - amountWidth,
    ));
    const totalsWidth = right - totalsLeft;
    const availableAmounts = totalsWidth - 2 * padding - 2 * gap - 48;
    const scale = Math.min(1, availableAmounts / (baseWidth + amountWidth));
    const widths = {
      base: baseWidth * scale,
      amount: amountWidth * scale,
    };
    widths.label = totalsWidth - 2 * padding - 2 * gap - widths.base - widths.amount;
    const totalsRowHeight = (line, bold = false) => {
      doc.font(bold ? "bold" : "regular");
      return Math.max(...["label", "base", "amount"].filter((key) => line[key])
        .map((key) => doc.heightOfString(line[key], { width: widths[key] })));
    };
    const drawTotalsRow = (line, bold = false) => {
      const height = totalsRowHeight(line, bold);
      ensure(height);
      const y = doc.y;
      const start = totalsLeft + padding;
      doc.text(line.label, start, y, { width: widths.label });
      if (line.base) {
        doc.text(line.base, start + widths.label + gap, y, { width: widths.base, align: "right" });
      }
      doc.text(line.amount, right - padding - widths.amount, y, { width: widths.amount, align: "right" });
      doc.y = y + height;
    };
    const linesHeight = totalsLines.reduce((height, line) => height + totalsRowHeight(line), 0);
    const totalHeight = totalsRowHeight(total, true);
    const totalSegmentHeight = 5 + 4 + totalHeight + 8;
    ensure(12 + 4 + linesHeight + totalSegmentHeight);
    doc.y += 12;
    blueLine(totalsLeft, right, doc.y);
    doc.y += 4;
    for (const line of totalsLines) {
      drawTotalsRow(line);
    }
    ensure(totalSegmentHeight);
    doc.y += 5;
    blueLine(totalsLeft, right, doc.y);
    doc.y += 4;
    drawTotalsRow(total, true);
    doc.y += 3;
    blueLine(totalsLeft, right, doc.y, 0.75);
    blueLine(totalsLeft, right, doc.y + 2, 0.75);
    doc.y += 5;
    doc.moveDown(1).font("regular").fontSize(9);
    const paymentDays = invoicePaymentDays(invoice.dateIso, invoice.dueIso);
    const footer = invoice.isReconstructed
      ? "Dit overzicht is ter controle en vervangt de oorspronkelijke factuur niet."
      : invoice.statusCode === "paid"
        ? `Deze factuur is betaald${invoice.paymentDate ? ` op ${date(invoice.paymentDate)}` : ""}.`
        : `\n\Bedankt voor uw opdracht.\n${paymentDays !== null
          ? `\nWij zien uw betaling graag tegemoet binnen ${paymentDays} dagen na factuurdatum`
          : invoice.dueIso ? `Wij zien uw betaling graag tegemoet uiterlijk ${date(invoice.dueIso)}.` : "\nDe vervaldatum is niet bekend."}${company.iban ? `\nop rekeningnummer ${company.iban} t.n.v. ${company.bedrijfsnaam}.` : ""}`;
    ensure(doc.heightOfString(footer, { width }));
    doc.text(footer, left, doc.y, { width, align: "center" });
    doc.end();
  });
}
