import PDFDocument from "pdfkit";
import { createRequire } from "node:module";
import { compareJournalPositions } from "../src/journalSorting.mjs";

const require = createRequire(import.meta.url);
const regularFont = require.resolve("@expo-google-fonts/eb-garamond/400Regular/EBGaramond_400Regular.ttf");
const boldFont = require.resolve("@expo-google-fonts/eb-garamond/700Bold/EBGaramond_700Bold.ttf");
const number = new Intl.NumberFormat("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rate = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 });
const timestamp = new Intl.DateTimeFormat("nl-NL", {
  timeZone: "Europe/Amsterdam", day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit",
});
const unique = (values) => [...new Set(values.filter(Boolean))];

export function groupLedgerReportRows(rows) {
  const entries = new Map();
  for (const row of rows) {
    if (!entries.has(row.postingId)) entries.set(row.postingId, []);
    entries.get(row.postingId).push(row);
  }
  const accounts = new Map();
  for (const lines of entries.values()) {
    for (const line of lines) {
      if (!Number(line.debit) && !Number(line.credit)) continue;
      if (!accounts.has(line.accountId)) {
        accounts.set(line.accountId, {
          code: line.accountCode, number: line.accountNumber, name: line.accountName, rows: [],
          openingCents: Math.round(Number(line.openingBalance || 0) * 100) *
            (line.normalSide === "credit" ? -1 : 1),
        });
      }
      const opposite = lines.filter((other) =>
        other.accountId !== line.accountId &&
        ((Number(line.debit) > 0 && Number(other.credit) > 0) ||
          (Number(line.credit) > 0 && Number(other.debit) > 0)),
      );
      const counterparties = unique(opposite.map((other) => other.accountCode));
      const parties = unique(lines.map((other) => other.externalName));
      accounts.get(line.accountId).rows.push({
        ...line,
        counterpart: counterparties.join(", "),
        externalName: line.externalName || (parties.length === 1 ? parties[0] : ""),
        amount: Number(line.debit || 0) - Number(line.credit || 0),
      });
    }
  }
  return [...accounts.values()]
    .sort((a, b) => String(a.number ?? "").localeCompare(String(b.number ?? ""), "nl-NL", { numeric: true }) ||
      String(a.code).localeCompare(String(b.code), "nl-NL", { numeric: true }))
    .map((account) => ({
      ...account,
      closingCents: account.rows.reduce((sum, row) => sum + Math.round(row.amount * 100), account.openingCents),
      rows: account.rows.sort(compareJournalPositions),
    }));
}

export function createLedgerReportPdf({ year, rows, openingBalancesAvailable = true, createdAt = new Date() }) {
  const accounts = groupLedgerReportRows(rows);
  const printedAt = timestamp.format(createdAt);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4", layout: "landscape", margin: 24, autoFirstPage: false, bufferPages: true,
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.registerFont("regular", regularFont);
    doc.registerFont("bold", boldFont);
    const columns = [
      ["Datum", 55], ["Boekcode", 52], ["Volgnr.", 36], ["Omschrijving", 166],
      ["Tegenrekening", 110], ["Externe", 100], ["Factuurnr.", 95],
      ["Bedrag", 73], ["BTW%", 34], ["BTW bedrag", 64],
    ];
    const left = 24;
    const rowHeight = 16;
    const cell = (value, x, y, width, align = "left", truncate = false) => {
      let text = String(value ?? "").replace(/\s+/g, " ").trim();
      doc.fontSize(8);
      if (truncate && doc.widthOfString(text) > width - 4) {
        while (text && doc.widthOfString(`${text}…`) > width - 4) text = text.slice(0, -1);
        text += "…";
      } else {
        const textWidth = doc.widthOfString(text);
        if (textWidth > width - 4) doc.fontSize(8 * (width - 4) / textWidth);
      }
      const textX = align === "right" ? x + width - 2 - doc.widthOfString(text) : x + 2;
      doc.text(text, textX, y + rowHeight / 2, { lineBreak: false, baseline: "middle" });
    };
    const heading = (account, continued = false) => {
      doc.addPage();
      doc.font("bold").fontSize(15).text(`Grootboek ${year}`, left, 24);
      const balance = (cents) => openingBalancesAvailable ? number.format((cents || 0) / 100) : "onbekend";
      const balances = `Beginstand: ${balance(account.openingCents)}     Eindstand: ${balance(account.closingCents)}`;
      doc.font("regular").fontSize(10);
      const balancesX = (doc.page.width - doc.widthOfString(balances)) / 2;
      doc.text(balances, balancesX, 47, { lineBreak: false });
      const suffix = continued ? " (vervolg)" : "";
      let title = `${account.number ?? ""} ${account.code} - ${account.name}`;
      doc.font("bold").fontSize(11);
      const titleWidth = balancesX - left - 12;
      if (doc.widthOfString(title + suffix) > titleWidth) {
        while (title && doc.widthOfString(`${title}…${suffix}`) > titleWidth) title = title.slice(0, -1);
        title += "…";
      }
      doc.text(title + suffix, left, 46, { lineBreak: false });
      doc.font("regular").fontSize(8).text("Bedragen en standen: debet positief, credit negatief. BTW zoals vastgelegd op de boekingsregel.", left, 64);
      doc.font("bold");
      let x = left;
      for (const [label, width] of columns) {
        cell(label, x, 80, width, "left");
        x += width;
      }
      doc.moveTo(left, 96).lineTo(doc.page.width - left, 96).stroke();
      doc.font("regular");
      return 98;
    };
    if (!accounts.length) {
      doc.addPage();
      doc.font("bold").fontSize(15).text(`Grootboek ${year}`, left, 24);
      doc.font("regular").fontSize(11).text("Geen boekingen in dit boekjaar.", left, 55);
    }
    const accountPages = [];
    for (const account of accounts) {
      const firstPage = doc.bufferedPageRange().count;
      let y = heading(account);
      for (const row of account.rows) {
        if (y + rowHeight > doc.page.height - 34) y = heading(account, true);
        const values = [
          row.date ? String(row.date).slice(0, 10).split("-").reverse().join("-") : "",
          row.code, row.sequence, row.description, row.counterpart, row.externalName,
          row.invoiceNumber, number.format(row.amount),
          row.vatRate == null ? "" : `${rate.format(Number(row.vatRate))}%`,
          row.vatAmount == null ? "" : number.format(Number(row.vatAmount)),
        ];
        let x = left;
        values.forEach((value, index) => {
          const width = columns[index][1];
          cell(value, x, y, width, index >= 7 ? "right" : "left", index === 3);
          x += width;
        });
        y += rowHeight;
      }
      accountPages.push({ firstPage, count: doc.bufferedPageRange().count - firstPage });
    }

    // Totalen zijn pas bekend nadat alle pagina's zijn opgebouwd.
    const pageCount = doc.bufferedPageRange().count;
    doc.font("regular").fontSize(8);
    for (const { firstPage, count } of accountPages) {
      for (let page = 0; page < count; page++) {
        doc.switchToPage(firstPage + page);
        const label = `Pagina ${page + 1}/${count}`;
        doc.text(label, doc.page.width - left - doc.widthOfString(label), 48, { lineBreak: false });
      }
    }
    for (let page = 0; page < pageCount; page++) {
      doc.switchToPage(page);
      // Zonder ondermarge voegt PDFKit geen extra pagina toe voor de voettekst.
      doc.page.margins.bottom = 0;
      doc.text(printedAt, left, doc.page.height - 22, { lineBreak: false });
      const label = `Pagina ${page + 1}/${pageCount}`;
      doc.text(label, (doc.page.width - doc.widthOfString(label)) / 2, doc.page.height - 22, { lineBreak: false });
    }
    doc.end();
  });
}
