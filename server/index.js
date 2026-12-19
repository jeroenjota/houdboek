import { createHash } from "node:crypto";
import "dotenv/config";
import cors from "cors";
import express from "express";
import { pool } from "./db.js";
import { dutchLedgerAccounts } from "./accounts.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const normalizeIban = (value) =>
  String(value ?? "").replaceAll(/\s/g, "").toUpperCase();
const validIban = (value) => /^[A-Z]{2}[0-9A-Z]{13,32}$/.test(value);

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
      Number.isFinite(Number(line.stukprijs)) && Number(line.stukprijs) >= 0 &&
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

app.get("/api/banktransacties", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT bank.id, bank.rekening_iban, bank.bank_referentie, bank.boekdatum,
            bank.bedrag, bank.valuta, bank.tegenpartij, bank.omschrijving,
            bank.tegenpartij_rekeningnummer, bank.status, bank.journaalpost_id,
            bank.grootboekrekening_code, bank.boekcode, bank.regelnummer,
            COALESCE(linked.id, matched.id) AS tegenpartij_externe_id,
            COALESCE(linked.naam, matched.naam) AS tegenpartij_externe_naam
     FROM banktransacties AS bank
     LEFT JOIN externen AS linked
       ON linked.id = bank.tegenpartij_externe_id AND linked.actief = 1
     LEFT JOIN (
       SELECT UPPER(REPLACE(rekeningnummer, ' ', '')) AS rekeningnummer,
              CASE WHEN COUNT(*) = 1 THEN MAX(id) END AS id,
              CASE WHEN COUNT(*) = 1 THEN MAX(naam) END AS naam
       FROM externen
       WHERE actief = 1 AND rekeningnummer IS NOT NULL AND rekeningnummer <> ''
       GROUP BY UPPER(REPLACE(rekeningnummer, ' ', ''))
     ) AS matched
       ON matched.rekeningnummer = bank.tegenpartij_rekeningnummer
     ORDER BY bank.boekdatum DESC, bank.id DESC`,
  );
  res.json(rows);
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
    const counterparty = String(item?.tegenpartij ?? "").trim() || "Tegenpartij onbekend";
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
             SET tegenpartij_rekeningnummer = ?,
                 tegenpartij_externe_id = COALESCE(tegenpartij_externe_id, ?)
             WHERE rekening_iban = ? AND bank_referentie = ?
               AND (tegenpartij_rekeningnummer IS NULL OR tegenpartij_rekeningnummer = '')`,
            [
              transaction.counterpartyIban,
              counterpartyExternalId,
              transaction.iban,
              transaction.reference,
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

app.get("/api/boekhoudinstellingen", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT voorbelasting_rekening_id, af_te_dragen_rekening_id,
            bankrekening_id, boekjaar, start_factuurnummer,
            verkooprekening_ids, geconfigureerd
     FROM boekhoudinstellingen WHERE id = 1`,
  );
  if (!rows.length) {
    return res.status(404).json({
      fout: "Boekhoudinstellingen ontbreken. Voer migratie 006 uit.",
    });
  }

  const settings = rows[0];
  if (
    !Number.isInteger(Number(settings.boekjaar)) ||
    Number(settings.boekjaar) < 1000 || Number(settings.boekjaar) > 9999 ||
    !Number.isInteger(Number(settings.start_factuurnummer)) ||
    Number(settings.start_factuurnummer) < 1 ||
    Number(settings.start_factuurnummer) > 999999999
  ) {
    throw new Error("Het opgeslagen boekjaar of startfactuurnummer is ongeldig.");
  }
  const salesAccountIds = JSON.parse(settings.verkooprekening_ids || "[]");
  if (!Array.isArray(salesAccountIds)) {
    throw new Error("De opgeslagen verkooprekeningen zijn ongeldig.");
  }
  const selectedIds = [
    settings.voorbelasting_rekening_id,
    settings.af_te_dragen_rekening_id,
    settings.bankrekening_id,
    ...salesAccountIds,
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

  res.json({
    inputVatAccountId: activeAccountId(settings.voorbelasting_rekening_id),
    outputVatAccountId: activeAccountId(settings.af_te_dragen_rekening_id),
    bankAccountId:
      activeAccountId(settings.bankrekening_id) || await suggestedBankAccountId(),
    fiscalYear: Number(settings.boekjaar),
    invoiceStartNumber: Number(settings.start_factuurnummer),
    salesAccountIds: salesAccountIds
      .map(String)
      .filter((id) => activeIds.has(id)),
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
  const isIntegerInput = (value) =>
    typeof value === "number" ||
    (typeof value === "string" && /^\d+$/.test(value));
  const rawSalesAccountIds = req.body?.salesAccountIds;
  if (
    Number.isNaN(inputVatAccountId) ||
    Number.isNaN(outputVatAccountId) ||
    Number.isNaN(bankAccountId) ||
    !Array.isArray(rawSalesAccountIds)
  ) {
    return res.status(400).json({ fout: "Ongeldige boekhoudinstellingen." });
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
  const salesAccountIds = rawSalesAccountIds.map(Number);
  if (
    salesAccountIds.some(
      (id) => !Number.isSafeInteger(id) || id < 1,
    ) ||
    new Set(salesAccountIds).size !== salesAccountIds.length
  ) {
    return res.status(400).json({ fout: "Ongeldige verkooprekeningen." });
  }
  if (
    inputVatAccountId !== null &&
    inputVatAccountId === outputVatAccountId
  ) {
    return res.status(400).json({
      fout: "Kies verschillende rekeningen voor te vorderen en af te dragen btw.",
    });
  }
  const selectedIds = [
    inputVatAccountId,
    outputVatAccountId,
    bankAccountId,
    ...salesAccountIds,
  ].filter((id) => id !== null);
  if (new Set(selectedIds).size !== selectedIds.length) {
    return res.status(400).json({
      fout: "Een grootboekrekening kan maar één boekingsrol hebben.",
    });
  }
  if (selectedIds.length) {
    const [accounts] = await pool.query(
      `SELECT id, categorie FROM grootboekrekeningen
       WHERE actief = 1 AND id IN (${selectedIds.map(() => "?").join(", ")})`,
      selectedIds,
    );
    if (accounts.length !== selectedIds.length) {
      return res.status(400).json({
        fout: "Een gekozen grootboekrekening bestaat niet of is inactief.",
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

  await pool.execute(
    `INSERT INTO boekhoudinstellingen
       (id, voorbelasting_rekening_id, af_te_dragen_rekening_id, bankrekening_id,
        boekjaar, start_factuurnummer, verkooprekening_ids, geconfigureerd)
     VALUES (1, ?, ?, ?, ?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE
       voorbelasting_rekening_id = VALUES(voorbelasting_rekening_id),
       af_te_dragen_rekening_id = VALUES(af_te_dragen_rekening_id),
       bankrekening_id = VALUES(bankrekening_id),
       boekjaar = VALUES(boekjaar),
       start_factuurnummer = VALUES(start_factuurnummer),
       verkooprekening_ids = VALUES(verkooprekening_ids),
       geconfigureerd = 1`,
    [
      inputVatAccountId,
      outputVatAccountId,
      bankAccountId,
      fiscalYear,
      invoiceStartNumber,
      JSON.stringify(salesAccountIds),
    ],
  );
  res.json({
    inputVatAccountId: inputVatAccountId === null ? "" : String(inputVatAccountId),
    outputVatAccountId: outputVatAccountId === null ? "" : String(outputVatAccountId),
    bankAccountId: bankAccountId === null ? "" : String(bankAccountId),
    fiscalYear,
    invoiceStartNumber,
    salesAccountIds: salesAccountIds.map(String),
    configured: true,
  });
}));

app.get("/api/startgegevens", asyncRoute(async (_req, res) => {
  const connection = await pool.getConnection();
  try {
    await seedAccounts(connection);
    const [rubrieken] = await connection.query(
      "select * from rubrieken ORDER by nummer ASC",
    );
    const [grootboekrekeningen] = await connection.query(
      "SELECT id, rekeningcode, naam, categorie, normale_zijde, groep, rubriek, externe_verplicht, beginstand, reknr FROM grootboekrekeningen WHERE actief = 1 ORDER BY reknr",
    );
    const [externen] = await connection.query(
      `SELECT id, code, naam, relatietype, contactpersoon, emailadres, telefoon,
              rekeningnummer, adres1, adres2, postcode, plaats, land_code
       FROM externen WHERE actief = 1 ORDER BY naam`,
    );
    const [facturen] = await connection.query(
      `SELECT f.id, f.factuurnummer, f.klant_id, e.naam AS klant_naam,
              f.ontvanger_email, f.factuurdatum, f.vervaldatum, f.status,
              f.subtotaal, f.btw_totaal, f.totaal
       FROM facturen f
       JOIN externen e ON e.id = f.klant_id
       ORDER BY f.factuurdatum DESC, f.id DESC`,
    );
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
    res.json({ rubrieken, grootboekrekeningen, externen, facturen, factuurregels, journaalposten, journaalregels });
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

  try {
    const [result] = await pool.execute(
      `INSERT INTO grootboekrekeningen
       (rubriek, reknr, rekeningcode, naam, categorie, normale_zijde,
        externe_verplicht, beginstand, groep, actief)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        rubriek,
        reknr,
        code,
        accountName,
        categorie,
        normale_zijde,
        Number(externe_verplicht),
        beginstand,
        groep,
      ],
    );

    const [rows] = await pool.query(
      `SELECT id, rekeningcode, naam, categorie, normale_zijde, groep, rubriek,
              externe_verplicht, beginstand, reknr
       FROM grootboekrekeningen
       WHERE id = ?`,
      [result.insertId],
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ fout: "Deze rekeningcode is al in gebruik." });
    }
    throw error;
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

  try {
    await pool.execute(
      `UPDATE grootboekrekeningen
       SET rekeningcode = ?, naam = ?, categorie = ?, normale_zijde = ?, groep = ?, externe_verplicht = ?, beginstand = ?, reknr = ?, rubriek = ?
       WHERE id = ?`,
      [
        code,
        accountName,
        categorie,
        normale_zijde,
        groep,
        Number(externe_verplicht),
        beginstand,
        reknr,
        rubriek,
        id,
      ],
    );
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ fout: "Deze rekeningcode is al in gebruik." });
    }
    throw error;
  }

  const [rows] = await pool.query(
    `SELECT id, rekeningcode, naam, categorie, normale_zijde, groep, rubriek, externe_verplicht, beginstand, reknr
     FROM grootboekrekeningen WHERE id = ?`,
    [id],
  );
  if (!rows.length) return res.status(404).json({ fout: "Grootboekrekening niet gevonden." });
  res.json(rows[0]);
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
       ) AS gebruikt`,
      [id, id],
    );
    if (gebruikt) {
      await connection.rollback();
      return res.status(409).json({
        fout: "Deze rekening is gebruikt in factuur- of journaalregels en kan niet worden verwijderd.",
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

  await pool.execute(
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
  const [rows] = await pool.query(
    `SELECT id, code, naam, relatietype, contactpersoon, emailadres, telefoon,
            rekeningnummer, adres1, adres2, postcode, plaats, land_code
     FROM externen WHERE id = ? AND actief = 1`,
    [id],
  );
  if (!rows.length) return res.status(404).json({ fout: "Externe niet gevonden." });
  res.json(rows[0]);
}));

app.get("/api/inkoopfacturen", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT f.id, f.factuurnummer, f.leverancier_id, e.naam AS leverancier_naam,
            f.factuurdatum, f.vervaldatum, f.subtotaal, f.btw_totaal,
            f.totaal, f.journaalpost_id
     FROM inkoopfacturen f
     JOIN externen e ON e.id = f.leverancier_id
     ORDER BY f.factuurdatum DESC, f.id DESC`,
  );
  res.json(rows);
}));

app.post("/api/inkoopfacturen", asyncRoute(async (req, res) => {
  const { factuurnummer, leverancier_id, factuurdatum, vervaldatum, regels } = req.body;
  const supplierId = Number(leverancier_id);
  const creditorId = Number(req.body.crediteurenrekening_id);
  const vatId = Number(req.body.voorbelasting_rekening_id);
  const validDate = (date) => {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  };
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
      amount <= 0 || amount >= 1e10 ||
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
      vatCents: Math.round(netCents * rate / 100),
    });
  }
  const netCents = normalizedLines.reduce((sum, line) => sum + line.netCents, 0);
  const vatCents = normalizedLines.reduce((sum, line) => sum + line.vatCents, 0);
  const grossCents = netCents + vatCents;
  if (grossCents >= 1e15 || (vatCents > 0 && (!Number.isSafeInteger(vatId) || vatId < 1))) {
    return res.status(400).json({ fout: "Controleer het factuurbedrag en de ingestelde voorbelastingrekening." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [suppliers] = await connection.query(
      "SELECT id, naam FROM externen WHERE id = ? AND actief = 1 AND relatietype IN ('leverancier', 'beide')",
      [supplierId],
    );
    if (!suppliers.length) {
      await connection.rollback();
      return res.status(400).json({ fout: "De leverancier bestaat niet of is inactief." });
    }
    const accountIds = [...new Set([creditorId, ...(vatCents ? [vatId] : []), ...normalizedLines.map((line) => line.accountId)])];
    const [accounts] = await connection.query(
      `SELECT id, rekeningcode, naam, categorie, normale_zijde, externe_verplicht
       FROM grootboekrekeningen WHERE actief = 1 AND id IN (${accountIds.map(() => "?").join(", ")})`,
      accountIds,
    );
    const byId = new Map(accounts.map((account) => [Number(account.id), account]));
    const creditor = byId.get(creditorId);
    const vat = byId.get(vatId);
    const [settings] = await connection.query(
      "SELECT voorbelasting_rekening_id FROM boekhoudinstellingen WHERE id = 1",
    );
    const configuredVatId = settings[0]?.voorbelasting_rekening_id;
    if (
      accounts.length !== accountIds.length ||
      !creditor || creditor.categorie !== "BALANS" || creditor.normale_zijde !== "credit" ||
      !creditor.externe_verplicht ||
      (vatCents > 0 && (
        !vat || vat.categorie !== "BALANS" ||
        vat.externe_verplicht || vatId === creditorId ||
        (configuredVatId && Number(configuredVatId) !== vatId)
      )) ||
      normalizedLines.some((line) =>
        line.accountId === creditorId || (vatCents > 0 && line.accountId === vatId) ||
        byId.get(line.accountId)?.externe_verplicht ||
        byId.get(line.accountId)?.normale_zijde !== "debit",
      )
    ) {
      await connection.rollback();
      return res.status(400).json({ fout: "Controleer de actieve kosten-, voorbelasting- en crediteurenrekeningen." });
    }
    const number = factuurnummer.trim();
    const [invoice] = await connection.execute(
      `INSERT INTO inkoopfacturen
       (factuurnummer, leverancier_id, factuurdatum, vervaldatum, subtotaal, btw_totaal, totaal)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [number, supplierId, factuurdatum, vervaldatum, netCents / 100, vatCents / 100, grossCents / 100],
    );
    const bookNumber = `IF-${invoice.insertId}`;
    const description = `Inkoopfactuur ${number} — ${suppliers[0].naam}`.slice(0, 255);
    const [posting] = await connection.execute(
      "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving) VALUES (?, ?, ?)",
      [factuurdatum, bookNumber, description],
    );
    const journalLines = [];
    for (const [index, line] of normalizedLines.entries()) {
      const account = byId.get(line.accountId);
      await connection.execute(
        `INSERT INTO inkoopfactuurregels
         (factuur_id, regelnummer, omschrijving, grootboekrekening_id, netto_bedrag, btw_percentage, btw_bedrag)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [invoice.insertId, index + 1, line.description, line.accountId, line.netCents / 100, line.rate, line.vatCents / 100],
      );
      journalLines.push({ account: account.rekeningcode, accountId: line.accountId, debit: line.netCents / 100, credit: 0, externalId: "", description: line.description, vatRate: line.rate });
    }
    if (vatCents) journalLines.push({ account: vat.rekeningcode, accountId: vatId, debit: vatCents / 100, credit: 0, externalId: "", description: `Voorbelasting inkoopfactuur ${number}`.slice(0, 255), vatRate: 0 });
    journalLines.push({ account: creditor.rekeningcode, accountId: creditorId, debit: 0, credit: grossCents / 100, externalId: supplierId, description: `Inkoopfactuur ${number}`.slice(0, 255), vatRate: 0 });
    for (const [index, line] of journalLines.entries()) {
      await connection.execute(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id, externe_id, omschrijving, debet_bedrag, credit_bedrag, btw_percentage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [posting.insertId, index + 1, line.accountId, line.externalId || null, line.description, line.debit, line.credit, line.vatRate],
      );
    }
    await connection.execute("UPDATE inkoopfacturen SET journaalpost_id = ? WHERE id = ?", [posting.insertId, invoice.insertId]);
    await connection.commit();
    res.status(201).json({
      id: invoice.insertId, factuurnummer: number, leverancier_id: supplierId,
      leverancier_naam: suppliers[0].naam, factuurdatum, vervaldatum,
      subtotaal: netCents / 100, btw_totaal: vatCents / 100, totaal: grossCents / 100,
      journaalpost_id: posting.insertId,
      journaalpost: { id: posting.insertId, number: bookNumber, date: factuurdatum, description, lines: journalLines },
    });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ fout: "Dit factuurnummer is al voor deze leverancier geregistreerd of het boeknummer bestaat al." });
    }
    throw error;
  } finally {
    connection.release();
  }
}));

app.get("/api/facturen", asyncRoute(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT f.id, f.factuurnummer, f.klant_id, e.naam AS klant_naam,
            f.ontvanger_email, f.factuurdatum, f.vervaldatum, f.status,
            f.subtotaal, f.btw_totaal, f.totaal
     FROM facturen f JOIN externen e ON e.id = f.klant_id
     ORDER BY f.factuurdatum DESC, f.id DESC`,
  );
  res.json(rows);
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
  if (!factuurnummer || !klant_id || !factuurdatum) {
    return res.status(400).json({ fout: "Factuurnummer, klant en datum zijn verplicht." });
  }
  if (!hasValidInvoiceLines(regels)) {
    return res.status(400).json({ fout: "Controleer de rekening, het aantal, de eenheid en de prijs van elke factuurregel." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [result] = await connection.execute(
      `INSERT INTO facturen
       (factuurnummer, klant_id, ontvanger_email, factuurdatum, vervaldatum, status, subtotaal, btw_totaal, totaal)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [factuurnummer, klant_id, ontvanger_email || null, factuurdatum, vervaldatum || null,
       status, subtotaal || 0, btw_totaal || 0, totaal || 0],
    );
    await insertInvoiceLines(connection, result.insertId, regels);
    await connection.commit();
    res.status(201).json({ id: result.insertId, factuurnummer });
  } catch (error) {
    await connection.rollback();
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
    status = "draft",
    subtotaal,
    btw_totaal,
    totaal,
    regels,
  } = req.body;
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ fout: "Ongeldig factuurnummer." });
  }
  if (!factuurnummer || !klant_id || !factuurdatum) {
    return res.status(400).json({ fout: "Factuurnummer, klant en datum zijn verplicht." });
  }
  if (!hasValidInvoiceLines(regels)) {
    return res.status(400).json({ fout: "Controleer de rekening, het aantal, de eenheid en de prijs van elke factuurregel." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existingInvoices] = await connection.query(
      "SELECT id FROM facturen WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!existingInvoices.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Factuur niet gevonden." });
    }

    await connection.execute(
      `UPDATE facturen
       SET factuurnummer = ?, klant_id = ?, ontvanger_email = ?,
           factuurdatum = ?, vervaldatum = ?, status = ?, subtotaal = ?,
           btw_totaal = ?, totaal = ?
       WHERE id = ?`,
      [
        factuurnummer,
        klant_id,
        ontvanger_email || null,
        factuurdatum,
        vervaldatum || null,
        status,
        subtotaal || 0,
        btw_totaal || 0,
        totaal || 0,
        id,
      ],
    );
    await connection.execute(
      "DELETE FROM factuurregels WHERE factuur_id = ?",
      [id],
    );
    await insertInvoiceLines(connection, id, regels);
    await connection.commit();
    res.json({ id, factuurnummer });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      res.status(409).json({ fout: "Dit factuurnummer bestaat al." });
      return;
    }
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

async function saveJournalEntry(req, res) {
  const { boekdatum, boeknummer, omschrijving, regels } = req.body;
  const editing = req.method === "PATCH";
  const id = editing ? Number(req.params.id) : null;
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
  if (
    (bankTransactieId !== null &&
      (!Number.isSafeInteger(bankTransactieId) || bankTransactieId < 1 || !bankAccountCode)) ||
    (editing && bankTransactieId !== null)
  ) {
    return res.status(400).json({ fout: "Ongeldige banktransactie-koppeling." });
  }
  if (!boekdatum || !boeknummer || !omschrijving) {
    return res.status(400).json({ fout: "Datum, boeknummer en omschrijving zijn verplicht." });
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
    let linkedBankTransaction = null;
    if (editing) {
      const [entries] = await connection.query(
        "SELECT id FROM journaalposten WHERE id = ? FOR UPDATE",
        [id],
      );
      if (!entries.length) {
        await connection.rollback();
        return res.status(404).json({ fout: "Transactie niet gevonden." });
      }
      const [purchaseInvoices] = await connection.query(
        "SELECT id FROM inkoopfacturen WHERE journaalpost_id = ?",
        [id],
      );
      if (purchaseInvoices.length) {
        await connection.rollback();
        return res.status(409).json({ fout: "De boeking van een inkoopfactuur kan niet los worden aangepast." });
      }
      const [linkedRows] = await connection.query(
        `SELECT bedrag, grootboekrekening_code, boekcode, regelnummer
         FROM banktransacties
         WHERE journaalpost_id = ?
         FOR UPDATE`,
        [id],
      );
      linkedBankTransaction = linkedRows[0] ?? null;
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
        Math.round(debet * 100) !== Math.round(Math.abs(Number(bankTransaction.bedrag)) * 100) ||
        !bankPostingMatches(regels, bankTransaction.bedrag, bankAccountCode)
      ) {
        await connection.rollback();
        return res.status(400).json({
          fout: "De boeking moet het bankbedrag volledig op de juiste zijde van de bankrekening bevatten.",
        });
      }
    } else if (
      linkedBankTransaction &&
      (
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
        fout: "De boeking moet het gekoppelde bankbedrag volledig op de juiste zijde van de bankrekening bevatten.",
      });
    }

    let bankCode = linkedBankTransaction?.boekcode ?? null;
    let bankSequence = linkedBankTransaction?.regelnummer ?? null;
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

    let entryId = id;
    if (editing) {
      await connection.execute(
        "UPDATE journaalposten SET boekdatum = ?, boeknummer = ?, omschrijving = ? WHERE id = ?",
        [boekdatum, boeknummer, omschrijving, id],
      );
      await connection.execute("DELETE FROM journaalregels WHERE journaalpost_id = ?", [id]);
    } else {
      const [entry] = await connection.execute(
        `INSERT INTO journaalposten
         (boekdatum, boeknummer, omschrijving, boekcode, regelnummer)
         VALUES (?, ?, ?, ?, ?)`,
        [boekdatum, boeknummer, omschrijving, bankCode, bankSequence],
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

app.delete("/api/journaalposten/:id", asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ fout: "Ongeldig transactienummer." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [entries] = await connection.query(
      "SELECT id FROM journaalposten WHERE id = ? FOR UPDATE",
      [id],
    );
    if (!entries.length) {
      await connection.rollback();
      return res.status(404).json({ fout: "Transactie niet gevonden." });
    }
    const [purchaseInvoices] = await connection.query(
      "SELECT id FROM inkoopfacturen WHERE journaalpost_id = ?",
      [id],
    );
    if (purchaseInvoices.length) {
      await connection.rollback();
      return res.status(409).json({ fout: "De boeking van een inkoopfactuur kan niet los worden verwijderd." });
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
}));

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ fout: "De API kon de databasebewerking niet uitvoeren." });
});

const port = Number(process.env.API_PORT || 3001);
app.listen(port, () => console.log(`Houdboek API listening on http://localhost:${port}`));
