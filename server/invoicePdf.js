import PDFDocument from "pdfkit";
import sharp from "sharp";
import { invoicePaymentDays, invoiceTaxSummary } from "../src/invoiceTemplate.mjs";

const regularFont = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
const boldFont = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
const currency = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" });
const quantity = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 3 });
const dateFormat = new Intl.DateTimeFormat("nl-NL", { timeZone: "UTC" });
const money = (value) => value == null || value === "" || !Number.isFinite(Number(value))
  ? "Onbekend"
  : currency.format(Number(value));
const date = (value) => value ? dateFormat.format(new Date(`${String(value).slice(0, 10)}T00:00:00Z`)) : "Onbekend";

async function logoPng(logo) {
  if (!logo) return null;
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(logo);
  if (!match) throw new Error("Het opgeslagen bedrijfslogo heeft een ongeldig formaat.");
  const image = Buffer.from(match[1], "base64");
  if (image.length > 1024 * 1024) throw new Error("Het opgeslagen bedrijfslogo is groter dan 1 MB.");
  return sharp(image, { limitInputPixels: 16000000 })
    .resize({ width: 800, height: 400, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
}

export async function createInvoicePdf({ invoice, customer, company, createdAt = new Date() }) {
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

    doc.font("regular").fontSize(9);
    if (logo) doc.image(logo, left, 45, { fit: [155, 70] });
    const companyText = [company.bedrijfsnaam, ...companyAddress].join("\n");
    doc.text(companyText, right - 245, 45, { width: 245, align: "right" });
    doc.y = Math.max(125, doc.y + 12);
    doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor("#4d70e6").stroke();
    doc.moveDown(0.7);
    doc.font("bold").fontSize(16).text(invoice.isReconstructed ? "GERECONSTRUEERDE FACTUUR" : "FACTUUR", left, doc.y, { width, align: "center" });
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
      ? [{ label: "Beschrijving", width: 205 }, { label: "Aantal", width: 48 }, { label: "Eenheid", width: 55 },
          { label: "Prijs", width: 92 }, { label: "Totaal", width: width - 400 }]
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
      if (heading) doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor("#4d70e6").stroke();
    };
    row(columns.map((column) => column.label), true);
    for (const line of invoice.lines) {
      row(detailed
        ? [line.description || "", line.quantity == null ? "—" : quantity.format(Number(line.quantity)),
            line.unit || "", money(line.unitPrice), money(line.netAmount)]
        : [line.description || "", money(line.total)]);
    }
    if (!invoice.lines.length) row(detailed ? ["Geen factuurregels beschikbaar.", "", "", "", ""] : ["Geen factuurregels beschikbaar.", ""]);
    ensure(110);
    doc.moveDown();
    doc.font("regular").fontSize(10);
    if (summary) {
      doc.text(`Totaal netto: ${money(summary.net)}`, left, doc.y, { width, align: "right" });
      for (const group of summary.groups) {
        doc.text(`BTW ${quantity.format(group.rate)}% over ${money(group.net)}: ${money(group.vat)}`, left, doc.y, { width, align: "right" });
      }
    } else {
      doc.text("BTW-specificatie: Onbekend", left, doc.y, { width, align: "right" });
    }
    doc.moveDown(0.4).font("bold").text(`TOTAAL: ${money(invoice.amount)}`, left, doc.y, { width, align: "right" });
    doc.moveDown(1.5).font("regular").fontSize(9);
    const paymentDays = invoicePaymentDays(invoice.dateIso, invoice.dueIso);
    const footer = invoice.isReconstructed
      ? "Dit overzicht is ter controle en vervangt de oorspronkelijke factuur niet."
      : invoice.statusCode === "paid"
        ? `Deze factuur is betaald${invoice.paymentDate ? ` op ${date(invoice.paymentDate)}` : ""}.`
        : `Bedankt voor uw opdracht.\n${paymentDays !== null
          ? `Wij zien uw betaling graag tegemoet binnen ${paymentDays} dagen na factuurdatum.`
          : invoice.dueIso ? `Wij zien uw betaling graag tegemoet uiterlijk ${date(invoice.dueIso)}.` : "De vervaldatum is niet bekend."}${company.iban ? `\nRekeningnummer ${company.iban} t.n.v. ${company.bedrijfsnaam}.` : ""}`;
    ensure(doc.heightOfString(footer, { width }));
    doc.text(footer, left, doc.y, { width, align: "center" });
    doc.end();
  });
}
