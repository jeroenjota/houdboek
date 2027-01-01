import { createHash } from "node:crypto";
import "dotenv/config";
import cors from "cors";
import express from "express";
import { pool } from "./db.js";
import { dutchLedgerAccounts } from "./accounts.js";
import { nextInvoiceNumber } from "../src/invoiceNumber.mjs";
import { referenceCandidates, sameFinancialJournalLines } from "./sourceLinks.js";
import { calculateFiscalYearClosing, FiscalYearClosingError } from "./fiscalYearClosing.js";
import { eligibleInvoiceAccounts, eligibleSalesAccounts } from "../src/salesAccounts.mjs";
import { matchesInvoicePosting } from "../src/invoiceAmounts.mjs";
import { createInvoicePdf, logoPng } from "./invoicePdf.js";
import { createLedgerReportPdf } from "./ledgerReportPdf.js";
import { VatPeriodLockedError } from "./vatPeriodLock.js";
import { allowedMailOrigin, invoicePdfFilename, MailAttachmentError, MailConfigurationError, MailDeliveryError, MailSignatureError, parseMailAttachments, sendInvoiceMail, validRecipient } from "./invoiceMail.js";

const app = express();
app.use(cors());
const invoiceMailJson = express.json({ limit: "34mb" });
app.use("/api/facturen/:id/verzenden", (req, res, next) => {
  if (!allowedMailOrigin(req.get("Origin"))) {
    return res.status(403).json({ fout: "E-mail verzenden vanaf deze website is niet toegestaan." });
  }
  invoiceMailJson(req, res, (error) => {
    if (error?.type === "entity.too.large") {
      return res.status(413).json({ fout: "Het bericht met bijlagen is te groot.", verzenduitkomst_onzeker: false });
    }
    if (error?.type === "entity.parse.failed") {
      return res.status(400).json({ fout: "Het bericht met bijlagen is ongeldig.", verzenduitkomst_onzeker: false });
    }
    next(error);
  });
});
app.use(express.json({ limit: "2mb" }));

const normalizeIban = (value) =>
  String(value ?? "").replaceAll(/\s/g, "").toUpperCase();
const validIban = (value) => /^[A-Z]{2}[0-9A-Z]{13,32}$/.test(value);
const validDefaultVatRate = (value) =>
  value === undefined || value === null || [0, 9, 21].includes(value);
const validDate = (date) => {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
};
class FiscalYearError extends Error {}

async function assertActiveFiscalYear(connection, dates, expectedYear) {
  const [settings] = await connection.query(
    "SELECT boekjaar FROM boekhoudinstellingen WHERE id = 1 FOR UPDATE",
  );
  if (settings.length !== 1) {
    throw new FiscalYearError("Het actieve boekjaar ontbreekt in de boekhoudinstellingen.");
  }
  const year = Number(settings[0].boekjaar);
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    throw new FiscalYearError("Het actieve boekjaar in de boekhoudinstellingen is ongeldig.");
  }
  if (expectedYear !== undefined && String(year) !== expectedYear) {
    throw new FiscalYearError("Het actieve boekjaar is op een ander apparaat gewijzigd. Vernieuw de pagina.");
  }
  if (dates.some((date) => !validDate(date) || Number(date.slice(0, 4)) !== year)) {
    throw new FiscalYearError(
      `De boekdatum moet in het actieve boekjaar ${year} vallen. Kies zo nodig eerst het juiste boekjaar in Instellingen.`,
    );
  }
}

async function activeFiscalYearContext(connection, expectedYear) {
  const [rows] = await connection.query(
    `SELECT i.boekjaar, b.beginstanden_beschikbaar
     FROM boekhoudinstellingen i JOIN boekjaren b ON b.jaar = i.boekjaar
     WHERE i.id = 1 FOR UPDATE`,
  );
  if (rows.length !== 1) {
    throw new FiscalYearError("Het actieve boekjaar ontbreekt in de boekhoudinstellingen.");
  }
  if (expectedYear !== undefined && String(rows[0].boekjaar) !== expectedYear) {
    throw new FiscalYearError("Het actieve boekjaar is op een ander apparaat gewijzigd. Vernieuw de pagina.");
  }
  return {
    year: Number(rows[0].boekjaar),
    openingBalancesAvailable: Boolean(rows[0].beginstanden_beschikbaar),
  };
}
const amountToCents = (value) => {
  const cents = Math.round(Number(value) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
};
const maxPaymentDifferenceCents = 10;
const paymentDifferenceAccountCode = "VSCH";
const paymentDifferenceLineDescription = (bankId) =>
  `Betalingsverschil factuurbetaling bank ${bankId}`;
async function reversePaymentDifference(connection, bank, invoice, isSalesInvoice) {
  const bankCents = amountToCents(bank.bedrag);
  const invoiceCents = amountToCents(invoice.totaal);
  if (bankCents === null || invoiceCents === null) {
    return { error: "Het bank- of factuurbedrag is ongeldig; het betalingsverschil kan niet veilig worden teruggedraaid." };
  }
  const differenceCents = Math.abs(bankCents) - invoiceCents;
  if (differenceCents === 0) return { payment_difference: null, journaalpost_regels: null };
  if (Math.abs(differenceCents) > maxPaymentDifferenceCents) {
    return { error: "Het vastgelegde betalingsverschil is groter dan € 0,10; ontkoppelen is niet veilig." };
  }

  const invoiceSide = isSalesInvoice ? "debet_bedrag" : "credit_bedrag";
  const paymentSide = isSalesInvoice ? "credit_bedrag" : "debet_bedrag";
  const [invoiceLines] = await connection.query(
    `SELECT jr.grootboekrekening_id, jr.debet_bedrag, jr.credit_bedrag,
            gr.normale_zijde, gr.categorie, gr.externe_verplicht
     FROM journaalregels jr
     JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
     WHERE jr.journaalpost_id = ? AND jr.externe_id = ?`,
    [invoice.journaalpost_id, invoice.externe_id],
  );
  const invoiceControlLines = invoiceLines.filter((line) =>
    line.categorie === "BALANS" &&
    line.externe_verplicht &&
    line.normale_zijde === (isSalesInvoice ? "debit" : "credit") &&
    amountToCents(line[invoiceSide]) === invoiceCents &&
    amountToCents(line[isSalesInvoice ? "credit_bedrag" : "debet_bedrag"]) === 0,
  );
  if (invoiceControlLines.length !== 1) {
    return { error: "De factuurboeking bevat geen eenduidige debiteuren- of crediteurenregel; ontkoppelen is niet veilig." };
  }

  const [paymentLines] = await connection.query(
    `SELECT regelnummer, debet_bedrag, credit_bedrag
     FROM journaalregels
     WHERE journaalpost_id = ? AND externe_id = ? AND grootboekrekening_id = ?`,
    [bank.journaalpost_id, invoice.externe_id, invoiceControlLines[0].grootboekrekening_id],
  );
  const matchingPaymentLines = paymentLines.filter((line) =>
    amountToCents(line[paymentSide]) === invoiceCents &&
    amountToCents(line[isSalesInvoice ? "debet_bedrag" : "credit_bedrag"]) === 0,
  );
  if (matchingPaymentLines.length !== 1) {
    return { error: "De bankboeking bevat geen eenduidige factuurregel; ontkoppelen is niet veilig." };
  }

  const differenceSide = differenceCents > 0
    ? (isSalesInvoice ? "credit_bedrag" : "debet_bedrag")
    : (isSalesInvoice ? "debet_bedrag" : "credit_bedrag");
  const differenceDescription = paymentDifferenceLineDescription(bank.id);
  const [differenceLines] = await connection.query(
    `SELECT jr.regelnummer, jr.externe_id, jr.debet_bedrag, jr.credit_bedrag,
            gr.rekeningcode
     FROM journaalregels jr
     JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
     WHERE jr.journaalpost_id = ? AND jr.omschrijving = ?`,
    [bank.journaalpost_id, differenceDescription],
  );
  if (differenceLines.length !== 1 ||
      differenceLines[0].rekeningcode !== paymentDifferenceAccountCode ||
      differenceLines[0].externe_id != null ||
      amountToCents(differenceLines[0][differenceSide]) !== Math.abs(differenceCents) ||
      amountToCents(differenceLines[0][differenceSide === "debet_bedrag" ? "credit_bedrag" : "debet_bedrag"]) !== 0) {
    return { error: "De geboekte betalingsverschilregel ontbreekt of is gewijzigd; ontkoppelen is niet veilig." };
  }

  await connection.execute(
    `UPDATE journaalregels SET ${paymentSide} = ?
     WHERE journaalpost_id = ? AND regelnummer = ?`,
    [Math.abs(bankCents) / 100, bank.journaalpost_id, matchingPaymentLines[0].regelnummer],
  );
  const [deleteResult] = await connection.execute(
    "DELETE FROM journaalregels WHERE journaalpost_id = ? AND regelnummer = ?",
    [bank.journaalpost_id, differenceLines[0].regelnummer],
  );
  if (deleteResult.affectedRows !== 1) {
    return { error: "De betalingsverschilregel kon niet eenduidig worden verwijderd." };
  }
  const [journalLines] = await connection.query(
    `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag,
            jr.externe_id, jr.omschrijving, jr.btw_percentage, jr.btw_bedrag
     FROM journaalregels jr
     JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
     WHERE jr.journaalpost_id = ? ORDER BY jr.regelnummer`,
    [bank.journaalpost_id],
  );
  return {
    payment_difference: {
      amount: Math.abs(differenceCents) / 100,
      side: differenceSide === "debet_bedrag" ? "debit" : "credit",
      account_code: paymentDifferenceAccountCode,
    },
    journaalpost_regels: journalLines,
  };
}
const bankTextContainsInvoiceNumber = (bankText, invoiceNumber) => {
  const number = String(invoiceNumber ?? "").trim();
  if (!number) return false;
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Z0-9])${escaped}(?=$|[^A-Z0-9])`, "i")
    .test(String(bankText ?? ""));
};
const externalTypeForAccount = (name, normalSide) => {
  const upperName = name.toUpperCase();
  return upperName.includes("DEBITEUR") ? "klant"
    : upperName.includes("CREDITEUR") ? "leverancier"
      : normalSide === "debit" ? "klant" : "leverancier";
};

async function suggestedBankAccountId(connection = pool) {
  const [accounts] = await connection.query(
    `SELECT id, rekeningcode, naam
     FROM grootboekrekeningen
    WHERE actief = 1 AND categorie = 'BALANS'
       AND (UPPER(rekeningcode) = 'BANK' OR UPPER(naam) LIKE '%BANK%')
     ORDER BY CASE WHEN UPPER(rekeningcode) = 'BANK' THEN 0 ELSE 1 END, id`,
  );
  const [bankRows] = await connection.query(
    "SELECT DISTINCT rekening_iban FROM banktransacties",
  );
  const importedIbans = bankRows.map((row) => normalizeIban(row.rekening_iban));
  const hasIban = (account) =>
    /[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}/.test(normalizeIban(account.naam));
  const matchingImportedIban = accounts.find((account) => {
    const name = normalizeIban(account.naam);
    return importedIbans.some((iban) => iban && name.includes(iban));
  });
  const suggested =
    matchingImportedIban ??
    accounts.find((account) => hasIban(account) && account.rekeningcode === "BANK") ??
    accounts.find(hasIban) ??
    accounts.find((account) => account.rekeningcode === "BANK");
  return suggested ? String(suggested.id) : "";
}

const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

const hasValidInvoiceLines = (lines) =>
  Array.isArray(lines) &&
  lines.every(
    (line) =>
      line &&
      typeof line.rekeningcode === "string" &&
      line.rekeningcode.trim() &&
      Number.isFinite(Number(line.aantal)) && Number(line.aantal) > 0 &&
      Number.isFinite(Number(line.stukprijs)) && Number(line.stukprijs) !== 0 &&
      typeof line.eenheid === "string" && line.eenheid.length <= 50,
  );

async function insertInvoiceLines(connection, invoiceId, lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const [accounts] = await connection.query(
      "SELECT id FROM grootboekrekeningen WHERE rekeningcode = ? AND actief = 1 LIMIT 1",
      [line.rekeningcode],
    );
    if (!accounts.length) {
      throw new Error(`Grootboekrekening ${line.rekeningcode} bestaat niet.`);
    }
    await connection.execute(
      `INSERT INTO factuurregels
       (factuur_id, regelnummer, omschrijving, grootboekrekening_id, netto_bedrag, btw_percentage, btw_bedrag, product_dienst_id, aantal, eenheid, stukprijs)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        invoiceId,
        index + 1,
        line.omschrijving,
        accounts[0].id,
        line.netto_bedrag,
        line.btw_percentage || 0,
        line.btw_bedrag || 0,
        line.product_dienst_id || null,
        line.aantal,
        line.eenheid,
        line.stukprijs,
      ],
    );
  }
}

class InvoicePostingError extends Error {}

async function prepareSalesPosting(connection, invoice) {
  const { factuurnummer, klant_id, factuurdatum, regels } = invoice;
  const hasBookCode = Object.hasOwn(invoice, "boekcode");
  let bookCode;
  if (hasBookCode) {
    if (invoice.boekcode != null &&
        (typeof invoice.boekcode !== "string" || invoice.boekcode.trim().length > 3)) {
      throw new InvoicePostingError("De boekcode mag maximaal 3 tekens bevatten.");
    }
    bookCode = invoice.boekcode?.trim() || null;
  }
  const customerId = Number(klant_id);
  const debtorId = Number(invoice.debiteurenrekening_id);
  const vatId = Number(invoice.btw_rekening_id);
  if (!Number.isSafeInteger(customerId) || customerId < 1 ||
      !Number.isSafeInteger(debtorId) || debtorId < 1 ||
      !Array.isArray(regels) || !regels.length || regels.length > 100) {
    throw new InvoicePostingError("Controleer de klant, debiteurenrekening en factuurregels.");
  }
  const [customers] = await connection.query(
    "SELECT id, naam FROM externen WHERE id = ? AND actief = 1 AND relatietype IN ('klant', 'beide')",
    [customerId],
  );
  const [debtors] = await connection.query(
    "SELECT id, rekeningcode, naam, categorie, normale_zijde, externe_verplicht FROM grootboekrekeningen WHERE id = ? AND actief = 1",
    [debtorId],
  );
  const debtor = debtors[0];
  const [settings] = await connection.query(
    "SELECT af_te_dragen_rekening_id, voorbelasting_rekening_id FROM boekhoudinstellingen WHERE id = 1",
  );
  if (!settings.length) throw new InvoicePostingError("De boekhoudinstellingen ontbreken.");
  if (!customers.length || !debtor || debtor.categorie !== "BALANS" ||
      !debtor.externe_verplicht || externalTypeForAccount(debtor.naam, debtor.normale_zijde) !== "klant") {
    throw new InvoicePostingError("Controleer de actieve klant en debiteurenrekening.");
  }
  let netCents = 0;
  let vatCents = 0;
  const salesLines = [];
  const roundCents = (value) => Math.sign(value) * Math.round(Math.abs(value));
  for (const line of regels) {
    const quantity = Number(line.aantal);
    const price = Number(line.stukprijs);
    const rate = Number(line.btw_percentage);
    if (typeof line.omschrijving !== "string" || !line.omschrijving.trim() || line.omschrijving.length > 255 ||
        typeof line.rekeningcode !== "string" || !line.rekeningcode.trim() ||
        !Number.isFinite(quantity) || quantity <= 0 || quantity >= 1e12 ||
        Math.abs(quantity * 1000 - Math.round(quantity * 1000)) > 1e-6 ||
        !Number.isFinite(price) || price === 0 || Math.abs(price) >= 1e13 ||
        Math.abs(price * 100 - Math.round(price * 100)) > 1e-6 ||
        line.btw_percentage === null || line.btw_percentage === undefined || line.btw_percentage === "" ||
        ![0, 9, 21].includes(rate)) {
      throw new InvoicePostingError("Controleer de factuurregels, bedragen en btw-percentages.");
    }
    const net = roundCents(quantity * price * 100);
    const vat = roundCents(net * rate / 100);
    if (!Number.isSafeInteger(net) || net === 0 ||
        Math.round(Number(line.netto_bedrag) * 100) !== net ||
        Math.round(Number(line.btw_bedrag) * 100) !== vat) {
      throw new InvoicePostingError("De bedragen van een factuurregel komen niet overeen.");
    }
    const [accounts] = await connection.query(
      `SELECT id, rekeningcode AS code, externe_verplicht AS externalRequired
       FROM grootboekrekeningen WHERE rekeningcode = ? AND actief = 1`,
      [line.rekeningcode],
    );
    if (accounts.length !== 1 ||
        eligibleInvoiceAccounts(accounts, debtorId, vatId).length !== 1) {
      throw new InvoicePostingError("Controleer de actieve tegenrekeningen van de factuurregels.");
    }
    netCents += net;
    vatCents += vat;
    salesLines.push({
      accountId: Number(accounts[0].id),
      externalId: accounts[0].externalRequired ? customerId : null,
      description: line.omschrijving.trim(),
      debit: Math.max(-net, 0) / 100,
      credit: Math.max(net, 0) / 100,
      vatRate: rate,
      vatAmount: vat / 100,
    });
  }
  const grossCents = netCents + vatCents;
  if (![netCents, vatCents, grossCents].every(Number.isSafeInteger) ||
      Math.max(Math.abs(netCents), Math.abs(vatCents), Math.abs(grossCents)) >= 1e15 ||
      grossCents === 0 ||
      Math.round(Number(invoice.subtotaal) * 100) !== netCents ||
      Math.round(Number(invoice.btw_totaal) * 100) !== vatCents ||
      Math.round(Number(invoice.totaal) * 100) !== grossCents) {
    throw new InvoicePostingError("De factuurtotalen komen niet overeen met de factuurregels of het totaal is nul.");
  }
  let vatAccount;
  if (vatCents) {
    const [accounts] = await connection.query(
      "SELECT id, rekeningcode, categorie, externe_verplicht FROM grootboekrekeningen WHERE id = ? AND actief = 1",
      [vatId],
    );
    vatAccount = accounts[0];
    if (!Number.isSafeInteger(vatId) || vatId < 1 || !vatAccount ||
        vatAccount.rekeningcode !== "BTWX" ||
        vatAccount.categorie !== "BALANS" || vatAccount.externe_verplicht ||
        vatId === debtorId || salesLines.some((line) => line.accountId === vatId) ||
        !settings[0]) {
      throw new InvoicePostingError("De actieve grootboekrekening BTWX ontbreekt of is ongeldig.");
    }
  }
  return {
    number: `VF-${factuurnummer}`,
    ...(hasBookCode ? { code: bookCode } : {}),
    date: factuurdatum,
    description: regels[0].omschrijving.trim().slice(0, 255),
    reference: factuurnummer,
    lines: [
      {
        accountId: debtorId,
        externalId: customerId,
        description: `Verkoopfactuur ${factuurnummer}`,
        debit: Math.max(grossCents, 0) / 100,
        credit: Math.max(-grossCents, 0) / 100,
      },
      ...salesLines,
      ...(vatCents ? [{
        accountId: vatId,
        description: `Btw verkoopfactuur ${factuurnummer}`,
        debit: Math.max(-vatCents, 0) / 100,
        credit: Math.max(vatCents, 0) / 100,
      }] : []),
    ],
  };
}

async function saveSalesPosting(connection, posting, postingId = null) {
  if (postingId === null) {
    const [existing] = await connection.query(
      "SELECT id FROM journaalposten WHERE boeknummer = ? FOR UPDATE",
      [posting.number],
    );
    if (existing.length) throw new InvoicePostingError("Er bestaat al een boeking met dit factuurnummer. Controleer de bestaande koppeling.");
    const [result] = await connection.execute(
      "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, referentie, boekcode) VALUES (?, ?, ?, ?, ?)",
      [posting.date, posting.number, posting.description, posting.reference, posting.code ?? null],
    );
    postingId = result.insertId;
  } else {
    const updatesBookCode = Object.hasOwn(posting, "code");
    const [result] = await connection.execute(
      updatesBookCode
        ? "UPDATE journaalposten SET boekdatum = ?, boeknummer = ?, omschrijving = ?, referentie = ?, boekcode = ? WHERE id = ?"
        : "UPDATE journaalposten SET boekdatum = ?, boeknummer = ?, omschrijving = ?, referentie = ? WHERE id = ?",
      updatesBookCode
        ? [posting.date, posting.number, posting.description, posting.reference, posting.code ?? null, postingId]
        : [posting.date, posting.number, posting.description, posting.reference, postingId],
    );
    if (!result.affectedRows) throw new InvoicePostingError("De gekoppelde journaalpost ontbreekt.");
    await connection.execute("DELETE FROM journaalregels WHERE journaalpost_id = ?", [postingId]);
  }
  for (const [index, line] of posting.lines.entries()) {
    await connection.execute(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id, externe_id, omschrijving, debet_bedrag, credit_bedrag, btw_percentage, btw_bedrag)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [postingId, index + 1, line.accountId, line.externalId || null, line.description,
       line.debit, line.credit, line.vatRate ?? null, line.vatAmount ?? null],
    );
  }
  return postingId;
}

app.get("/api/banktransacties", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT bank.id, bank.rekening_iban, bank.bank_referentie, bank.boekdatum,
            bank.bedrag, bank.valuta, bank.tegenpartij, bank.omschrijving,
            bank.tegenpartij_rekeningnummer, bank.status, bank.journaalpost_id,
            bank.grootboekrekening_code, bank.boekcode, bank.regelnummer,
            bank.verkoopfactuur_id, bank.inkoopfactuur_id,
            COALESCE(linked.id, posting_linked.id, matched.id) AS tegenpartij_externe_id,
            COALESCE(linked.naam, posting_linked.naam, matched.naam) AS tegenpartij_externe_naam
     FROM banktransacties AS bank
     LEFT JOIN externen AS linked
       ON linked.id = bank.tegenpartij_externe_id
     LEFT JOIN (
       SELECT journaalpost_id,
              CASE WHEN COUNT(DISTINCT externe_id) = 1 THEN MIN(externe_id) END AS externe_id
       FROM journaalregels
       WHERE externe_id IS NOT NULL
       GROUP BY journaalpost_id
     ) AS posting_external
       ON posting_external.journaalpost_id = bank.journaalpost_id
     LEFT JOIN externen AS posting_linked
       ON posting_linked.id = posting_external.externe_id
     LEFT JOIN (
       SELECT UPPER(REPLACE(rekeningnummer, ' ', '')) AS rekeningnummer,
              CASE WHEN COUNT(*) = 1 THEN MAX(id) END AS id,
              CASE WHEN COUNT(*) = 1 THEN MAX(naam) END AS naam
       FROM externen
       WHERE actief = 1 AND rekeningnummer IS NOT NULL AND rekeningnummer <> ''
       GROUP BY UPPER(REPLACE(rekeningnummer, ' ', ''))
     ) AS matched
       ON matched.rekeningnummer =
          UPPER(REPLACE(COALESCE(bank.tegenpartij_rekeningnummer, ''), ' ', ''))
     ORDER BY bank.boekdatum DESC, bank.id DESC`,
  );
  const allocationGroupsExist = await tableExists(pool, "bank_factuurverdelingen");
  const allocationLinesExist = await tableExists(pool, "bank_factuurverdeling_facturen");
  if (allocationGroupsExist !== allocationLinesExist) {
    return res.status(503).json({ fout: "Migratie 024 voor verdeelde factuurbetalingen is onvolledig." });
  }
  const allocationAvailable = allocationGroupsExist && allocationLinesExist;
  if (allocationAvailable) {
    const [allocations] = await pool.query(
      `SELECT g.banktransactie_id, f.factuurnummer
       FROM bank_factuurverdelingen g
       LEFT JOIN bank_factuurverdeling_facturen v ON v.banktransactie_id = g.banktransactie_id
       LEFT JOIN facturen f ON f.id = v.factuur_id
       ORDER BY f.factuurnummer`,
    );
    const byBank = new Map();
    for (const allocation of allocations) {
      const key = String(allocation.banktransactie_id);
      if (!byBank.has(key)) byBank.set(key, []);
      if (allocation.factuurnummer) byBank.get(key).push(allocation.factuurnummer);
    }
    for (const row of rows) {
      row.verdeling_actief = byBank.has(String(row.id));
      row.verdeling_facturen = byBank.get(String(row.id)) ?? [];
    }
  }
  for (const row of rows) row.verdeling_beschikbaar = allocationAvailable;
  res.json(rows);
}));

async function bankHasInvoiceAllocation(connection, bankId) {
  if (!await tableExists(connection, "bank_factuurverdelingen")) return false;
  const [rows] = await connection.query(
    "SELECT banktransactie_id FROM bank_factuurverdelingen WHERE banktransactie_id = ?",
    [bankId],
  );
  return rows.length > 0;
}

app.delete("/api/banktransacties/:id", asyncRoute(async (req, res) => {
  const bankId = Number(req.params.id);
  if (!Number.isSafeInteger(bankId) || bankId < 1) {
    return res.status(400).json({ fout: "Ongeldige bankregel." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    const [rows] = await connection.query(
      `SELECT boekdatum, status, journaalpost_id, verkoopfactuur_id, inkoopfactuur_id
       FROM banktransacties WHERE id = ? FOR UPDATE`,
      [bankId],
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Banktransactie niet gevonden." });
    }
    const bank = rows[0];
    await assertActiveFiscalYear(connection, [String(bank.boekdatum).slice(0, 10)]);
    if (bank.status !== "nieuw" || bank.journaalpost_id !== null ||
        bank.verkoopfactuur_id !== null || bank.inkoopfactuur_id !== null ||
        await bankHasInvoiceAllocation(connection, bankId)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Ontboek en ontkoppel eerst de banktransactie voordat je deze definitief verwijdert." });
    }
    if (await tableExists(connection, "platformtourkosten")) {
      const [costs] = await connection.query(
        "SELECT id FROM platformtourkosten WHERE banktransactie_id = ? FOR UPDATE",
        [bankId],
      );
      if (costs.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "Deze banktransactie is gekoppeld aan een platformtourboeking." });
      }
    }
    await connection.execute("DELETE FROM banktransacties WHERE id = ?", [bankId]);
    await connection.commit();
    res.status(204).end();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

async function paymentJournalLines(connection, postingId) {
  const [lines] = await connection.query(
    `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag,
            jr.externe_id, jr.omschrijving, jr.btw_percentage, jr.btw_bedrag
     FROM journaalregels jr
     JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
     WHERE jr.journaalpost_id = ? ORDER BY jr.regelnummer`,
    [postingId],
  );
  return lines;
}

app.post("/api/banktransacties/:id/factuurverdeling", asyncRoute(async (req, res) => {
  const bankId = Number(req.params.id);
  const ids = req.body?.factuur_ids;
  if (!Number.isSafeInteger(bankId) || bankId < 1 ||
      !Array.isArray(ids) || !ids.length || ids.length > 100 ||
      ids.some((id) => !Number.isSafeInteger(id) || id < 1) ||
      new Set(ids).size !== ids.length ||
      typeof req.body?.verschil_afboeken !== "boolean") {
    return res.status(400).json({ fout: "Selecteer geldige, verschillende verkoopfacturen." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    if (!await tableExists(connection, "bank_factuurverdelingen") ||
        !await tableExists(connection, "bank_factuurverdeling_facturen")) {
      await connection.rollback();
      return res.status(503).json({ fout: "Voer eerst migratie 024 voor verdeelde factuurbetalingen uit." });
    }
    const [bankRows] = await connection.query(
      `SELECT id, boekdatum, bedrag, status, journaalpost_id, grootboekrekening_code,
              tegenpartij_externe_id, tegenpartij_rekeningnummer,
              verkoopfactuur_id, inkoopfactuur_id
       FROM banktransacties WHERE id = ? FOR UPDATE`,
      [bankId],
    );
    const bank = bankRows[0];
    if (!bank) {
      await connection.rollback();
      return res.status(404).json({ fout: "Banktransactie niet gevonden." });
    }
    await assertActiveFiscalYear(connection, [String(bank.boekdatum).slice(0, 10)]);
    if (bank.status !== "geboekt" || !bank.journaalpost_id ||
        bank.verkoopfactuur_id || bank.inkoopfactuur_id ||
        await bankHasInvoiceAllocation(connection, bankId)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Boek de banktransactie eerst en controleer of deze nog niet is gekoppeld." });
    }
    const bankCents = amountToCents(bank.bedrag);
    if (bankCents === null || bankCents <= 0) {
      await connection.rollback();
      return res.status(409).json({ fout: "Een factuurverdeling is alleen mogelijk voor een positieve bankontvangst." });
    }
    const [otherSources] = await connection.query(
      `SELECT id FROM facturen WHERE journaalpost_id = ?
       UNION ALL SELECT id FROM inkoopfacturen WHERE journaalpost_id = ?
       UNION ALL SELECT id FROM banktransacties WHERE journaalpost_id = ? AND id <> ?`,
      [bank.journaalpost_id, bank.journaalpost_id, bank.journaalpost_id, bankId],
    );
    if (otherSources.length || await isPlatformTourPosting(connection, bank.journaalpost_id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "De bankjournaalpost is ook aan een andere bron gekoppeld en kan niet veilig worden verdeeld." });
    }
    const sortedIds = [...ids].sort((a, b) => a - b);
    const [invoices] = await connection.query(
      `SELECT id, factuurnummer, klant_id, totaal, status, journaalpost_id, betaaldatum
       FROM facturen WHERE id IN (?) ORDER BY id FOR UPDATE`,
      [sortedIds],
    );
    const externalId = invoices[0]?.klant_id;
    if (invoices.length !== ids.length || !externalId ||
        invoices.some((invoice) =>
          String(invoice.klant_id) !== String(externalId) ||
          !invoice.journaalpost_id || invoice.betaaldatum !== null ||
          ["paid", "cancelled", "unknown"].includes(invoice.status) ||
          amountToCents(invoice.totaal) === null || amountToCents(invoice.totaal) <= 0
        )) {
      await connection.rollback();
      return res.status(409).json({ fout: "Kies openstaande, positief geboekte facturen van dezelfde debiteur." });
    }
    for (const invoice of invoices) {
      if (await invoiceHasJournalSettlements(connection, "verkoop", invoice.id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "Ontkoppel eerst de bestaande journaalpostafboekingen voordat je een bankbetaling verdeelt." });
      }
    }
    let bankExternalId = bank.tegenpartij_externe_id;
    if (!bankExternalId) {
      const [postingExternals] = await connection.query(
        "SELECT DISTINCT externe_id FROM journaalregels WHERE journaalpost_id = ? AND externe_id IS NOT NULL",
        [bank.journaalpost_id],
      );
      if (postingExternals.length === 1) bankExternalId = postingExternals[0].externe_id;
    }
    if (!bankExternalId && bank.tegenpartij_rekeningnummer) {
      const [matches] = await connection.query(
        "SELECT id FROM externen WHERE actief = 1 AND UPPER(REPLACE(rekeningnummer, ' ', '')) = ?",
        [normalizeIban(bank.tegenpartij_rekeningnummer)],
      );
      if (matches.length === 1) bankExternalId = matches[0].id;
    }
    if (String(bankExternalId) !== String(externalId)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Koppel de banktegenpartij eerst aan de debiteur van de geselecteerde facturen." });
    }
    const [[posting]] = await connection.query(
      "SELECT referentie FROM journaalposten WHERE id = ? FOR UPDATE",
      [bank.journaalpost_id],
    );
    if (!posting) {
      await connection.rollback();
      return res.status(409).json({ fout: "De bankjournaalpost ontbreekt." });
    }
    if (posting.referentie) {
      const [referencedInvoices] = await connection.query(
        "SELECT id FROM facturen WHERE factuurnummer IN (?)",
        [referenceCandidates(posting.referentie)],
      );
      if (referencedInvoices.some((invoice) => !ids.includes(Number(invoice.id)))) {
        await connection.rollback();
        return res.status(409).json({ fout: "De bankboeking verwijst naar een andere factuur; controleer de bestaande verwijzing." });
      }
    }
    const [otherBankReferences] = await connection.query(
      `SELECT j.referentie FROM banktransacties b
       JOIN journaalposten j ON j.id = b.journaalpost_id
       WHERE b.id <> ? AND b.status = 'geboekt' AND j.referentie IS NOT NULL
       FOR UPDATE`,
      [bankId],
    );
    const selectedNumbers = new Set(invoices.map((invoice) =>
      invoice.factuurnummer.toLocaleLowerCase("nl-NL"),
    ));
    if (otherBankReferences.some((row) =>
      referenceCandidates(row.referentie).some((candidate) =>
        selectedNumbers.has(candidate.toLocaleLowerCase("nl-NL")),
      ))) {
      await connection.rollback();
      return res.status(409).json({ fout: "Een andere bankboeking verwijst al naar een geselecteerde factuur; controleer deze eerst." });
    }
    const totalCents = invoices.reduce((sum, invoice) => sum + amountToCents(invoice.totaal), 0);
    const differenceCents = bankCents - totalCents;
    if (!Number.isSafeInteger(totalCents) || Math.abs(differenceCents) > maxPaymentDifferenceCents ||
        (differenceCents !== 0 && !req.body.verschil_afboeken)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Het factuurtotaal moet gelijk zijn aan de bankbetaling; bevestig een verschil van maximaal € 0,10 afzonderlijk." });
    }
    let debtorAccountId = null;
    for (const invoice of invoices) {
      const [lines] = await connection.query(
        `SELECT jr.grootboekrekening_id, jr.debet_bedrag, jr.credit_bedrag
         FROM journaalregels jr JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
         WHERE jr.journaalpost_id = ? AND jr.externe_id = ?
           AND gr.categorie = 'BALANS' AND gr.normale_zijde = 'debit' AND gr.externe_verplicht = 1`,
        [invoice.journaalpost_id, externalId],
      );
      const matches = lines.filter((line) =>
        amountToCents(line.debet_bedrag) === amountToCents(invoice.totaal) &&
        amountToCents(line.credit_bedrag) === 0,
      );
      if (matches.length !== 1 || (debtorAccountId !== null &&
          String(matches[0].grootboekrekening_id) !== String(debtorAccountId))) {
        await connection.rollback();
        return res.status(409).json({ fout: "De geselecteerde facturen hebben geen eenduidige gezamenlijke debiteurenrekening." });
      }
      debtorAccountId = matches[0].grootboekrekening_id;
    }
    const [postingLines] = await connection.query(
      `SELECT jr.regelnummer, jr.grootboekrekening_id, jr.externe_id,
              jr.debet_bedrag, jr.credit_bedrag, gr.rekeningcode
       FROM journaalregels jr JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ? ORDER BY jr.regelnummer FOR UPDATE`,
      [bank.journaalpost_id],
    );
    const bankLines = postingLines.filter((line) =>
      line.rekeningcode === bank.grootboekrekening_code &&
      amountToCents(line.debet_bedrag) === bankCents &&
      amountToCents(line.credit_bedrag) === 0 && line.externe_id === null,
    );
    const counterLines = postingLines.filter((line) =>
      amountToCents(line.credit_bedrag) === bankCents &&
      amountToCents(line.debet_bedrag) === 0 &&
      ((line.rekeningcode === "X" && line.externe_id === null) ||
        (String(line.grootboekrekening_id) === String(debtorAccountId) &&
          String(line.externe_id) === String(externalId))),
    );
    if (postingLines.length !== 2 || bankLines.length !== 1 || counterLines.length !== 1) {
      await connection.rollback();
      return res.status(409).json({ fout: "De bankboeking is niet eenvoudig op bank en X of de juiste debiteur geboekt; controleer de journaalpost." });
    }
    const counter = counterLines[0];
    let differenceLine = null;
    if (differenceCents !== 0) {
      const [accounts] = await connection.query(
        "SELECT id, categorie, externe_verplicht FROM grootboekrekeningen WHERE rekeningcode = 'VSCH' AND actief = 1 FOR UPDATE",
      );
      if (accounts.length !== 1 || accounts[0].categorie !== "W&V" || accounts[0].externe_verplicht) {
        await connection.rollback();
        return res.status(409).json({ fout: "De rekening VSCH ontbreekt of is niet geschikt." });
      }
      differenceLine = Math.max(...postingLines.map((line) => Number(line.regelnummer))) + 1;
      if (differenceLine > 65535) {
        await connection.rollback();
        return res.status(409).json({ fout: "Er is geen regelnummer beschikbaar voor het betalingsverschil." });
      }
      await connection.execute(
        `INSERT INTO journaalregels (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
          omschrijving, debet_bedrag, credit_bedrag, btw_percentage, btw_bedrag)
         VALUES (?, ?, ?, NULL, ?, ?, ?, 0, 0)`,
        [bank.journaalpost_id, differenceLine, accounts[0].id,
          paymentDifferenceLineDescription(bankId),
          differenceCents < 0 ? -differenceCents / 100 : 0,
          differenceCents > 0 ? differenceCents / 100 : 0],
      );
    }
    await connection.execute(
      `INSERT INTO bank_factuurverdelingen
       (banktransactie_id, journaalpost_id, tegenregel_nummer, oorspronkelijke_rekening_id,
        oorspronkelijke_externe_id, oorspronkelijk_credit, debiteurenrekening_id,
        externe_id, factuurtotaal, verschil, verschil_regelnummer)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [bankId, bank.journaalpost_id, counter.regelnummer, counter.grootboekrekening_id,
        counter.externe_id, counter.credit_bedrag, debtorAccountId, externalId,
        totalCents / 100, differenceCents / 100, differenceLine],
    );
    await connection.execute(
      `UPDATE journaalregels SET grootboekrekening_id = ?, externe_id = ?, credit_bedrag = ?
       WHERE journaalpost_id = ? AND regelnummer = ?`,
      [debtorAccountId, externalId, totalCents / 100, bank.journaalpost_id, counter.regelnummer],
    );
    for (const invoice of invoices) {
      await connection.execute(
        `INSERT INTO bank_factuurverdeling_facturen (banktransactie_id, factuur_id, status_vooraf, bedrag)
         VALUES (?, ?, ?, ?)`,
        [bankId, invoice.id, invoice.status, invoice.totaal],
      );
      await connection.execute(
        "UPDATE facturen SET status = 'paid', betaaldatum = ? WHERE id = ?",
        [bank.boekdatum, invoice.id],
      );
    }
    const lines = await paymentJournalLines(connection, bank.journaalpost_id);
    await connection.commit();
    res.json({ facturen: invoices.map((invoice) => ({
      id: invoice.id, factuurnummer: invoice.factuurnummer,
    })), betaaldatum: bank.boekdatum, journaalpost_regels: lines });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.delete("/api/banktransacties/:id/factuurverdeling", asyncRoute(async (req, res) => {
  const bankId = Number(req.params.id);
  if (!Number.isSafeInteger(bankId) || bankId < 1) {
    return res.status(400).json({ fout: "Ongeldige bankregel." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    if (!await tableExists(connection, "bank_factuurverdelingen") ||
        !await tableExists(connection, "bank_factuurverdeling_facturen")) {
      await connection.rollback();
      return res.status(503).json({ fout: "Migratie 024 voor verdeelde factuurbetalingen ontbreekt." });
    }
    const [bankRows] = await connection.query(
      "SELECT status, journaalpost_id, bedrag, boekdatum, grootboekrekening_code FROM banktransacties WHERE id = ? FOR UPDATE",
      [bankId],
    );
    const [groups] = await connection.query(
      "SELECT * FROM bank_factuurverdelingen WHERE banktransactie_id = ? FOR UPDATE",
      [bankId],
    );
    const bank = bankRows[0];
    const group = groups[0];
    if (!bank || !group || bank.status !== "geboekt" ||
        String(bank.journaalpost_id) !== String(group.journaalpost_id) ||
        amountToCents(bank.bedrag) !== amountToCents(group.oorspronkelijk_credit)) {
      await connection.rollback();
      return res.status(409).json({ fout: "De bankbetaling of verdeling is gewijzigd; ontkoppelen is niet veilig." });
    }
    await assertActiveFiscalYear(connection, [String(bank.boekdatum).slice(0, 10)]);
    const [allocations] = await connection.query(
      `SELECT v.factuur_id, v.status_vooraf, v.bedrag, f.factuurnummer,
              f.status, f.totaal, f.klant_id, f.betaaldatum
       FROM bank_factuurverdeling_facturen v
       JOIN facturen f ON f.id = v.factuur_id
       WHERE v.banktransactie_id = ? ORDER BY v.factuur_id FOR UPDATE`,
      [bankId],
    );
    if (!allocations.length || allocations.some((invoice) =>
      invoice.status !== "paid" || !invoice.betaaldatum ||
      String(invoice.betaaldatum).slice(0, 10) !== String(bank.boekdatum).slice(0, 10) ||
      !["draft", "sent", "open", "overdue"].includes(invoice.status_vooraf) ||
      String(invoice.klant_id) !== String(group.externe_id) ||
      amountToCents(invoice.totaal) !== amountToCents(invoice.bedrag)
    ) || allocations.reduce((sum, invoice) => sum + amountToCents(invoice.bedrag), 0) !==
      amountToCents(group.factuurtotaal)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Een gekoppelde factuur is gewijzigd; ontkoppelen is niet veilig." });
    }
    const [lines] = await connection.query(
      `SELECT jr.regelnummer, jr.grootboekrekening_id, jr.externe_id,
              jr.debet_bedrag, jr.credit_bedrag, jr.omschrijving, gr.rekeningcode
       FROM journaalregels jr JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ? ORDER BY jr.regelnummer FOR UPDATE`,
      [group.journaalpost_id],
    );
    const counter = lines.find((line) => Number(line.regelnummer) === Number(group.tegenregel_nummer));
    const bankLines = lines.filter((line) =>
      line.rekeningcode === bank.grootboekrekening_code &&
      line.externe_id === null &&
      amountToCents(line.debet_bedrag) === amountToCents(bank.bedrag) &&
      amountToCents(line.credit_bedrag) === 0,
    );
    const differenceCents = amountToCents(group.verschil);
    const difference = lines.find((line) => Number(line.regelnummer) === Number(group.verschil_regelnummer));
    if (bankLines.length !== 1 || !counter ||
        String(counter.grootboekrekening_id) !== String(group.debiteurenrekening_id) ||
        String(counter.externe_id) !== String(group.externe_id) ||
        amountToCents(counter.debet_bedrag) !== 0 ||
        amountToCents(counter.credit_bedrag) !== amountToCents(group.factuurtotaal) ||
        differenceCents === null || Math.abs(differenceCents) > maxPaymentDifferenceCents ||
        amountToCents(bank.bedrag) - amountToCents(group.factuurtotaal) !== differenceCents ||
        (differenceCents === 0 && group.verschil_regelnummer !== null) ||
        (differenceCents !== 0 && (!difference || difference.rekeningcode !== "VSCH" ||
          difference.externe_id !== null ||
          difference.omschrijving !== paymentDifferenceLineDescription(bankId) ||
          amountToCents(difference.debet_bedrag) !== Math.max(-differenceCents, 0) ||
          amountToCents(difference.credit_bedrag) !== Math.max(differenceCents, 0))) ||
        lines.length !== (differenceCents === 0 ? 2 : 3)) {
      await connection.rollback();
      return res.status(409).json({ fout: "De gekoppelde bankboeking is gewijzigd; ontkoppelen is niet veilig." });
    }
    await connection.execute(
      `UPDATE journaalregels SET grootboekrekening_id = ?, externe_id = ?, credit_bedrag = ?
       WHERE journaalpost_id = ? AND regelnummer = ?`,
      [group.oorspronkelijke_rekening_id, group.oorspronkelijke_externe_id,
        group.oorspronkelijk_credit, group.journaalpost_id, group.tegenregel_nummer],
    );
    if (differenceCents !== 0) {
      await connection.execute(
        "DELETE FROM journaalregels WHERE journaalpost_id = ? AND regelnummer = ?",
        [group.journaalpost_id, group.verschil_regelnummer],
      );
    }
    for (const invoice of allocations) {
      await connection.execute(
        "UPDATE facturen SET status = ?, betaaldatum = NULL WHERE id = ?",
        [invoice.status_vooraf, invoice.factuur_id],
      );
    }
    await connection.execute("DELETE FROM bank_factuurverdeling_facturen WHERE banktransactie_id = ?", [bankId]);
    await connection.execute("DELETE FROM bank_factuurverdelingen WHERE banktransactie_id = ?", [bankId]);
    const updatedLines = await paymentJournalLines(connection, group.journaalpost_id);
    await connection.commit();
    res.json({
      facturen: allocations.map((invoice) => ({
        id: invoice.factuur_id, factuurnummer: invoice.factuurnummer, status: invoice.status_vooraf,
      })),
      journaalpost_regels: updatedLines,
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.post("/api/banktransacties/:id/factuurbetaling", asyncRoute(async (req, res) => {
  const bankId = Number(req.params.id);
  const invoiceType = req.body?.type;
  const invoiceId = Number(req.body?.invoice_id);
  const manual = req.body?.manual === true;
  if (!Number.isSafeInteger(bankId) || bankId < 1 ||
      !["verkoop", "inkoop"].includes(invoiceType) ||
      !Number.isSafeInteger(invoiceId) || invoiceId < 1) {
    return res.status(400).json({ fout: "Ongeldige bankregel of factuur." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    const [bankRows] = await connection.query(
      `SELECT id, boekdatum, bedrag, omschrijving, bank_referentie,
              tegenpartij_rekeningnummer, tegenpartij_externe_id, status,
              journaalpost_id, verkoopfactuur_id, inkoopfactuur_id
       FROM banktransacties WHERE id = ? FOR UPDATE`,
      [bankId],
    );
    if (!bankRows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Banktransactie niet gevonden." });
    }
    const bank = bankRows[0];
    await assertActiveFiscalYear(connection, [String(bank.boekdatum).slice(0, 10)]);
    if (bank.status !== "geboekt" || bank.journaalpost_id == null) {
      await connection.rollback();
      return res.status(409).json({ fout: "Boek de banktransactie eerst voordat je de betaling koppelt." });
    }
    if (bank.verkoopfactuur_id || bank.inkoopfactuur_id ||
        await bankHasInvoiceAllocation(connection, bankId)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Deze banktransactie is al aan een factuur gekoppeld." });
    }

    let externalId = bank.tegenpartij_externe_id;
    const externalIban = normalizeIban(bank.tegenpartij_rekeningnummer);
    if (!externalId && bank.journaalpost_id) {
      const [postingExternals] = await connection.query(
        `SELECT DISTINCT externe_id
         FROM journaalregels
         WHERE journaalpost_id = ? AND externe_id IS NOT NULL`,
        [bank.journaalpost_id],
      );
      if (postingExternals.length === 1) {
        externalId = postingExternals[0].externe_id;
      }
    }
    if (!externalId && externalIban) {
      const [matches] = await connection.query(
        `SELECT id FROM externen
         WHERE actief = 1 AND UPPER(REPLACE(rekeningnummer, ' ', '')) = ?`,
        [externalIban],
      );
      if (matches.length === 1) externalId = matches[0].id;
    }
    if (!externalId) {
      await connection.rollback();
      return res.status(409).json({ fout: "Koppel eerst de tegenpartij aan de juiste externe." });
    }

    const isSalesInvoice = invoiceType === "verkoop";
    const [invoiceRows] = await connection.query(
      isSalesInvoice
        ? `SELECT id, factuurnummer, klant_id AS externe_id, totaal, status,
                  journaalpost_id, betaaldatum
           FROM facturen WHERE id = ? FOR UPDATE`
        : `SELECT id, factuurnummer, leverancier_id AS externe_id, totaal,
                  journaalpost_id, betaaldatum
           FROM inkoopfacturen WHERE id = ? FOR UPDATE`,
      [invoiceId],
    );
    if (!invoiceRows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Factuur niet gevonden." });
    }
    const invoice = invoiceRows[0];
    if (await invoiceHasJournalSettlements(connection, invoiceType, invoiceId)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Ontkoppel eerst de bestaande journaalpostafboekingen voordat je een bankbetaling koppelt." });
    }
    if (String(invoice.externe_id) !== String(externalId)) {
      await connection.rollback();
      return res.status(409).json({ fout: "De banktegenpartij hoort niet bij deze factuur." });
    }
    const bankCents = amountToCents(bank.bedrag);
    const invoiceCents = amountToCents(invoice.totaal);
    const differenceCents = bankCents === null || invoiceCents === null
      ? null
      : Math.abs(bankCents) - invoiceCents;
    if (bankCents === null || invoiceCents === null || invoiceCents <= 0 ||
        differenceCents === null || Math.abs(differenceCents) > maxPaymentDifferenceCents ||
        (isSalesInvoice ? bankCents <= 0 : bankCents >= 0)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Het bankbedrag moet overeenkomen met het volledige factuurtotaal, met maximaal € 0,10 verschil." });
    }
    if (!manual && !bankTextContainsInvoiceNumber(
      `${bank.omschrijving} ${bank.bank_referentie}`,
      invoice.factuurnummer,
    )) {
      await connection.rollback();
      return res.status(409).json({ fout: "Het factuurnummer staat niet herkenbaar in de bankomschrijving of betalingsreferentie." });
    }
    if (invoice.journaalpost_id == null ||
        (isSalesInvoice
          ? ["paid", "cancelled", "unknown"].includes(invoice.status)
          : invoice.betaaldatum != null)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Deze factuur is al betaald of kan niet als openstaande factuur worden gekoppeld." });
    }

    const invoiceSide = isSalesInvoice ? "debet_bedrag" : "credit_bedrag";
    const paymentSide = isSalesInvoice ? "credit_bedrag" : "debet_bedrag";
    const [invoiceLines] = await connection.query(
      `SELECT jr.grootboekrekening_id, jr.debet_bedrag, jr.credit_bedrag,
              gr.rekeningcode, gr.normale_zijde, gr.categorie, gr.externe_verplicht
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ? AND jr.externe_id = ?`,
      [invoice.journaalpost_id, externalId],
    );
    const invoiceControlLines = invoiceLines.filter((line) =>
      line.categorie === "BALANS" &&
      line.externe_verplicht &&
      line.normale_zijde === (isSalesInvoice ? "debit" : "credit") &&
      amountToCents(line[invoiceSide]) === invoiceCents &&
      amountToCents(line[isSalesInvoice ? "credit_bedrag" : "debet_bedrag"]) === 0,
    );
    if (invoiceControlLines.length !== 1) {
      await connection.rollback();
      return res.status(409).json({ fout: "De factuurboeking bevat geen eenduidige debiteuren- of crediteurenregel." });
    }

    const [paymentLines] = await connection.query(
      `SELECT jr.regelnummer, jr.grootboekrekening_id, jr.debet_bedrag, jr.credit_bedrag
       FROM journaalregels jr
       WHERE jr.journaalpost_id = ? AND jr.externe_id = ?`,
      [bank.journaalpost_id, externalId],
    );
    const matchingPaymentLines = paymentLines.filter((line) =>
      String(line.grootboekrekening_id) === String(invoiceControlLines[0].grootboekrekening_id) &&
      amountToCents(line[paymentSide]) === Math.abs(bankCents) &&
      amountToCents(line[isSalesInvoice ? "debet_bedrag" : "credit_bedrag"]) === 0,
    );
    if (matchingPaymentLines.length !== 1) {
      await connection.rollback();
      return res.status(409).json({ fout: "De bankboeking is niet op dezelfde debiteuren- of crediteurenrekening geboekt." });
    }

    if (!manual) {
      const [similarBankRows] = await connection.query(
        `SELECT id, omschrijving, bank_referentie
         FROM banktransacties
         WHERE id <> ? AND status = 'geboekt' AND journaalpost_id IS NOT NULL
           AND bedrag = ? AND verkoopfactuur_id IS NULL AND inkoopfactuur_id IS NULL
           AND (
             tegenpartij_externe_id = ?
             OR (? <> '' AND UPPER(REPLACE(tegenpartij_rekeningnummer, ' ', '')) = ?)
           )
         FOR UPDATE`,
        [bankId, bank.bedrag, externalId, externalIban, externalIban],
      );
      if (similarBankRows.some((row) =>
        bankTextContainsInvoiceNumber(
          `${row.omschrijving} ${row.bank_referentie}`,
          invoice.factuurnummer,
        ))) {
        await connection.rollback();
        return res.status(409).json({ fout: "Er is meer dan één passende banktransactie; controleer de betaling handmatig." });
      }
    }

    let paymentDifference = null;
    let updatedJournalLines = null;
    if (differenceCents !== 0) {
      const [differenceAccounts] = await connection.query(
        `SELECT id, categorie, externe_verplicht
         FROM grootboekrekeningen
         WHERE rekeningcode = ? AND actief = 1
         FOR UPDATE`,
        [paymentDifferenceAccountCode],
      );
      if (differenceAccounts.length !== 1 ||
          differenceAccounts[0].categorie !== "W&V" ||
          differenceAccounts[0].externe_verplicht) {
        await connection.rollback();
        return res.status(409).json({ fout: "De grootboekrekening VSCH voor betalings- en afrondingsverschillen ontbreekt of is niet geschikt." });
      }

      const differenceSide = differenceCents > 0
        ? (isSalesInvoice ? "credit_bedrag" : "debet_bedrag")
        : (isSalesInvoice ? "debet_bedrag" : "credit_bedrag");
      const differenceDescription = paymentDifferenceLineDescription(bankId);
      const [existingDifferenceLines] = await connection.query(
        `SELECT jr.regelnummer
         FROM journaalregels jr
         JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
         WHERE jr.journaalpost_id = ? AND gr.rekeningcode = ?
           AND jr.omschrijving = ?`,
        [bank.journaalpost_id, paymentDifferenceAccountCode, differenceDescription],
      );
      if (existingDifferenceLines.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "Er staat al een betalingsverschil op deze bankboeking; controleer de journaalpost." });
      }

      await connection.execute(
        `UPDATE journaalregels SET ${paymentSide} = ?
         WHERE journaalpost_id = ? AND regelnummer = ?`,
        [
          invoiceCents / 100,
          bank.journaalpost_id,
          matchingPaymentLines[0].regelnummer,
        ],
      );
      const [[nextLine]] = await connection.query(
        "SELECT COALESCE(MAX(regelnummer), 0) + 1 AS regelnummer FROM journaalregels WHERE journaalpost_id = ?",
        [bank.journaalpost_id],
      );
      await connection.execute(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
          omschrijving, debet_bedrag, credit_bedrag, btw_percentage, btw_bedrag)
         VALUES (?, ?, ?, NULL, ?, ?, ?, 0, 0)`,
        [
          bank.journaalpost_id,
          nextLine.regelnummer,
          differenceAccounts[0].id,
          differenceDescription,
          differenceSide === "debet_bedrag" ? Math.abs(differenceCents) / 100 : 0,
          differenceSide === "credit_bedrag" ? Math.abs(differenceCents) / 100 : 0,
        ],
      );
      paymentDifference = {
        amount: Math.abs(differenceCents) / 100,
        side: differenceSide === "debet_bedrag" ? "debit" : "credit",
        account_code: paymentDifferenceAccountCode,
      };
      const [journalLines] = await connection.query(
        `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag,
                jr.externe_id, jr.omschrijving, jr.btw_percentage, jr.btw_bedrag
         FROM journaalregels jr
         JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
         WHERE jr.journaalpost_id = ? ORDER BY jr.regelnummer`,
        [bank.journaalpost_id],
      );
      updatedJournalLines = journalLines;
    }

    const bankDate = bank.boekdatum instanceof Date
      ? `${bank.boekdatum.getFullYear()}-${String(bank.boekdatum.getMonth() + 1).padStart(2, "0")}-${String(bank.boekdatum.getDate()).padStart(2, "0")}`
      : String(bank.boekdatum).slice(0, 10);
    if (isSalesInvoice) {
      await connection.execute(
        `UPDATE banktransacties
         SET verkoopfactuur_id = ?, verkoopfactuur_status_vooraf = ?
         WHERE id = ?`,
        [invoiceId, invoice.status, bankId],
      );
      await connection.execute(
        "UPDATE facturen SET status = 'paid', betaaldatum = ? WHERE id = ?",
        [bankDate, invoiceId],
      );
    } else {
      await connection.execute(
        "UPDATE banktransacties SET inkoopfactuur_id = ? WHERE id = ?",
        [invoiceId, bankId],
      );
      await connection.execute(
        "UPDATE inkoopfacturen SET betaaldatum = ? WHERE id = ?",
        [bankDate, invoiceId],
      );
    }
    await connection.commit();
    res.json({
      banktransactie_id: bankId,
      type: invoiceType,
      factuur_id: isSalesInvoice ? invoiceId : null,
      inkoopfactuur_id: isSalesInvoice ? null : invoiceId,
      factuurnummer: invoice.factuurnummer,
      betaaldatum: bankDate,
      payment_difference: paymentDifference,
      journaalpost_regels: updatedJournalLines,
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.delete("/api/banktransacties/:id/factuurbetaling", asyncRoute(async (req, res) => {
  const bankId = Number(req.params.id);
  if (!Number.isSafeInteger(bankId) || bankId < 1) {
    return res.status(400).json({ fout: "Ongeldige bankregel." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    const [rows] = await connection.query(
      `SELECT status, verkoopfactuur_id, inkoopfactuur_id,
              verkoopfactuur_status_vooraf, journaalpost_id, bedrag, boekdatum
       FROM banktransacties WHERE id = ? FOR UPDATE`,
      [bankId],
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Banktransactie niet gevonden." });
    }
    const bank = rows[0];
    await assertActiveFiscalYear(connection, [String(bank.boekdatum).slice(0, 10)]);
    if (bank.status !== "geboekt" ||
        (!bank.verkoopfactuur_id && !bank.inkoopfactuur_id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Er is geen bevestigde factuurbetaling om ongedaan te maken." });
    }
    let response;
    if (bank.verkoopfactuur_id) {
      if (!bank.verkoopfactuur_status_vooraf) {
        await connection.rollback();
        return res.status(409).json({ fout: "De oorspronkelijke factuurstatus ontbreekt; ontkoppelen is niet veilig." });
      }
      const [invoices] = await connection.query(
        `SELECT factuurnummer, totaal, journaalpost_id,
                klant_id AS externe_id
         FROM facturen WHERE id = ? FOR UPDATE`,
        [bank.verkoopfactuur_id],
      );
      if (!invoices.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "De gekoppelde verkoopfactuur ontbreekt." });
      }
      const reversal = await reversePaymentDifference(
        connection,
        { ...bank, id: bankId },
        invoices[0],
        true,
      );
      if (reversal.error) {
        await connection.rollback();
        return res.status(409).json({ fout: reversal.error });
      }
      const [invoiceResult] = await connection.execute(
        `UPDATE facturen SET status = ?, betaaldatum = NULL
         WHERE id = ? AND status = 'paid'`,
        [bank.verkoopfactuur_status_vooraf, bank.verkoopfactuur_id],
      );
      if (!invoiceResult.affectedRows) {
        await connection.rollback();
        return res.status(409).json({ fout: "De verkoopfactuur is niet meer als betaald gemarkeerd; ontkoppelen is niet veilig." });
      }
      await connection.execute(
        `UPDATE banktransacties
         SET verkoopfactuur_id = NULL, verkoopfactuur_status_vooraf = NULL
         WHERE id = ?`,
        [bankId],
      );
      response = {
        type: "verkoop",
        factuur_id: bank.verkoopfactuur_id,
        factuurnummer: invoices[0].factuurnummer,
        status: bank.verkoopfactuur_status_vooraf,
        payment_difference: reversal.payment_difference,
        journaalpost_regels: reversal.journaalpost_regels,
      };
    } else {
      const [invoices] = await connection.query(
        `SELECT factuurnummer, totaal, journaalpost_id,
                leverancier_id AS externe_id
         FROM inkoopfacturen WHERE id = ? FOR UPDATE`,
        [bank.inkoopfactuur_id],
      );
      if (!invoices.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "De gekoppelde inkoopfactuur ontbreekt." });
      }
      const reversal = await reversePaymentDifference(
        connection,
        { ...bank, id: bankId },
        invoices[0],
        false,
      );
      if (reversal.error) {
        await connection.rollback();
        return res.status(409).json({ fout: reversal.error });
      }
      const [invoiceResult] = await connection.execute(
        "UPDATE inkoopfacturen SET betaaldatum = NULL WHERE id = ? AND betaaldatum IS NOT NULL",
        [bank.inkoopfactuur_id],
      );
      if (!invoiceResult.affectedRows) {
        await connection.rollback();
        return res.status(409).json({ fout: "De inkoopfactuur is niet meer als betaald gemarkeerd; ontkoppelen is niet veilig." });
      }
      await connection.execute(
        "UPDATE banktransacties SET inkoopfactuur_id = NULL WHERE id = ?",
        [bankId],
      );
      response = {
        type: "inkoop",
        inkoopfactuur_id: bank.inkoopfactuur_id,
        factuurnummer: invoices[0].factuurnummer,
        payment_difference: reversal.payment_difference,
        journaalpost_regels: reversal.journaalpost_regels,
      };
    }
    await connection.commit();
    res.json(response);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.patch("/api/banktransacties/:id/tegenrekening", asyncRoute(async (req, res) => {
  const bankId = Number(req.params.id);
  const externalId = Number(req.body?.externe_id);
  if (!Number.isSafeInteger(bankId) || bankId < 1 ||
      !Number.isSafeInteger(externalId) || externalId < 1) {
    return res.status(400).json({ fout: "Ongeldige bankregel of externe." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    const [bankRows] = await connection.query(
      `SELECT boekdatum, tegenpartij_rekeningnummer, verkoopfactuur_id, inkoopfactuur_id
       FROM banktransacties WHERE id = ? FOR UPDATE`,
      [bankId],
    );
    if (!bankRows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Banktransactie niet gevonden." });
    }
    await assertActiveFiscalYear(connection, [String(bankRows[0].boekdatum).slice(0, 10)]);
    if (bankRows[0].verkoopfactuur_id || bankRows[0].inkoopfactuur_id ||
        await bankHasInvoiceAllocation(connection, bankId)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Ontkoppel eerst de bevestigde factuurbetaling voordat je de tegenpartij wijzigt." });
    }
    const [externalRows] = await connection.query(
      "SELECT rekeningnummer FROM externen WHERE id = ? AND actief = 1 FOR UPDATE",
      [externalId],
    );
    if (!externalRows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Actieve externe niet gevonden." });
    }
    const counterpartyIban = normalizeIban(bankRows[0].tegenpartij_rekeningnummer);
    const externalIban = normalizeIban(externalRows[0].rekeningnummer);
    if (!counterpartyIban || (externalIban && counterpartyIban !== externalIban)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Het IBAN van de externe komt niet overeen met de bankregel." });
    }
    if (!externalIban) {
      await connection.execute(
        "UPDATE externen SET rekeningnummer = ? WHERE id = ?",
        [counterpartyIban, externalId],
      );
    }
    await connection.execute(
      "UPDATE banktransacties SET tegenpartij_externe_id = ? WHERE id = ?",
      [externalId, bankId],
    );
    await connection.commit();
    res.status(204).end();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.post("/api/banktransacties/import", asyncRoute(async (req, res) => {
  const transactions = req.body?.transacties;
  if (!Array.isArray(transactions) || transactions.length < 1 || transactions.length > 10000) {
    return res.status(400).json({ fout: "Het importbestand moet 1 tot 10.000 transacties bevatten." });
  }

  const normalized = [];
  for (const [index, item] of transactions.entries()) {
    const iban = String(item?.rekening_iban ?? "").replaceAll(/\s/g, "").toUpperCase();
    const reference = String(item?.bank_referentie ?? "").trim();
    const date = String(item?.boekdatum ?? "");
    const amount = Number(item?.bedrag);
    const currency = String(item?.valuta ?? "").toUpperCase();
    const counterparty = String(item?.tegenpartij ?? "").trim() || "-";
    const counterpartyIban = normalizeIban(item?.tegenpartij_rekeningnummer);
    const description = String(item?.omschrijving ?? "").trim() || "Banktransactie";
    const parsedDate = new Date(`${date}T00:00:00Z`);
    const validDate =
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      !Number.isNaN(parsedDate.getTime()) &&
      parsedDate.toISOString().slice(0, 10) === date;

    if (!/^[A-Z]{2}[0-9A-Z]{13,32}$/.test(iban)) {
      return res.status(400).json({ fout: `Transactie ${index + 1} heeft geen geldig IBAN.` });
    }
    if (counterpartyIban && !validIban(counterpartyIban)) {
      return res.status(400).json({ fout: `Transactie ${index + 1} heeft geen geldig IBAN van de tegenpartij.` });
    }
    if (!validDate || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) >= 1e13) {
      return res.status(400).json({ fout: `Transactie ${index + 1} heeft geen geldige datum of bedrag.` });
    }
    if (Math.abs(amount * 100 - Math.round(amount * 100)) > 0.0001 || currency !== "EUR") {
      return res.status(400).json({ fout: `Transactie ${index + 1} moet een bedrag in hele eurocenten en valuta EUR hebben.` });
    }
    if (reference.length > 255 || counterparty.length > 255 || description.length > 4000) {
      return res.status(400).json({ fout: `Transactie ${index + 1} bevat een te lang tekstveld.` });
    }

    const bankReference = reference || createHash("sha256")
      .update(JSON.stringify([iban, date, amount, currency, counterparty, description]))
      .digest("hex");
    normalized.push({
      iban,
      reference: bankReference,
      date,
      amount: Math.round(amount * 100) / 100,
      currency,
      counterparty,
      counterpartyIban,
      description,
    });
  }

  const connection = await pool.getConnection();
  let added = 0;
  let skipped = 0;
  let supplemented = 0;
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, normalized.map((transaction) => transaction.date), req.get("X-Actief-Boekjaar"));
    const [externalAccounts] = await connection.query(
      `SELECT id, UPPER(REPLACE(rekeningnummer, ' ', '')) AS rekeningnummer
       FROM externen
       WHERE actief = 1 AND rekeningnummer IS NOT NULL AND rekeningnummer <> ''`,
    );
    const externalIdsByIban = new Map();
    for (const external of externalAccounts) {
      const ids = externalIdsByIban.get(external.rekeningnummer) ?? [];
      ids.push(external.id);
      externalIdsByIban.set(external.rekeningnummer, ids);
    }
    for (const transaction of normalized) {
      const matchingExternalIds = externalIdsByIban.get(transaction.counterpartyIban);
      const counterpartyExternalId =
        matchingExternalIds?.length === 1 ? matchingExternalIds[0] : null;
      try {
        await connection.execute(
          `INSERT INTO banktransacties
           (rekening_iban, bank_referentie, boekdatum, bedrag, valuta, tegenpartij,
            omschrijving, tegenpartij_rekeningnummer, tegenpartij_externe_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            transaction.iban,
            transaction.reference,
            transaction.date,
            transaction.amount,
            transaction.currency,
            transaction.counterparty,
            transaction.description,
            transaction.counterpartyIban || null,
            counterpartyExternalId,
          ],
        );
        added += 1;
      } catch (error) {
        if (error.code !== "ER_DUP_ENTRY") throw error;
        skipped += 1;
        if (transaction.counterpartyIban) {
          const [result] = await connection.execute(
            `UPDATE banktransacties
             SET tegenpartij_rekeningnummer =
                   COALESCE(NULLIF(tegenpartij_rekeningnummer, ''), ?),
                 tegenpartij_externe_id = COALESCE(tegenpartij_externe_id, ?)
             WHERE rekening_iban = ? AND bank_referentie = ?
               AND (
                 ((tegenpartij_rekeningnummer IS NULL OR tegenpartij_rekeningnummer = '') AND ? <> '')
                 OR (
                   tegenpartij_externe_id IS NULL AND ? IS NOT NULL
                   AND UPPER(REPLACE(COALESCE(tegenpartij_rekeningnummer, ''), ' ', '')) = ?
                 )
               )`,
            [
              transaction.counterpartyIban || null,
              counterpartyExternalId,
              transaction.iban,
              transaction.reference,
              transaction.counterpartyIban,
              counterpartyExternalId,
              transaction.counterpartyIban,
            ],
          );
          supplemented += result.affectedRows;
        }
      }
    }
    await connection.commit();
    res.status(201).json({
      toegevoegd: added,
      overgeslagen: skipped,
      aangevuld: supplemented,
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

async function seedAccounts(connection) {
  const [[{ aantal }]] = await connection.query(
    "SELECT COUNT(*) AS aantal FROM grootboekrekeningen",
  );
  if (Number(aantal) > 0) return;

  await connection.execute("ALTER TABLE grootboekrekeningen DROP CONSTRAINT IF EXISTS chk_grootboekrekeningen_rekeningcode");
  await connection.execute("ALTER TABLE grootboekrekeningen MODIFY rekeningcode VARCHAR(32)");
  for (const account of dutchLedgerAccounts) {
    await connection.execute(
      `INSERT INTO grootboekrekeningen
       (rekeningcode, naam, categorie, normale_zijde, groep, externe_verplicht, reknr, actief)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      account,
    );
  }
}

app.get("/api/status", asyncRoute(async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok", databank: process.env.DB_NAME || "houdboek" });
}));

function validProduct(body) {
  return (
    typeof body?.code === "string" && body.code.trim().length > 0 && body.code.trim().length <= 32 &&
    typeof body?.omschrijving === "string" && body.omschrijving.trim().length > 0 && body.omschrijving.trim().length <= 255 &&
    typeof body?.eenheid === "string" && body.eenheid.trim().length > 0 && body.eenheid.trim().length <= 50 &&
    body.prijs !== "" && body.prijs !== null && Number.isFinite(Number(body.prijs)) &&
    Number(body.prijs) >= 0 && Number(body.prijs) < 1e13 &&
    body.btw_percentage !== "" && body.btw_percentage !== null && body.btw_percentage !== undefined &&
    [0, 9, 21].includes(Number(body.btw_percentage))
  );
}

app.get("/api/producten-diensten", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    "SELECT id, code, omschrijving, eenheid, prijs, btw_percentage FROM producten_diensten WHERE actief = 1 ORDER BY code",
  );
  res.json(rows);
}));

async function saveProduct(req, res) {
  const editing = req.method === "PUT";
  const id = Number(req.params.id);
  if ((editing && (!Number.isSafeInteger(id) || id < 1)) || !validProduct(req.body)) {
    return res.status(400).json({ fout: "Vul een geldige code, omschrijving, eenheid, prijs en btw-percentage in." });
  }
  const values = [
    req.body.code.trim(), req.body.omschrijving.trim(), req.body.eenheid.trim(),
    Number(req.body.prijs), Number(req.body.btw_percentage),
  ];
  try {
    let savedId = id;
    if (editing) {
      const [result] = await pool.execute(
        "UPDATE producten_diensten SET code = ?, omschrijving = ?, eenheid = ?, prijs = ?, btw_percentage = ? WHERE id = ? AND actief = 1",
        [...values, id],
      );
      if (!result.affectedRows) return res.status(404).json({ fout: "Product of dienst niet gevonden." });
    } else {
      const [result] = await pool.execute(
        "INSERT INTO producten_diensten (code, omschrijving, eenheid, prijs, btw_percentage) VALUES (?, ?, ?, ?, ?)",
        values,
      );
      savedId = result.insertId;
    }
    const [rows] = await pool.query(
      "SELECT id, code, omschrijving, eenheid, prijs, btw_percentage FROM producten_diensten WHERE id = ?",
      [savedId],
    );
    res.status(editing ? 200 : 201).json(rows[0]);
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ fout: "Deze productcode bestaat al." });
    throw error;
  }
}

app.post("/api/producten-diensten", asyncRoute(saveProduct));
app.put("/api/producten-diensten/:id", asyncRoute(saveProduct));
app.delete("/api/producten-diensten/:id", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ fout: "Ongeldig productnummer." });
  const [result] = await pool.execute("UPDATE producten_diensten SET actief = 0 WHERE id = ? AND actief = 1", [id]);
  if (!result.affectedRows) return res.status(404).json({ fout: "Product of dienst niet gevonden." });
  res.status(204).end();
}));

const bedrijfsvelden = {
  bedrijfsnaam: 150,
  contactpersoon: 150,
  iban: 34,
  kvk_nummer: 20,
  btw_nummer: 30,
  telefoon: 30,
  emailadres: 254,
  website: 255,
  straat: 150,
  huisnummer: 20,
  postcode: 16,
  plaats: 100,
  land: 100,
};

app.get("/api/bedrijfsgegevens", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    "SELECT bedrijfsnaam, contactpersoon, iban, kvk_nummer, btw_nummer, telefoon, emailadres, website, straat, huisnummer, postcode, plaats, land, bedrijfslogo FROM bedrijfsgegevens WHERE id = 1",
  );
  if (!rows.length) {
    return res.status(404).json({
      fout: "Bedrijfsgegevens ontbreken. Voer migratie 002 uit.",
    });
  }
  res.json(rows[0]);
}));

app.put("/api/bedrijfsgegevens", asyncRoute(async (req, res) => {
  const values = {};
  for (const [field, maxLength] of Object.entries(bedrijfsvelden)) {
    const value = req.body?.[field] ?? "";
    if (typeof value !== "string" || value.length > maxLength) {
      return res.status(400).json({ fout: `Ongeldige invoer voor ${field}.` });
    }
    values[field] = value.trim() || null;
  }
  if (!values.bedrijfsnaam) {
    return res.status(400).json({ fout: "Bedrijfsnaam is verplicht." });
  }
  const logo = req.body?.bedrijfslogo ?? null;
  if (logo !== null && typeof logo !== "string") {
    return res.status(400).json({ fout: "Ongeldig bedrijfslogo." });
  }
  if (logo) {
    const logoMatch = logo.match(
      /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/,
    );
    if (!logoMatch || Buffer.from(logoMatch[1], "base64").length > 1024 * 1024) {
      return res.status(400).json({
        fout: "Gebruik een PNG-, JPG- of WebP-logo van maximaal 1 MB.",
      });
    }
  }

  const velden = Object.keys(bedrijfsvelden);
  const opgeslagenVelden = [...velden, "bedrijfslogo"];
  const kolommen = opgeslagenVelden.join(", ");
  const placeholders = opgeslagenVelden.map(() => "?").join(", ");
  const updates = opgeslagenVelden
    .map((field) => `${field} = VALUES(${field})`)
    .join(", ");
  await pool.execute(
    `INSERT INTO bedrijfsgegevens (id, ${kolommen})
     VALUES (1, ${placeholders})
     ON DUPLICATE KEY UPDATE ${updates}`,
    [...velden.map((field) => values[field]), logo],
  );
  const [rows] = await pool.query(
    "SELECT bedrijfsnaam, contactpersoon, iban, kvk_nummer, btw_nummer, telefoon, emailadres, website, straat, huisnummer, postcode, plaats, land, bedrijfslogo FROM bedrijfsgegevens WHERE id = 1",
  );
  res.json(rows[0]);
}));

async function loadFiscalYearClosingPreview(connection, year, resultAccountId, expectedYear) {
  await assertActiveFiscalYear(connection, [`${year}-01-01`], expectedYear);
  const fiscalYear = await activeFiscalYearContext(connection, expectedYear);
  if (!fiscalYear.openingBalancesAvailable) {
    throw new FiscalYearError("De beginstanden van dit boekjaar zijn niet beschikbaar.");
  }
  const [accounts] = await connection.query(
    `SELECT gr.id, gr.rekeningcode, gr.naam, gr.categorie, gr.normale_zijde,
            gr.externe_verplicht, gr.actief, COALESCE(gb.bedrag, 0) AS beginstand
     FROM grootboekrekeningen gr
     LEFT JOIN grootboekrekening_beginstanden gb
       ON gb.grootboekrekening_id = gr.id AND gb.boekjaar = ?
     ORDER BY gr.id`,
    [year],
  );
  const [externalOpenings] = await connection.query(
    `SELECT grootboekrekening_id, externe_id, CAST(bedrag AS CHAR) AS bedrag
     FROM externe_beginstanden WHERE boekjaar = ?
     ORDER BY grootboekrekening_id, externe_id`,
    [year],
  );
  const [postings] = await connection.query(
    "SELECT id, boekdatum FROM journaalposten WHERE boekjaar = ? ORDER BY id",
    [year],
  );
  const [lines] = await connection.query(
    `SELECT jr.journaalpost_id, jr.grootboekrekening_id, jr.externe_id,
            CAST(jr.debet_bedrag AS CHAR) AS debet_bedrag,
            CAST(jr.credit_bedrag AS CHAR) AS credit_bedrag
     FROM journaalregels jr JOIN journaalposten j ON j.id = jr.journaalpost_id
     WHERE j.boekjaar = ? ORDER BY j.id, jr.regelnummer`,
    [year],
  );
  const entries = postings.map((posting) => ({
    id: Number(posting.id),
    date: String(posting.boekdatum).slice(0, 10),
    lines: [],
  }));
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
  for (const line of lines) {
    entriesById.get(Number(line.journaalpost_id)).lines.push({
      accountId: line.grootboekrekening_id,
      externalId: line.externe_id,
      debit: line.debet_bedrag,
      credit: line.credit_bedrag,
    });
  }
  const preview = calculateFiscalYearClosing({
    year,
    resultAccountId,
    accounts: accounts.map((account) => ({
      id: account.id,
      category: account.categorie,
      normalSide: account.normale_zijde,
      externalRequired: Boolean(account.externe_verplicht),
      active: Boolean(account.actief),
      openingBalance: account.beginstand,
    })),
    externalOpenings: externalOpenings.map((opening) => ({
      accountId: opening.grootboekrekening_id,
      externalId: opening.externe_id,
      amount: opening.bedrag,
    })),
    entries,
  });
  const accountsById = new Map(accounts.map((account) => [Number(account.id), account]));
  preview.openingBalances = preview.openingBalances.map((opening) => ({
    ...opening,
    code: accountsById.get(opening.accountId).rekeningcode,
    name: accountsById.get(opening.accountId).naam,
    normalSide: accountsById.get(opening.accountId).normale_zijde,
  }));
  // Na het definitief maken staan de W&V-rekeningen op nul; toon het geboekte resultaat.
  const [[closing]] = await connection.query(
    `SELECT COUNT(DISTINCT j.id) AS aantal,
            COALESCE(SUM(IF(gr.categorie = 'W&V', jr.debet_bedrag - jr.credit_bedrag, 0)), 0) AS resultaat
     FROM journaalposten j
     JOIN journaalregels jr ON jr.journaalpost_id = j.id
     JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
     WHERE j.boeknummer = ?`,
    [`JAAR-${year}`],
  );
  preview.finalized = Number(closing.aantal) > 0;
  if (preview.finalized) {
    preview.profit = (Number(closing.resultaat) + Number(preview.profit)).toFixed(2);
  }
  return preview;
}

async function writeOpeningBalances(connection, preview) {
  const { nextYear } = preview;
  await connection.execute(
    "INSERT INTO boekjaren (jaar) VALUES (?) ON DUPLICATE KEY UPDATE jaar = VALUES(jaar)",
    [nextYear],
  );
  await connection.execute("DELETE FROM grootboekrekening_beginstanden WHERE boekjaar = ?", [nextYear]);
  await connection.execute("DELETE FROM externe_beginstanden WHERE boekjaar = ?", [nextYear]);
  for (const opening of preview.openingBalances) {
    await connection.execute(
      `INSERT INTO grootboekrekening_beginstanden
       (boekjaar, grootboekrekening_id, bedrag) VALUES (?, ?, ?)`,
      [nextYear, opening.accountId, opening.amount],
    );
  }
  for (const opening of preview.externalOpenings) {
    await connection.execute(
      `INSERT INTO externe_beginstanden
       (boekjaar, grootboekrekening_id, externe_id, bedrag) VALUES (?, ?, ?, ?)`,
      [nextYear, opening.accountId, opening.externalId, opening.amount],
    );
  }
  await connection.execute(
    "UPDATE boekjaren SET beginstanden_beschikbaar = 1 WHERE jaar = ?",
    [nextYear],
  );
}

const yearClosingNumber = /^JAAR-\d{4}$/i;

async function isYearClosingPosting(connection, id) {
  const [rows] = await connection.query("SELECT boeknummer FROM journaalposten WHERE id = ?", [id]);
  return yearClosingNumber.test(rows[0]?.boeknummer ?? "");
}

app.post("/api/boekjaren/:year/definitief", asyncRoute(async (req, res) => {
  const year = Number(req.params.year);
  const resultAccountId = Number(req.body?.resultAccountId);
  const privateAccountId = Number(req.body?.privateAccountId);
  if (!Number.isInteger(year) || year < 1000 || year >= 9999 ||
      !Number.isSafeInteger(resultAccountId) || resultAccountId < 1 ||
      !Number.isSafeInteger(privateAccountId) || privateAccountId < 1 ||
      resultAccountId === privateAccountId) {
    return res.status(400).json({ fout: "Kies een geldig boekjaar en verschillende rekeningen voor vermogen en privé." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const expectedYear = req.get("X-Actief-Boekjaar");
    // Controleert ook de administratie van het hele boekjaar.
    const before = await loadFiscalYearClosingPreview(connection, year, resultAccountId, expectedYear);
    if (before.finalized) {
      throw new FiscalYearError(`Boekjaar ${year} is al definitief.`);
    }
    const [privateAccounts] = await connection.query(
      `SELECT id FROM grootboekrekeningen
       WHERE id = ? AND actief = 1 AND categorie = 'BALANS' AND externe_verplicht = 0`,
      [privateAccountId],
    );
    if (!privateAccounts.length) {
      throw new FiscalYearError("Kies een actieve balansrekening zonder verplichte externe voor privé.");
    }
    const [resultRows] = await connection.query(
      `SELECT jr.grootboekrekening_id AS id,
              CAST(SUM(jr.debet_bedrag - jr.credit_bedrag) AS CHAR) AS saldo
       FROM journaalregels jr
       JOIN journaalposten j ON j.id = jr.journaalpost_id
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE j.boekjaar = ? AND gr.categorie = 'W&V'
       GROUP BY jr.grootboekrekening_id ORDER BY jr.grootboekrekening_id`,
      [year],
    );
    const balances = resultRows.map((row) => ({ id: row.id, cents: Math.round(Number(row.saldo) * 100) }));
    const privateOpening = before.openingBalances.find((item) => item.accountId === privateAccountId);
    balances.push({
      id: privateAccountId,
      cents: Math.round(Number(privateOpening.amount) * 100) *
        (privateOpening.normalSide === "debit" ? 1 : -1),
    });
    const lines = balances.filter((item) => item.cents !== 0);
    if (!lines.length) {
      throw new FiscalYearError("Er is geen resultaat of privésaldo om naar het vermogen te boeken.");
    }
    const [[resultAccount]] = await connection.query(
      "SELECT rekeningcode FROM grootboekrekeningen WHERE id = ?",
      [resultAccountId],
    );
    // De referentie bewaart de vermogensrekening voor het ongedaan maken.
    const [entry] = await connection.execute(
      `INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, referentie)
       VALUES (?, ?, ?, ?)`,
      [`${year}-12-31`, `JAAR-${year}`, `Jaarafsluiting ${year}`, resultAccount.rekeningcode],
    );
    const equityCents = lines.reduce((sum, item) => sum + item.cents, 0);
    const closingLines = [
      { id: resultAccountId, cents: equityCents },
      ...lines.map((item) => ({ id: item.id, cents: -item.cents })),
    ].filter((line) => line.cents !== 0);
    for (const [index, line] of closingLines.entries()) {
      await connection.execute(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id, debet_bedrag, credit_bedrag)
         VALUES (?, ?, ?, ?, ?)`,
        [entry.insertId, index + 1, line.id,
          (Math.max(line.cents, 0) / 100).toFixed(2), (Math.max(-line.cents, 0) / 100).toFixed(2)],
      );
    }
    await writeOpeningBalances(
      connection,
      await loadFiscalYearClosingPreview(connection, year, resultAccountId, expectedYear),
    );
    await connection.commit();
    res.status(201).json({ year, boeknummer: `JAAR-${year}` });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.delete("/api/boekjaren/:year/definitief", asyncRoute(async (req, res) => {
  const year = Number(req.params.year);
  if (!Number.isInteger(year) || year < 1000 || year >= 9999) {
    return res.status(400).json({ fout: "Kies een geldig boekjaar." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const expectedYear = req.get("X-Actief-Boekjaar");
    await assertActiveFiscalYear(connection, [`${year}-12-31`], expectedYear);
    const [rows] = await connection.query(
      `SELECT j.id, gr.id AS vermogen
       FROM journaalposten j
       LEFT JOIN grootboekrekeningen gr ON gr.rekeningcode = j.referentie
       WHERE j.boeknummer = ? FOR UPDATE`,
      [`JAAR-${year}`],
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Dit boekjaar is niet definitief gemaakt." });
    }
    const [later] = await connection.query(
      "SELECT 1 FROM journaalposten WHERE boeknummer = ?",
      [`JAAR-${year + 1}`],
    );
    if (later.length) {
      throw new FiscalYearError(`Maak eerst boekjaar ${year + 1} weer ongedaan.`);
    }
    await connection.execute("DELETE FROM journaalregels WHERE journaalpost_id = ?", [rows[0].id]);
    await connection.execute("DELETE FROM journaalposten WHERE id = ?", [rows[0].id]);
    await writeOpeningBalances(
      connection,
      await loadFiscalYearClosingPreview(connection, year, rows[0].vermogen, expectedYear),
    );
    await connection.commit();
    res.status(204).end();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.get("/api/boekjaren/:year/afsluitvoorbeeld", asyncRoute(async (req, res) => {
  const year = Number(req.params.year);
  const resultAccountId = Number(req.query.resultaatrekening_id);
  if (!Number.isInteger(year) || year < 1000 || year >= 9999 ||
      !Number.isSafeInteger(resultAccountId) || resultAccountId < 1) {
    return res.status(400).json({ fout: "Kies een geldig boekjaar en een geldige resultaatrekening." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const preview = await loadFiscalYearClosingPreview(
      connection,
      year,
      resultAccountId,
      req.get("X-Actief-Boekjaar"),
    );
    await connection.commit();
    res.json(preview);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.post("/api/boekjaren/:year/beginstanden/activeren", asyncRoute(async (req, res) => {
  const year = Number(req.params.year);
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    return res.status(400).json({ fout: "Kies een geldig boekjaar." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const activeYear = await activeFiscalYearContext(
      connection,
      req.get("X-Actief-Boekjaar"),
    );
    if (activeYear.year !== year) {
      throw new FiscalYearError("Selecteer eerst het boekjaar waarvoor je beginstanden invoert.");
    }
    if (activeYear.openingBalancesAvailable) {
      throw new FiscalYearError("De beginstanden van dit boekjaar zijn al beschikbaar.");
    }
    const [accounts] = await connection.query(
      `SELECT gr.id, gr.naam, gr.categorie, gr.normale_zijde, gr.externe_verplicht,
              COALESCE(gb.bedrag, 0) AS beginstand
       FROM grootboekrekeningen gr
       LEFT JOIN grootboekrekening_beginstanden gb
         ON gb.grootboekrekening_id = gr.id AND gb.boekjaar = ?
       ORDER BY gr.id`,
      [year],
    );
    const [externalOpenings] = await connection.query(
      `SELECT eb.grootboekrekening_id, eb.externe_id, eb.bedrag,
              e.relatietype, e.actief AS externe_actief
       FROM externe_beginstanden eb
       JOIN externen e ON e.id = eb.externe_id
       WHERE eb.boekjaar = ? ORDER BY eb.grootboekrekening_id, eb.externe_id`,
      [year],
    );
    const externalByAccount = new Map();
    for (const opening of externalOpenings) {
      const entries = externalByAccount.get(Number(opening.grootboekrekening_id)) ?? [];
      entries.push(opening);
      externalByAccount.set(Number(opening.grootboekrekening_id), entries);
    }
    let signedTotal = 0;
    for (const account of accounts) {
      const openingCents = amountToCents(account.beginstand);
      if (openingCents === null) {
        throw new FiscalYearError(`Beginstand voor ${account.naam} is ongeldig.`);
      }
      if (account.categorie === "W&V" && openingCents !== 0) {
        throw new FiscalYearError(`Winst-en-verliesrekening ${account.naam} moet een beginstand van nul hebben.`);
      }
      const signedOpeningCents = account.normale_zijde === "debit"
        ? openingCents
        : -openingCents;
      signedTotal += signedOpeningCents;
      const externalRows = externalByAccount.get(Number(account.id)) ?? [];
      if (!account.externe_verplicht && externalRows.length) {
        throw new FiscalYearError(`Rekening ${account.naam} heeft externe beginstanden maar vereist geen externe.`);
      }
      if (account.externe_verplicht) {
        const externalCents = externalRows.map((opening) => amountToCents(opening.bedrag));
        if (externalCents.some((amount) => amount === null)) {
          throw new FiscalYearError(`Een externe beginstand van ${account.naam} is ongeldig.`);
        }
        const externalTotal = externalCents.reduce((sum, amount) => sum + amount, 0);
        if (externalTotal !== openingCents) {
          throw new FiscalYearError(`De externe beginstanden van ${account.naam} sluiten niet aan op de rekening.`);
        }
        const expectedType = externalTypeForAccount(account.naam, account.normale_zijde);
        if (externalRows.some((opening) =>
          !opening.externe_actief ||
          (opening.relatietype !== expectedType && opening.relatietype !== "beide"),
        )) {
          throw new FiscalYearError(`Een externe beginstand van ${account.naam} heeft een onjuist relatietype.`);
        }
      }
    }
    if (!Number.isSafeInteger(signedTotal) || signedTotal !== 0) {
      throw new FiscalYearError("De beginbalans is niet in evenwicht.");
    }
    await connection.execute(
      "UPDATE boekjaren SET beginstanden_beschikbaar = 1 WHERE jaar = ?",
      [year],
    );
    await connection.commit();
    res.json({ year, openingBalancesAvailable: true });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.post("/api/boekjaren/:year/beginstanden/overnemen", asyncRoute(async (req, res) => {
  const nextYear = Number(req.params.year);
  const sourceYear = nextYear - 1;
  const resultAccountId = Number(req.body?.resultAccountId);
  const replace = req.body?.replace === true;
  if (!Number.isInteger(nextYear) || nextYear < 1001 || nextYear > 9999 ||
      !Number.isSafeInteger(resultAccountId) || resultAccountId < 1) {
    return res.status(400).json({ fout: "Kies een geldig volgend boekjaar en een resultaatrekening." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const expectedYear = req.get("X-Actief-Boekjaar");
    const preview = await loadFiscalYearClosingPreview(
      connection,
      sourceYear,
      resultAccountId,
      expectedYear,
    );
    const [targetYears] = await connection.query(
      "SELECT beginstanden_beschikbaar FROM boekjaren WHERE jaar = ? FOR UPDATE",
      [nextYear],
    );
    if (targetYears[0]?.beginstanden_beschikbaar && !replace) {
      throw new FiscalYearError(
        `De beginstanden van ${nextYear} bestaan al. Bevestig eerst dat ze mogen worden vervangen.`,
      );
    }
    await writeOpeningBalances(connection, preview);
    await connection.commit();
    res.json({
      year: nextYear,
      sourceYear,
      openingBalancesAvailable: true,
    });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.get("/api/boekhoudinstellingen", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT voorbelasting_rekening_id, af_te_dragen_rekening_id,
            bankrekening_id, boekjaar, start_factuurnummer, betaaltermijn,
            geconfigureerd
     FROM boekhoudinstellingen WHERE id = 1`,
  );
  if (!rows.length) {
    return res.status(404).json({
      fout: "Boekhoudinstellingen ontbreken. Voer migratie 006 uit.",
    });
  }

  const settings = rows[0];
  if (
    settings.betaaltermijn !== null &&
    (!Number.isInteger(Number(settings.betaaltermijn)) ||
      Number(settings.betaaltermijn) < 0 || Number(settings.betaaltermijn) > 65535)
  ) {
    throw new Error("De opgeslagen betaaltermijn is ongeldig.");
  }
  if (
    !Number.isInteger(Number(settings.boekjaar)) ||
    Number(settings.boekjaar) < 1000 || Number(settings.boekjaar) > 9999 ||
    !Number.isInteger(Number(settings.start_factuurnummer)) ||
    Number(settings.start_factuurnummer) < 1 ||
    Number(settings.start_factuurnummer) > 999999999
  ) {
    throw new Error("Het opgeslagen boekjaar of startfactuurnummer is ongeldig.");
  }
  const selectedIds = [
    settings.voorbelasting_rekening_id,
    settings.af_te_dragen_rekening_id,
    settings.bankrekening_id,
  ]
    .filter((id) => id !== null && id !== undefined)
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  const activeIds = new Set();
  if (selectedIds.length) {
    const [accounts] = await pool.query(
      `SELECT id FROM grootboekrekeningen
       WHERE actief = 1 AND id IN (${selectedIds.map(() => "?").join(", ")})`,
      selectedIds,
    );
    for (const account of accounts) activeIds.add(String(account.id));
  }
  const activeAccountId = (id) =>
    id !== null && id !== undefined && activeIds.has(String(id))
      ? String(id)
      : "";
  const [fiscalYears] = await pool.query(
    "SELECT jaar, beginstanden_beschikbaar FROM boekjaren ORDER BY jaar",
  );
  const activeFiscalYear = fiscalYears.find(
    (year) => Number(year.jaar) === Number(settings.boekjaar),
  );
  if (!activeFiscalYear) {
    throw new Error("Het ingestelde boekjaar ontbreekt in de boekjaren.");
  }

  res.json({
    inputVatAccountId: activeAccountId(settings.voorbelasting_rekening_id),
    outputVatAccountId: activeAccountId(settings.af_te_dragen_rekening_id),
    bankAccountId:
      activeAccountId(settings.bankrekening_id) || await suggestedBankAccountId(),
    fiscalYear: Number(settings.boekjaar),
    fiscalYears: fiscalYears.map((year) => Number(year.jaar)),
    openingBalancesAvailable: Boolean(activeFiscalYear.beginstanden_beschikbaar),
    invoiceStartNumber: Number(settings.start_factuurnummer),
    paymentTermDays: settings.betaaltermijn === null ? null : Number(settings.betaaltermijn),
    configured: Boolean(settings.geconfigureerd),
  });
}));

app.put("/api/boekhoudinstellingen", asyncRoute(async (req, res) => {
  const optionalAccountId = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : Number.NaN;
  };
  const inputVatAccountId = optionalAccountId(req.body?.inputVatAccountId);
  const outputVatAccountId = optionalAccountId(req.body?.outputVatAccountId);
  const bankAccountId = optionalAccountId(req.body?.bankAccountId);
  const fiscalYear = Number(req.body?.fiscalYear);
  const invoiceStartNumber = Number(req.body?.invoiceStartNumber);
  const paymentTermDays = Number(req.body?.paymentTermDays);
  const isIntegerInput = (value) =>
    typeof value === "number" ||
    (typeof value === "string" && /^\d+$/.test(value));
  if (
    Number.isNaN(inputVatAccountId) ||
    Number.isNaN(outputVatAccountId) ||
    Number.isNaN(bankAccountId)
  ) {
    return res.status(400).json({ fout: "Ongeldige boekhoudinstellingen." });
  }
  if (
    !isIntegerInput(req.body?.paymentTermDays) ||
    !Number.isInteger(paymentTermDays) ||
    paymentTermDays < 0 || paymentTermDays > 65535
  ) {
    return res.status(400).json({ fout: "Vul een betaaltermijn van 0 tot 65535 hele dagen in." });
  }
  if (
    !isIntegerInput(req.body?.fiscalYear) ||
    !isIntegerInput(req.body?.invoiceStartNumber) ||
    !Number.isInteger(fiscalYear) || fiscalYear < 1000 || fiscalYear > 9999 ||
    !Number.isInteger(invoiceStartNumber) ||
    invoiceStartNumber < 1 || invoiceStartNumber > 999999999
  ) {
    return res.status(400).json({
      fout: "Vul een boekjaar van vier cijfers en een startfactuurnummer van 1 tot 999999999 in.",
    });
  }
  if (inputVatAccountId !== outputVatAccountId) {
    return res.status(400).json({
      fout: "Kies BTWX als btw-verzamelrekening voor inkoop en verkoop.",
    });
  }
  const selectedIds = [
    inputVatAccountId,
    bankAccountId,
  ].filter((id) => id !== null);
  if (new Set(selectedIds).size !== selectedIds.length) {
    return res.status(400).json({
      fout: "Een grootboekrekening kan maar één boekingsrol hebben.",
    });
  }
  if (selectedIds.length) {
    const [accounts] = await pool.query(
      `SELECT id, rekeningcode, categorie, externe_verplicht FROM grootboekrekeningen
       WHERE actief = 1 AND id IN (${selectedIds.map(() => "?").join(", ")})`,
      selectedIds,
    );
    if (accounts.length !== selectedIds.length) {
      return res.status(400).json({
        fout: "Een gekozen grootboekrekening bestaat niet of is inactief.",
      });
    }
    if (
      inputVatAccountId !== null &&
      !accounts.some(
        (account) =>
          Number(account.id) === inputVatAccountId &&
          account.rekeningcode === "BTWX" &&
          account.categorie === "BALANS" && !account.externe_verplicht,
      )
    ) {
      return res.status(400).json({
        fout: "BTWX moet een actieve balansrekening zijn zonder verplichte externe.",
      });
    }
    if (
      bankAccountId !== null &&
      !accounts.some(
        (account) =>
          String(account.id) === String(bankAccountId) &&
          account.categorie === "BALANS",
      )
    ) {
      return res.status(400).json({
        fout: "De standaard bankrekening moet een actieve balansrekening zijn.",
      });
    }
  }

  const connection = await pool.getConnection();
  let fiscalYears;
  let openingBalancesAvailable;
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    await connection.execute(
      "INSERT INTO boekjaren (jaar) VALUES (?) ON DUPLICATE KEY UPDATE jaar = VALUES(jaar)",
      [fiscalYear],
    );
    await connection.execute(
    `INSERT INTO boekhoudinstellingen
       (id, voorbelasting_rekening_id, af_te_dragen_rekening_id, bankrekening_id,
        boekjaar, start_factuurnummer, betaaltermijn, verkooprekening_ids, geconfigureerd)
     VALUES (1, ?, ?, ?, ?, ?, ?, '[]', 1)
     ON DUPLICATE KEY UPDATE
       voorbelasting_rekening_id = VALUES(voorbelasting_rekening_id),
       af_te_dragen_rekening_id = VALUES(af_te_dragen_rekening_id),
       bankrekening_id = VALUES(bankrekening_id),
       boekjaar = VALUES(boekjaar),
       start_factuurnummer = VALUES(start_factuurnummer),
       betaaltermijn = VALUES(betaaltermijn),
       verkooprekening_ids = '[]',
       geconfigureerd = 1`,
    [
      inputVatAccountId,
      outputVatAccountId,
      bankAccountId,
      fiscalYear,
      invoiceStartNumber,
      paymentTermDays,
    ],
    );
    const [years] = await connection.query(
      "SELECT jaar, beginstanden_beschikbaar FROM boekjaren ORDER BY jaar",
    );
    fiscalYears = years.map((year) => Number(year.jaar));
    openingBalancesAvailable = Boolean(
      years.find((year) => Number(year.jaar) === fiscalYear).beginstanden_beschikbaar,
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.json({
    inputVatAccountId: inputVatAccountId === null ? "" : String(inputVatAccountId),
    outputVatAccountId: outputVatAccountId === null ? "" : String(outputVatAccountId),
    bankAccountId: bankAccountId === null ? "" : String(bankAccountId),
    fiscalYear,
    fiscalYears,
    openingBalancesAvailable,
    invoiceStartNumber,
    paymentTermDays,
    configured: true,
  });
}));

app.get("/api/rapportages/grootboek.pdf", asyncRoute(async (req, res) => {
  const expectedYear = String(req.query.boekjaar ?? "");
  if (!/^\d{4}$/.test(expectedYear)) {
    return res.status(400).json({ fout: "Kies een geldig actief boekjaar." });
  }
  const connection = await pool.getConnection();
  let year;
  let rows;
  let openingBalancesAvailable;
  try {
    await connection.beginTransaction();
    const [[settings]] = await connection.query(
      `SELECT i.boekjaar, b.beginstanden_beschikbaar
       FROM boekhoudinstellingen i LEFT JOIN boekjaren b ON b.jaar = i.boekjaar
       WHERE i.id = 1`,
    );
    if (!settings || String(settings.boekjaar) !== expectedYear) {
      throw new FiscalYearError("Het actieve boekjaar is op een ander apparaat gewijzigd. Vernieuw de pagina.");
    }
    year = Number(settings.boekjaar);
    openingBalancesAvailable = Boolean(settings.beginstanden_beschikbaar);
    [rows] = await connection.query(
      `SELECT j.id AS postingId, j.boekdatum AS date, j.boekcode AS code,
              j.regelnummer AS sequence,
              COALESCE(NULLIF(jr.omschrijving, ''), j.omschrijving) AS description,
              COALESCE(
                (SELECT f.factuurnummer FROM facturen f WHERE f.journaalpost_id = j.id ORDER BY f.id LIMIT 1),
                (SELECT i.factuurnummer FROM inkoopfacturen i WHERE i.journaalpost_id = j.id ORDER BY i.id LIMIT 1),
                j.referentie
              ) AS invoiceNumber,
              gr.id AS accountId, gr.rekeningcode AS accountCode,
              gr.reknr AS accountNumber, gr.naam AS accountName,
              gr.normale_zijde AS normalSide, COALESCE(gb.bedrag, 0) AS openingBalance,
              e.naam AS externalName, jr.debet_bedrag AS debit, jr.credit_bedrag AS credit,
              jr.btw_percentage AS vatRate, jr.btw_bedrag AS vatAmount
       FROM journaalposten j
       JOIN journaalregels jr ON jr.journaalpost_id = j.id
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       LEFT JOIN externen e ON e.id = jr.externe_id
       LEFT JOIN grootboekrekening_beginstanden gb
         ON gb.grootboekrekening_id = gr.id AND gb.boekjaar = ?
       WHERE j.boekdatum >= ? AND j.boekdatum <= ?
       ORDER BY j.boekdatum, j.boekcode, j.regelnummer, j.id, jr.regelnummer`,
      [year, `${year}-01-01`, `${year}-12-31`],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  const pdf = await createLedgerReportPdf({ year, rows, openingBalancesAvailable });
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="grootboek-${year}.pdf"`,
    "Cache-Control": "no-store",
  }).send(pdf);
}));

app.get("/api/startgegevens", asyncRoute(async (_req, res) => {
  const connection = await pool.getConnection();
  try {
    await seedAccounts(connection);
    const [[settings]] = await connection.query(
      "SELECT boekjaar FROM boekhoudinstellingen WHERE id = 1",
    );
    if (!settings) {
      throw new FiscalYearError("Het actieve boekjaar ontbreekt in de boekhoudinstellingen.");
    }
    const fiscalYear = Number(settings.boekjaar);
    const [rubrieken] = await connection.query(
      "select * from rubrieken ORDER by nummer ASC",
    );
    const [grootboekrekeningen] = await connection.query(
      `SELECT gr.id, gr.rekeningcode, gr.naam, gr.categorie, gr.normale_zijde,
              gr.groep, gr.rubriek, gr.externe_verplicht,
              COALESCE(gb.bedrag, 0) AS beginstand, gr.reknr,
              gr.standaard_btw_percentage
       FROM grootboekrekeningen gr
       LEFT JOIN grootboekrekening_beginstanden gb
         ON gb.grootboekrekening_id = gr.id AND gb.boekjaar = ?
       WHERE gr.actief = 1 ORDER BY gr.reknr`,
      [fiscalYear],
    );
    const [externen] = await connection.query(
      `SELECT id, code, naam, relatietype, contactpersoon, emailadres, telefoon,
              rekeningnummer, adres1, adres2, postcode, plaats, land_code
       FROM externen WHERE actief = 1 ORDER BY naam`,
    );
    const [facturen] = await connection.query(
      `SELECT f.id, f.factuurnummer, f.klant_id, e.naam AS klant_naam,
              f.ontvanger_email, f.factuurdatum, f.vervaldatum, f.status,
              f.subtotaal, f.btw_totaal, f.totaal, f.journaalpost_id,
              f.gereconstrueerd, f.betaaldatum
       FROM facturen f
       JOIN externen e ON e.id = f.klant_id
       ORDER BY f.factuurdatum DESC, f.id DESC`,
    );
    if (await tableExists(connection, "factuurjournaalafboekingen")) {
      const [settlements] = await connection.query(
        `SELECT factuur_id FROM factuurjournaalafboekingen
         WHERE factuur_id IS NOT NULL GROUP BY factuur_id`,
      );
      const settledIds = new Set(settlements.map((row) => String(row.factuur_id)));
      for (const invoice of facturen) {
        invoice.heeft_journaalafboekingen = settledIds.has(String(invoice.id));
      }
    } else {
      for (const invoice of facturen) invoice.heeft_journaalafboekingen = false;
    }
    const [factuurregels] = await connection.query(
      `SELECT fr.*, gr.rekeningcode, gr.reknr
       FROM factuurregels fr
       JOIN grootboekrekeningen gr ON gr.id = fr.grootboekrekening_id
       ORDER BY fr.factuur_id, fr.regelnummer`,
    );
    const [journaalposten] = await connection.query(
      "SELECT * FROM journaalposten ORDER BY boekdatum DESC, id DESC",
    );
    const [journaalregels] = await connection.query(
      `SELECT jr.*, gr.rekeningcode, gr.reknr, e.naam AS externe_naam
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       LEFT JOIN externen e ON e.id = jr.externe_id
       ORDER BY jr.journaalpost_id, jr.regelnummer`,
    );
    const [externeBeginstanden] = await connection.query(
      "SELECT grootboekrekening_id, externe_id, bedrag FROM externe_beginstanden WHERE boekjaar = ?",
      [fiscalYear],
    );
    res.json({ rubrieken, grootboekrekeningen, externen, facturen, factuurregels, journaalposten, journaalregels, externeBeginstanden, fiscalYear });
  } finally {
    connection.release();
  }
}));

app.post("/api/grootboekrekeningen", asyncRoute(async (req, res) => {
  const {
    rekeningcode,
    naam,
    categorie,
    normale_zijde,
    externe_verplicht,
    beginstand,
    reknr,
    standaard_btw_percentage,
  } = req.body;
  const code = typeof rekeningcode === "string" ? rekeningcode.trim() : "";
  const accountName = typeof naam === "string" ? naam.trim() : "";
  const reknrIsValid =
    typeof reknr === "string" && /^\d{1,8}$/.test(reknr);
  const beginstandIsValid =
    typeof beginstand === "number" &&
    Number.isFinite(beginstand) &&
    Math.abs(beginstand) <= 9999999999999.99 &&
    Math.abs(beginstand * 100 - Math.round(beginstand * 100)) < 0.000001;
  const requiredIsValid =
    typeof externe_verplicht === "boolean";

  if (!code || code.length > 32 || !accountName || accountName.length > 100) {
    return res.status(400).json({ fout: "Vul een geldige code en naam in." });
  }
  if (!["BALANS", "W&V"].includes(categorie)) {
    return res.status(400).json({ fout: "Ongeldige categorie." });
  }
  if (!["debit", "credit"].includes(normale_zijde)) {
    return res.status(400).json({ fout: "Ongeldige normale zijde." });
  }
  if (!reknrIsValid) {
    return res.status(400).json({ fout: "RekNr moet uit 1 tot 8 cijfers bestaan." });
  }
  if (!requiredIsValid || !beginstandIsValid) {
    return res.status(400).json({ fout: "Ongeldige rekeninginstellingen." });
  }
  if (categorie === "W&V" && beginstand !== 0) {
    return res.status(400).json({ fout: "Winst-en-verliesrekeningen mogen geen beginstand hebben." });
  }
  if (!validDefaultVatRate(standaard_btw_percentage)) {
    return res.status(400).json({ fout: "Ongeldig standaard btw-percentage." });
  }
  if (externe_verplicht && beginstand !== 0) {
    return res.status(400).json({
      fout: "Maak deze rekening eerst aan met beginstand 0 en verdeel daarna de beginstand over externen.",
    });
  }

  const rubriek = Number(reknr[0]);
  const [[rubriekRow]] = await pool.query(
    "SELECT nummer FROM rubrieken WHERE nummer = ? LIMIT 1",
    [rubriek],
  );
  if (!rubriekRow) {
    return res.status(400).json({
      fout: `Er bestaat geen rubriek voor RekNr dat begint met ${reknr[0]}.`,
    });
  }

  const groep =
    categorie === "BALANS"
      ? normale_zijde === "debit"
        ? "Activa"
        : "Passiva"
      : normale_zijde === "debit"
        ? "Kosten"
        : "Opbrengsten";

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const { year } = await activeFiscalYearContext(
      connection,
      req.get("X-Actief-Boekjaar"),
    );
    const [result] = await connection.execute(
      `INSERT INTO grootboekrekeningen
       (rubriek, reknr, rekeningcode, naam, categorie, normale_zijde,
        externe_verplicht, beginstand, groep, standaard_btw_percentage, actief)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        rubriek,
        reknr,
        code,
        accountName,
        categorie,
        normale_zijde,
        Number(externe_verplicht),
        0,
        groep,
        standaard_btw_percentage ?? null,
      ],
    );
    await connection.execute(
      `INSERT INTO grootboekrekening_beginstanden
       (boekjaar, grootboekrekening_id, bedrag) VALUES (?, ?, ?)`,
      [year, result.insertId, beginstand],
    );

    const [rows] = await connection.query(
      `SELECT gr.id, gr.rekeningcode, gr.naam, gr.categorie, gr.normale_zijde,
              gr.groep, gr.rubriek, gr.externe_verplicht, gb.bedrag AS beginstand,
              gr.reknr, gr.standaard_btw_percentage
       FROM grootboekrekeningen gr
       JOIN grootboekrekening_beginstanden gb
         ON gb.grootboekrekening_id = gr.id AND gb.boekjaar = ?
       WHERE gr.id = ?`,
      [year, result.insertId],
    );
    await connection.commit();
    res.status(201).json(rows[0]);
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ fout: "Deze rekeningcode is al in gebruik." });
    }
    throw error;
  } finally {
    connection.release();
  }
}));

app.patch("/api/grootboekrekeningen/:id", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const {
    rekeningcode,
    naam,
    categorie,
    normale_zijde,
    externe_verplicht,
    beginstand,
    reknr,
    externe_beginstanden,
    standaard_btw_percentage,
  } = req.body;
  const code = typeof rekeningcode === "string" ? rekeningcode.trim() : "";
  const accountName = typeof naam === "string" ? naam.trim() : "";
  const requiredIsValid =
    typeof externe_verplicht === "boolean" ||
    externe_verplicht === 0 ||
    externe_verplicht === 1;
  const beginstandIsValid =
    typeof beginstand === "number" &&
    Number.isFinite(beginstand) &&
    Math.abs(beginstand) <= 9999999999999.99 &&
    Math.abs(beginstand * 100 - Math.round(beginstand * 100)) < 0.000001;
  const reknrIsValid =
    typeof reknr === "string" && /^\d{1,8}$/.test(reknr);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ fout: "Ongeldig rekeningnummer." });
  }
  if (!code || code.length > 32 || !accountName || accountName.length > 100) {
    return res.status(400).json({ fout: "Vul een geldige rekeningcode en naam in." });
  }
  if (!["BALANS", "W&V"].includes(categorie)) {
    return res.status(400).json({ fout: "Ongeldige categorie." });
  }
  if (!reknrIsValid) {
    return res.status(400).json({
      fout: "RekNr moet uit 1 tot 8 cijfers bestaan.",
    });
  }
  if (
    !["debit", "credit"].includes(normale_zijde) ||
    !requiredIsValid ||
    !beginstandIsValid
  ) {
    return res.status(400).json({ fout: "Ongeldige rekeninginstellingen." });
  }
  if (!validDefaultVatRate(standaard_btw_percentage)) {
    return res.status(400).json({ fout: "Ongeldig standaard btw-percentage." });
  }
  if (
    externe_beginstanden !== undefined &&
    (!Array.isArray(externe_beginstanden) ||
      externe_beginstanden.some((item) =>
        !Number.isSafeInteger(item?.externe_id) ||
        item.externe_id < 1 ||
        typeof item.bedrag !== "number" ||
        !Number.isFinite(item.bedrag) ||
        Math.abs(item.bedrag) > 9999999999999.99 ||
        Math.abs(item.bedrag * 100 - Math.round(item.bedrag * 100)) >= 0.000001,
      ) ||
      new Set(externe_beginstanden.map((item) => item.externe_id)).size !== externe_beginstanden.length)
  ) {
    return res.status(400).json({ fout: "Ongeldige of dubbele externe beginstand." });
  }
  if (externe_beginstanden !== undefined && !externe_verplicht) {
    return res.status(400).json({ fout: "Externe beginstanden zijn alleen toegestaan bij rekeningen met externe verplicht." });
  }

  const rubriek = Number(reknr[0]);
  const [[rubriekRow]] = await pool.query(
    "SELECT nummer FROM rubrieken WHERE nummer = ? LIMIT 1",
    [rubriek],
  );
  if (!rubriekRow) {
    return res.status(400).json({
      fout: `Er bestaat geen rubriek voor RekNr dat begint met ${reknr[0]}.`,
    });
  }

  const groep =
    categorie === "BALANS"
      ? normale_zijde === "debit"
        ? "Activa"
        : "Passiva"
      : normale_zijde === "debit"
        ? "Kosten"
        : "Opbrengsten";

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const { year, openingBalancesAvailable } = await activeFiscalYearContext(
      connection,
      req.get("X-Actief-Boekjaar"),
    );
    const [existingAccounts] = await connection.query(
      `SELECT gr.id, gr.categorie, gr.normale_zijde,
              gr.externe_verplicht, gr.standaard_btw_percentage,
              COALESCE(gb.bedrag, 0) AS jaar_beginstand
       FROM grootboekrekeningen gr
       LEFT JOIN grootboekrekening_beginstanden gb
         ON gb.grootboekrekening_id = gr.id AND gb.boekjaar = ?
       WHERE gr.id = ? FOR UPDATE`,
      [year, id],
    );
    if (!existingAccounts.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Grootboekrekening niet gevonden." });
    }
    const [existingBalances] = await connection.query(
      `SELECT externe_id, bedrag FROM externe_beginstanden
       WHERE boekjaar = ? AND grootboekrekening_id = ?`,
      [year, id],
    );
    const openingBalanceExists = Math.round(Number(existingAccounts[0].jaar_beginstand) * 100) !== 0 ||
      existingBalances.length > 0;
    if (!openingBalancesAvailable && openingBalanceExists && (
      categorie !== existingAccounts[0].categorie ||
      normale_zijde !== existingAccounts[0].normale_zijde ||
      Boolean(externe_verplicht) !== Boolean(existingAccounts[0].externe_verplicht)
    )) {
      throw new FiscalYearError("Wijzig eerst de beginstanden of behoud rekeningtype en normale zijde.");
    }
    const balances = externe_beginstanden ?? existingBalances;
    if (balances.length && !externe_verplicht) {
      await connection.rollback();
      return res.status(400).json({ fout: "Verwijder eerst de externe beginstanden voordat je externe verplicht uitschakelt." });
    }
    if (!externe_verplicht && existingAccounts[0].externe_verplicht) {
      const [[externalOpeningCount]] = await connection.query(
        "SELECT COUNT(*) AS aantal FROM externe_beginstanden WHERE grootboekrekening_id = ?",
        [id],
      );
      if (Number(externalOpeningCount.aantal)) {
        await connection.rollback();
        return res.status(400).json({ fout: "Verwijder eerst de externe beginstanden uit alle boekjaren voordat je externe verplicht uitschakelt." });
      }
    }
    const balanceCents = balances.reduce((sum, item) => sum + Math.round(Number(item.bedrag) * 100), 0);
    if (!Number.isSafeInteger(balanceCents) || Math.abs(balanceCents) > 999999999999999) {
      await connection.rollback();
      return res.status(400).json({ fout: "De totale beginstand is te groot." });
    }
    if (externe_verplicht && Math.round(beginstand * 100) !== balanceCents) {
      await connection.rollback();
      return res.status(400).json({ fout: "Pas de beginstand aan via de verdeling over externen." });
    }
    if (categorie === "W&V" && beginstand !== 0) {
      await connection.rollback();
      return res.status(400).json({ fout: "Winst-en-verliesrekeningen mogen geen beginstand hebben." });
    }
    if (balances.length) {
      const [parties] = await connection.query(
        `SELECT id, relatietype FROM externen WHERE actief = 1 AND id IN (${balances.map(() => "?").join(", ")}) FOR UPDATE`,
        balances.map((item) => item.externe_id),
      );
      const type = externalTypeForAccount(accountName, normale_zijde);
      if (parties.length !== balances.length || parties.some((party) =>
        party.relatietype !== type && party.relatietype !== "beide",
      )) {
        await connection.rollback();
        return res.status(400).json({ fout: "Kies voor iedere beginstand een actieve externe van het juiste type." });
      }
    }
    const savedBalance = externe_beginstanden === undefined ? beginstand : balanceCents / 100;
    await connection.execute(
      `UPDATE grootboekrekeningen
       SET rekeningcode = ?, naam = ?, categorie = ?, normale_zijde = ?, groep = ?, externe_verplicht = ?, reknr = ?, rubriek = ?, standaard_btw_percentage = ?
       WHERE id = ?`,
      [
        code,
        accountName,
        categorie,
        normale_zijde,
        groep,
        Number(externe_verplicht),
        reknr,
        rubriek,
        standaard_btw_percentage === undefined ? existingAccounts[0].standaard_btw_percentage : standaard_btw_percentage,
        id,
      ],
    );
    await connection.execute(
      `INSERT INTO grootboekrekening_beginstanden
       (boekjaar, grootboekrekening_id, bedrag) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE bedrag = VALUES(bedrag)`,
      [year, id, savedBalance],
    );
    if (externe_beginstanden !== undefined) {
      await connection.execute(
        "DELETE FROM externe_beginstanden WHERE boekjaar = ? AND grootboekrekening_id = ?",
        [year, id],
      );
      for (const balance of balances) {
        await connection.execute(
          "INSERT INTO externe_beginstanden (boekjaar, grootboekrekening_id, externe_id, bedrag) VALUES (?, ?, ?, ?)",
          [year, id, balance.externe_id, balance.bedrag],
        );
      }
    }
    const [rows] = await connection.query(
      `SELECT gr.id, gr.rekeningcode, gr.naam, gr.categorie, gr.normale_zijde,
              gr.groep, gr.rubriek, gr.externe_verplicht,
              gb.bedrag AS beginstand, gr.reknr, gr.standaard_btw_percentage
       FROM grootboekrekeningen gr
       JOIN grootboekrekening_beginstanden gb
         ON gb.grootboekrekening_id = gr.id AND gb.boekjaar = ?
       WHERE gr.id = ?`,
      [year, id],
    );
    await connection.commit();
    res.json({ ...rows[0], externe_beginstanden: balances });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ fout: "Deze rekeningcode is al in gebruik." });
    }
    throw error;
  } finally {
    connection.release();
  }
}));

app.delete("/api/grootboekrekeningen/:id", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ fout: "Ongeldig rekeningnummer." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [accounts] = await connection.query(
      "SELECT id FROM grootboekrekeningen WHERE id = ? AND actief = 1 FOR UPDATE",
      [id],
    );
    if (!accounts.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Grootboekrekening niet gevonden." });
    }

    const [[{ gebruikt }]] = await connection.query(
      `SELECT (
         EXISTS(SELECT 1 FROM factuurregels WHERE grootboekrekening_id = ?)
         OR EXISTS(SELECT 1 FROM journaalregels WHERE grootboekrekening_id = ?)
         OR EXISTS(
           SELECT 1 FROM grootboekrekening_beginstanden
           WHERE grootboekrekening_id = ? AND bedrag <> 0
         )
         OR EXISTS(
           SELECT 1 FROM externe_beginstanden
           WHERE grootboekrekening_id = ? AND bedrag <> 0
         )
       ) AS gebruikt`,
      [id, id, id, id],
    );
    if (gebruikt) {
      await connection.rollback();
      return res.status(409).json({
        fout: "Deze rekening is gebruikt in factuurregels, journaalregels of beginstanden en kan niet worden verwijderd.",
      });
    }

    await connection.execute(
      "UPDATE grootboekrekeningen SET actief = 0 WHERE id = ?",
      [id],
    );
    await connection.commit();
    res.status(204).end();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.get("/api/externen", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT id, code, naam, relatietype, contactpersoon, emailadres, telefoon,
            btw_nummer, kvk_nummer, rekeningnummer, adres1, adres2, postcode, plaats,
            land_code, actief, aangemaakt, aangepast
     FROM externen WHERE actief = 1 ORDER BY naam`,
  );
  res.json(rows);
}));

app.post("/api/externen", asyncRoute(async (req, res) => {
  const {
    code,
    naam,
    relatietype = "klant",
    contactpersoon = null,
    emailadres = null,
    telefoon = null,
    rekeningnummer: rawRekeningnummer = null,
    adres1 = null,
    adres2 = null,
    postcode = null,
    plaats = null,
    land_code = "NL",
  } = req.body;
  if (!naam?.trim()) return res.status(400).json({ fout: "Naam is verplicht." });
  if (typeof code !== "string" || !code.trim() || code.trim().length > 10) {
    return res.status(400).json({ fout: "De code is verplicht en mag maximaal 10 tekens bevatten." });
  }
  if (!["klant", "leverancier", "beide"].includes(relatietype)) {
    return res.status(400).json({ fout: "Ongeldig relatietype." });
  }
  const rekeningnummer = normalizeIban(rawRekeningnummer) || null;
  if (rekeningnummer && !validIban(rekeningnummer)) {
    return res.status(400).json({ fout: "Vul een geldig IBAN-rekeningnummer in." });
  }
  const optionalFields = [
    [contactpersoon, 150],
    [emailadres, 254],
    [telefoon, 32],
    [adres1, 160],
    [adres2, 160],
    [postcode, 20],
    [plaats, 100],
  ];
  if (
    optionalFields.some(
      ([value, maxLength]) =>
        (value !== null && typeof value !== "string") ||
        (typeof value === "string" && value.length > maxLength),
    )
  ) {
    return res.status(400).json({ fout: "Contact- of adresgegevens zijn ongeldig." });
  }
  if (typeof land_code !== "string" || !/^[A-Za-z]{2}$/.test(land_code)) {
    return res.status(400).json({ fout: "Vul een geldige landcode van twee letters in." });
  }
  const [result] = await pool.execute(
    `INSERT INTO externen
     (code, naam, relatietype, contactpersoon, emailadres, telefoon, rekeningnummer,
      adres1, adres2,
      postcode, plaats, land_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      code.trim(),
      naam.trim(),
      relatietype,
      contactpersoon?.trim() || null,
      emailadres?.trim() || null,
      telefoon?.trim() || null,
      rekeningnummer,
      adres1?.trim() || null,
      adres2?.trim() || null,
      postcode?.trim() || null,
      plaats?.trim() || null,
      land_code.toUpperCase(),
    ],
  );
  const [rows] = await pool.query(
    `SELECT id, code, naam, relatietype, contactpersoon, emailadres, telefoon,
            rekeningnummer, adres1, adres2, postcode, plaats, land_code
     FROM externen WHERE id = ?`,
    [result.insertId],
  );
  res.status(201).json(rows[0]);
}));

app.patch("/api/externen/:id", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const {
    code,
    naam,
    relatietype,
    contactpersoon = null,
    emailadres = null,
    telefoon = null,
    rekeningnummer: rawRekeningnummer = null,
    adres1 = null,
    adres2 = null,
    postcode = null,
    plaats = null,
    land_code = "NL",
  } = req.body;
  const name = typeof naam === "string" ? naam.trim() : "";
  const optionalFields = [
    [contactpersoon, 150],
    [emailadres, 254],
    [telefoon, 32],
    [adres1, 160],
    [adres2, 160],
    [postcode, 20],
    [plaats, 100],
  ];

  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ fout: "Ongeldig externennummer." });
  }
  if (!name) return res.status(400).json({ fout: "Naam is verplicht." });
  if (!["klant", "leverancier", "beide"].includes(relatietype)) {
    return res.status(400).json({ fout: "Ongeldig relatietype." });
  }
  const rekeningnummer = normalizeIban(rawRekeningnummer) || null;
  if (rekeningnummer && !validIban(rekeningnummer)) {
    return res.status(400).json({ fout: "Vul een geldig IBAN-rekeningnummer in." });
  }
  if (
    optionalFields.some(
      ([value, maxLength]) =>
        (value !== null && typeof value !== "string") ||
        (typeof value === "string" && value.length > maxLength),
    )
  ) {
    return res.status(400).json({ fout: "Contact- of adresgegevens zijn ongeldig." });
  }
  if (typeof land_code !== "string" || !/^[A-Za-z]{2}$/.test(land_code)) {
    return res.status(400).json({ fout: "Vul een geldige landcode van twee letters in." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.query(
      "SELECT id FROM externen WHERE id = ? AND actief = 1 FOR UPDATE",
      [id],
    );
    if (!existing.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Externe niet gevonden." });
    }
    const [accounts] = await connection.query(
      `SELECT gr.naam, gr.normale_zijde
       FROM externe_beginstanden eb
       JOIN grootboekrekeningen gr ON gr.id = eb.grootboekrekening_id
       WHERE eb.externe_id = ?`,
      [id],
    );
    if (accounts.some((account) => {
      const type = externalTypeForAccount(account.naam, account.normale_zijde);
      return relatietype !== "beide" && relatietype !== type;
    })) {
      await connection.rollback();
      return res.status(409).json({ fout: "Deze externe heeft een beginstand die niet bij het gekozen type past." });
    }
    await connection.execute(
      `UPDATE externen
       SET naam = ?, relatietype = ?, contactpersoon = ?, emailadres = ?,
           telefoon = ?, rekeningnummer = ?, adres1 = ?, adres2 = ?, postcode = ?,
           plaats = ?, land_code = ?
       WHERE id = ? AND actief = 1`,
      [
        name,
        relatietype,
        contactpersoon?.trim() || null,
        emailadres?.trim() || null,
        telefoon?.trim() || null,
        rekeningnummer,
        adres1?.trim() || null,
        adres2?.trim() || null,
        postcode?.trim() || null,
        plaats?.trim() || null,
        land_code.toUpperCase(),
        id,
      ],
    );
    const [rows] = await connection.query(
      `SELECT id, code, naam, relatietype, contactpersoon, emailadres, telefoon,
              rekeningnummer, adres1, adres2, postcode, plaats, land_code
       FROM externen WHERE id = ? AND actief = 1`,
      [id],
    );
    await connection.commit();
    res.json(rows[0]);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.get("/api/inkoopfacturen", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT f.id, f.factuurnummer, f.leverancier_id, e.naam AS leverancier_naam,
            f.factuurdatum, f.vervaldatum, f.subtotaal, f.btw_totaal,
            f.totaal, f.journaalpost_id, f.betaaldatum, j.boekcode,
            (SELECT regel.omschrijving
             FROM inkoopfactuurregels regel
             WHERE regel.factuur_id = f.id
             ORDER BY regel.regelnummer
             LIMIT 1) AS eerste_regel_omschrijving
     FROM inkoopfacturen f
     JOIN externen e ON e.id = f.leverancier_id
     LEFT JOIN journaalposten j ON j.id = f.journaalpost_id
     ORDER BY f.factuurdatum DESC, f.id DESC`,
  );
  if (await tableExists(pool, "factuurjournaalafboekingen")) {
    const [settlements] = await pool.query(
      `SELECT inkoopfactuur_id FROM factuurjournaalafboekingen
       WHERE inkoopfactuur_id IS NOT NULL GROUP BY inkoopfactuur_id`,
    );
    const settledIds = new Set(settlements.map((row) => String(row.inkoopfactuur_id)));
    for (const invoice of rows) {
      invoice.heeft_journaalafboekingen = settledIds.has(String(invoice.id));
    }
  } else {
    for (const invoice of rows) invoice.heeft_journaalafboekingen = false;
  }
  res.json(rows);
}));

app.get("/api/inkoopfacturen/:id", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ fout: "Ongeldige inkoopfactuur." });
  const [rows] = await pool.query(
    `SELECT i.id, i.factuurnummer, i.leverancier_id, i.factuurdatum,
            i.vervaldatum, i.journaalpost_id, i.betaaldatum, j.boekcode
     FROM inkoopfacturen i
     LEFT JOIN journaalposten j ON j.id = i.journaalpost_id
     WHERE i.id = ?`,
    [id],
  );
  if (!rows.length) return res.status(404).json({ fout: "Inkoopfactuur niet gevonden." });
  const [regels] = await pool.query(
    "SELECT omschrijving, grootboekrekening_id, netto_bedrag, btw_percentage FROM inkoopfactuurregels WHERE factuur_id = ? ORDER BY regelnummer",
    [id],
  );
  res.json({ ...rows[0], regels });
}));

const invoiceSettlementConfig = {
  verkoop: {
    invoiceTable: "facturen",
    invoiceColumn: "factuur_id",
    partyColumn: "klant_id",
    paymentSide: "credit_bedrag",
  },
  inkoop: {
    invoiceTable: "inkoopfacturen",
    invoiceColumn: "inkoopfactuur_id",
    partyColumn: "leverancier_id",
    paymentSide: "debet_bedrag",
  },
};

async function invoiceHasJournalSettlements(connection, type, invoiceId) {
  if (!await tableExists(connection, "factuurjournaalafboekingen")) return false;
  const config = invoiceSettlementConfig[type];
  const [rows] = await connection.query(
    `SELECT id FROM factuurjournaalafboekingen
     WHERE ${config.invoiceColumn} = ? LIMIT 1`,
    [invoiceId],
  );
  return rows.length > 0;
}

async function postingHasInvoiceSettlements(connection, postingId) {
  if (!await tableExists(connection, "factuurjournaalafboekingen")) return false;
  const [rows] = await connection.query(
    "SELECT id FROM factuurjournaalafboekingen WHERE journaalpost_id = ? LIMIT 1",
    [postingId],
  );
  return rows.length > 0;
}

async function settlementInvoice(connection, type, id, lock = false) {
  const config = invoiceSettlementConfig[type];
  const [rows] = await connection.query(
    `SELECT id, factuurnummer, ${config.partyColumn} AS externe_id,
            totaal, journaalpost_id
            ${type === "verkoop" ? ", status, betaaldatum" : ", betaaldatum"}
     FROM ${config.invoiceTable} WHERE id = ?${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  return rows[0] ?? null;
}

// Een inkoopcreditnota heeft een negatief totaal: de crediteurenregel staat debet
// en de terugbetaling credit. Bij alle andere facturen gelden de normale zijden.
function settlementSides(type, invoice) {
  const creditNote = type === "inkoop" && amountToCents(invoice.totaal) < 0;
  const debitInvoice = type === "verkoop" || creditNote;
  return {
    creditNote,
    totalCents: creditNote ? -amountToCents(invoice.totaal) : amountToCents(invoice.totaal),
    normalSide: type === "verkoop" ? "debit" : "credit",
    invoiceSide: debitInvoice ? "debet_bedrag" : "credit_bedrag",
    paymentSide: debitInvoice ? "credit_bedrag" : "debet_bedrag",
  };
}

// Verrekeningen van een creditnota met andere facturen verwijzen naar de journaalpost van de creditnota.
async function creditNoteOffsets(connection, creditNote) {
  const [rows] = await connection.query(
    `SELECT i.factuurnummer, a.bedrag
     FROM factuurjournaalafboekingen a
     JOIN inkoopfacturen i ON i.id = a.inkoopfactuur_id
     WHERE a.journaalpost_id = ?
     ORDER BY a.id`,
    [creditNote.journaalpost_id],
  );
  return rows.map((row) => ({ factuurnummer: row.factuurnummer, bedrag: Number(row.bedrag) }));
}

async function syncCreditNotePayment(connection, postingId, creditNoteId) {
  const [notes] = await connection.query(
    `SELECT id, totaal, journaalpost_id FROM inkoopfacturen
     WHERE totaal < 0 AND (journaalpost_id = ? OR id = ?) FOR UPDATE`,
    [postingId, creditNoteId],
  );
  const updated = [];
  for (const note of notes) {
    const [[settled]] = await connection.query(
      `SELECT COALESCE(SUM(a.bedrag), 0) AS totaal,
              MAX(CASE WHEN a.inkoopfactuur_id = ? THEN j.boekdatum ELSE i.factuurdatum END) AS datum
       FROM factuurjournaalafboekingen a
       JOIN journaalposten j ON j.id = a.journaalpost_id
       LEFT JOIN inkoopfacturen i ON i.id = a.inkoopfactuur_id
       WHERE a.inkoopfactuur_id = ? OR a.journaalpost_id = ?`,
      [note.id, note.id, note.journaalpost_id],
    );
    const betaaldatum = amountToCents(settled.totaal) >= -amountToCents(note.totaal)
      ? String(settled.datum).slice(0, 10)
      : null;
    await connection.execute("UPDATE inkoopfacturen SET betaaldatum = ? WHERE id = ?", [betaaldatum, note.id]);
    updated.push({
      id: note.id,
      betaaldatum,
      heeft_journaalafboekingen: amountToCents(settled.totaal) > 0,
    });
  }
  return updated;
}

async function invoiceSettlementData(connection, type, invoice) {
  const config = invoiceSettlementConfig[type];
  const tableAvailable = await tableExists(connection, "factuurjournaalafboekingen");
  if (!tableAvailable) throw new Error("Voer migratie 025_factuurjournaal_afboekingen.sql uit.");

  const { creditNote, totalCents, normalSide, invoiceSide, paymentSide } =
    settlementSides(type, invoice);
  if (totalCents === null || totalCents <= 0) {
    return { totaal: 0, afgeboekt: 0, openstaand: 0, afboekingen: [], journaalregels: [] };
  }
  const [allocations] = await connection.query(
    `SELECT a.id, a.journaalpost_id, a.journaalregel_nummer AS regelnummer,
            a.bedrag, j.boeknummer, j.boekdatum
     FROM factuurjournaalafboekingen a
     JOIN journaalposten j ON j.id = a.journaalpost_id
     WHERE a.${config.invoiceColumn} = ?
     ORDER BY j.boekdatum, j.id, a.journaalregel_nummer`,
    [invoice.id],
  );
  const allocatedCents = allocations.reduce(
    (sum, allocation) => sum + (amountToCents(allocation.bedrag) ?? 0),
    0,
  );
  const alreadyPaid = type === "verkoop"
    ? invoice.status === "paid" || invoice.betaaldatum !== null
    : invoice.betaaldatum !== null;
  const offsets = creditNote ? await creditNoteOffsets(connection, invoice) : [];
  const offsetCents = offsets.reduce((sum, offset) => sum + amountToCents(offset.bedrag), 0);
  const settledCents = alreadyPaid ? totalCents : allocatedCents + offsetCents;
  const openCents = Math.max(0, totalCents - settledCents);
  const normalizedAllocations = allocations.map((allocation) => ({
    ...allocation,
    boekdatum: String(allocation.boekdatum).slice(0, 10),
    bedrag: Number(allocation.bedrag),
  }));
  const journalLines = [];

  if (openCents > 0 && invoice.journaalpost_id != null) {
    const [invoiceLines] = await connection.query(
      `SELECT jr.grootboekrekening_id, jr.debet_bedrag, jr.credit_bedrag
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ? AND jr.externe_id = ?
         AND gr.categorie = 'BALANS' AND gr.externe_verplicht = 1
         AND gr.normale_zijde = ?`,
      [invoice.journaalpost_id, invoice.externe_id, normalSide],
    );
    const controlLines = invoiceLines.filter((line) =>
      amountToCents(line[invoiceSide]) === totalCents &&
      amountToCents(line[paymentSide]) === 0,
    );
    if (controlLines.length === 1) {
      const [candidates] = await connection.query(
        `SELECT j.id AS journaalpost_id, j.boeknummer, j.boekdatum,
                j.omschrijving AS boekomschrijving, jr.regelnummer,
                jr.omschrijving, jr.debet_bedrag, jr.credit_bedrag,
                (
                  SELECT COALESCE(SUM(a.bedrag), 0)
                  FROM factuurjournaalafboekingen a
                  WHERE a.journaalpost_id = jr.journaalpost_id
                    AND a.journaalregel_nummer = jr.regelnummer
                ) + (
                  SELECT COALESCE(SUM(a.bedrag), 0)
                  FROM factuurjournaalafboekingen a
                  JOIN inkoopfacturen cn ON cn.id = a.inkoopfactuur_id
                  WHERE cn.journaalpost_id = jr.journaalpost_id AND cn.totaal < 0
                ) AS al_afgeboekt
         FROM journaalregels jr
         JOIN journaalposten j ON j.id = jr.journaalpost_id
         WHERE jr.grootboekrekening_id = ? AND jr.externe_id = ?
           AND jr.journaalpost_id <> ?
           AND jr.${paymentSide} > 0
           AND jr.${invoiceSide} = 0
           ${creditNote ? "AND NOT EXISTS (SELECT 1 FROM inkoopfacturen ink WHERE ink.journaalpost_id = j.id)" : ""}
           AND NOT EXISTS (
             SELECT 1 FROM banktransacties bt
             WHERE bt.journaalpost_id = j.id
               AND (bt.verkoopfactuur_id IS NOT NULL OR bt.inkoopfactuur_id IS NOT NULL
                 OR EXISTS (
                   SELECT 1 FROM bank_factuurverdelingen bd
                   WHERE bd.banktransactie_id = bt.id
                 ))
           )
         ORDER BY j.boekdatum DESC, j.id DESC, jr.regelnummer`,
        [
          controlLines[0].grootboekrekening_id,
          invoice.externe_id,
          invoice.journaalpost_id,
        ],
      );
      for (const candidate of candidates) {
        const lineCents = amountToCents(candidate[paymentSide]);
        const availableCents = lineCents - (amountToCents(candidate.al_afgeboekt) ?? 0);
        if (availableCents <= 0) continue;
        journalLines.push({
          journaalpost_id: candidate.journaalpost_id,
          boeknummer: candidate.boeknummer || `#${candidate.journaalpost_id}`,
          boekdatum: String(candidate.boekdatum).slice(0, 10),
          regelnummer: candidate.regelnummer,
          omschrijving: candidate.omschrijving || candidate.boekomschrijving || "",
          beschikbaar: availableCents / 100,
        });
      }
    }
  }

  return {
    totaal: totalCents / 100,
    afgeboekt: settledCents / 100,
    openstaand: openCents / 100,
    heeft_journaalafboekingen: normalizedAllocations.length > 0,
    afboekingen: normalizedAllocations,
    verrekeningen: offsets,
    creditnota: creditNote,
    journaalregels: journalLines,
  };
}

async function getInvoiceSettlement(req, res, type) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ fout: "Ongeldige factuur." });
  }
  const invoice = await settlementInvoice(pool, type, id);
  if (!invoice) return res.status(404).json({ fout: "Factuur niet gevonden." });
  try {
    res.json(await invoiceSettlementData(pool, type, invoice));
  } catch (error) {
    if (error.code === "ER_NO_SUCH_TABLE" ||
        error.message.startsWith("Voer migratie 025")) {
      return res.status(503).json({ fout: error.message });
    }
    throw error;
  }
}

async function addInvoiceSettlement(req, res, type) {
  const id = Number(req.params.id);
  const postingId = Number(req.body?.journaalpost_id);
  const lineNumber = Number(req.body?.journaalregel_nummer);
  const amountCents = amountToCents(req.body?.bedrag);
  if (!Number.isSafeInteger(id) || id < 1 ||
      !Number.isSafeInteger(postingId) || postingId < 1 ||
      !Number.isSafeInteger(lineNumber) || lineNumber < 1 ||
      amountCents === null || amountCents <= 0) {
    return res.status(400).json({ fout: "Vul een geldige factuur, journaalregel en positief bedrag in." });
  }

  const config = invoiceSettlementConfig[type];
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    if (!await tableExists(connection, "factuurjournaalafboekingen")) {
      await connection.rollback();
      return res.status(503).json({ fout: "Voer migratie 025_factuurjournaal_afboekingen.sql uit." });
    }
    const invoice = await settlementInvoice(connection, type, id, true);
    if (!invoice) {
      await connection.rollback();
      return res.status(404).json({ fout: "Factuur niet gevonden." });
    }
    const { creditNote, totalCents, normalSide, invoiceSide, paymentSide } =
      settlementSides(type, invoice);
    if (totalCents === null || totalCents <= 0 ||
        (type === "verkoop"
          ? ["paid", "cancelled", "unknown"].includes(invoice.status) || invoice.betaaldatum !== null
          : invoice.betaaldatum !== null)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Deze factuur kan niet verder worden afgeboekt." });
    }
    const [currentAllocations] = await connection.query(
      `SELECT COALESCE(SUM(bedrag), 0) AS totaal
       FROM factuurjournaalafboekingen WHERE ${config.invoiceColumn} = ?`,
      [id],
    );
    const settledCents = amountToCents(currentAllocations[0].totaal) ?? 0;
    const offsetCents = creditNote
      ? (await creditNoteOffsets(connection, invoice))
        .reduce((sum, offset) => sum + amountToCents(offset.bedrag), 0)
      : 0;
    if (amountCents > totalCents - settledCents - offsetCents) {
      await connection.rollback();
      return res.status(409).json({ fout: "Het af te boeken bedrag is hoger dan het resterende factuurbedrag." });
    }

    const [postingRows] = await connection.query(
      "SELECT id, boekdatum FROM journaalposten WHERE id = ? FOR UPDATE",
      [postingId],
    );
    if (!postingRows.length || Number(invoice.journaalpost_id) === postingId) {
      await connection.rollback();
      return res.status(409).json({ fout: "Selecteer een andere bestaande journaalpost." });
    }
    await assertActiveFiscalYear(connection, [String(postingRows[0].boekdatum).slice(0, 10)]);
    const [linkedBankRows] = await connection.query(
      `SELECT id, verkoopfactuur_id, inkoopfactuur_id
       FROM banktransacties WHERE journaalpost_id = ? FOR UPDATE`,
      [postingId],
    );
    let linkedBankPayment = linkedBankRows.some((bank) =>
      bank.verkoopfactuur_id || bank.inkoopfactuur_id
    );
    for (const bank of linkedBankRows) {
      if (linkedBankPayment) break;
      linkedBankPayment = await bankHasInvoiceAllocation(connection, bank.id);
    }
    if (linkedBankPayment) {
      await connection.rollback();
      return res.status(409).json({ fout: "Deze bankjournaalpost is al als factuurbetaling gekoppeld." });
    }
    const [invoiceLines] = await connection.query(
      `SELECT jr.grootboekrekening_id, jr.debet_bedrag, jr.credit_bedrag
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ? AND jr.externe_id = ?
         AND gr.categorie = 'BALANS' AND gr.externe_verplicht = 1
         AND gr.normale_zijde = ?`,
      [invoice.journaalpost_id, invoice.externe_id, normalSide],
    );
    const controlLines = invoiceLines.filter((line) =>
      amountToCents(line[invoiceSide]) === totalCents &&
      amountToCents(line[paymentSide]) === 0,
    );
    if (controlLines.length !== 1) {
      await connection.rollback();
      return res.status(409).json({ fout: "De factuurboeking bevat geen eenduidige debiteuren- of crediteurenregel." });
    }

    const [paymentLines] = await connection.query(
      `SELECT jr.grootboekrekening_id, jr.externe_id, jr.debet_bedrag,
              jr.credit_bedrag, jr.omschrijving
       FROM journaalregels jr
       WHERE jr.journaalpost_id = ? AND jr.regelnummer = ? FOR UPDATE`,
      [postingId, lineNumber],
    );
    const paymentLine = paymentLines[0];
    const [creditNoteSources] = type === "inkoop"
      ? await connection.query(
        "SELECT id FROM inkoopfacturen WHERE journaalpost_id = ? AND totaal < 0 FOR UPDATE",
        [postingId],
      )
      : [[]];
    if (creditNote) {
      const [invoicePostings] = await connection.query(
        "SELECT id FROM inkoopfacturen WHERE journaalpost_id = ? LIMIT 1",
        [postingId],
      );
      if (invoicePostings.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "Verreken een creditnota vanuit de factuur waarop je hem in mindering brengt." });
      }
    }
    if (!paymentLine ||
        String(paymentLine.grootboekrekening_id) !== String(controlLines[0].grootboekrekening_id) ||
        String(paymentLine.externe_id) !== String(invoice.externe_id) ||
        amountToCents(paymentLine[paymentSide]) === null ||
        amountToCents(paymentLine[paymentSide]) <= 0 ||
        amountToCents(paymentLine[invoiceSide]) !== 0) {
      await connection.rollback();
      return res.status(409).json({ fout: "De journaalregel staat niet op dezelfde debiteuren- of crediteurenrekening en tegenpartij." });
    }
    const [lineAllocations] = await connection.query(
      `SELECT COALESCE(SUM(bedrag), 0) AS totaal
       FROM factuurjournaalafboekingen
       WHERE journaalpost_id = ? AND journaalregel_nummer = ?`,
      [postingId, lineNumber],
    );
    let refundedCents = 0;
    if (creditNoteSources.length) {
      const [[refunded]] = await connection.query(
        `SELECT COALESCE(SUM(bedrag), 0) AS totaal
         FROM factuurjournaalafboekingen WHERE inkoopfactuur_id = ?`,
        [creditNoteSources[0].id],
      );
      refundedCents = amountToCents(refunded.totaal);
    }
    const lineAvailableCents =
      amountToCents(paymentLine[paymentSide]) - (amountToCents(lineAllocations[0].totaal) ?? 0) -
      refundedCents;
    if (amountCents > lineAvailableCents) {
      await connection.rollback();
      return res.status(409).json({ fout: "Het af te boeken bedrag is hoger dan het nog beschikbare bedrag op deze journaalregel." });
    }

    await connection.execute(
      `INSERT INTO factuurjournaalafboekingen
       (${config.invoiceColumn}, journaalpost_id, journaalregel_nummer,
        bedrag, status_vooraf)
       VALUES (?, ?, ?, ?, ?)`,
      [
        id,
        postingId,
        lineNumber,
        amountCents / 100,
        type === "verkoop" ? invoice.status : null,
      ],
    );
    const nextSettledCents = settledCents + offsetCents + amountCents;
    let status = type === "verkoop" ? invoice.status : null;
    let paymentDate = null;
    if (nextSettledCents === totalCents) {
      const [[dateRow]] = await connection.query(
        `SELECT MAX(j.boekdatum) AS betaaldatum
         FROM factuurjournaalafboekingen a
         JOIN journaalposten j ON j.id = a.journaalpost_id
         WHERE a.${config.invoiceColumn} = ?`,
        [id],
      );
      paymentDate = String(dateRow.betaaldatum).slice(0, 10);
      if (type === "verkoop") {
        status = "paid";
        await connection.execute(
          "UPDATE facturen SET status = 'paid', betaaldatum = ? WHERE id = ?",
          [paymentDate, id],
        );
      } else {
        await connection.execute(
          "UPDATE inkoopfacturen SET betaaldatum = ? WHERE id = ?",
          [paymentDate, id],
        );
      }
    }
    const creditNotes = type === "inkoop"
      ? await syncCreditNotePayment(connection, postingId, creditNote ? id : null)
      : [];
    if (creditNote) paymentDate = creditNotes.find((note) => note.id === id)?.betaaldatum ?? null;
    await connection.commit();
    res.status(201).json({
      status,
      betaaldatum: paymentDate,
      heeft_journaalafboekingen: true,
      creditnotas: creditNotes,
    });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_NO_SUCH_TABLE") {
      return res.status(503).json({ fout: "Voer migratie 025_factuurjournaal_afboekingen.sql uit." });
    }
    throw error;
  } finally {
    connection.release();
  }
}

async function removeInvoiceSettlement(req, res, type) {
  const id = Number(req.params.id);
  const settlementId = Number(req.params.afboekingId);
  if (!Number.isSafeInteger(id) || id < 1 ||
      !Number.isSafeInteger(settlementId) || settlementId < 1) {
    return res.status(400).json({ fout: "Ongeldige factuur of afboeking." });
  }
  const config = invoiceSettlementConfig[type];
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    const invoice = await settlementInvoice(connection, type, id, true);
    if (!invoice) {
      await connection.rollback();
      return res.status(404).json({ fout: "Factuur niet gevonden." });
    }
    const [rows] = await connection.query(
      `SELECT id, journaalpost_id, status_vooraf
       FROM factuurjournaalafboekingen
       WHERE id = ? AND ${config.invoiceColumn} = ? FOR UPDATE`,
      [settlementId, id],
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Afboeking niet gevonden." });
    }
    const [postings] = await connection.query(
      "SELECT id, boekdatum FROM journaalposten WHERE id = ? FOR UPDATE",
      [rows[0].journaalpost_id],
    );
    if (!postings.length) {
      throw new FiscalYearError("De journaalpost van de afboeking ontbreekt.");
    }
    await assertActiveFiscalYear(connection, [String(postings[0].boekdatum).slice(0, 10)]);
    await connection.execute(
      "DELETE FROM factuurjournaalafboekingen WHERE id = ?",
      [settlementId],
    );
    const [remainingRows] = await connection.query(
      `SELECT COALESCE(SUM(bedrag), 0) AS totaal, COUNT(*) AS aantal
       FROM factuurjournaalafboekingen WHERE ${config.invoiceColumn} = ?`,
      [id],
    );
    const settledCents = amountToCents(remainingRows[0].totaal) ?? 0;
    const { creditNote, totalCents } = settlementSides(type, invoice);
    let status = type === "verkoop" ? rows[0].status_vooraf : null;
    let paymentDate = null;
    if (settledCents >= totalCents && totalCents > 0) {
      const [[dateRow]] = await connection.query(
        `SELECT MAX(j.boekdatum) AS betaaldatum
         FROM factuurjournaalafboekingen a
         JOIN journaalposten j ON j.id = a.journaalpost_id
         WHERE a.${config.invoiceColumn} = ?`,
        [id],
      );
      paymentDate = String(dateRow.betaaldatum).slice(0, 10);
      if (type === "verkoop") status = "paid";
    } else if (type === "verkoop") {
      await connection.execute(
        "UPDATE facturen SET status = ?, betaaldatum = NULL WHERE id = ?",
        [status || "open", id],
      );
    }
    if (type === "verkoop" && settledCents >= totalCents && totalCents > 0) {
      await connection.execute(
        "UPDATE facturen SET status = 'paid', betaaldatum = ? WHERE id = ?",
        [paymentDate, id],
      );
    } else if (type === "inkoop") {
      await connection.execute(
        "UPDATE inkoopfacturen SET betaaldatum = ? WHERE id = ?",
        [paymentDate, id],
      );
    }
    const creditNotes = type === "inkoop"
      ? await syncCreditNotePayment(connection, rows[0].journaalpost_id, creditNote ? id : null)
      : [];
    if (creditNote) paymentDate = creditNotes.find((note) => note.id === id)?.betaaldatum ?? null;
    await connection.commit();
    res.json({
      status,
      betaaldatum: paymentDate,
      heeft_journaalafboekingen: Number(remainingRows[0].aantal) > 0,
      creditnotas: creditNotes,
    });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_NO_SUCH_TABLE") {
      return res.status(503).json({ fout: "Voer migratie 025_factuurjournaal_afboekingen.sql uit." });
    }
    throw error;
  } finally {
    connection.release();
  }
}

app.get("/api/facturen/:id/afboekingen", asyncRoute((req, res) =>
  getInvoiceSettlement(req, res, "verkoop")));
app.post("/api/facturen/:id/afboekingen", asyncRoute((req, res) =>
  addInvoiceSettlement(req, res, "verkoop")));
app.delete("/api/facturen/:id/afboekingen/:afboekingId", asyncRoute((req, res) =>
  removeInvoiceSettlement(req, res, "verkoop")));
app.get("/api/inkoopfacturen/:id/afboekingen", asyncRoute((req, res) =>
  getInvoiceSettlement(req, res, "inkoop")));
app.post("/api/inkoopfacturen/:id/afboekingen", asyncRoute((req, res) =>
  addInvoiceSettlement(req, res, "inkoop")));
app.delete("/api/inkoopfacturen/:id/afboekingen/:afboekingId", asyncRoute((req, res) =>
  removeInvoiceSettlement(req, res, "inkoop")));

async function savePurchaseInvoice(req, res) {
  const editing = req.method === "PATCH";
  const id = editing ? Number(req.params.id) : null;
  if (editing && (!Number.isSafeInteger(id) || id < 1)) {
    return res.status(400).json({ fout: "Ongeldige inkoopfactuur." });
  }
  const { factuurnummer, leverancier_id, factuurdatum, vervaldatum, regels } = req.body;
  const supplierId = Number(leverancier_id);
  const creditorId = Number(req.body.crediteurenrekening_id);
  const vatId = Number(req.body.voorbelasting_rekening_id);
  const hasBookCode = Object.hasOwn(req.body, "boekcode");
  const rawBookCode = req.body.boekcode;
  if (hasBookCode && rawBookCode != null &&
      (typeof rawBookCode !== "string" || rawBookCode.trim().length > 3)) {
    return res.status(400).json({ fout: "De boekcode mag maximaal 3 tekens bevatten." });
  }
  const normalizedBookCode = hasBookCode ? rawBookCode?.trim() || null : null;
  if (
    typeof factuurnummer !== "string" || !factuurnummer.trim() ||
    factuurnummer.trim().length > 100 ||
    !Number.isSafeInteger(supplierId) || supplierId < 1 ||
    !Number.isSafeInteger(creditorId) || creditorId < 1 ||
    !validDate(factuurdatum) || !validDate(vervaldatum) ||
    !Array.isArray(regels) || regels.length < 1 || regels.length > 100
  ) {
    return res.status(400).json({ fout: "Vul een geldig factuurnummer, leverancier, factuurdatum en vervaldatum in." });
  }
  const normalizedLines = [];
  for (const line of regels) {
    const accountId = Number(line?.grootboekrekening_id);
    const amount = Number(line?.netto_bedrag);
    const rate = Number(line?.btw_percentage);
    if (
      typeof line?.omschrijving !== "string" || !line.omschrijving.trim() ||
      line.omschrijving.trim().length > 255 ||
      !Number.isSafeInteger(accountId) || accountId < 1 ||
      line.netto_bedrag === "" || !Number.isFinite(amount) ||
      amount === 0 || Math.abs(amount) >= 1e10 ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 0.0001 ||
      line.btw_percentage === "" || line.btw_percentage == null || ![0, 9, 21].includes(rate)
    ) {
      return res.status(400).json({ fout: "Controleer de omschrijving, kostenrekening, het nettobedrag en btw-percentage van iedere regel." });
    }
    const netCents = Math.round(amount * 100);
    normalizedLines.push({
      accountId,
      description: line.omschrijving.trim(),
      netCents,
      rate,
      // Rond op de absolute waarde, zodat een creditnota de factuur exact spiegelt.
      vatCents: Math.sign(netCents) * Math.round(Math.abs(netCents) * rate / 100),
    });
  }
  const creditNote = normalizedLines[0].netCents < 0;
  if (normalizedLines.some((line) => (line.netCents < 0) !== creditNote)) {
    return res.status(400).json({ fout: "Een factuur kan niet zowel positieve als negatieve regels bevatten." });
  }
  const netCents = normalizedLines.reduce((sum, line) => sum + line.netCents, 0);
  const vatCents = normalizedLines.reduce((sum, line) => sum + line.vatCents, 0);
  const grossCents = netCents + vatCents;
  if (Math.abs(grossCents) >= 1e15 || (vatCents !== 0 && (!Number.isSafeInteger(vatId) || vatId < 1))) {
    return res.status(400).json({ fout: "Controleer het factuurbedrag en de actieve grootboekrekening BTWX." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [factuurdatum], req.get("X-Actief-Boekjaar"));
    const [suppliers] = await connection.query(
      "SELECT id, naam FROM externen WHERE id = ? AND actief = 1 AND relatietype IN ('leverancier', 'beide')",
      [supplierId],
    );
    if (!suppliers.length) {
      await connection.rollback();
      return res.status(400).json({ fout: "De leverancier bestaat niet of is inactief." });
    }
    const accountIds = [...new Set([creditorId, ...(vatCents ? [vatId] : []), ...normalizedLines.map((line) => line.accountId)])];
    const documentLabel = creditNote ? "Creditnota" : "Inkoopfactuur";
    const sides = (cents) => ({ debit: Math.max(cents, 0) / 100, credit: Math.max(-cents, 0) / 100 });
    const [accounts] = await connection.query(
      `SELECT id, rekeningcode, naam, categorie, normale_zijde, externe_verplicht
       FROM grootboekrekeningen WHERE actief = 1 AND id IN (${accountIds.map(() => "?").join(", ")})`,
      accountIds,
    );
    const byId = new Map(accounts.map((account) => [Number(account.id), account]));
    const creditor = byId.get(creditorId);
    const vat = byId.get(vatId);
    const validVatSetting = vat?.rekeningcode === "BTWX";
    if (
      accounts.length !== accountIds.length ||
      !creditor || creditor.categorie !== "BALANS" || creditor.normale_zijde !== "credit" ||
      !creditor.externe_verplicht ||
      (vatCents !== 0 && (
        !vat || vat.categorie !== "BALANS" ||
        vat.externe_verplicht || vatId === creditorId ||
        !validVatSetting
      )) ||
      normalizedLines.some((line) => {
        const account = byId.get(line.accountId);
        const isPrivateAccount = account?.rekeningcode === "PRIV";
        return (
          line.accountId === creditorId ||
          (vatCents !== 0 && line.accountId === vatId) ||
          account?.externe_verplicht ||
          (isPrivateAccount
            ? account.categorie !== "BALANS" ||
              account.normale_zijde !== "credit" ||
              line.rate !== 0
            : account?.normale_zijde !== "debit")
        );
      })
    ) {
      await connection.rollback();
      return res.status(400).json({ fout: "Controleer de actieve kosten-, privé-, btw-verzamel- en crediteurenrekeningen." });
    }
    const number = factuurnummer.trim();
    let invoiceId = id;
    let postingId;
    if (editing) {
      const [invoices] = await connection.query(
        "SELECT factuurnummer, leverancier_id, factuurdatum, journaalpost_id, betaaldatum FROM inkoopfacturen WHERE id = ? FOR UPDATE",
        [id],
      );
      if (!invoices.length) {
        await connection.rollback();
        return res.status(404).json({ fout: "Inkoopfactuur niet gevonden." });
      }
      const original = invoices[0];
      await assertActiveFiscalYear(connection, [String(original.factuurdatum).slice(0, 10)], req.get("X-Actief-Boekjaar"));
      if (original.betaaldatum !== null) {
        await connection.rollback();
        return res.status(409).json({ fout: "Ontkoppel eerst de bevestigde betaling voordat je een betaalde inkoopfactuur wijzigt." });
      }
      if (await invoiceHasJournalSettlements(connection, "inkoop", id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "Ontkoppel eerst de journaalpostafboekingen voordat je de inkoopfactuur wijzigt." });
      }
      if (original.journaalpost_id !== null &&
          await postingHasInvoiceSettlements(connection, original.journaalpost_id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "De inkoopfactuurjournaalpost wordt als afboeking gebruikt en kan niet worden aangepast." });
      }
      if (original.factuurnummer !== number || Number(original.leverancier_id) !== supplierId) {
        await connection.rollback();
        return res.status(409).json({ fout: "Factuurnummer en leverancier kunnen niet worden gewijzigd." });
      }
      if (original.journaalpost_id === null ||
          await otherPostingReferencesInvoice(connection, number, original.journaalpost_id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "De journaalpost ontbreekt of de factuur is aan een andere boeking gekoppeld." });
      }
      const [otherSources] = await connection.query(
        `SELECT id FROM banktransacties WHERE journaalpost_id = ?
         UNION ALL SELECT id FROM facturen WHERE journaalpost_id = ? LIMIT 1`,
        [original.journaalpost_id, original.journaalpost_id],
      );
      if (otherSources.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "De journaalpost is ook aan een andere bron gekoppeld." });
      }
      postingId = original.journaalpost_id;
      await connection.execute(
        "UPDATE inkoopfacturen SET factuurdatum = ?, vervaldatum = ?, subtotaal = ?, btw_totaal = ?, totaal = ? WHERE id = ?",
        [factuurdatum, vervaldatum, netCents / 100, vatCents / 100, grossCents / 100, id],
      );
      await connection.execute("DELETE FROM inkoopfactuurregels WHERE factuur_id = ?", [id]);
    } else {
      const [invoice] = await connection.execute(
        `INSERT INTO inkoopfacturen
         (factuurnummer, leverancier_id, factuurdatum, vervaldatum, subtotaal, btw_totaal, totaal)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [number, supplierId, factuurdatum, vervaldatum, netCents / 100, vatCents / 100, grossCents / 100],
      );
      invoiceId = invoice.insertId;
    }
    const bookNumber = `IF-${invoiceId}`;
    const description = normalizedLines[0].description.slice(0, 255);
    if (editing) {
      const updatesBookCode = hasBookCode;
      const [result] = await connection.execute(
        updatesBookCode
          ? "UPDATE journaalposten SET boekdatum = ?, boeknummer = ?, omschrijving = ?, referentie = ?, boekcode = ? WHERE id = ?"
          : "UPDATE journaalposten SET boekdatum = ?, boeknummer = ?, omschrijving = ?, referentie = ? WHERE id = ?",
        updatesBookCode
          ? [factuurdatum, bookNumber, description, number, normalizedBookCode, postingId]
          : [factuurdatum, bookNumber, description, number, postingId],
      );
      if (!result.affectedRows) throw new InvoicePostingError("De gekoppelde journaalpost ontbreekt.");
      await connection.execute("DELETE FROM journaalregels WHERE journaalpost_id = ?", [postingId]);
    } else {
      const [posting] = await connection.execute(
        "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, referentie, boekcode) VALUES (?, ?, ?, ?, ?)",
        [factuurdatum, bookNumber, description, number, normalizedBookCode],
      );
      postingId = posting.insertId;
    }
    const journalLines = [];
    for (const [index, line] of normalizedLines.entries()) {
      const account = byId.get(line.accountId);
      await connection.execute(
        `INSERT INTO inkoopfactuurregels
         (factuur_id, regelnummer, omschrijving, grootboekrekening_id, netto_bedrag, btw_percentage, btw_bedrag)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [invoiceId, index + 1, line.description, line.accountId, line.netCents / 100, line.rate, line.vatCents / 100],
      );
      journalLines.push({ account: account.rekeningcode, accountId: line.accountId, ...sides(line.netCents), externalId: "", description: line.description, vatRate: line.rate });
    }
    if (vatCents) journalLines.push({ account: vat.rekeningcode, accountId: vatId, ...sides(vatCents), externalId: "", description: `Voorbelasting ${documentLabel.toLowerCase()} ${number}`.slice(0, 255), vatRate: 0 });
    journalLines.push({ account: creditor.rekeningcode, accountId: creditorId, ...sides(-grossCents), externalId: supplierId, description: `${documentLabel} ${number}`.slice(0, 255), vatRate: 0 });
    for (const [index, line] of journalLines.entries()) {
      await connection.execute(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id, externe_id, omschrijving, debet_bedrag, credit_bedrag, btw_percentage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [postingId, index + 1, line.accountId, line.externalId || null, line.description, line.debit, line.credit, line.vatRate],
      );
    }
    await connection.execute("UPDATE inkoopfacturen SET journaalpost_id = ? WHERE id = ?", [postingId, invoiceId]);
    const [[postingMetadata]] = await connection.query(
      "SELECT boekcode FROM journaalposten WHERE id = ?",
      [postingId],
    );
    await connection.commit();
    res.status(editing ? 200 : 201).json({
      id: invoiceId, factuurnummer: number, leverancier_id: supplierId,
      leverancier_naam: suppliers[0].naam, factuurdatum, vervaldatum,
      subtotaal: netCents / 100, btw_totaal: vatCents / 100, totaal: grossCents / 100,
      betaaldatum: null,
      journaalpost_id: postingId, boekcode: postingMetadata.boekcode,
      journaalpost: {
        id: postingId, number: bookNumber, date: factuurdatum,
        code: postingMetadata.boekcode, description, lines: journalLines,
      },
    });
  } catch (error) {
    await connection.rollback();
    if (error instanceof InvoicePostingError) return res.status(409).json({ fout: error.message });
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ fout: "Dit factuurnummer is al voor deze leverancier geregistreerd of het boeknummer bestaat al." });
    }
    throw error;
  } finally {
    connection.release();
  }
}
app.post("/api/inkoopfacturen", asyncRoute(savePurchaseInvoice));
app.patch("/api/inkoopfacturen/:id", asyncRoute(savePurchaseInvoice));

app.delete("/api/inkoopfacturen/:id", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ fout: "Ongeldige inkoopfactuur." });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    const [rows] = await connection.query(
      "SELECT factuurnummer, factuurdatum, journaalpost_id, betaaldatum FROM inkoopfacturen WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Inkoopfactuur niet gevonden." });
    }
    const invoice = rows[0];
    await assertActiveFiscalYear(connection, [String(invoice.factuurdatum).slice(0, 10)]);
    if (invoice.betaaldatum !== null) {
      await connection.rollback();
      return res.status(409).json({ fout: "Ontkoppel eerst de bevestigde betaling voordat je een betaalde inkoopfactuur verwijdert." });
    }
    if (await invoiceHasJournalSettlements(connection, "inkoop", id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Ontkoppel eerst de journaalpostafboekingen voordat je de inkoopfactuur verwijdert." });
    }
    if (invoice.journaalpost_id !== null &&
        await postingHasInvoiceSettlements(connection, invoice.journaalpost_id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "De inkoopfactuurjournaalpost wordt als afboeking gebruikt en kan niet worden verwijderd." });
    }
    if (invoice.journaalpost_id === null ||
        await otherPostingReferencesInvoice(connection, invoice.factuurnummer, invoice.journaalpost_id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "De journaalpost ontbreekt of de factuur is aan een andere boeking gekoppeld." });
    }
    const [otherSources] = await connection.query(
      `SELECT id FROM banktransacties WHERE journaalpost_id = ?
       UNION ALL SELECT id FROM facturen WHERE journaalpost_id = ? LIMIT 1`,
      [invoice.journaalpost_id, invoice.journaalpost_id],
    );
    if (otherSources.length) {
      await connection.rollback();
      return res.status(409).json({ fout: "De journaalpost is ook aan een andere bron gekoppeld." });
    }
    await connection.execute("DELETE FROM inkoopfactuurregels WHERE factuur_id = ?", [id]);
    await connection.execute("DELETE FROM inkoopfacturen WHERE id = ?", [id]);
    await connection.execute("DELETE FROM journaalregels WHERE journaalpost_id = ?", [invoice.journaalpost_id]);
    await connection.execute("DELETE FROM journaalposten WHERE id = ?", [invoice.journaalpost_id]);
    await connection.commit();
    res.status(204).end();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

app.get("/api/facturen", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT f.id, f.factuurnummer, f.klant_id, e.naam AS klant_naam,
            f.ontvanger_email, f.factuurdatum, f.vervaldatum, f.status,
            f.subtotaal, f.btw_totaal, f.totaal, f.journaalpost_id,
            f.gereconstrueerd, f.betaaldatum, j.boekcode
     FROM facturen f JOIN externen e ON e.id = f.klant_id
     LEFT JOIN journaalposten j ON j.id = f.journaalpost_id
     ORDER BY f.factuurdatum DESC, f.id DESC`,
  );
  res.json(rows);
}));

app.get("/api/platformtourboekingen", asyncRoute(async (_req, res) => {
  try {
    const [commissies] = await pool.query(
      `SELECT pc.externe_id, e.naam AS platform_naam, pc.commissie_percentage
       FROM platform_commissies pc
       JOIN externen e ON e.id = pc.externe_id
       WHERE e.actief = 1`,
    );
    const [boekingen] = await pool.query(
      `SELECT pt.factuur_id, pt.commissie_percentage, pt.tourprijs,
              pt.marge_inclusief_btw, pt.omzet_rekening_id,
              pt.marge_journaalpost_id, f.factuurnummer
       FROM platformtourboekingen pt
       JOIN facturen f ON f.id = pt.factuur_id`,
    );
    res.json({ commissies, boekingen });
  } catch (error) {
    if (error.code === "ER_NO_SUCH_TABLE") {
      return res.status(503).json({ fout: "Voer migratie 022_reisbureau_platformboekingen.sql uit om platformtourboekingen te gebruiken." });
    }
    throw error;
  }
}));

class PlatformBookingConflictError extends Error {}

async function tableExists(connection, tableName) {
  const [rows] = await connection.query(
    `SELECT 1 FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name = ?`,
    [tableName],
  );
  return rows.length > 0;
}

async function isPlatformTourBookingInvoice(connection, invoiceId) {
  if (!await tableExists(connection, "platformtourboekingen")) return false;
  const [rows] = await connection.query(
    "SELECT factuur_id FROM platformtourboekingen WHERE factuur_id = ?",
    [invoiceId],
  );
  return rows.length > 0;
}

async function isPlatformTourPosting(connection, postingId) {
  if (await tableExists(connection, "platformtourboekingen")) {
    const [bookingRows] = await connection.query(
      `SELECT pt.factuur_id
       FROM platformtourboekingen pt
       JOIN facturen f ON f.id = pt.factuur_id
       WHERE f.journaalpost_id = ? OR pt.marge_journaalpost_id = ?
       LIMIT 1`,
      [postingId, postingId],
    );
    if (bookingRows.length) return true;
  }
  if (!await tableExists(connection, "platformtourkosten")) return false;
  const [costRows] = await connection.query(
    "SELECT id FROM platformtourkosten WHERE journaalpost_id = ? LIMIT 1",
    [postingId],
  );
  return costRows.length > 0;
}

app.post("/api/platformtourboekingen", asyncRoute(async (req, res) => {
  const {
    factuurnummer,
    klant_id,
    factuurdatum,
    vervaldatum,
    omschrijving,
    tourprijs,
    commissie_percentage,
    bewaar_commissie_standaard = false,
    omzet_rekening_id,
    kosten = [],
  } = req.body;
  const customerId = Number(klant_id);
  const revenueAccountId = Number(omzet_rekening_id);
  const tourPriceCents = Math.round(Number(tourprijs) * 100);
  const commissionRate = Number(commissie_percentage);
  const isValidMoney = (value) => {
    const amount = Number(value);
    return Number.isFinite(amount) &&
      Math.abs(amount) < 1e13 &&
      Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-6;
  };
  if (!factuurnummer || typeof factuurnummer !== "string" ||
      !Number.isSafeInteger(customerId) || customerId < 1 ||
      !Number.isSafeInteger(revenueAccountId) || revenueAccountId < 1 ||
      !validDate(factuurdatum) ||
      (vervaldatum != null && vervaldatum !== "" && !validDate(vervaldatum)) ||
      typeof omschrijving !== "string" || !omschrijving.trim() || omschrijving.length > 255 ||
      !isValidMoney(tourprijs) || tourPriceCents <= 0 ||
      !Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate >= 100 ||
      Math.abs(commissionRate * 100 - Math.round(commissionRate * 100)) > 1e-6 ||
      typeof bewaar_commissie_standaard !== "boolean" ||
      !Array.isArray(kosten) || kosten.length > 50) {
    return res.status(400).json({ fout: "Controleer het platform, de datum, tourprijs, commissie en tourkosten." });
  }
  if (kosten.some((line) =>
    !line || typeof line.omschrijving !== "string" || !line.omschrijving.trim() ||
    line.omschrijving.length > 255 || !isValidMoney(line.bedrag_inclusief_btw) ||
    Number(line.bedrag_inclusief_btw) <= 0 ||
    !["crediteur", "kas", "bank"].includes(line.betaalwijze) ||
    (line.betaalwijze === "crediteur" &&
      (!Number.isSafeInteger(Number(line.externe_id)) || Number(line.externe_id) < 1)) ||
    (line.betaalwijze === "kas" &&
      (!Number.isSafeInteger(Number(line.tegenrekening_id)) || Number(line.tegenrekening_id) < 1)) ||
    (line.betaalwijze === "bank" &&
      (!Number.isSafeInteger(Number(line.banktransactie_id)) || Number(line.banktransactie_id) < 1))
  )) {
    return res.status(400).json({ fout: "Controleer voor elke tourkost de omschrijving, het bedrag en de betaalwijze." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [factuurdatum], req.get("X-Actief-Boekjaar"));
    const [settingsRows] = await connection.query(
      `SELECT start_factuurnummer, bankrekening_id
       FROM boekhoudinstellingen WHERE id = 1 FOR UPDATE`,
    );
    if (settingsRows.length !== 1) {
      await connection.rollback();
      return res.status(409).json({ fout: "De boekhoudinstellingen ontbreken." });
    }
    const settings = settingsRows[0];
    const [existingInvoices] = await connection.query(
      "SELECT factuurnummer FROM facturen FOR UPDATE",
    );
    const [existingReferences] = await connection.query(
      `SELECT j.referentie FROM journaalposten j
       LEFT JOIN inkoopfacturen i ON i.journaalpost_id = j.id
       WHERE j.referentie IS NOT NULL AND i.id IS NULL FOR UPDATE`,
    );
    let expectedNumber;
    try {
      expectedNumber = nextInvoiceNumber(factuurdatum, settings.start_factuurnummer, [
        ...existingInvoices.map((invoice) => invoice.factuurnummer),
        ...existingReferences.map((entry) => entry.referentie),
      ]);
    } catch (error) {
      await connection.rollback();
      return res.status(400).json({ fout: error.message });
    }
    if (factuurnummer !== expectedNumber) {
      await connection.rollback();
      return res.status(409).json({
        fout: `Het volgende factuurnummer is ${expectedNumber}. Vernieuw de pagina en probeer opnieuw.`,
      });
    }

    const [[customer]] = await connection.query(
      `SELECT id, naam, relatietype, emailadres FROM externen
       WHERE id = ? AND actief = 1 FOR UPDATE`,
      [customerId],
    );
    if (!customer || !["klant", "beide"].includes(customer.relatietype)) {
      throw new InvoicePostingError("Selecteer een actieve debiteur als platform.");
    }
    const [debtorRows] = await connection.query(
      `SELECT id, rekeningcode, naam, categorie, normale_zijde, externe_verplicht
       FROM grootboekrekeningen WHERE actief = 1 AND categorie = 'BALANS'
       AND externe_verplicht = 1`,
    );
    const debtor = debtorRows.find((account) =>
      externalTypeForAccount(account.naam, account.normale_zijde) === "klant",
    );
    if (!debtor) throw new InvoicePostingError("De debiteurenrekening ontbreekt.");

    const [[tourAccount]] = await connection.query(
      `SELECT id, rekeningcode, naam, categorie, normale_zijde, externe_verplicht
       FROM grootboekrekeningen
       WHERE rekeningcode = 'TOUR' AND actief = 1`,
    );
    if (!tourAccount || tourAccount.categorie !== "BALANS" || tourAccount.externe_verplicht) {
      throw new InvoicePostingError("De actieve balansrekening TOUR ontbreekt of is ongeldig.");
    }

    const [[revenueAccount]] = await connection.query(
      `SELECT id, rekeningcode, naam, categorie, normale_zijde, externe_verplicht
       FROM grootboekrekeningen WHERE id = ? AND actief = 1`,
      [revenueAccountId],
    );
    if (!revenueAccount ||
        eligibleSalesAccounts([{
          category: revenueAccount.categorie,
          normalSide: revenueAccount.normale_zijde,
          externalRequired: Boolean(revenueAccount.externe_verplicht),
        }]).length !== 1) {
      throw new InvoicePostingError("Selecteer een actieve opbrengstenrekening met categorie W&V en normale zijde credit.");
    }

    const [[vatAccount]] = await connection.query(
      `SELECT id, rekeningcode, categorie, normale_zijde, externe_verplicht
       FROM grootboekrekeningen
       WHERE rekeningcode = 'BTWX' AND actief = 1`,
    );
    if (!vatAccount || vatAccount.rekeningcode !== "BTWX" ||
        vatAccount.categorie !== "BALANS" ||
        vatAccount.normale_zijde !== "credit" || vatAccount.externe_verplicht) {
      throw new InvoicePostingError("De actieve grootboekrekening BTWX ontbreekt of is ongeldig.");
    }

    const commissionCents = Math.round(tourPriceCents * commissionRate / 100);
    const invoiceTotalCents = tourPriceCents - commissionCents;
    const costTotalCents = kosten.reduce(
      (sum, line) => sum + Math.round(Number(line.bedrag_inclusief_btw) * 100),
      0,
    );
    const marginCents = invoiceTotalCents - costTotalCents;
    if (invoiceTotalCents <= 0 || marginCents <= 0) {
      throw new InvoicePostingError("De commissie en tourkosten moeten lager zijn dan de tourprijs; er moet een positief restant overblijven.");
    }
    const vatCents = Math.round(marginCents * 21 / 121);
    const revenueCents = marginCents - vatCents;

    const costRows = [];
    for (const [index, line] of kosten.entries()) {
      const amountCents = Math.round(Number(line.bedrag_inclusief_btw) * 100);
      let counterAccount;
      let externalId = null;
      let bankTransaction = null;
      if (line.betaalwijze === "crediteur") {
        const [suppliers] = await connection.query(
          `SELECT id, naam, relatietype FROM externen
           WHERE id = ? AND actief = 1 FOR UPDATE`,
          [Number(line.externe_id)],
        );
        if (!suppliers.length || !["leverancier", "beide"].includes(suppliers[0].relatietype)) {
          throw new InvoicePostingError(`Selecteer een actieve crediteur bij tourkost ${index + 1}.`);
        }
        const [creditorAccounts] = await connection.query(
          `SELECT id, rekeningcode, naam, normale_zijde, externe_verplicht
           FROM grootboekrekeningen WHERE actief = 1 AND categorie = 'BALANS'
           AND externe_verplicht = 1`,
        );
        counterAccount = creditorAccounts.find((account) =>
          externalTypeForAccount(account.naam, account.normale_zijde) === "leverancier",
        );
        if (!counterAccount) throw new InvoicePostingError("De crediteurenrekening ontbreekt.");
        externalId = Number(line.externe_id);
      } else if (line.betaalwijze === "kas") {
        const [[cashAccount]] = await connection.query(
          `SELECT id, rekeningcode, naam, categorie, normale_zijde, externe_verplicht
           FROM grootboekrekeningen WHERE id = ? AND actief = 1`,
          [Number(line.tegenrekening_id)],
        );
        if (!cashAccount || cashAccount.categorie !== "BALANS" ||
            cashAccount.normale_zijde !== "debit" || cashAccount.externe_verplicht ||
            !/(KAS|KASSA|CASH|CONTANT)/i.test(`${cashAccount.rekeningcode} ${cashAccount.naam}`)) {
          throw new InvoicePostingError(`Selecteer een kasrekening bij tourkost ${index + 1}.`);
        }
        counterAccount = cashAccount;
      } else {
        const [[bankRow]] = await connection.query(
          `SELECT id, rekening_iban, tegenpartij_externe_id, boekdatum, bedrag,
                  status, boekcode, regelnummer
           FROM banktransacties WHERE id = ? FOR UPDATE`,
          [Number(line.banktransactie_id)],
        );
        if (!bankRow || bankRow.status !== "nieuw" || Number(bankRow.bedrag) >= 0 ||
            Math.round(Math.abs(Number(bankRow.bedrag)) * 100) !== amountCents) {
          throw new PlatformBookingConflictError(`De bankregel bij tourkost ${index + 1} is niet beschikbaar, niet-uitgaand of heeft een ander bedrag.`);
        }
        const [bankAccounts] = await connection.query(
          `SELECT id, rekeningcode, naam, categorie
           FROM grootboekrekeningen
           WHERE actief = 1 AND categorie = 'BALANS'
             AND (UPPER(rekeningcode) = 'BANK' OR UPPER(naam) LIKE '%BANK%')`,
        );
        const configuredBank = bankAccounts.find(
          (account) => String(account.id) === String(settings.bankrekening_id ?? ""),
        );
        const normalizedStatementIban = normalizeIban(bankRow.rekening_iban);
        const ibanMatchedBank = bankAccounts.find((account) => {
          const normalizedName = normalizeIban(account.naam);
          return account.naam.toUpperCase().includes("BANK") &&
            normalizedName.includes(normalizedStatementIban);
        });
        counterAccount = configuredBank ?? ibanMatchedBank;
        if (!counterAccount) {
          throw new InvoicePostingError(`De bankrekening bij tourkost ${index + 1} komt niet overeen met de bankinstellingen of het afschrift-IBAN.`);
        }
        bankTransaction = bankRow;
      }

      const postingLines = [
        {
          accountId: Number(tourAccount.id),
          accountCode: tourAccount.rekeningcode,
          description: line.omschrijving.trim(),
          externalId: null,
          debit: amountCents / 100,
          credit: 0,
        },
        {
          accountId: Number(counterAccount.id),
          accountCode: counterAccount.rekeningcode,
          description: line.omschrijving.trim(),
          externalId,
          debit: 0,
          credit: amountCents / 100,
        },
      ];
      const costNumber = line.betaalwijze === "bank"
        ? `BNK-${bankTransaction.id}`
        : `TR-${factuurnummer}-K${String(index + 1).padStart(2, "0")}`;
      const costDate = line.betaalwijze === "bank"
        ? String(bankTransaction.boekdatum).slice(0, 10)
        : factuurdatum;
      if (costDate !== factuurdatum) {
        await assertActiveFiscalYear(connection, [costDate], req.get("X-Actief-Boekjaar"));
      }
      const posting = {
        number: costNumber,
        date: costDate,
        description: `Reisbureauregeling ${factuurnummer} — ${line.omschrijving.trim()}`.slice(0, 255),
        reference: factuurnummer,
        lines: postingLines,
      };
      const postingId = await saveSalesPosting(connection, posting);
      let bankCode = null;
      let bankSequence = null;
      if (bankTransaction) {
        const bankDate = String(bankTransaction.boekdatum).slice(0, 10);
        const year = Number(bankDate.slice(0, 4));
        const month = Number(bankDate.slice(5, 7));
        if (!Number.isInteger(year) || month < 1 || month > 12) {
          throw new InvoicePostingError(`De bankdatum bij tourkost ${index + 1} is ongeldig.`);
        }
        bankCode = `B${String(month).padStart(2, "0")}`;
        if (bankTransaction.boekcode === bankCode &&
            Number.isSafeInteger(Number(bankTransaction.regelnummer)) &&
            Number(bankTransaction.regelnummer) > 0) {
          bankSequence = Number(bankTransaction.regelnummer);
        } else {
          await connection.execute(
            `INSERT INTO bank_boeknummer_reeksen
             (boekjaar, boekmaand, laatste_regelnummer)
             VALUES (?, ?, 1)
             ON DUPLICATE KEY UPDATE laatste_regelnummer = laatste_regelnummer + 1`,
            [year, month],
          );
          const [[sequenceRow]] = await connection.query(
            `SELECT laatste_regelnummer FROM bank_boeknummer_reeksen
             WHERE boekjaar = ? AND boekmaand = ?`,
            [year, month],
          );
          bankSequence = Number(sequenceRow.laatste_regelnummer);
        }
        await connection.execute(
          "UPDATE journaalposten SET boekcode = ?, regelnummer = ? WHERE id = ?",
          [bankCode, bankSequence, postingId],
        );
        const [updatedBank] = await connection.execute(
          `UPDATE banktransacties
           SET status = 'geboekt', journaalpost_id = ?, grootboekrekening_code = ?,
               boekcode = ?, regelnummer = ?
           WHERE id = ? AND status = 'nieuw'`,
          [postingId, counterAccount.rekeningcode, bankCode, bankSequence, bankTransaction.id],
        );
        if (updatedBank.affectedRows !== 1) {
          throw new PlatformBookingConflictError(`De bankregel bij tourkost ${index + 1} is inmiddels al geboekt.`);
        }
      }
      costRows.push({
        regelnummer: index + 1,
        omschrijving: line.omschrijving.trim(),
        bedrag_inclusief_btw: amountCents / 100,
        tegenrekening_soort: line.betaalwijze,
        tegenrekening_id: Number(counterAccount.id),
        externe_id: externalId,
        banktransactie_id: bankTransaction?.id ?? null,
        journaalpost_id: postingId,
        posting: { id: postingId, ...posting, code: bankCode, sequence: bankSequence },
      });
    }

    if (bewaar_commissie_standaard) {
      await connection.execute(
        `INSERT INTO platform_commissies (externe_id, commissie_percentage)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE commissie_percentage = VALUES(commissie_percentage)`,
        [customerId, commissionRate],
      );
    }

    const invoiceLines = [
      {
        omschrijving: omschrijving.trim(),
        rekeningcode: "TOUR",
        netto_bedrag: tourPriceCents / 100,
        btw_percentage: 0,
        btw_bedrag: 0,
        aantal: 1,
        eenheid: "",
        stukprijs: tourPriceCents / 100,
      },
      {
        omschrijving: `Commissie (${commissionRate}%) — ${omschrijving.trim()}`.slice(0, 255),
        rekeningcode: "TOUR",
        netto_bedrag: -commissionCents / 100,
        btw_percentage: 0,
        btw_bedrag: 0,
        aantal: 1,
        eenheid: "",
        stukprijs: -commissionCents / 100,
      },
    ];
    const invoicePosting = {
      number: `VF-${factuurnummer}`,
      date: factuurdatum,
      description: omschrijving.trim().slice(0, 255),
      reference: factuurnummer,
      lines: [
        {
          accountId: Number(debtor.id),
          accountCode: debtor.rekeningcode,
          externalId: customerId,
          description: `Platformafrekening ${factuurnummer}`,
          debit: invoiceTotalCents / 100,
          credit: 0,
        },
        {
          accountId: Number(tourAccount.id),
          accountCode: tourAccount.rekeningcode,
          description: omschrijving.trim(),
          debit: 0,
          credit: tourPriceCents / 100,
          vatRate: 0,
          vatAmount: 0,
        },
        {
          accountId: Number(tourAccount.id),
          accountCode: tourAccount.rekeningcode,
          description: `Commissie (${commissionRate}%)`.slice(0, 255),
          debit: commissionCents / 100,
          credit: 0,
          vatRate: 0,
          vatAmount: 0,
        },
      ],
    };
    const [invoiceResult] = await connection.execute(
      `INSERT INTO facturen
       (factuurnummer, klant_id, ontvanger_email, factuurdatum, vervaldatum,
        status, subtotaal, btw_totaal, totaal)
       VALUES (?, ?, ?, ?, ?, 'open', ?, 0, ?)`,
      [factuurnummer, customerId, customer.emailadres || null, factuurdatum,
        vervaldatum || null, invoiceTotalCents / 100, invoiceTotalCents / 100],
    );
    const invoiceId = Number(invoiceResult.insertId);
    await insertInvoiceLines(connection, invoiceId, invoiceLines);
    const invoicePostingId = await saveSalesPosting(connection, invoicePosting);
    await connection.execute(
      "UPDATE facturen SET journaalpost_id = ? WHERE id = ?",
      [invoicePostingId, invoiceId],
    );

    const revenueVatLine = vatCents > 0
      ? {
          accountId: Number(vatAccount.id),
          accountCode: vatAccount.rekeningcode,
          description: `Btw over reisbureaumarge ${factuurnummer}`,
          debit: 0,
          credit: vatCents / 100,
        }
      : null;
    const marginPosting = {
      number: `TR-${factuurnummer}-M`,
      date: factuurdatum,
      description: `Reisbureauregeling omzet ${factuurnummer}`.slice(0, 255),
      reference: factuurnummer,
      lines: [
        {
          accountId: Number(tourAccount.id),
          accountCode: tourAccount.rekeningcode,
          description: `Restant na commissie en tourkosten ${factuurnummer}`,
          debit: marginCents / 100,
          credit: 0,
        },
        {
          accountId: Number(revenueAccount.id),
          accountCode: revenueAccount.rekeningcode,
          externalId: revenueAccount.externe_verplicht ? Number(customer.id) : null,
          description: `Omzet reisbureauregeling ${factuurnummer}`,
          debit: 0,
          credit: revenueCents / 100,
          vatRate: 21,
          vatAmount: vatCents / 100,
        },
        ...(revenueVatLine ? [revenueVatLine] : []),
      ],
    };
    const marginPostingId = await saveSalesPosting(connection, marginPosting);

    await connection.execute(
      `INSERT INTO platformtourboekingen
       (factuur_id, commissie_percentage, tourprijs, marge_inclusief_btw,
        omzet_rekening_id, marge_journaalpost_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [invoiceId, commissionRate, tourPriceCents / 100, marginCents / 100,
        revenueAccountId, marginPostingId],
    );
    for (const cost of costRows) {
      await connection.execute(
        `INSERT INTO platformtourkosten
         (factuur_id, regelnummer, omschrijving, bedrag_inclusief_btw,
          tegenrekening_soort, tegenrekening_id, externe_id, banktransactie_id,
          journaalpost_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [invoiceId, cost.regelnummer, cost.omschrijving, cost.bedrag_inclusief_btw,
          cost.tegenrekening_soort, cost.tegenrekening_id, cost.externe_id,
          cost.banktransactie_id, cost.journaalpost_id],
      );
    }

    await connection.commit();
    res.status(201).json({
      invoice: {
        id: invoiceId,
        factuurnummer,
        klant_id: customerId,
        klant_naam: customer.naam,
        ontvanger_email: customer.emailadres || "",
        factuurdatum,
        vervaldatum: vervaldatum || null,
        status: "open",
        totaal: invoiceTotalCents / 100,
        journaalpost_id: invoicePostingId,
        tourprijs: tourPriceCents / 100,
        commissie_percentage: commissionRate,
        platformboeking: true,
        regels: invoiceLines.map((line, index) => ({
          id: null,
          omschrijving: line.omschrijving,
          rekeningcode: "TOUR",
          netto_bedrag: line.netto_bedrag,
          btw_percentage: 0,
          btw_bedrag: 0,
          aantal: 1,
          eenheid: "",
          stukprijs: line.stukprijs,
          vermeld_bedrag: line.netto_bedrag,
        })),
      },
      postings: [
        { id: invoicePostingId, ...invoicePosting, entryMode: "invoice" },
        ...costRows.map(({ posting }) => ({ ...posting, entryMode: "journal" })),
        { id: marginPostingId, ...marginPosting, entryMode: "journal" },
      ],
      banktransactie_ids: costRows
        .map((cost) => cost.banktransactie_id)
        .filter((id) => id !== null),
      marge: {
        bruto_inclusief_btw: marginCents / 100,
        omzet_exclusief_btw: revenueCents / 100,
        btw: vatCents / 100,
        journaalpost_id: marginPostingId,
      },
    });
  } catch (error) {
    await connection.rollback();
    if (error instanceof InvoicePostingError) {
      return res.status(400).json({ fout: error.message });
    }
    if (error instanceof PlatformBookingConflictError) {
      return res.status(409).json({ fout: error.message });
    }
    if (error.code === "ER_NO_SUCH_TABLE") {
      return res.status(503).json({ fout: "Voer eerst migratie 022_reisbureau_platformboekingen.sql uit." });
    }
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ fout: "Er bestaat al een boeking met dit factuurnummer of een gekoppelde bankregel." });
    }
    throw error;
  } finally {
    connection.release();
  }
}));

app.patch("/api/facturen/:id/status", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || req.body?.status !== "open") {
    return res.status(400).json({ fout: "Ongeldige factuur of status." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query(
      "SELECT status FROM facturen WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Factuur niet gevonden." });
    }
    if (rows[0].status === "open") {
      await connection.commit();
      return res.json({ id, status: "open" });
    }
    if (!["draft", "sent"].includes(rows[0].status)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Alleen een concept- of verzonden factuur kan openstaand worden gezet." });
    }
    await connection.execute(
      "UPDATE facturen SET status = 'open', betaaldatum = NULL WHERE id = ?",
      [id],
    );
    await connection.commit();
    res.json({ id, status: "open" });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

class InvoiceMailRequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function invoiceMailPdf(connection, id, confirmed, createdAt, isReminder = false) {
  const [[invoice]] = await connection.query(
    `SELECT f.id, f.factuurnummer, f.klant_id, f.factuurdatum, f.vervaldatum,
              f.status, f.betaaldatum, f.totaal, f.gereconstrueerd,
              e.naam, e.adres1, e.adres2, e.postcode, e.plaats, e.land_code
       FROM facturen f JOIN externen e ON e.id = f.klant_id
       WHERE f.id = ? FOR UPDATE`,
    [id],
  );
  if (!invoice) throw new InvoiceMailRequestError(404, "Factuur niet gevonden.");
  if (await isPlatformTourBookingInvoice(connection, id)) {
    throw new InvoiceMailRequestError(409, "Een interne platformboeking kan niet worden verzonden.");
  }
  if (invoice.status === "paid") {
    throw new InvoiceMailRequestError(409, "Een betaalde factuur kan hier niet worden verzonden.");
  }
  if (invoice.gereconstrueerd && confirmed !== true) {
    throw new InvoiceMailRequestError(400, "Bevestig dat je een gereconstrueerd overzicht wilt verzenden.");
  }
  const [[company]] = await connection.query(
    `SELECT bedrijfsnaam, iban, kvk_nummer, btw_nummer, telefoon, emailadres, website,
              straat, huisnummer, postcode, plaats, land, bedrijfslogo
       FROM bedrijfsgegevens WHERE id = 1`,
  );
  if (!company?.bedrijfsnaam?.trim()) {
    throw new InvoiceMailRequestError(400, "Vul eerst de bedrijfsnaam in bij Instellingen.");
  }
  const [rows] = await connection.query(
    `SELECT omschrijving, aantal, eenheid, stukprijs, netto_bedrag, btw_percentage,
              btw_bedrag, vermeld_bedrag
       FROM factuurregels WHERE factuur_id = ? ORDER BY regelnummer`,
    [id],
  );
  if (!rows.length) throw new InvoiceMailRequestError(409, "De factuur bevat geen factuurregels.");
  const pdfInvoice = {
    number: invoice.factuurnummer,
    dateIso: String(invoice.factuurdatum).slice(0, 10),
    dueIso: invoice.vervaldatum ? String(invoice.vervaldatum).slice(0, 10) : null,
    isReconstructed: Boolean(invoice.gereconstrueerd),
    statusCode: invoice.status,
    paymentDate: invoice.betaaldatum ? String(invoice.betaaldatum).slice(0, 10) : null,
    amount: invoice.totaal,
    lines: rows.map((line) => ({
      description: line.omschrijving,
      quantity: line.aantal,
      unit: line.eenheid,
      unitPrice: line.stukprijs,
      netAmount: line.netto_bedrag,
      vatRate: line.btw_percentage,
      vatAmount: line.btw_bedrag,
      total: line.vermeld_bedrag ??
        (line.netto_bedrag != null && line.btw_bedrag != null
          ? Number(line.netto_bedrag) + Number(line.btw_bedrag) : null),
    })),
  };
  let pdf;
  try {
    pdf = await createInvoicePdf({ invoice: pdfInvoice, customer: invoice, company, createdAt, isReminder });
  } catch (error) {
    console.error("Factuur-PDF maken mislukt:", error.message);
    throw new InvoiceMailRequestError(422, "De factuur-PDF kon niet worden gemaakt. Controleer het bedrijfslogo en de factuurgegevens.");
  }
  return { pdf, invoice, company };
}

app.post("/api/facturen/:id/mail-pdf", asyncRoute(async (req, res) => {
  if (!allowedMailOrigin(req.get("Origin"))) {
    return res.status(403).json({ fout: "E-mail verzenden vanaf deze website is niet toegestaan." });
  }
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 ||
      (req.body?.herinnering !== undefined && typeof req.body.herinnering !== "boolean")) {
    return res.status(400).json({ fout: "Ongeldige factuur." });
  }
  const connection = await pool.getConnection();
  let transaction = false;
  let destroyed = false;
  try {
    await connection.beginTransaction();
    transaction = true;
    const createdAt = new Date();
    const { pdf, invoice } = await invoiceMailPdf(connection, id, req.body?.bevestig_reconstructie, createdAt, req.body?.herinnering === true);
    await connection.commit();
    transaction = false;
    res.set({
      "Cache-Control": "no-store",
      "Content-Type": "application/pdf",
      "X-Factuur-Pdf-Hash": createHash("sha256").update(pdf).digest("hex"),
      "X-Factuur-Pdf-Datum": createdAt.toISOString(),
      "X-Factuur-Pdf-Naam": invoicePdfFilename(invoice.factuurnummer),
    }).send(pdf);
  } catch (error) {
    if (transaction) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Terugdraaien na voorbereiden factuurmail mislukt:", rollbackError.code || rollbackError.message);
        connection.destroy();
        destroyed = true;
      }
    }
    if (error instanceof InvoiceMailRequestError) return res.status(error.status).json({ fout: error.message });
    throw error;
  } finally {
    if (!destroyed) connection.release();
  }
}));

app.post("/api/facturen/:id/verzenden", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const { ontvanger, onderwerp, bericht, bevestig_reconstructie, pdf_hash, pdf_datum, bijlagen = [], herinnering = false, herinnering_openstaand_cent } = req.body ?? {};
  const createdAt = typeof pdf_datum === "string" ? new Date(pdf_datum) : new Date(NaN);
  if (!Number.isSafeInteger(id) || id < 1 ||
      typeof ontvanger !== "string" || !validRecipient(ontvanger.trim()) ||
      typeof onderwerp !== "string" || !onderwerp.trim() || onderwerp.length > 200 || /[\r\n]/.test(onderwerp) ||
      typeof bericht !== "string" || !bericht.trim() || bericht.length > 10000 ||
      typeof herinnering !== "boolean" ||
      (herinnering
        ? !Number.isSafeInteger(herinnering_openstaand_cent) || herinnering_openstaand_cent <= 0
        : herinnering_openstaand_cent !== undefined) ||
      typeof pdf_hash !== "string" || !/^[a-f0-9]{64}$/.test(pdf_hash) ||
      !Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== pdf_datum) {
    return res.status(400).json({ fout: "Controleer het e-mailadres, onderwerp, bericht en de gedownloade PDF." });
  }
  let attachments;
  try {
    attachments = parseMailAttachments(bijlagen);
  } catch (error) {
    if (error instanceof MailAttachmentError) return res.status(400).json({ fout: error.message });
    throw error;
  }
  const connection = await pool.getConnection();
  const lockName = `houdboek-mail:${createHash("sha256").update(process.env.DB_NAME || "houdboek").digest("hex").slice(0, 24)}:${id}`;
  let locked = false;
  let transaction = false;
  let accepted = false;
  let destroyed = false;
  try {
    const [[lock]] = await connection.query("SELECT GET_LOCK(?, 0) AS verkregen", [lockName]);
    if (Number(lock.verkregen) !== 1) {
      throw new InvoiceMailRequestError(409, "Deze factuur wordt al verzonden. Wacht tot de verzending is afgerond.");
    }
    locked = true;
    await connection.beginTransaction();
    transaction = true;
    const { pdf, invoice, company } = await invoiceMailPdf(connection, id, bevestig_reconstructie, createdAt, herinnering);
    if (herinnering) {
      const settlementInvoiceRow = await settlementInvoice(connection, "verkoop", id);
      const settlement = await invoiceSettlementData(connection, "verkoop", settlementInvoiceRow);
      if (amountToCents(settlement.openstaand) !== herinnering_openstaand_cent) {
        throw new InvoiceMailRequestError(409, "Het openstaande bedrag is gewijzigd. Open de herinnering opnieuw en controleer het bedrag.");
      }
    }
    if (createHash("sha256").update(pdf).digest("hex") !== pdf_hash) {
      throw new InvoiceMailRequestError(409, "De factuurgegevens zijn gewijzigd. Download de nieuwe PDF en probeer opnieuw.");
    }
    await sendInvoiceMail({
      recipient: ontvanger.trim(),
      subject: onderwerp.trim(),
      text: bericht,
      pdf,
      invoiceNumber: invoice.factuurnummer,
      attachments,
      logo: await logoPng(company.bedrijfslogo, { width: 120, height: 60 }),
      website: company.website,
      companyName: company.bedrijfsnaam,
    });
    accepted = true;
    const status = ["draft", "sent"].includes(invoice.status) ? "open" : invoice.status;
    await connection.execute(
      "UPDATE facturen SET status = ?, ontvanger_email = ? WHERE id = ?",
      [status, ontvanger.trim(), id],
    );
    await connection.commit();
    transaction = false;
    res.json({ id, status, ontvanger: ontvanger.trim() });
  } catch (error) {
    if (transaction) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Terugdraaien na factuurmail mislukt:", rollbackError.code || rollbackError.message);
        connection.destroy();
        destroyed = true;
      }
    }
    if (accepted) {
      console.error("Factuurmail geaccepteerd, administratie bijwerken mislukt:", error.code || error.message);
      return res.status(500).json({ fout: "De SMTP-server heeft de e-mail geaccepteerd, maar het bijwerken van de factuur is onzeker. Vernieuw en controleer de status; verstuur niet zomaar opnieuw.", verzenduitkomst_onzeker: true });
    }
    if (error instanceof InvoiceMailRequestError) return res.status(error.status).json({ fout: error.message });
    if (error instanceof MailSignatureError) return res.status(422).json({ fout: error.message, verzenduitkomst_onzeker: false });
    if (error instanceof MailConfigurationError) {
      return res.status(503).json({ fout: error.message, verzenduitkomst_onzeker: false });
    }
    if (error instanceof MailDeliveryError) {
      return res.status(502).json({ fout: error.message, verzenduitkomst_onzeker: error.uncertain });
    }
    throw error;
  } finally {
    if (locked && !destroyed) {
      try {
        const [[release]] = await connection.query("SELECT RELEASE_LOCK(?) AS vrijgegeven", [lockName]);
        if (Number(release.vrijgegeven) !== 1) throw new Error("Verzendvergrendeling niet vrijgegeven.");
      } catch (error) {
        console.error("Factuurmailvergrendeling vrijgeven mislukt:", error.code || error.message);
        connection.destroy();
        destroyed = true;
      }
    }
    if (!destroyed) connection.release();
  }
}));

app.post("/api/facturen", asyncRoute(async (req, res) => {
  const {
    factuurnummer,
    klant_id,
    ontvanger_email,
    factuurdatum,
    vervaldatum,
    status = "draft",
    subtotaal,
    btw_totaal,
    totaal,
    regels = [],
  } = req.body;
  if (!factuurnummer || !klant_id || !validDate(factuurdatum) ||
      (vervaldatum != null && vervaldatum !== "" && !validDate(vervaldatum))) {
    return res.status(400).json({ fout: "Vul een factuurnummer, klant en geldige factuur- en vervaldatum in." });
  }
  if (!hasValidInvoiceLines(regels)) {
    return res.status(400).json({ fout: "Controleer de rekening, het aantal, de eenheid en de prijs van elke factuurregel." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [factuurdatum], req.get("X-Actief-Boekjaar"));
    const [settings] = await connection.query(
      "SELECT start_factuurnummer FROM boekhoudinstellingen WHERE id = 1 FOR UPDATE",
    );
    if (settings.length !== 1) {
      await connection.rollback();
      return res.status(409).json({ fout: "De instellingen voor factuurnummering ontbreken." });
    }
    const [existingInvoices] = await connection.query(
      "SELECT factuurnummer FROM facturen FOR UPDATE",
    );
    const [existingReferences] = await connection.query(
      `SELECT j.referentie FROM journaalposten j
       LEFT JOIN inkoopfacturen i ON i.journaalpost_id = j.id
       WHERE j.referentie IS NOT NULL AND i.id IS NULL FOR UPDATE`,
    );
    let expectedNumber;
    try {
      expectedNumber = nextInvoiceNumber(factuurdatum, settings[0].start_factuurnummer, [
        ...existingInvoices.map((invoice) => invoice.factuurnummer),
        ...existingReferences.map((entry) => entry.referentie),
      ]);
    } catch (error) {
      await connection.rollback();
      return res.status(400).json({ fout: error.message });
    }
    if (factuurnummer !== expectedNumber) {
      await connection.rollback();
      return res.status(409).json({
        fout: `Het volgende factuurnummer is ${expectedNumber}. Vernieuw de pagina en probeer opnieuw.`,
      });
    }
    const posting = await prepareSalesPosting(connection, req.body);
    const [result] = await connection.execute(
      `INSERT INTO facturen
       (factuurnummer, klant_id, ontvanger_email, factuurdatum, vervaldatum, status, subtotaal, btw_totaal, totaal)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [factuurnummer, klant_id, ontvanger_email || null, factuurdatum, vervaldatum || null,
       status, subtotaal || 0, btw_totaal || 0, totaal || 0],
    );
    await insertInvoiceLines(connection, result.insertId, regels);
    const postingId = await saveSalesPosting(connection, posting);
    await connection.execute(
      "UPDATE facturen SET journaalpost_id = ? WHERE id = ?",
      [postingId, result.insertId],
    );
    await connection.commit();
    res.status(201).json({ id: result.insertId, factuurnummer, journaalpost_id: postingId });
  } catch (error) {
    await connection.rollback();
    if (error instanceof InvoicePostingError) {
      return res.status(400).json({ fout: error.message });
    }
    if (error.code === "ER_DUP_ENTRY") {
      res.status(409).json({ fout: "Dit factuurnummer bestaat al." });
      return;
    }
    throw error;
  } finally {
    connection.release();
  }
}));

app.patch("/api/facturen/:id", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const {
    factuurnummer,
    klant_id,
    ontvanger_email,
    factuurdatum,
    vervaldatum,
    status,
    subtotaal,
    btw_totaal,
    totaal,
    regels,
  } = req.body;
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ fout: "Ongeldig factuurnummer." });
  }
  if (typeof factuurnummer !== "string" || !factuurnummer.trim() ||
      factuurnummer !== factuurnummer.trim() || !klant_id || !validDate(factuurdatum) ||
      (vervaldatum != null && vervaldatum !== "" && !validDate(vervaldatum))) {
    return res.status(400).json({ fout: "Vul een factuurnummer, klant en geldige factuur- en vervaldatum in." });
  }
  if (!hasValidInvoiceLines(regels)) {
    return res.status(400).json({ fout: "Controleer de rekening, het aantal, de eenheid en de prijs van elke factuurregel." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [factuurdatum], req.get("X-Actief-Boekjaar"));
    const [existingInvoices] = await connection.query(
      "SELECT id, factuurnummer, klant_id, factuurdatum, totaal, status, gereconstrueerd, journaalpost_id FROM facturen WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!existingInvoices.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Factuur niet gevonden." });
    }
    if (await isPlatformTourBookingInvoice(connection, id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Een interne platformboeking kan alleen via de platformtourboeking worden aangepast." });
    }
    const existingInvoice = existingInvoices[0];
    await assertActiveFiscalYear(connection, [String(existingInvoice.factuurdatum).slice(0, 10)], req.get("X-Actief-Boekjaar"));
    const numberChanged = existingInvoice.factuurnummer !== factuurnummer;
    if (status !== undefined && status !== existingInvoice.status) {
      await connection.rollback();
      return res.status(409).json({ fout: "De factuurstatus is gewijzigd. Ververs de pagina en probeer opnieuw." });
    }
    if (numberChanged && existingInvoice.status !== "draft") {
      await connection.rollback();
      return res.status(409).json({ fout: "Alleen het nummer van een conceptfactuur kan worden gewijzigd." });
    }
    if (numberChanged && (factuurnummer.length > 27 || /[\s,;/|]/.test(factuurnummer))) {
      await connection.rollback();
      return res.status(400).json({ fout: "Het factuurnummer mag maximaal 27 tekens bevatten, zonder spaties, komma's, puntkomma's, schuine strepen of verticale strepen." });
    }
    if (existingInvoices[0].status === "paid" ||
        await invoiceHasJournalSettlements(connection, "verkoop", id) ||
        (existingInvoices[0].journaalpost_id !== null &&
          await postingHasInvoiceSettlements(connection, existingInvoices[0].journaalpost_id)) ||
        await otherPostingReferencesInvoice(connection, existingInvoice.factuurnummer, existingInvoice.journaalpost_id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Ontkoppel eerst betalingen en journaalpostafboekingen voordat je de factuur aanpast." });
    }
    if (numberChanged && await otherPostingReferencesInvoice(connection, factuurnummer, existingInvoice.journaalpost_id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Het nieuwe factuurnummer wordt al gebruikt als verwijzing in een andere journaalpost." });
    }
    if (existingInvoices[0].gereconstrueerd && existingInvoices[0].status === "unknown") {
      await connection.rollback();
      return res.status(409).json({ fout: "De betaalstatus van deze factuur is onbekend; financieel aanpassen is niet veilig." });
    }
    if (existingInvoices[0].journaalpost_id !== null) {
      const [otherSources] = await connection.query(
        `SELECT id FROM banktransacties WHERE journaalpost_id = ?
         UNION ALL SELECT id FROM inkoopfacturen WHERE journaalpost_id = ?
         UNION ALL SELECT id FROM facturen WHERE journaalpost_id = ? AND id <> ? LIMIT 1`,
        [existingInvoices[0].journaalpost_id, existingInvoices[0].journaalpost_id,
          existingInvoices[0].journaalpost_id, id],
      );
      if (otherSources.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "De journaalpost is ook aan een andere bron gekoppeld en kan niet veilig worden aangepast." });
      }
    }
    const posting = await prepareSalesPosting(connection, req.body);
    let linkedPostingId = existingInvoices[0].journaalpost_id;
    if (linkedPostingId !== null && !existingInvoices[0].gereconstrueerd) {
      const [linkedPostings] = await connection.query(
        "SELECT id FROM journaalposten WHERE id = ? FOR UPDATE",
        [linkedPostingId],
      );
      if (!linkedPostings.length) linkedPostingId = null;
    }
    if (existingInvoices[0].gereconstrueerd) {
      if (linkedPostingId === null) {
        throw new InvoicePostingError("De oorspronkelijke journaalpost ontbreekt.");
      }
      const [[originalPosting]] = await connection.query(
        "SELECT boeknummer, omschrijving, referentie FROM journaalposten WHERE id = ? FOR UPDATE",
        [linkedPostingId],
      );
      if (!originalPosting) throw new InvoicePostingError("De oorspronkelijke journaalpost ontbreekt.");
      const [originalLines] = await connection.query(
        `SELECT gr.rekeningcode, jr.externe_id, jr.debet_bedrag, jr.credit_bedrag,
                jr.btw_percentage, jr.btw_bedrag, jr.omschrijving
         FROM journaalregels jr JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
         WHERE jr.journaalpost_id = ? ORDER BY jr.regelnummer FOR UPDATE`,
        [linkedPostingId],
      );
      const [originalInvoiceLines] = await connection.query(
        `SELECT gr.rekeningcode, fr.netto_bedrag, fr.btw_percentage, fr.btw_bedrag
         FROM factuurregels fr JOIN grootboekrekeningen gr ON gr.id = fr.grootboekrekening_id
         WHERE fr.factuur_id = ? ORDER BY fr.regelnummer`,
        [id],
      );
      const generatedPosting = matchesInvoicePosting({
        number: existingInvoice.factuurnummer,
        customerId: existingInvoice.klant_id,
        amount: existingInvoice.totaal,
        lines: originalInvoiceLines.map((line) => ({
          account: line.rekeningcode,
          netAmount: line.netto_bedrag,
          vatRate: line.btw_percentage,
          vatAmount: line.btw_bedrag,
        })),
      }, {
        reference: originalPosting.referentie,
        lines: originalLines.map((line) => ({
          account: line.rekeningcode,
          externalId: line.externe_id,
          debit: line.debet_bedrag,
          credit: line.credit_bedrag,
          vatRate: line.btw_percentage,
          vatAmount: line.btw_bedrag,
          description: line.omschrijving,
        })),
      });
      const cents = (value) => Math.round(Number(value) * 100);
      const originalTotal = cents(existingInvoices[0].totaal);
      const isCredit = originalTotal < 0;
      const externalLines = originalLines.filter((line) =>
        Number(line.externe_id) === Number(existingInvoices[0].klant_id) &&
        cents(line[isCredit ? "credit_bedrag" : "debet_bedrag"]) !== 0,
      );
      const receivableAmount = externalLines.length === 1
        ? cents(externalLines[0][isCredit ? "credit_bedrag" : "debet_bedrag"])
        : 0;
      const counterpartAmount = originalLines.reduce(
        (sum, line) => sum + cents(line[isCredit ? "debet_bedrag" : "credit_bedrag"]),
        0,
      );
      if (!generatedPosting && (!Number.isSafeInteger(originalTotal) || originalTotal === 0 ||
          externalLines.length !== 1 ||
          receivableAmount !== Math.abs(originalTotal) ||
          originalLines.some((line) => cents(line.debet_bedrag) < 0 || cents(line.credit_bedrag) < 0 ||
            (cents(line.debet_bedrag) > 0 && cents(line.credit_bedrag) > 0) ||
            (line.externe_id && line !== externalLines[0])) ||
          counterpartAmount !== Math.abs(originalTotal))) {
        await connection.rollback();
        return res.status(409).json({
          fout: "De oorspronkelijke journaalpost bevat meer dan deze factuur of sluit niet aan op het factuurtotaal. Financieel aanpassen is daarom niet veilig.",
        });
      }
      posting.number = originalPosting.boeknummer;
      posting.description = originalPosting.omschrijving;
    }
    const postingId = await saveSalesPosting(connection, posting, linkedPostingId);

    await connection.execute(
      `UPDATE facturen
       SET factuurnummer = ?, klant_id = ?, ontvanger_email = ?,
           factuurdatum = ?, vervaldatum = ?, subtotaal = ?,
           btw_totaal = ?, totaal = ?, journaalpost_id = ?
       WHERE id = ?`,
      [
        factuurnummer,
        klant_id,
        ontvanger_email || null,
        factuurdatum,
        vervaldatum || null,
        subtotaal || 0,
        btw_totaal || 0,
        totaal || 0,
        postingId,
        id,
      ],
    );
    await connection.execute(
      "DELETE FROM factuurregels WHERE factuur_id = ?",
      [id],
    );
    await insertInvoiceLines(connection, id, regels);
    const [savedLines] = await connection.query(
      "SELECT id FROM factuurregels WHERE factuur_id = ? ORDER BY regelnummer", [id],
    );
    await connection.commit();
    res.json({ id, factuurnummer, journaalpost_id: postingId, regel_ids: savedLines.map((line) => line.id) });
  } catch (error) {
    await connection.rollback();
    if (error instanceof InvoicePostingError) {
      return res.status(400).json({ fout: error.message });
    }
    if (error.code === "ER_DUP_ENTRY") {
      res.status(409).json({ fout: "Dit factuurnummer bestaat al." });
      return;
    }
    throw error;
  } finally {
    connection.release();
  }
}));

app.patch("/api/facturen/:id/reconstructiegegevens", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const { ontvanger_email, vervaldatum, regels } = req.body;
  if (!Number.isSafeInteger(id) || id < 1 ||
      typeof ontvanger_email !== "string" || ontvanger_email.length > 255 ||
      (vervaldatum !== null && !validDate(vervaldatum)) ||
      !Array.isArray(regels) || !regels.length || regels.length > 100 ||
      regels.some((line) => !Number.isSafeInteger(line?.id) || line.id < 1 ||
        typeof line.omschrijving !== "string" || !line.omschrijving.trim() || line.omschrijving.length > 255) ||
      new Set(regels.map((line) => line.id)).size !== regels.length) {
    return res.status(400).json({ fout: "Controleer de vervaldatum, het e-mailadres en de omschrijvingen." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[invoice]] = await connection.query(
      "SELECT id, gereconstrueerd FROM facturen WHERE id = ? FOR UPDATE", [id],
    );
    if (!invoice || !invoice.gereconstrueerd) {
      await connection.rollback();
      return res.status(404).json({ fout: "Gereconstrueerde factuur niet gevonden." });
    }
    const [existingLines] = await connection.query(
      "SELECT id FROM factuurregels WHERE factuur_id = ? FOR UPDATE", [id],
    );
    const lineIds = new Set(existingLines.map((line) => Number(line.id)));
    if (lineIds.size !== regels.length || regels.some((line) => !lineIds.has(line.id))) {
      await connection.rollback();
      return res.status(409).json({ fout: "De factuurregels zijn gewijzigd. Ververs de pagina en probeer opnieuw." });
    }
    await connection.execute(
      "UPDATE facturen SET ontvanger_email = ?, vervaldatum = ? WHERE id = ?",
      [ontvanger_email.trim() || null, vervaldatum, id],
    );
    for (const line of regels) {
      await connection.execute(
        "UPDATE factuurregels SET omschrijving = ? WHERE id = ? AND factuur_id = ?",
        [line.omschrijving.trim(), line.id, id],
      );
    }
    await connection.commit();
    res.json({ id });
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

async function otherPostingReferencesInvoice(connection, number, excludedPostingIds) {
  const excludedIds = new Set(
    (Array.isArray(excludedPostingIds) ? excludedPostingIds : [excludedPostingIds])
      .filter((id) => id !== null && id !== undefined)
      .map(Number),
  );
  const [rows] = await connection.query(
    "SELECT id, referentie FROM journaalposten WHERE referentie IS NOT NULL FOR UPDATE",
  );
  return rows.some((row) =>
    !excludedIds.has(Number(row.id)) &&
    referenceCandidates(row.referentie).some((candidate) =>
      candidate.toLocaleLowerCase("nl-NL") === number.toLocaleLowerCase("nl-NL")),
  );
}

app.delete("/api/facturen/:id", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ fout: "Ongeldige factuur." });
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    const [rows] = await connection.query(
      "SELECT factuurnummer, factuurdatum, status, gereconstrueerd, journaalpost_id FROM facturen WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Factuur niet gevonden." });
    }
    const invoice = rows[0];
    await assertActiveFiscalYear(connection, [String(invoice.factuurdatum).slice(0, 10)]);
    const isPlatformBooking = await isPlatformTourBookingInvoice(connection, id);
    if (invoice.gereconstrueerd || invoice.status === "paid") {
      await connection.rollback();
      return res.status(409).json({ fout: "Een gereconstrueerde of betaalde factuur kan niet worden verwijderd." });
    }
    if (await invoiceHasJournalSettlements(connection, "verkoop", id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Ontkoppel eerst de journaalpostafboekingen voordat je de factuur verwijdert." });
    }
    if (invoice.journaalpost_id !== null &&
        await postingHasInvoiceSettlements(connection, invoice.journaalpost_id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "De factuurjournaalpost wordt als afboeking gebruikt en kan niet worden verwijderd." });
    }
    if (isPlatformBooking) {
      if (!await tableExists(connection, "platformtourkosten")) {
        await connection.rollback();
        return res.status(503).json({ fout: "De platformboekingstabellen zijn niet volledig beschikbaar; controleer migratie 022." });
      }
      const [[booking]] = await connection.query(
        `SELECT marge_journaalpost_id FROM platformtourboekingen
         WHERE factuur_id = ? FOR UPDATE`,
        [id],
      );
      if (!booking) {
        await connection.rollback();
        return res.status(409).json({ fout: "De platformboeking is onvolledig en kan niet veilig worden verwijderd." });
      }
      const [costRows] = await connection.query(
        `SELECT banktransactie_id, journaalpost_id
         FROM platformtourkosten WHERE factuur_id = ? FOR UPDATE`,
        [id],
      );
      const postingIds = [...new Set([
        invoice.journaalpost_id,
        booking.marge_journaalpost_id,
        ...costRows.map((cost) => cost.journaalpost_id),
      ].filter((postingId) => postingId !== null).map(Number))];
      if (postingIds.length) {
        const [postings] = await connection.query(
          "SELECT boekdatum FROM journaalposten WHERE id IN (?) FOR UPDATE",
          [postingIds],
        );
        await assertActiveFiscalYear(connection, postings.map((posting) => String(posting.boekdatum).slice(0, 10)));
      }
      if (await otherPostingReferencesInvoice(connection, invoice.factuurnummer, postingIds)) {
        await connection.rollback();
        return res.status(409).json({ fout: "Aan deze platformboeking is een andere journaalpost gekoppeld; verwijder eerst die koppeling." });
      }

      const postingPlaceholders = postingIds.map(() => "?").join(", ");
      const [purchaseSources] = await connection.query(
        `SELECT id FROM inkoopfacturen WHERE journaalpost_id IN (${postingPlaceholders}) LIMIT 1`,
        postingIds,
      );
      if (purchaseSources.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "Een journaalpost van deze platformboeking is ook aan een inkoopfactuur gekoppeld." });
      }

      const expectedBankPostings = new Map(
        costRows
          .filter((cost) => cost.banktransactie_id !== null)
          .map((cost) => [Number(cost.banktransactie_id), Number(cost.journaalpost_id)]),
      );
      const expectedBankIds = [...expectedBankPostings.keys()];
      let bankRows = [];
      if (expectedBankIds.length) {
        const bankPlaceholders = expectedBankIds.map(() => "?").join(", ");
        [bankRows] = await connection.query(
          `SELECT id, status, journaalpost_id FROM banktransacties
           WHERE id IN (${bankPlaceholders}) FOR UPDATE`,
          expectedBankIds,
        );
      }
      const [linkedBankRows] = await connection.query(
        `SELECT id, status, journaalpost_id FROM banktransacties
         WHERE journaalpost_id IN (${postingPlaceholders}) FOR UPDATE`,
        postingIds,
      );
      if (bankRows.length !== expectedBankPostings.size ||
          bankRows.some((bank) => bank.status !== "geboekt" ||
            Number(bank.journaalpost_id) !== expectedBankPostings.get(Number(bank.id))) ||
          linkedBankRows.length !== expectedBankPostings.size ||
          linkedBankRows.some((bank) =>
            expectedBankPostings.get(Number(bank.id)) !== Number(bank.journaalpost_id))) {
        await connection.rollback();
        return res.status(409).json({ fout: "Een gekoppelde bankregel wijkt af van de platformboeking; verwijderen is niet veilig." });
      }

      if (expectedBankIds.length) {
        const bankPlaceholders = expectedBankIds.map(() => "?").join(", ");
        const [resetBankRows] = await connection.execute(
          `UPDATE banktransacties
           SET status = 'nieuw', journaalpost_id = NULL,
               grootboekrekening_code = NULL, boekcode = NULL, regelnummer = NULL
           WHERE id IN (${bankPlaceholders})`,
          expectedBankIds,
        );
        if (resetBankRows.affectedRows !== expectedBankIds.length) {
          await connection.rollback();
          return res.status(409).json({ fout: "Niet alle gekoppelde bankregels konden worden vrijgegeven." });
        }
      }

      await connection.execute("DELETE FROM platformtourkosten WHERE factuur_id = ?", [id]);
      await connection.execute("DELETE FROM platformtourboekingen WHERE factuur_id = ?", [id]);
      await connection.execute("DELETE FROM factuurregels WHERE factuur_id = ?", [id]);
      await connection.execute("DELETE FROM facturen WHERE id = ?", [id]);
      await connection.execute(
        `DELETE FROM journaalregels WHERE journaalpost_id IN (${postingPlaceholders})`,
        postingIds,
      );
      await connection.execute(
        `DELETE FROM journaalposten WHERE id IN (${postingPlaceholders})`,
        postingIds,
      );
    } else {
      if (await otherPostingReferencesInvoice(connection, invoice.factuurnummer, invoice.journaalpost_id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "Aan deze factuur is een andere journaalpost gekoppeld; verwijder eerst die koppeling." });
      }
      if (invoice.journaalpost_id !== null) {
        const [otherSources] = await connection.query(
          `SELECT id FROM banktransacties WHERE journaalpost_id = ?
           UNION ALL SELECT id FROM inkoopfacturen WHERE journaalpost_id = ? LIMIT 1`,
          [invoice.journaalpost_id, invoice.journaalpost_id],
        );
        if (otherSources.length) {
          await connection.rollback();
          return res.status(409).json({ fout: "De journaalpost is ook aan een andere bron gekoppeld." });
        }
      } else {
        const [unlinked] = await connection.query(
          "SELECT id FROM journaalposten WHERE boeknummer = ?",
          [`VF-${invoice.factuurnummer}`],
        );
        if (unlinked.length) {
          await connection.rollback();
          return res.status(409).json({ fout: "Er bestaat een niet-gekoppelde journaalpost voor deze factuur." });
        }
      }
      await connection.execute("DELETE FROM factuurregels WHERE factuur_id = ?", [id]);
      await connection.execute("DELETE FROM facturen WHERE id = ?", [id]);
      if (invoice.journaalpost_id !== null) {
        await connection.execute("DELETE FROM journaalregels WHERE journaalpost_id = ?", [invoice.journaalpost_id]);
        await connection.execute("DELETE FROM journaalposten WHERE id = ?", [invoice.journaalpost_id]);
      }
    }
    await connection.commit();
    res.status(204).end();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

function bankPostingMatches(regels, amount, bankAccountCode) {
  if (typeof bankAccountCode !== "string" || !bankAccountCode.trim()) return false;
  const bankLines = regels.filter((regel) => regel.rekeningcode === bankAccountCode);
  if (!bankLines.length) return false;
  const debit = bankLines.reduce((sum, regel) => sum + Number(regel.debet_bedrag), 0);
  const credit = bankLines.reduce((sum, regel) => sum + Number(regel.credit_bedrag), 0);
  const cents = (value) => Math.round(value * 100);
  const expectedCents = cents(Math.abs(Number(amount)));
  return Number(amount) > 0
    ? cents(debit) === expectedCents && cents(credit) === 0
    : cents(credit) === expectedCents && cents(debit) === 0;
}

async function reconstructedInvoiceForPosting(connection, id) {
  const [rows] = await connection.query(
    `SELECT f.id FROM facturen f
     JOIN journaalposten j ON j.id = ?
     WHERE f.gereconstrueerd = 1
       AND (f.journaalpost_id = j.id OR
         (f.factuurnummer = j.referentie AND j.boekcode REGEXP '^D[0-9]+$'))
     LIMIT 1`,
    [id],
  );
  return rows.length > 0;
}

async function salesInvoiceForPosting(connection, id) {
  const [rows] = await connection.query(
    "SELECT id FROM facturen WHERE journaalpost_id = ? AND gereconstrueerd = 0 LIMIT 1",
    [id],
  );
  return rows.length > 0;
}

async function invoiceReferenceExists(connection, reference) {
  if (!reference) return false;
  const candidates = referenceCandidates(reference);
  const placeholders = candidates.map(() => "?").join(", ");
  const [rows] = await connection.query(
    `SELECT id FROM facturen WHERE factuurnummer IN (${placeholders})
     UNION ALL SELECT id FROM inkoopfacturen WHERE factuurnummer IN (${placeholders}) LIMIT 1`,
    [...candidates, ...candidates],
  );
  return rows.length > 0;
}

async function saveJournalEntry(req, res) {
  const { boekdatum, boeknummer, omschrijving, regels } = req.body;
  const hasReferentie = Object.hasOwn(req.body, "referentie");
  const referentie = req.body.referentie;
  const hasBoekcode = Object.hasOwn(req.body, "boekcode");
  const boekcode = req.body.boekcode;
  const editing = req.method === "PATCH";
  const id = editing ? Number(req.params.id) : null;
  const sourceBankId = req.params.bankId === undefined ? null : Number(req.params.bankId);
  const bankTransactieId =
    req.body.banktransactie_id === undefined || req.body.banktransactie_id === null
      ? null
      : Number(req.body.banktransactie_id);
  const bankAccountCode =
    typeof req.body.bank_rekeningcode === "string"
      ? req.body.bank_rekeningcode.trim()
      : "";
  if (editing && (!Number.isSafeInteger(id) || id < 1)) {
    return res.status(400).json({ fout: "Ongeldig transactienummer." });
  }
  if (sourceBankId !== null && (!editing || !Number.isSafeInteger(sourceBankId) || sourceBankId < 1)) {
    return res.status(400).json({ fout: "Ongeldige banktransactie-koppeling." });
  }
  if (
    (bankTransactieId !== null &&
      (!Number.isSafeInteger(bankTransactieId) || bankTransactieId < 1 || !bankAccountCode)) ||
    (editing && bankTransactieId !== null)
  ) {
    return res.status(400).json({ fout: "Ongeldige banktransactie-koppeling." });
  }
  if (!validDate(boekdatum) || !boeknummer || !omschrijving) {
    return res.status(400).json({ fout: "Een geldige datum, boeknummer en omschrijving zijn verplicht." });
  }
  if (referentie != null && (typeof referentie !== "string" || referentie.length > 255)) {
    return res.status(400).json({ fout: "De referentie mag maximaal 255 tekens bevatten." });
  }
  if (boekcode != null && (typeof boekcode !== "string" || boekcode.trim().length > 3)) {
    return res.status(400).json({ fout: "De boekcode mag maximaal 3 tekens bevatten." });
  }
  if (yearClosingNumber.test(String(boeknummer).trim())) {
    return res.status(409).json({ fout: "Boeknummers met JAAR- zijn gereserveerd voor de jaarafsluiting." });
  }
  const normalizedReferentie = referentie?.trim() || null;
  const normalizedBoekcode = boekcode?.trim() || null;
  const hasRegelnummer = editing && Object.hasOwn(req.body, "regelnummer");
  const requestedSequence = req.body.regelnummer;
  if (hasRegelnummer && requestedSequence !== null &&
      !(Number.isInteger(requestedSequence) && requestedSequence > 0 && requestedSequence <= 4294967295)) {
    return res.status(400).json({ fout: "Het volgnummer moet een positief geheel getal zijn." });
  }
  if (!Array.isArray(regels) || regels.length < 2 || regels.some((regel) => {
    const debet = Number(regel?.debet_bedrag);
    const credit = Number(regel?.credit_bedrag);
    return (
      typeof regel?.rekeningcode !== "string" ||
      !regel.rekeningcode.trim() ||
      !Number.isFinite(debet) ||
      !Number.isFinite(credit) ||
      debet < 0 ||
      credit < 0 ||
      (debet > 0) === (credit > 0)
    );
  })) {
    return res.status(400).json({ fout: "Vul per regel een rekening en precies één positief debet- of creditbedrag in." });
  }
  if (regels.some((regel) =>
    regel.btw_bedrag != null &&
    (typeof regel.btw_bedrag !== "number" ||
      !Number.isFinite(regel.btw_bedrag) ||
      Math.abs(regel.btw_bedrag) >= 1e13 ||
      Math.abs(regel.btw_bedrag * 100 - Math.round(regel.btw_bedrag * 100)) > 1e-6)
  )) {
    return res.status(400).json({ fout: "Het btw-bedrag per regel moet een geldig bedrag in centen zijn." });
  }
  const debet = regels.reduce((sum, regel) => sum + Number(regel.debet_bedrag), 0);
  const credit = regels.reduce((sum, regel) => sum + Number(regel.credit_bedrag), 0);
  if (Math.round(debet * 100) !== Math.round(credit * 100)) {
    return res.status(400).json({ fout: "Debet en credit zijn niet in balans." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [boekdatum], req.get("X-Actief-Boekjaar"));
    let linkedBankTransaction = null;
    let existingEntry = null;
    if (editing) {
      const [entries] = await connection.query(
        "SELECT id, boekdatum, referentie, boekcode, regelnummer FROM journaalposten WHERE id = ? FOR UPDATE",
        [id],
      );
      if (!entries.length) {
        await connection.rollback();
        return res.status(404).json({ fout: "Transactie niet gevonden." });
      }
      existingEntry = entries[0];
      await assertActiveFiscalYear(connection, [String(existingEntry.boekdatum).slice(0, 10)], req.get("X-Actief-Boekjaar"));
      if (await isYearClosingPosting(connection, id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "De jaarafsluiting kan alleen via 'Definitief ongedaan maken' worden verwijderd." });
      }
      if (await postingHasInvoiceSettlements(connection, id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "Ontkoppel eerst de journaalpostafboekingen voordat je deze journaalpost wijzigt." });
      }
      if (await isPlatformTourPosting(connection, id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "Deze boeking hoort bij een interne platformtourboeking en kan niet los worden aangepast." });
      }
      const [purchaseInvoices] = await connection.query(
        "SELECT id FROM inkoopfacturen WHERE journaalpost_id = ?",
        [id],
      );
      if (purchaseInvoices.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "De boeking van een inkoopfactuur kan niet los worden aangepast." });
      }
      if (await reconstructedInvoiceForPosting(connection, id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "Deze boeking hoort bij een gereconstrueerde factuur en blijft alleen-lezen." });
      }
      if (await salesInvoiceForPosting(connection, id)) {
        await connection.rollback();
        return res.status(409).json({ fout: "Pas deze boeking aan via de gekoppelde verkoopfactuur." });
      }
      const [linkedRows] = await connection.query(
        `SELECT id, boekdatum, bedrag, grootboekrekening_code, boekcode, regelnummer,
                verkoopfactuur_id, inkoopfactuur_id
         FROM banktransacties
         WHERE journaalpost_id = ?
         FOR UPDATE`,
        [id],
      );
      linkedBankTransaction = linkedRows[0] ?? null;
      if (sourceBankId !== null && Number(linkedBankTransaction?.id) !== sourceBankId) {
        await connection.rollback();
        return res.status(409).json({ fout: "De bankregel is niet aan deze boeking gekoppeld." });
      }
      if (linkedBankTransaction && sourceBankId === null) {
        await connection.rollback();
        return res.status(409).json({ fout: "Pas deze boeking aan via de gekoppelde bankregel." });
      }
      if (linkedBankTransaction?.verkoopfactuur_id || linkedBankTransaction?.inkoopfactuur_id ||
          (linkedBankTransaction && await bankHasInvoiceAllocation(connection, linkedBankTransaction.id))) {
        await connection.rollback();
        return res.status(409).json({ fout: "Ontkoppel eerst de bevestigde factuurbetaling voordat je de bankboeking wijzigt." });
      }
      if (linkedBankTransaction && await invoiceReferenceExists(connection, entries[0].referentie)) {
        if (hasReferentie && normalizedReferentie !== entries[0].referentie) {
          await connection.rollback();
          return res.status(409).json({ fout: "Een bestaande factuurverwijzing kan nog niet worden gewijzigd zolang betaalverdeling ontbreekt." });
        }
        const [existingLines] = await connection.query(
          `SELECT gr.rekeningcode, jr.externe_id, jr.debet_bedrag, jr.credit_bedrag,
                  jr.btw_percentage, jr.btw_bedrag
           FROM journaalregels jr
           JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
           WHERE jr.journaalpost_id = ? ORDER BY jr.regelnummer`,
          [id],
        );
        if (!sameFinancialJournalLines(existingLines, regels)) {
          await connection.rollback();
          return res.status(409).json({ fout: "De boekingsregels van een factuurbetaling kunnen nog niet worden gewijzigd zolang betaalverdeling ontbreekt." });
        }
      }
    }

    let bankTransaction = null;
    let bankTransactionExternalId = null;
    if (bankTransactieId !== null) {
      const [bankRows] = await connection.query(
        `SELECT id, rekening_iban, tegenpartij_rekeningnummer,
                tegenpartij_externe_id, boekdatum, bedrag, status,
                boekcode, regelnummer
         FROM banktransacties
         WHERE id = ?
         FOR UPDATE`,
        [bankTransactieId],
      );
      bankTransaction = bankRows[0] ?? null;
      if (!bankTransaction) {
        await connection.rollback();
        return res.status(404).json({ fout: "Banktransactie niet gevonden." });
      }
      if (bankTransaction.status !== "nieuw") {
        await connection.rollback();
        return res.status(409).json({ fout: "Deze banktransactie is al geboekt." });
      }
      const [bankAccounts] = await connection.query(
        `SELECT id, naam, categorie FROM grootboekrekeningen
         WHERE rekeningcode = ? AND actief = 1 LIMIT 1`,
        [bankAccountCode],
      );
      if (!bankAccounts.length || bankAccounts[0].categorie !== "BALANS") {
        await connection.rollback();
        return res.status(400).json({
          fout: "De standaard bankrekening bestaat niet, is inactief of is geen balansrekening.",
        });
      }
      const [settingsRows] = await connection.query(
        "SELECT bankrekening_id FROM boekhoudinstellingen WHERE id = 1",
      );
      const configuredBankAccountId = settingsRows[0]?.bankrekening_id;
      const normalizedAccountName = normalizeIban(bankAccounts[0].naam);
      const statementIbanMatches =
        bankAccounts[0].naam.toUpperCase().includes("BANK") &&
        normalizedAccountName.includes(normalizeIban(bankTransaction.rekening_iban));
      if (
        String(bankAccounts[0].id) !== String(configuredBankAccountId ?? "") &&
        !statementIbanMatches
      ) {
        await connection.rollback();
        return res.status(400).json({
          fout: "De grootboekrekening komt niet overeen met de bankrekening in de instellingen of het IBAN van de bankregel.",
        });
      }

      if (bankTransaction.tegenpartij_externe_id) {
        const [linkedExternal] = await connection.query(
          "SELECT id FROM externen WHERE id = ? AND actief = 1",
          [bankTransaction.tegenpartij_externe_id],
        );
        bankTransactionExternalId = linkedExternal[0]?.id ?? null;
      }
      if (!bankTransactionExternalId && bankTransaction.tegenpartij_rekeningnummer) {
        const [matches] = await connection.query(
          `SELECT id FROM externen
           WHERE actief = 1
             AND UPPER(REPLACE(rekeningnummer, ' ', '')) = ?`,
          [normalizeIban(bankTransaction.tegenpartij_rekeningnummer)],
        );
        if (matches.length === 1) bankTransactionExternalId = matches[0].id;
      }
      if (
        boekdatum !== String(bankTransaction.boekdatum).slice(0, 10) ||
        Math.round(debet * 100) !== Math.round(Math.abs(Number(bankTransaction.bedrag)) * 100) ||
        !bankPostingMatches(regels, bankTransaction.bedrag, bankAccountCode)
      ) {
        await connection.rollback();
        return res.status(400).json({
          fout: "De boekdatum en het bankbedrag moeten overeenkomen met de bankregel.",
        });
      }
    } else if (
      linkedBankTransaction &&
      (
        boekdatum !== String(linkedBankTransaction.boekdatum).slice(0, 10) ||
        Math.round(debet * 100) !== Math.round(Math.abs(Number(linkedBankTransaction.bedrag)) * 100) ||
        !bankPostingMatches(
          regels,
          linkedBankTransaction.bedrag,
          linkedBankTransaction.grootboekrekening_code,
        )
      )
    ) {
      await connection.rollback();
      return res.status(400).json({
        fout: "De boekdatum en het bankbedrag moeten overeenkomen met de gekoppelde bankregel.",
      });
    }

    let bankCode = linkedBankTransaction?.boekcode ?? existingEntry?.boekcode ?? null;
    let bankSequence = linkedBankTransaction?.regelnummer ?? existingEntry?.regelnummer ?? null;
    if (hasBoekcode && !linkedBankTransaction && !bankTransaction) {
      bankCode = normalizedBoekcode;
    }
    if (bankTransaction) {
      const bankDate = bankTransaction.boekdatum instanceof Date
        ? `${bankTransaction.boekdatum.getFullYear()}-${String(bankTransaction.boekdatum.getMonth() + 1).padStart(2, "0")}-${String(bankTransaction.boekdatum.getDate()).padStart(2, "0")}`
        : String(bankTransaction.boekdatum).slice(0, 10);
      const year = Number(bankDate.slice(0, 4));
      const month = Number(bankDate.slice(5, 7));
      if (!Number.isInteger(year) || month < 1 || month > 12) {
        await connection.rollback();
        return res.status(400).json({ fout: "De bankboekdatum is ongeldig." });
      }

      bankCode = `B${String(month).padStart(2, "0")}`;
      if (
        bankTransaction.boekcode === bankCode &&
        Number.isSafeInteger(Number(bankTransaction.regelnummer)) &&
        Number(bankTransaction.regelnummer) > 0
      ) {
        bankSequence = Number(bankTransaction.regelnummer);
      } else {
        await connection.execute(
          `INSERT INTO bank_boeknummer_reeksen
           (boekjaar, boekmaand, laatste_regelnummer)
           VALUES (?, ?, 1)
           ON DUPLICATE KEY UPDATE laatste_regelnummer = laatste_regelnummer + 1`,
          [year, month],
        );
        const [[sequenceRow]] = await connection.query(
          `SELECT laatste_regelnummer
           FROM bank_boeknummer_reeksen
           WHERE boekjaar = ? AND boekmaand = ?`,
          [year, month],
        );
        bankSequence = Number(sequenceRow.laatste_regelnummer);
      }
    }

    if (hasRegelnummer) {
      if (requestedSequence === null && linkedBankTransaction) {
        await connection.rollback();
        return res.status(400).json({ fout: "Een bankboeking moet een volgnummer houden." });
      }
      bankSequence = requestedSequence;
    }

    let entryId = id;
    if (editing) {
      await connection.execute(
        `UPDATE journaalposten
         SET boekdatum = ?, boeknummer = ?, omschrijving = ?,
             referentie = IF(?, ?, referentie), boekcode = ?, regelnummer = ?
         WHERE id = ?`,
        [
          boekdatum,
          boeknummer,
          omschrijving,
          hasReferentie ? 1 : 0,
          normalizedReferentie,
          bankCode,
          bankSequence,
          id,
        ],
      );
      await connection.execute("DELETE FROM journaalregels WHERE journaalpost_id = ?", [id]);
    } else {
      const [entry] = await connection.execute(
        `INSERT INTO journaalposten
         (boekdatum, boeknummer, omschrijving, referentie, boekcode, regelnummer)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [boekdatum, boeknummer, omschrijving, normalizedReferentie, bankCode, bankSequence],
      );
      entryId = entry.insertId;
    }

    for (let index = 0; index < regels.length; index += 1) {
      const regel = regels[index];
      const [rekeningen] = await connection.query(
        "SELECT id FROM grootboekrekeningen WHERE rekeningcode = ? AND actief = 1 LIMIT 1",
        [regel.rekeningcode],
      );
      if (!rekeningen.length) {
        await connection.rollback();
        return res.status(400).json({ fout: `Grootboekrekening ${regel.rekeningcode} bestaat niet of is inactief.` });
      }
      await connection.execute(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id, externe_id, omschrijving, debet_bedrag, credit_bedrag, btw_percentage, btw_bedrag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [entryId, index + 1, rekeningen[0].id, regel.externe_id || null,
         regel.omschrijving || null, regel.debet_bedrag, regel.credit_bedrag, regel.btw_percentage ?? null,
         regel.btw_bedrag ?? null],
      );
    }

    if (hasRegelnummer && linkedBankTransaction) {
      await connection.execute(
        "UPDATE banktransacties SET regelnummer = ? WHERE id = ?",
        [bankSequence, linkedBankTransaction.id],
      );
      // Voorkom dat een volgende automatische bankboeking hetzelfde nummer krijgt.
      const bankDate = String(linkedBankTransaction.boekdatum).slice(0, 10);
      await connection.execute(
        `INSERT INTO bank_boeknummer_reeksen
         (boekjaar, boekmaand, laatste_regelnummer)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           laatste_regelnummer = GREATEST(laatste_regelnummer, VALUES(laatste_regelnummer))`,
        [Number(bankDate.slice(0, 4)), Number(bankDate.slice(5, 7)), bankSequence],
      );
    }

    if (bankTransaction) {
      const [result] = await connection.execute(
        `UPDATE banktransacties
        SET status = 'geboekt', journaalpost_id = ?, grootboekrekening_code = ?,
            boekcode = ?, regelnummer = ?, tegenpartij_externe_id = ?
        WHERE id = ? AND status = 'nieuw'`,
        [
          entryId,
          bankAccountCode,
          bankCode,
          bankSequence,
          bankTransactionExternalId,
          bankTransactieId,
        ],
      );
      if (result.affectedRows !== 1) {
        await connection.rollback();
        return res.status(409).json({ fout: "Deze banktransactie is inmiddels al geboekt." });
      }
    }
    await connection.commit();
    res.status(editing ? 200 : 201).json({
      id: entryId,
      boeknummer,
      banktransactie_id: bankTransactieId,
      tegenpartij_externe_id: bankTransactionExternalId,
      boekcode: bankCode,
      regelnummer: bankSequence,
    });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ fout: "Dit boeknummer bestaat al." });
    }
    throw error;
  } finally {
    connection.release();
  }
}

app.post("/api/journaalposten", asyncRoute(saveJournalEntry));
app.patch("/api/journaalposten/:id", asyncRoute(saveJournalEntry));
app.patch("/api/banktransacties/:bankId/journaalpost/:id", asyncRoute(saveJournalEntry));

async function deleteJournalEntry(req, res) {
  const id = Number(req.params.id);
  const sourceBankId = req.params.bankId === undefined ? null : Number(req.params.bankId);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ fout: "Ongeldig transactienummer." });
  }
  if (sourceBankId !== null && (!Number.isSafeInteger(sourceBankId) || sourceBankId < 1)) {
    return res.status(400).json({ fout: "Ongeldige banktransactie-koppeling." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    const [entries] = await connection.query(
      "SELECT id, boekdatum, referentie FROM journaalposten WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!entries.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Transactie niet gevonden." });
    }
    await assertActiveFiscalYear(connection, [String(entries[0].boekdatum).slice(0, 10)]);
    if (await isYearClosingPosting(connection, id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "De jaarafsluiting kan alleen via 'Definitief ongedaan maken' worden verwijderd." });
    }
    if (await postingHasInvoiceSettlements(connection, id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Ontkoppel eerst de journaalpostafboekingen voordat je deze journaalpost verwijdert." });
    }
    if (await isPlatformTourPosting(connection, id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Deze boeking hoort bij een interne platformtourboeking en kan niet los worden verwijderd." });
    }
    const [purchaseInvoices] = await connection.query(
      "SELECT id FROM inkoopfacturen WHERE journaalpost_id = ?",
      [id],
    );
    if (purchaseInvoices.length) {
      await connection.rollback();
      return res.status(409).json({ fout: "De boeking van een inkoopfactuur kan niet los worden verwijderd." });
    }
    if (await reconstructedInvoiceForPosting(connection, id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Deze boeking hoort bij een gereconstrueerde factuur en blijft alleen-lezen." });
    }
    if (await salesInvoiceForPosting(connection, id)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Verwijder deze boeking via de gekoppelde verkoopfactuur." });
    }
    const [linkedBank] = await connection.query(
      `SELECT id, verkoopfactuur_id, inkoopfactuur_id
       FROM banktransacties WHERE journaalpost_id = ? FOR UPDATE`,
      [id],
    );
    if (sourceBankId !== null && Number(linkedBank[0]?.id) !== sourceBankId) {
      await connection.rollback();
      return res.status(409).json({ fout: "De bankregel is niet aan deze boeking gekoppeld." });
    }
    if (linkedBank.length && sourceBankId === null) {
      await connection.rollback();
      return res.status(409).json({ fout: "Verwijder deze boeking via de gekoppelde bankregel." });
    }
    if (linkedBank[0]?.verkoopfactuur_id || linkedBank[0]?.inkoopfactuur_id ||
        (linkedBank[0] && await bankHasInvoiceAllocation(connection, linkedBank[0].id))) {
      await connection.rollback();
      return res.status(409).json({ fout: "Ontkoppel eerst de bevestigde factuurbetaling voordat je de bankboeking verwijdert." });
    }
    if (linkedBank.length && await invoiceReferenceExists(connection, entries[0].referentie)) {
      await connection.rollback();
      return res.status(409).json({ fout: "Deze bankboeking verwijst naar een factuur en kan nog niet worden verwijderd." });
    }

    await connection.execute(
      `UPDATE banktransacties
       SET status = 'nieuw', journaalpost_id = NULL
       WHERE journaalpost_id = ?`,
      [id],
    );
    await connection.execute(
      "DELETE FROM journaalregels WHERE journaalpost_id = ?",
      [id],
    );
    await connection.execute("DELETE FROM journaalposten WHERE id = ?", [id]);
    await connection.commit();
    res.status(204).end();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
app.delete("/api/journaalposten/:id", asyncRoute(deleteJournalEntry));
app.delete("/api/banktransacties/:bankId/journaalpost/:id", asyncRoute(deleteJournalEntry));

const vatClosingNumber = /^BTW-Q([1-4])-(\d{4})$/;
const missingVatReturnTable = (res) =>
  res.status(503).json({ fout: "Voer eerst migratie 030_btw_aangiften.sql uit." });

app.get("/api/btw-aangiften", asyncRoute(async (_req, res) => {
  try {
    const [rows] = await pool.query("SELECT boeknummer FROM btw_aangiften");
    res.json({ ingediend: rows.map((row) => row.boeknummer) });
  } catch (error) {
    if (error.code !== "ER_NO_SUCH_TABLE") throw error;
    missingVatReturnTable(res);
  }
}));

app.post("/api/btw-aangiften", asyncRoute(async (req, res) => {
  const number = String(req.body?.boeknummer ?? "");
  if (!vatClosingNumber.test(number)) {
    return res.status(400).json({ fout: "Ongeldige btw-periode." });
  }
  try {
    const [result] = await pool.execute(
      `INSERT INTO btw_aangiften (boeknummer)
       SELECT boeknummer FROM journaalposten WHERE boeknummer = ?
       ON DUPLICATE KEY UPDATE boeknummer = VALUES(boeknummer)`,
      [number],
    );
    if (!result.affectedRows) {
      const [rows] = await pool.query("SELECT 1 FROM btw_aangiften WHERE boeknummer = ?", [number]);
      if (!rows.length) return res.status(409).json({ fout: "Sluit het kwartaal eerst af." });
    }
    res.status(204).end();
  } catch (error) {
    if (error.code !== "ER_NO_SUCH_TABLE") throw error;
    missingVatReturnTable(res);
  }
}));

app.delete("/api/btw-afsluitingen/:number", asyncRoute(async (req, res) => {
  const number = String(req.params.number);
  if (!vatClosingNumber.test(number)) {
    return res.status(400).json({ fout: "Ongeldige btw-periode." });
  }
  const connection = await pool.getConnection();
  const refuse = async (status, fout) => {
    await connection.rollback();
    res.status(status).json({ fout });
  };
  try {
    await connection.beginTransaction();
    await assertActiveFiscalYear(connection, [], req.get("X-Actief-Boekjaar"));
    const [closings] = await connection.query(
      "SELECT id, boekdatum, boeknummer FROM journaalposten WHERE boeknummer REGEXP '^BTW-Q[1-4]-[0-9]{4}$' FOR UPDATE",
    );
    const quarterIndex = (closing) => {
      const [, quarter, year] = vatClosingNumber.exec(closing.boeknummer);
      return Number(year) * 4 + Number(quarter);
    };
    const latest = closings.sort((left, right) => quarterIndex(right) - quarterIndex(left))[0];
    const closing = closings.find((item) => item.boeknummer === number);
    if (!closing) return await refuse(404, "Dit kwartaal is niet afgesloten.");
    const [filed] = await connection.query(
      "SELECT 1 FROM btw_aangiften WHERE boeknummer = ? FOR UPDATE",
      [number],
    );
    if (filed.length) {
      return await refuse(409, "De aangifte van dit kwartaal is ingediend; de afsluiting kan niet ongedaan worden gemaakt.");
    }
    if (closing !== latest) {
      return await refuse(409, "Alleen het laatst afgesloten kwartaal kan ongedaan worden gemaakt.");
    }
    await assertActiveFiscalYear(connection, [String(closing.boekdatum).slice(0, 10)]);
    connection.reopenedVatQuarter = number;
    await connection.execute("DELETE FROM journaalregels WHERE journaalpost_id = ?", [closing.id]);
    await connection.execute("DELETE FROM journaalposten WHERE id = ?", [closing.id]);
    await connection.commit();
    res.status(204).end();
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_NO_SUCH_TABLE") return missingVatReturnTable(res);
    throw error;
  } finally {
    connection.release();
  }
}));

app.use((error, _req, res, _next) => {
  if (error instanceof FiscalYearError || error instanceof FiscalYearClosingError ||
      error instanceof VatPeriodLockedError) {
    return res.status(409).json({ fout: error.message });
  }
  console.error(error);
  res.status(500).json({ fout: "De API kon de databasebewerking niet uitvoeren." });
});

const port = Number(process.env.API_PORT || 3001);
const host = process.env.API_HOST || undefined;
app.listen(port, host, () => console.log(`Houdboek API listening on ${host || "all interfaces"}:${port}`));
