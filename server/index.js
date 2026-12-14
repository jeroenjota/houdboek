import "dotenv/config";
import cors from "cors";
import express from "express";
import { pool } from "./db.js";
import { dutchLedgerAccounts } from "./accounts.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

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
       (rekeningcode, naam, categorie, normale_zijde, groep, externe_verplicht, actief)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
      account,
    );
  }
}

app.get("/api/status", asyncRoute(async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok", databank: process.env.DB_NAME || "houdboek" });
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

app.get("/api/startgegevens", asyncRoute(async (_req, res) => {
  const connection = await pool.getConnection();
  try {
    await seedAccounts(connection);
    const [grootboekrekeningen] = await connection.query(
      "SELECT id, rekeningcode, naam, categorie, normale_zijde, groep, externe_verplicht, beginstand FROM grootboekrekeningen WHERE actief = 1 ORDER BY rekeningcode",
    );
    const [externen] = await connection.query(
      "SELECT id, naam, relatietype, contactpersoon, emailadres FROM externen WHERE actief = 1 ORDER BY naam",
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
      `SELECT fr.*, gr.rekeningcode
       FROM factuurregels fr
       JOIN grootboekrekeningen gr ON gr.id = fr.grootboekrekening_id
       ORDER BY fr.factuur_id, fr.regelnummer`,
    );
    const [journaalposten] = await connection.query(
      "SELECT * FROM journaalposten ORDER BY boekdatum DESC, id DESC",
    );
    const [journaalregels] = await connection.query(
      `SELECT jr.*, gr.rekeningcode, e.naam AS externe_naam
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       LEFT JOIN externen e ON e.id = jr.externe_id
       ORDER BY jr.journaalpost_id, jr.regelnummer`,
    );
    res.json({ grootboekrekeningen, externen, facturen, factuurregels, journaalposten, journaalregels });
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
  if (!Number.isSafeInteger(id) || id < 1) {
    return res.status(400).json({ fout: "Ongeldig rekeningnummer." });
  }
  if (!code || code.length > 32 || !accountName || accountName.length > 100) {
    return res.status(400).json({ fout: "Vul een geldige rekeningcode en naam in." });
  }
  if (!["BALANS", "W&V"].includes(categorie)) {
    return res.status(400).json({ fout: "Ongeldige categorie." });
  }
  if (
    !["debit", "credit"].includes(normale_zijde) ||
    !requiredIsValid ||
    !beginstandIsValid
  ) {
    return res.status(400).json({ fout: "Ongeldige rekeninginstellingen." });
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
       SET rekeningcode = ?, naam = ?, categorie = ?, normale_zijde = ?, groep = ?, externe_verplicht = ?, beginstand = ?
       WHERE id = ?`,
      [
        code,
        accountName,
        categorie,
        normale_zijde,
        groep,
        Number(externe_verplicht),
        beginstand,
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
    `SELECT id, rekeningcode, naam, categorie, normale_zijde, groep, externe_verplicht, beginstand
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
    `SELECT id, naam, relatietype, contactpersoon, emailadres, telefoon,
            btw_nummer, kvk_nummer, adres1, adres2, postcode, plaats,
            land_code, actief, aangemaakt, aangepast
     FROM externen WHERE actief = 1 ORDER BY naam`,
  );
  res.json(rows);
}));

app.post("/api/externen", asyncRoute(async (req, res) => {
  const {
    naam,
    relatietype = "klant",
    contactpersoon = null,
    emailadres = null,
  } = req.body;
  if (!naam?.trim()) return res.status(400).json({ fout: "Naam is verplicht." });
  if (!["klant", "leverancier", "beide"].includes(relatietype)) {
    return res.status(400).json({ fout: "Ongeldig relatietype." });
  }
  const [result] = await pool.execute(
    "INSERT INTO externen (naam, relatietype, contactpersoon, emailadres) VALUES (?, ?, ?, ?)",
    [naam.trim(), relatietype, contactpersoon?.trim() || null, emailadres || null],
  );
  const [rows] = await pool.query(
    "SELECT id, naam, relatietype, contactpersoon, emailadres FROM externen WHERE id = ?",
    [result.insertId],
  );
  res.status(201).json(rows[0]);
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
    for (let index = 0; index < regels.length; index += 1) {
      const regel = regels[index];
      const [rekeningen] = await connection.query(
        "SELECT id FROM grootboekrekeningen WHERE rekeningcode = ? AND actief = 1 LIMIT 1",
        [regel.rekeningcode || "4000"],
      );
      if (!rekeningen.length) throw new Error(`Grootboekrekening ${regel.rekeningcode} bestaat niet.`);
      await connection.execute(
        `INSERT INTO factuurregels
         (factuur_id, regelnummer, omschrijving, grootboekrekening_id, netto_bedrag, btw_percentage, btw_bedrag)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [result.insertId, index + 1, regel.omschrijving, rekeningen[0].id, regel.netto_bedrag, regel.btw_percentage || 0, regel.btw_bedrag || 0],
      );
    }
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

app.post("/api/journaalposten", asyncRoute(async (req, res) => {
  const { boekdatum, boeknummer, omschrijving, regels = [] } = req.body;
  if (!boekdatum || !boeknummer || !omschrijving) {
    return res.status(400).json({ fout: "Datum, boeknummer en omschrijving zijn verplicht." });
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const debet = regels.reduce((sum, regel) => sum + Number(regel.debet || 0), 0);
    const credit = regels.reduce((sum, regel) => sum + Number(regel.credit_bedrag || 0), 0);
    if (Math.abs(debet - credit) > 0.005) throw new Error("Debet en credit zijn niet in balans.");
    const [entry] = await connection.execute(
      "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving) VALUES (?, ?, ?)",
      [boekdatum, boeknummer, omschrijving],
    );
    for (let index = 0; index < regels.length; index += 1) {
      const regel = regels[index];
      const [rekeningen] = await connection.query(
        "SELECT id FROM grootboekrekeningen WHERE rekeningcode = ? AND actief = 1 LIMIT 1",
        [regel.rekeningcode],
      );
      if (!rekeningen.length) throw new Error(`Grootboekrekening ${regel.rekeningcode} bestaat niet.`);
      await connection.execute(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id, externe_id, omschrijving, debet_bedrag, credit_bedrag, btw_percentage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [entry.insertId, index + 1, rekeningen[0].id, regel.externe_id || null,
         regel.omschrijving || null, regel.debet_bedrag || 0, regel.credit_bedrag || 0, regel.btw_percentage ?? null],
      );
    }
    await connection.commit();
    res.status(201).json({ id: entry.insertId, boeknummer });
  } catch (error) {
    await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") {
      res.status(409).json({ fout: "Dit boeknummer bestaat al." });
      return;
    }
    if (error.message?.includes("in balans")) {
      res.status(400).json({ fout: error.message });
      return;
    }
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
