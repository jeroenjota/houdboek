const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const net = require("node:net");

test("facturen en bankregels blijven gekoppeld aan hun journaalposten", {
  skip: process.env.HOUDBOEK_DB_INTEGRATION !== "1",
  timeout: 60000,
}, async () => {
  const root = path.resolve(__dirname, "..");
  require("dotenv").config({ path: path.join(root, ".env"), quiet: true });
  const mysql = require("mysql2/promise");
  const source = process.env.DB_NAME || "houdboek";
  if (!/^[A-Za-z0-9_]+$/.test(source)) throw new Error("Ongeldige brondatabasenaam.");
  const database = `houdboek_bron_test_${process.pid}`;
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    dateStrings: ["DATE"],
  });
  let created = false;
  let server;
  try {
    await connection.query(`CREATE DATABASE \`${database}\``);
    created = true;
    await connection.query(`USE \`${database}\``);
    await connection.query("SET FOREIGN_KEY_CHECKS = 0");
    const [[yearTable]] = await connection.query(
      "SELECT COUNT(*) AS aantal FROM information_schema.tables WHERE table_schema = ? AND table_name = 'boekjaren'",
      [source],
    );
    if (Number(yearTable.aantal)) {
      const [[schema]] = await connection.query(`SHOW CREATE TABLE \`${source}\`.\`boekjaren\``);
      await connection.query(schema["Create Table"]);
    }
    for (const table of [
      "journaalposten", "journaalregels", "banktransacties", "facturen", "factuurregels",
      "inkoopfacturen", "inkoopfactuurregels", "grootboekrekeningen", "externen",
      "boekhoudinstellingen", "producten_diensten", "bank_boeknummer_reeksen",
      "rubrieken",
    ]) {
      const [[schema]] = await connection.query(`SHOW CREATE TABLE \`${source}\`.\`${table}\``);
      await connection.query(schema["Create Table"]);
    }
    await connection.query("SET FOREIGN_KEY_CHECKS = 1");
    await connection.query(fs.readFileSync(
      path.join(root, "server/migrations/016_externe_beginstanden.sql"), "utf8",
    ));
    await connection.query(fs.readFileSync(
      path.join(root, "server/migrations/021_factuurregels_negatieve_bedragen.sql"),
      "utf8",
    ));
    const platformMigration = fs.readFileSync(
      path.join(root, "server/migrations/022_reisbureau_platformboekingen.sql"),
      "utf8",
    );
    for (const statement of platformMigration.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) {
      await connection.query(statement);
    }
    const paymentMigration = fs.readFileSync(
      path.join(root, "server/migrations/023_factuurbetalingen.sql"),
      "utf8",
    );
    const [[paymentSchema]] = await connection.query(
      `SELECT COUNT(*) AS columns_found
       FROM information_schema.columns
       WHERE table_schema = ? AND (
         (table_name = 'banktransacties' AND column_name IN (
           'verkoopfactuur_id', 'inkoopfactuur_id', 'verkoopfactuur_status_vooraf'
         ))
         OR (table_name = 'inkoopfacturen' AND column_name = 'betaaldatum')
       )`,
      [database],
    );
    if (Number(paymentSchema.columns_found) === 0) {
      for (const statement of paymentMigration.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) {
        await connection.query(statement);
      }
    } else if (Number(paymentSchema.columns_found) !== 4) {
      throw new Error("De betalingsmigratie 023 is onvolledig in het gekloonde schema.");
    }
    const allocationMigration = fs.readFileSync(
      path.join(root, "server/migrations/024_verdeelde_factuurbetalingen.sql"),
      "utf8",
    );
    for (const statement of allocationMigration.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) {
      await connection.query(statement);
    }
    const settlementMigration = fs.readFileSync(
      path.join(root, "server/migrations/025_factuurjournaal_afboekingen.sql"),
      "utf8",
    );
    for (const statement of settlementMigration.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) {
      await connection.query(statement);
    }
    await connection.query(`INSERT INTO grootboekrekeningen
      (id, rekeningcode, naam, categorie, normale_zijde, externe_verplicht)
      VALUES (1,'DEBI','Debiteuren','BALANS','debit',1), (2,'BTWX','Btw','BALANS','credit',0),
      (3,'OMZET','Omzet','W&V','credit',0), (4,'CRED','Crediteuren','BALANS','credit',1),
      (5,'KOST','Kosten','W&V','debit',0), (6,'BANK','Bank','BALANS','debit',0),
      (7,'KAS','Kas','BALANS','debit',0), (8,'TOUR','Tussenrekening tours','BALANS','debit',0),
      (9,'VSCH','Betalings en afrondingsverschillen','W&V','debit',0),
      (10,'X','Kruispost algemeen','BALANS','debit',0),
      (11,'BTWV','Btw kwartaalafsluiting','BALANS','credit',0),
      (12,'KOTO','Kosten tours','W&V','debit',0),
      (13,'INACTIEF','Inactief','BALANS','debit',0),
      (14,'PRIV','Privé','BALANS','credit',0)`);
    await connection.query("UPDATE grootboekrekeningen SET actief = 0 WHERE id = 13");
    await connection.query("INSERT INTO externen (id,code,naam,relatietype) VALUES (1,'K','Klant','klant'),(2,'L','Leverancier','leverancier')");
    await connection.query("INSERT INTO rubrieken (nummer, Omschrijving) VALUES (4, 'Kosten')");
    if (Number(yearTable.aantal)) {
      await connection.query("INSERT INTO boekjaren (jaar, beginstanden_beschikbaar) VALUES (2026, 1)");
    }
    await connection.query("INSERT INTO boekhoudinstellingen (id,voorbelasting_rekening_id,af_te_dragen_rekening_id,verkooprekening_ids,geconfigureerd,boekjaar,start_factuurnummer,bankrekening_id) VALUES (1,2,2,'[]',1,2026,1,6)");
    if (!Number(yearTable.aantal)) {
      const fiscalYearMigration = fs.readFileSync(
        path.join(root, "server/migrations/028_boekjaren.sql"), "utf8",
      );
      for (const statement of fiscalYearMigration.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) {
        await connection.query(statement);
      }
    }
    const openingMigration = fs.readFileSync(
      path.join(root, "server/migrations/029_boekjaar_beginstanden.sql"), "utf8",
    );
    const [createOpeningTable] = openingMigration
      .split(/;\s*(?:\r?\n|$)/)
      .map((part) => part.trim())
      .filter(Boolean);
    await connection.query(createOpeningTable);
    await connection.query(
      "ALTER TABLE externe_beginstanden ADD COLUMN boekjaar SMALLINT UNSIGNED NULL FIRST",
    );
    await connection.query(
      "UPDATE grootboekrekeningen SET beginstand = 100 WHERE id IN (1, 4)",
    );
    await connection.query(
      `INSERT INTO externe_beginstanden
       (grootboekrekening_id, externe_id, bedrag) VALUES (1, 1, 100), (4, 2, 100)`,
    );
    for (const statement of openingMigration.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) {
      await connection.query(statement);
    }

    const probe = net.createServer();
    await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    server = spawn(process.execPath, ["server/index.js"], {
      cwd: root,
      env: { ...process.env, DB_NAME: database, API_PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stderr.on("data", (chunk) => process.stderr.write(chunk));
    await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(() => { throw new Error("De testserver is gestopt."); }),
    ]);
    const base = `http://127.0.0.1:${port}/api`;
    async function request(url, method, data, headers = {}) {
      const response = await fetch(base + url, {
        method,
        headers: { "content-type": "application/json", ...headers },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    }
    const initialSettings = await request("/boekhoudinstellingen", "GET");
    assert.equal(initialSettings.status, 200);
    assert.equal(initialSettings.body.openingBalancesAvailable, true);
    const settings2027 = await request("/boekhoudinstellingen", "PUT", {
      ...initialSettings.body, fiscalYear: 2027, paymentTermDays: 30,
    });
    assert.equal(settings2027.status, 200);
    assert.equal(settings2027.body.openingBalancesAvailable, false);
    assert.deepEqual(settings2027.body.fiscalYears, [2026, 2027]);
    const staleSettings = await request("/boekhoudinstellingen", "PUT", {
      ...initialSettings.body, paymentTermDays: 30,
    }, { "X-Actief-Boekjaar": "2026" });
    assert.equal(staleSettings.status, 409);
    assert.equal((await request("/boekhoudinstellingen", "GET")).body.fiscalYear, 2027);
    const newAccount = {
      rekeningcode: "JAARTEST", naam: "Jaartest", categorie: "BALANS",
      normale_zijde: "debit", externe_verplicht: false, beginstand: 10, reknr: "4999",
    };
    assert.equal((await request("/grootboekrekeningen", "POST", newAccount)).status, 201);
    const zeroAccount = await request("/grootboekrekeningen", "POST", {
      ...newAccount, rekeningcode: "JAARZERO", beginstand: 0,
    });
    assert.equal(zeroAccount.status, 201);
    const accountUrl = `/grootboekrekeningen/${zeroAccount.body.id}`;
    const zeroAccountSettings = { ...newAccount, rekeningcode: "JAARZERO" };
    assert.equal((await request(accountUrl, "PATCH", zeroAccountSettings)).status, 200);
    assert.equal((await request(accountUrl, "PATCH", {
      ...zeroAccountSettings, naam: "Gewijzigd", beginstand: 0,
    })).status, 200);
    assert.equal((await request(accountUrl, "PATCH", {
      ...zeroAccountSettings, beginstand: 0, externe_verplicht: true, externe_beginstanden: [],
    })).status, 200);
    await connection.query(
      `UPDATE grootboekrekening_beginstanden
       SET bedrag = 10 WHERE boekjaar = 2027 AND grootboekrekening_id = ?`,
      [zeroAccount.body.id],
    );
    await connection.query(
      "INSERT INTO externe_beginstanden (boekjaar, grootboekrekening_id, externe_id, bedrag) VALUES (2027, ?, 1, 10)",
      [zeroAccount.body.id],
    );
    const externalAccount = { ...zeroAccountSettings, externe_verplicht: true };
    assert.equal((await request(accountUrl, "PATCH", {
      ...externalAccount, naam: "Gewijzigd",
    })).status, 200);
    assert.equal((await request(accountUrl, "PATCH", {
      ...externalAccount, normale_zijde: "credit",
    })).status, 409);
    const [externalBalances] = await connection.query(
      "SELECT bedrag FROM externe_beginstanden WHERE boekjaar = 2027 AND grootboekrekening_id = ?",
      [zeroAccount.body.id],
    );
    assert.deepEqual(externalBalances.map((row) => Number(row.bedrag)), [10]);
    const settings2027Data = await request("/startgegevens");
    assert.equal(
      Number(settings2027Data.body.grootboekrekeningen.find((account) => account.id === zeroAccount.body.id).beginstand),
      10,
    );
    await connection.query(
      "UPDATE grootboekrekening_beginstanden SET bedrag = 0 WHERE boekjaar = 2027",
    );
    await connection.query(
      "DELETE FROM externe_beginstanden WHERE boekjaar = 2027",
    );
    const active2027 = await request("/boekjaren/2027/beginstanden/activeren", "POST", {});
    assert.equal(active2027.status, 200);
    const settings2026Check = await request("/boekhoudinstellingen", "PUT", {
      ...settings2027.body, fiscalYear: 2026,
    });
    assert.equal(settings2026Check.status, 200);
    const settings2026Data = await request("/startgegevens");
    assert.equal(
      Number(settings2026Data.body.grootboekrekeningen.find((account) => account.id === zeroAccount.body.id).beginstand),
      0,
    );
    assert.equal((await request("/boekjaren/2026/afsluitvoorbeeld?resultaatrekening_id=6", "GET")).status, 200);
    const settings2026 = await request("/boekhoudinstellingen", "GET");
    assert.equal(settings2026.status, 200);
    assert.equal(settings2026.body.openingBalancesAvailable, true);
    const preview = await request("/boekjaren/2026/afsluitvoorbeeld?resultaatrekening_id=6", "GET");
    assert.equal(preview.status, 200);
    assert.equal(preview.body.profit, "0.00");
    assert.equal(preview.body.nextYear, 2027);
    assert.equal((await request("/boekjaren/2027/beginstanden/overnemen", "POST", {
      resultAccountId: 6,
    })).status, 409);
    const carriedForward = await request("/boekjaren/2027/beginstanden/overnemen", "POST", {
      resultAccountId: 6, replace: true,
    });
    assert.equal(carriedForward.status, 200, JSON.stringify(carriedForward.body));
    assert.equal(carriedForward.body.sourceYear, 2026);
    assert.equal((await request("/boekjaren/2026/afsluitvoorbeeld?resultaatrekening_id=3", "GET")).status, 409);
    const [[previewPostingCount]] = await connection.query("SELECT COUNT(*) AS aantal FROM journaalposten");
    assert.equal(Number(previewPostingCount.aantal), 0);
    const [settlementSalesPosting] = await connection.query(
      `INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, referentie)
       VALUES ('2026-04-01', 'VF-SETTLE-SALES', 'Verkoopfactuur', 'SETTLE-SALES')`,
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 1, 1, 'Debiteur', 100, 0),
              (?, 2, 3, NULL, 'Omzet', 0, 100)`,
      [settlementSalesPosting.insertId, settlementSalesPosting.insertId],
    );
    const [settlementSalesInvoice] = await connection.query(
      `INSERT INTO facturen
       (factuurnummer, klant_id, journaalpost_id, factuurdatum, status,
        subtotaal, btw_totaal, totaal)
       VALUES ('SETTLE-SALES', 1, ?, '2026-04-01', 'open', 100, 0, 100)`,
      [settlementSalesPosting.insertId],
    );
    const settlementSalesSources = [];
    for (const [number, date, amount, counterAccount, counterSide] of [
      ["CASH-SALES-1", "2026-04-02", 30, 7, "debet"],
      ["CREDIT-NOTE-SALES", "2026-04-03", 20, 3, "debet"],
      ["CASH-SALES-2", "2026-04-04", 50, 7, "debet"],
    ]) {
      const [posting] = await connection.query(
        "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving) VALUES (?, ?, ?)",
        [date, number, number],
      );
      await connection.query(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
          omschrijving, debet_bedrag, credit_bedrag)
         VALUES (?, 1, 1, 1, 'Afboeking debiteur', 0, ?),
                (?, 2, ?, NULL, ?, ?, ?)`,
        [
          posting.insertId, amount, posting.insertId, counterAccount, number,
          counterSide === "debet" ? amount : 0,
          counterSide === "credit" ? amount : 0,
        ],
      );
      settlementSalesSources.push(posting.insertId);
    }
    const populatedPreview = await request("/boekjaren/2026/afsluitvoorbeeld?resultaatrekening_id=6", "GET");
    assert.equal(populatedPreview.status, 200);
    assert.equal(populatedPreview.body.profit, "80.00");
    const finalize = { resultAccountId: 6, privateAccountId: 7 };
    assert.equal((await request("/boekjaren/2026/definitief", "POST", { ...finalize, privateAccountId: 6 })).status, 400);
    const finalized = await request("/boekjaren/2026/definitief", "POST", finalize);
    assert.equal(finalized.status, 201, JSON.stringify(finalized.body));
    assert.equal((await request("/boekjaren/2026/definitief", "POST", finalize)).status, 409);
    const finalizedPreview = await request("/boekjaren/2026/afsluitvoorbeeld?resultaatrekening_id=6", "GET");
    assert.equal(finalizedPreview.body.finalized, true);
    assert.equal(finalizedPreview.body.profit, "80.00");
    const openingOf = async (accountId) => Number((await connection.query(
      "SELECT bedrag FROM grootboekrekening_beginstanden WHERE boekjaar = 2027 AND grootboekrekening_id = ?",
      [accountId],
    ))[0][0].bedrag);
    assert.equal(await openingOf(7), 0);
    const [[closingEntry]] = await connection.query("SELECT id FROM journaalposten WHERE boeknummer = 'JAAR-2026'");
    assert.equal((await request(`/journaalposten/${closingEntry.id}`, "DELETE")).status, 409);
    assert.equal((await request("/boekjaren/2026/definitief", "DELETE")).status, 204);
    assert.equal((await request("/boekjaren/2026/definitief", "DELETE")).status, 404);
    assert.notEqual(await openingOf(7), 0);
    assert.equal(populatedPreview.body.externalOpenings.length, 2);
    assert.equal(
      populatedPreview.body.externalOpenings.find((opening) =>
        opening.accountId === 1 && opening.externalId === 1,
      )?.amount,
      "100.00",
    );
    assert.equal(
      populatedPreview.body.externalOpenings.find((opening) =>
        opening.accountId === 4 && opening.externalId === 2,
      )?.amount,
      "100.00",
    );
    const salesSettlementUrl = `/facturen/${settlementSalesInvoice.insertId}/afboekingen`;
    const salesSettlements = await request(salesSettlementUrl, "GET");
    assert.equal(salesSettlements.status, 200);
    assert.equal(salesSettlements.body.journaalregels.length, 3);
    const salesCashLine = salesSettlements.body.journaalregels.find(
      (line) => Number(line.journaalpost_id) === settlementSalesSources[0],
    );
    await connection.query("UPDATE boekhoudinstellingen SET boekjaar = 2027 WHERE id = 1");
    assert.equal((await request(`/journaalposten/${settlementSalesSources[0]}`, "DELETE")).status, 409);
    assert.equal((await request(`/facturen/${settlementSalesInvoice.insertId}`, "DELETE")).status, 409);
    assert.equal((await request(salesSettlementUrl, "POST", {
      journaalpost_id: settlementSalesSources[0], journaalregel_nummer: salesCashLine.regelnummer, bedrag: 15,
    })).status, 409);
    await connection.query(
      "UPDATE journaalposten SET boekdatum = '2027-01-02' WHERE id = ?",
      [settlementSalesSources[0]],
    );
    assert.equal((await request(salesSettlementUrl, "POST", {
      journaalpost_id: settlementSalesSources[0], journaalregel_nummer: salesCashLine.regelnummer, bedrag: 15,
    }, { "X-Actief-Boekjaar": "2026" })).status, 409);
    const previousYearSettlement = await request(salesSettlementUrl, "POST", {
      journaalpost_id: settlementSalesSources[0], journaalregel_nummer: salesCashLine.regelnummer, bedrag: 15,
    });
    assert.equal(previousYearSettlement.status, 201);
    const crossYearAllocations = await request(salesSettlementUrl, "GET");
    assert.equal(crossYearAllocations.body.afgeboekt, 15);
    assert.equal((await request(
      `${salesSettlementUrl}/${crossYearAllocations.body.afboekingen[0].id}`, "DELETE",
    )).status, 200);
    await connection.query(
      "UPDATE journaalposten SET boekdatum = '2026-04-02' WHERE id = ?",
      [settlementSalesSources[0]],
    );
    await connection.query("UPDATE boekhoudinstellingen SET boekjaar = 2026 WHERE id = 1");
    assert.equal((await request(salesSettlementUrl, "POST", {
      journaalpost_id: settlementSalesSources[0], journaalregel_nummer: salesCashLine.regelnummer, bedrag: 15,
    })).status, 201);
    assert.equal((await request(salesSettlementUrl, "POST", {
      journaalpost_id: settlementSalesSources[0], journaalregel_nummer: salesCashLine.regelnummer, bedrag: 20,
    })).status, 409);
    assert.equal((await request(salesSettlementUrl, "POST", {
      journaalpost_id: settlementSalesSources[0], journaalregel_nummer: salesCashLine.regelnummer, bedrag: 15,
    })).status, 201);
    const salesCreditLine = salesSettlements.body.journaalregels.find(
      (line) => Number(line.journaalpost_id) === settlementSalesSources[1],
    );
    assert.equal((await request(salesSettlementUrl, "POST", {
      journaalpost_id: settlementSalesSources[1], journaalregel_nummer: salesCreditLine.regelnummer, bedrag: 20,
    })).status, 201);
    const salesLastLine = salesSettlements.body.journaalregels.find(
      (line) => Number(line.journaalpost_id) === settlementSalesSources[2],
    );
    const fullySettledSales = await request(salesSettlementUrl, "POST", {
      journaalpost_id: settlementSalesSources[2], journaalregel_nummer: salesLastLine.regelnummer, bedrag: 50,
    });
    assert.equal(fullySettledSales.status, 201);
    assert.equal(fullySettledSales.body.status, "paid");
    assert.equal(fullySettledSales.body.betaaldatum, "2026-04-04");
    assert.equal((await request(`/journaalposten/${settlementSalesSources[2]}`, "DELETE")).status, 409);
    const salesAfterFullPayment = await request(salesSettlementUrl, "GET");
    assert.equal(salesAfterFullPayment.body.afgeboekt, 100);
    assert.equal(salesAfterFullPayment.body.openstaand, 0);
    const lastSalesLink = salesAfterFullPayment.body.afboekingen.at(-1);
    assert.equal((await request(`${salesSettlementUrl}/${lastSalesLink.id}`, "DELETE")).status, 200);
    const reopenedSales = await request(salesSettlementUrl, "GET");
    assert.equal(reopenedSales.body.openstaand, 50);
    const [[reopenedSalesRow]] = await connection.query(
      "SELECT status, betaaldatum FROM facturen WHERE id = ?",
      [settlementSalesInvoice.insertId],
    );
    assert.equal(reopenedSalesRow.status, "open");
    assert.equal(reopenedSalesRow.betaaldatum, null);

    const [settlementPurchasePosting] = await connection.query(
      `INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, referentie)
       VALUES ('2026-04-01', 'IF-SETTLE-PURCHASE', 'Inkoopfactuur', 'SETTLE-PURCHASE')`,
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 5, NULL, 'Kosten', 80, 0),
              (?, 2, 4, 2, 'Crediteur', 0, 80)`,
      [settlementPurchasePosting.insertId, settlementPurchasePosting.insertId],
    );
    const [settlementPurchaseInvoice] = await connection.query(
      `INSERT INTO inkoopfacturen
       (factuurnummer, leverancier_id, factuurdatum, vervaldatum,
        subtotaal, btw_totaal, totaal, journaalpost_id)
       VALUES ('SETTLE-PURCHASE', 2, '2026-04-01', '2026-04-15', 80, 0, 80, ?)`,
      [settlementPurchasePosting.insertId],
    );
    const [settlementPurchaseSource] = await connection.query(
      "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving) VALUES ('2026-04-05', 'CASH-PURCHASE', 'Kasbetaling inkoopfactuur')",
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 4, 2, 'Crediteurbetaling', 50, 0),
              (?, 2, 7, NULL, 'Kas', 0, 50)`,
      [settlementPurchaseSource.insertId, settlementPurchaseSource.insertId],
    );
    const purchaseSettlementUrl = `/inkoopfacturen/${settlementPurchaseInvoice.insertId}/afboekingen`;
    const purchaseCandidates = await request(purchaseSettlementUrl, "GET");
    const purchasePaymentLine = purchaseCandidates.body.journaalregels.find(
      (line) => Number(line.journaalpost_id) === settlementPurchaseSource.insertId,
    );
    assert.ok(purchasePaymentLine);
    assert.equal((await request(purchaseSettlementUrl, "POST", {
      journaalpost_id: settlementPurchaseSource.insertId,
      journaalregel_nummer: purchasePaymentLine.regelnummer,
      bedrag: 50,
    })).status, 201);
    const [[paidPurchaseAfterJournalSettlement]] = await connection.query(
      "SELECT betaaldatum FROM inkoopfacturen WHERE id = ?",
      [settlementPurchaseInvoice.insertId],
    );
    assert.equal(paidPurchaseAfterJournalSettlement.betaaldatum, null);
    const [settlementPurchaseCredit] = await connection.query(
      "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving) VALUES ('2026-04-06', 'CREDIT-NOTE-PURCHASE', 'Creditnota leverancier')",
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 4, 2, 'Crediteur creditnota', 30, 0),
              (?, 2, 5, NULL, 'Kosten creditnota', 0, 30)`,
      [settlementPurchaseCredit.insertId, settlementPurchaseCredit.insertId],
    );
    const purchaseAfterCash = await request(purchaseSettlementUrl, "GET");
    const purchaseCreditLine = purchaseAfterCash.body.journaalregels.find(
      (line) => Number(line.journaalpost_id) === settlementPurchaseCredit.insertId,
    );
    assert.ok(purchaseCreditLine);
    assert.equal((await request(purchaseSettlementUrl, "POST", {
      journaalpost_id: settlementPurchaseCredit.insertId,
      journaalregel_nummer: purchaseCreditLine.regelnummer,
      bedrag: 30,
    })).status, 201);
    const [[fullyPaidPurchase]] = await connection.query(
      "SELECT betaaldatum FROM inkoopfacturen WHERE id = ?",
      [settlementPurchaseInvoice.insertId],
    );
    assert.equal(fullyPaidPurchase.betaaldatum, "2026-04-06");

    const supplierDocument = {
      leverancier_id: 2, factuurdatum: "2026-04-07", vervaldatum: "2026-04-07",
      crediteurenrekening_id: 4, voorbelasting_rekening_id: 2,
    };
    const documentLine = (amount) => ({
      omschrijving: "Retour", grootboekrekening_id: 5, netto_bedrag: amount, btw_percentage: 21,
    });
    assert.equal((await request("/inkoopfacturen", "POST", {
      ...supplierDocument, factuurnummer: "CN-MIXED", regels: [documentLine(-10), documentLine(20)],
    })).status, 400);
    const creditNote = await request("/inkoopfacturen", "POST", {
      ...supplierDocument, factuurnummer: "CN-1", regels: [documentLine(-10)],
    });
    assert.equal(creditNote.status, 201);
    assert.equal(creditNote.body.totaal, -12.1);
    assert.deepEqual(
      creditNote.body.journaalpost.lines.map((line) => [line.account, line.debit, line.credit]),
      [["KOST", 0, 10], ["BTWX", 0, 2.1], ["CRED", 12.1, 0]],
    );
    const debitInvoice = await request("/inkoopfacturen", "POST", {
      ...supplierDocument, factuurnummer: "CN-INVOICE", regels: [documentLine(5)],
    });
    const creditNoteUrl = `/inkoopfacturen/${creditNote.body.id}/afboekingen`;
    const debitInvoiceUrl = `/inkoopfacturen/${debitInvoice.body.id}/afboekingen`;
    const offsetLine = (await request(debitInvoiceUrl, "GET")).body.journaalregels.find(
      (line) => Number(line.journaalpost_id) === creditNote.body.journaalpost_id,
    );
    const offset = {
      journaalpost_id: offsetLine.journaalpost_id, journaalregel_nummer: offsetLine.regelnummer,
    };
    assert.equal((await request(debitInvoiceUrl, "POST", { ...offset, bedrag: 6.05 })).status, 201);
    assert.equal((await request(creditNoteUrl, "GET")).body.openstaand, 6.05);

    const [refund] = await connection.query(
      "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving) VALUES ('2026-04-08', 'REFUND-CN', 'Terugbetaling')",
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 7, NULL, 'Kas', 6.05, 0), (?, 2, 4, 2, 'Crediteur', 0, 6.05)`,
      [refund.insertId, refund.insertId],
    );
    const refunded = await request(creditNoteUrl, "POST", {
      journaalpost_id: refund.insertId, journaalregel_nummer: 2, bedrag: 6.05,
    });
    assert.equal(refunded.status, 201);
    assert.equal(refunded.body.betaaldatum, "2026-04-08");
    const settledNote = await request(creditNoteUrl, "GET");
    assert.equal(settledNote.body.openstaand, 0);
    assert.equal((await request(
      `${creditNoteUrl}/${settledNote.body.afboekingen[0].id}`, "DELETE",
    )).body.betaaldatum, null);
    const allocationInvoices = [];
    for (const [number, amount, status] of [["GROUP-A", 356.25, "open"], ["GROUP-B", 285, "sent"]]) {
      const [posting] = await connection.query(
        "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, referentie) VALUES ('2026-04-01', ?, ?, ?)",
        [`VF-${number}`, number, number],
      );
      await connection.query(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id, externe_id, debet_bedrag, credit_bedrag)
         VALUES (?, 1, 1, 1, ?, 0), (?, 2, 3, NULL, 0, ?)`,
        [posting.insertId, amount, posting.insertId, amount],
      );
      const [invoiceRow] = await connection.query(
        `INSERT INTO facturen (factuurnummer, klant_id, journaalpost_id, factuurdatum, status, totaal)
         VALUES (?, 1, ?, '2026-04-01', ?, ?)`,
        [number, posting.insertId, status, amount],
      );
      allocationInvoices.push({ id: invoiceRow.insertId, postingId: posting.insertId });
    }
    const [allocationPosting] = await connection.query(
      `INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, referentie)
       VALUES ('2026-04-03', 'GROUP-PAYMENT', 'Gecombineerde betaling', 'GROUP-B')`,
    );
    const [allocationBank] = await connection.query(
      `INSERT INTO banktransacties
       (rekening_iban, bank_referentie, boekdatum, bedrag, valuta, tegenpartij, omschrijving,
        tegenpartij_externe_id, status, journaalpost_id, grootboekrekening_code)
       VALUES ('NL00BANK0000000000', 'GROUP-PAYMENT', '2026-04-03', 641.25, 'EUR',
         'Klant', 'Gecombineerde betaling', 1, 'geboekt', ?, 'BANK')`,
      [allocationPosting.insertId],
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id, externe_id, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 6, NULL, 641.25, 0), (?, 2, 10, NULL, 0, 641.25)`,
      [allocationPosting.insertId, allocationPosting.insertId],
    );
    const allocationUrl = `/banktransacties/${allocationBank.insertId}/factuurverdeling`;
    const allocationIds = allocationInvoices.map((item) => item.id);
    assert.equal((await request(allocationUrl, "POST", {
      factuur_ids: [allocationIds[0]], verschil_afboeken: false,
    })).status, 409);
    assert.equal((await request(allocationUrl, "POST", {
      factuur_ids: [allocationIds[0], allocationIds[0]], verschil_afboeken: false,
    })).status, 400);
    await connection.query("UPDATE banktransacties SET tegenpartij_externe_id = 2 WHERE id = ?", [allocationBank.insertId]);
    assert.equal((await request(allocationUrl, "POST", {
      factuur_ids: allocationIds, verschil_afboeken: false,
    })).status, 409);
    await connection.query("UPDATE banktransacties SET tegenpartij_externe_id = 1 WHERE id = ?", [allocationBank.insertId]);
    await connection.query(
      "UPDATE journaalregels SET grootboekrekening_id = 5 WHERE journaalpost_id = ? AND regelnummer = 2",
      [allocationPosting.insertId],
    );
    assert.equal((await request(allocationUrl, "POST", {
      factuur_ids: allocationIds, verschil_afboeken: false,
    })).status, 409);
    await connection.query(
      "UPDATE journaalregels SET grootboekrekening_id = 10 WHERE journaalpost_id = ? AND regelnummer = 2",
      [allocationPosting.insertId],
    );
    const allocated = await request(allocationUrl, "POST", {
      factuur_ids: allocationIds, verschil_afboeken: false,
    });
    assert.equal(allocated.status, 200, JSON.stringify(allocated.body));
    assert.equal(allocated.body.facturen.length, 2);
    const [paidAllocationInvoices] = await connection.query(
      "SELECT status, betaaldatum FROM facturen WHERE id IN (?) ORDER BY id", [allocationIds],
    );
    assert.ok(paidAllocationInvoices.every((item) => item.status === "paid" && item.betaaldatum === "2026-04-03"));
    const [[debtorAllocation]] = await connection.query(
      "SELECT grootboekrekening_id, externe_id, credit_bedrag FROM journaalregels WHERE journaalpost_id = ? AND regelnummer = 2",
      [allocationPosting.insertId],
    );
    assert.equal(debtorAllocation.grootboekrekening_id, 1);
    assert.equal(debtorAllocation.externe_id, 1);
    assert.equal(Number(debtorAllocation.credit_bedrag), 641.25);
    assert.equal((await request(`/banktransacties/${allocationBank.insertId}/journaalpost/${allocationPosting.insertId}`, "DELETE")).status, 409);
    assert.equal((await request(`/banktransacties/${allocationBank.insertId}/tegenrekening`, "PATCH", { externe_id: 1 })).status, 409);
    assert.equal((await request(allocationUrl, "POST", {
      factuur_ids: allocationIds, verschil_afboeken: false,
    })).status, 409);
    assert.equal((await request(`/banktransacties/${allocationBank.insertId}/factuurbetaling`, "POST", {
      type: "verkoop", invoice_id: allocationIds[0], manual: true,
    })).status, 409);
    const bankWithAllocation = (await request("/banktransacties", "GET")).body.find(
      (item) => Number(item.id) === allocationBank.insertId,
    );
    assert.equal(bankWithAllocation.verdeling_actief, true);
    assert.deepEqual(bankWithAllocation.verdeling_facturen, ["GROUP-A", "GROUP-B"]);
    await connection.query(
      "UPDATE journaalregels SET credit_bedrag = 640 WHERE journaalpost_id = ? AND regelnummer = 2",
      [allocationPosting.insertId],
    );
    assert.equal((await request(allocationUrl, "DELETE")).status, 409);
    await connection.query(
      "UPDATE journaalregels SET credit_bedrag = 641.25 WHERE journaalpost_id = ? AND regelnummer = 2",
      [allocationPosting.insertId],
    );
    const unallocated = await request(allocationUrl, "DELETE");
    assert.equal(unallocated.status, 200, JSON.stringify(unallocated.body));
    const [restoredAllocationInvoices] = await connection.query(
      "SELECT status, betaaldatum FROM facturen WHERE id IN (?) ORDER BY id", [allocationIds],
    );
    assert.deepEqual(restoredAllocationInvoices.map((item) => item.status), ["open", "sent"]);
    assert.ok(restoredAllocationInvoices.every((item) => item.betaaldatum === null));
    const [[restoredCounter]] = await connection.query(
      "SELECT grootboekrekening_id, externe_id, credit_bedrag FROM journaalregels WHERE journaalpost_id = ? AND regelnummer = 2",
      [allocationPosting.insertId],
    );
    assert.equal(restoredCounter.grootboekrekening_id, 10);
    assert.equal(restoredCounter.externe_id, null);
    assert.equal(Number(restoredCounter.credit_bedrag), 641.25);

    for (const amount of [641.20, 641.30]) {
      await connection.query("UPDATE banktransacties SET bedrag = ? WHERE id = ?", [amount, allocationBank.insertId]);
      await connection.query(
        "UPDATE journaalregels SET debet_bedrag = ? WHERE journaalpost_id = ? AND regelnummer = 1",
        [amount, allocationPosting.insertId],
      );
      await connection.query(
        "UPDATE journaalregels SET credit_bedrag = ? WHERE journaalpost_id = ? AND regelnummer = 2",
        [amount, allocationPosting.insertId],
      );
      assert.equal((await request(allocationUrl, "POST", {
        factuur_ids: allocationIds, verschil_afboeken: false,
      })).status, 409);
      const withDifference = await request(allocationUrl, "POST", {
        factuur_ids: allocationIds, verschil_afboeken: true,
      });
      assert.equal(withDifference.status, 200, JSON.stringify(withDifference.body));
      const [[differenceLine]] = await connection.query(
        "SELECT debet_bedrag, credit_bedrag FROM journaalregels WHERE journaalpost_id = ? AND grootboekrekening_id = 9",
        [allocationPosting.insertId],
      );
      assert.equal(Number(differenceLine.debet_bedrag), amount < 641.25 ? 0.05 : 0);
      assert.equal(Number(differenceLine.credit_bedrag), amount > 641.25 ? 0.05 : 0);
      assert.equal((await request(allocationUrl, "DELETE")).status, 200);
      const [[remainingDifference]] = await connection.query(
        "SELECT COUNT(*) AS aantal FROM journaalregels WHERE journaalpost_id = ? AND grootboekrekening_id = 9",
        [allocationPosting.insertId],
      );
      assert.equal(remainingDifference.aantal, 0);
    }
    await connection.query("DELETE FROM banktransacties WHERE id = ?", [allocationBank.insertId]);
    await connection.query("DELETE FROM journaalregels WHERE journaalpost_id = ?", [allocationPosting.insertId]);
    await connection.query("DELETE FROM journaalposten WHERE id = ?", [allocationPosting.insertId]);
    await connection.query("DELETE FROM facturen WHERE id IN (?)", [allocationIds]);
    await connection.query("DELETE FROM journaalregels WHERE journaalpost_id IN (?)", [allocationInvoices.map((item) => item.postingId)]);
    await connection.query("DELETE FROM journaalposten WHERE id IN (?)", [allocationInvoices.map((item) => item.postingId)]);
    const bankImport = {
      rekening_iban: "NL00BANK0000000000",
      bank_referentie: "reimport-test",
      boekdatum: "2026-04-01",
      bedrag: -25,
      valuta: "EUR",
      tegenpartij: "Tegenpartijbank",
      tegenpartij_rekeningnummer: "NL11BANK0000000001",
      omschrijving: "Banktest",
    };
    const wrongYearImport = await request("/banktransacties/import", "POST", {
      transacties: [bankImport, { ...bankImport, bank_referentie: "ander-jaar", boekdatum: "2027-01-01" }],
    });
    assert.equal(wrongYearImport.status, 409);
    assert.match(wrongYearImport.body.fout, /boekjaar 2026/);
    const [[unimported]] = await connection.query("SELECT COUNT(*) AS aantal FROM banktransacties");
    assert.equal(Number(unimported.aantal), 0);
    const firstBankImport = await request("/banktransacties/import", "POST", {
      transacties: [bankImport],
    });
    assert.equal(firstBankImport.status, 201);
    assert.equal(firstBankImport.body.toegevoegd, 1);
    const createdExternal = await request("/externen", "POST", {
      code: "BT01",
      naam: "Tegenpartijbank",
      relatietype: "leverancier",
      rekeningnummer: bankImport.tegenpartij_rekeningnummer,
    });
    assert.equal(createdExternal.status, 201);
    const repeatedBankImport = await request("/banktransacties/import", "POST", {
      transacties: [bankImport],
    });
    assert.equal(repeatedBankImport.status, 201);
    assert.equal(repeatedBankImport.body.overgeslagen, 1);
    assert.equal(repeatedBankImport.body.aangevuld, 1);
    const [[bankRow]] = await connection.query(
      "SELECT id, tegenpartij_externe_id FROM banktransacties WHERE bank_referentie = ?",
      [bankImport.bank_referentie],
    );
    assert.equal(Number(bankRow.tegenpartij_externe_id), createdExternal.body.id);
    const existingExternalWithoutIban = await request("/externen", "POST", {
      code: "BT02",
      naam: "Bestaande relatie",
      relatietype: "leverancier",
    });
    assert.equal(existingExternalWithoutIban.status, 201);
    const externalWithDifferentIban = await request("/externen", "POST", {
      code: "BT03",
      naam: "Andere relatie",
      relatietype: "leverancier",
      rekeningnummer: "NL22BANK0000000002",
    });
    assert.equal(externalWithDifferentIban.status, 201);
    assert.equal((await request(
      `/banktransacties/${bankRow.id}/tegenrekening`,
      "PATCH",
      { externe_id: externalWithDifferentIban.body.id },
    )).status, 409);
    assert.equal((await request(
      `/banktransacties/${bankRow.id}/tegenrekening`,
      "PATCH",
      { externe_id: existingExternalWithoutIban.body.id },
    )).status, 204);
    const [[linkedExternal]] = await connection.query(
      "SELECT rekeningnummer FROM externen WHERE id = ?",
      [existingExternalWithoutIban.body.id],
    );
    assert.equal(linkedExternal.rekeningnummer, bankImport.tegenpartij_rekeningnummer);
    const importedBankRows = await request("/banktransacties", "GET");
    const linkedBankRow = importedBankRows.body.find(
      (row) => Number(row.id) === Number(bankRow.id),
    );
    assert.equal(linkedBankRow.tegenpartij_externe_naam, "Bestaande relatie");

    const removableImport = { ...bankImport, bank_referentie: "permanent-delete-test" };
    assert.equal((await request("/banktransacties/import", "POST", {
      transacties: [removableImport],
    })).status, 201);
    const [[removableBank]] = await connection.query(
      "SELECT id FROM banktransacties WHERE bank_referentie = ?",
      [removableImport.bank_referentie],
    );
    const bankDeleteUrl = `/banktransacties/${removableBank.id}`;
    assert.equal((await request(bankDeleteUrl, "DELETE", null, { "X-Actief-Boekjaar": "2027" })).status, 409);
    await connection.query("UPDATE banktransacties SET boekdatum = '2027-01-01' WHERE id = ?", [removableBank.id]);
    assert.equal((await request(bankDeleteUrl, "DELETE")).status, 409);
    await connection.query("UPDATE banktransacties SET boekdatum = '2026-04-01' WHERE id = ?", [removableBank.id]);
    const removablePosting = await request("/journaalposten", "POST", {
      boekdatum: removableImport.boekdatum,
      boeknummer: "BNK-DELETE-TEST",
      omschrijving: "Bankverwijdertest",
      banktransactie_id: removableBank.id,
      bank_rekeningcode: "BANK",
      regels: [
        { rekeningcode: "KOST", debet_bedrag: 25, credit_bedrag: 0 },
        { rekeningcode: "BANK", debet_bedrag: 0, credit_bedrag: 25 },
      ],
    });
    assert.equal(removablePosting.status, 201);
    assert.equal((await request(bankDeleteUrl, "DELETE")).status, 409);
    await connection.query("UPDATE banktransacties SET status = 'nieuw' WHERE id = ?", [removableBank.id]);
    assert.equal((await request(bankDeleteUrl, "DELETE")).status, 409);
    await connection.query("UPDATE banktransacties SET status = 'geboekt' WHERE id = ?", [removableBank.id]);
    assert.equal((await request(`${bankDeleteUrl}/journaalpost/${removablePosting.body.id}`, "DELETE")).status, 204);
    assert.equal((await request(bankDeleteUrl, "DELETE")).status, 204);
    assert.equal((await request(bankDeleteUrl, "DELETE")).status, 404);
    const reimported = await request("/banktransacties/import", "POST", { transacties: [removableImport] });
    assert.equal(reimported.body.toegevoegd, 1);
    const [[reimportedBank]] = await connection.query(
      "SELECT id FROM banktransacties WHERE bank_referentie = ?",
      [removableImport.bank_referentie],
    );
    assert.equal((await request(`/banktransacties/${reimportedBank.id}`, "DELETE")).status, 204);

    const vatBankImport = { ...bankImport, bank_referentie: "bank-vat-test", bedrag: -131.9 };
    assert.equal((await request("/banktransacties/import", "POST", {
      transacties: [vatBankImport],
    })).status, 201);
    const [[vatBank]] = await connection.query(
      "SELECT id FROM banktransacties WHERE bank_referentie = ?",
      [vatBankImport.bank_referentie],
    );
    const vatSource = fs.readFileSync(path.join(root, "src/journalVat.js"), "utf8");
    const { calculateBankJournalVat } = await import(
      `data:text/javascript;base64,${Buffer.from(vatSource).toString("base64")}`
    );
    const bankVatDraft = calculateBankJournalVat({
      transaction: vatBankImport,
      bankAccountCode: "BANK",
      lines: [
        { account: "KOST", amount: "121", vatRate: "21", description: "Kosten 21" },
        { account: "KOST", amount: "10.90", vatRate: "9", description: "Kosten 9" },
      ],
      accountForCode: (code) => code === "KOST" ? { vatDirection: "input" } : null,
      vatAccount: { code: "BTWX" },
    });
    assert.equal(bankVatDraft.error, "");
    const vatBankPosting = await request("/journaalposten", "POST", {
      boekdatum: vatBankImport.boekdatum,
      boeknummer: "BNK-VAT-TEST",
      omschrijving: "Bank met btw",
      banktransactie_id: vatBank.id,
      bank_rekeningcode: "BANK",
      regels: bankVatDraft.lines.map((line) => ({
        rekeningcode: line.account,
        externe_id: line.externalId || null,
        omschrijving: line.description,
        debet_bedrag: line.debit,
        credit_bedrag: line.credit,
        btw_percentage: line.vatRate,
        btw_bedrag: line.vatAmount ?? null,
      })),
    });
    assert.equal(vatBankPosting.status, 201);
    const [persistedBankVatLines] = await connection.query(
      `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag, jr.btw_percentage, jr.btw_bedrag
       FROM journaalregels jr JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ? ORDER BY jr.regelnummer`,
      [vatBankPosting.body.id],
    );
    assert.deepEqual(persistedBankVatLines.map((line) => [
      line.rekeningcode, Number(line.debet_bedrag), Number(line.credit_bedrag),
      Number(line.btw_percentage), line.btw_bedrag === null ? null : Number(line.btw_bedrag),
    ]), [
      ["BANK", 0, 131.9, 0, null],
      ["KOST", 100, 0, 21, -21],
      ["KOST", 10, 0, 9, -0.9],
      ["BTWX", 21.9, 0, 0, null],
    ]);
    assert.equal((await request(`/banktransacties/${vatBank.id}/journaalpost/${vatBankPosting.body.id}`, "DELETE")).status, 204);
    assert.equal((await request(`/banktransacties/${vatBank.id}`, "DELETE")).status, 204);

    const journalEntry = {
      boekdatum: "2026-04-02",
      boeknummer: "BOOKCODE-TEST",
      omschrijving: "Boekcode-test",
      boekcode: "D01",
      regels: [
        { rekeningcode: "KOST", debet_bedrag: 12, credit_bedrag: 0 },
        { rekeningcode: "BANK", debet_bedrag: 0, credit_bedrag: 12 },
      ],
    };
    const wrongYearJournal = await request("/journaalposten", "POST", {
      ...journalEntry, boekdatum: "2027-01-01",
    });
    assert.equal(wrongYearJournal.status, 409);
    assert.match(wrongYearJournal.body.fout, /boekjaar 2026/);
    const createdJournalEntry = await request("/journaalposten", "POST", journalEntry);
    assert.equal(createdJournalEntry.status, 201);
    assert.equal(createdJournalEntry.body.boekcode, "D01");
    assert.equal((await request(
      `/journaalposten/${createdJournalEntry.body.id}`, "PATCH",
      { ...journalEntry, boekdatum: "2027-01-01" },
    )).status, 409);
    await connection.query("UPDATE boekhoudinstellingen SET boekjaar = 2027 WHERE id = 1");
    assert.equal((await request(
      `/journaalposten/${createdJournalEntry.body.id}`, "PATCH",
      { ...journalEntry, boekdatum: "2027-01-01" },
    )).status, 409);
    const newYearJournal = await request("/journaalposten", "POST", {
      ...journalEntry, boekdatum: "2027-01-01", boeknummer: "BOOKCODE-2027",
    });
    assert.equal(newYearJournal.status, 201);
    assert.equal((await request(`/journaalposten/${newYearJournal.body.id}`, "DELETE")).status, 204);
    await connection.query("UPDATE boekhoudinstellingen SET boekjaar = 2026 WHERE id = 1");
    await connection.beginTransaction();
    await connection.query("UPDATE boekhoudinstellingen SET boekjaar = 2027 WHERE id = 1");
    const concurrentJournal = request("/journaalposten", "POST", {
      ...journalEntry, boeknummer: "CONCURRENT-YEAR",
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await connection.commit();
    assert.equal((await concurrentJournal).status, 409);
    await connection.query("UPDATE boekhoudinstellingen SET boekjaar = 2026 WHERE id = 1");
    const updatedJournalEntry = await request(
      `/journaalposten/${createdJournalEntry.body.id}`,
      "PATCH",
      { ...journalEntry, boekcode: "D17" },
    );
    assert.equal(updatedJournalEntry.status, 200);
    assert.equal(updatedJournalEntry.body.boekcode, "D17");
    const legacyJournalUpdate = await request(
      `/journaalposten/${createdJournalEntry.body.id}`,
      "PATCH",
      { ...journalEntry, boeknummer: "BOOKCODE-TEST", omschrijving: "Boekcode behouden", boekcode: undefined },
    );
    assert.equal(legacyJournalUpdate.status, 200);
    assert.equal(legacyJournalUpdate.body.boekcode, "D17");
    const renumbered = await request(
      `/journaalposten/${createdJournalEntry.body.id}`,
      "PATCH",
      { ...journalEntry, regelnummer: 7 },
    );
    assert.equal(renumbered.body.regelnummer, 7);
    assert.equal((await request(
      `/journaalposten/${createdJournalEntry.body.id}`,
      "PATCH",
      { ...journalEntry, regelnummer: 0 },
    )).status, 400);
    assert.equal((await request(
      `/journaalposten/${createdJournalEntry.body.id}`,
      "DELETE",
    )).status, 204);

    const purchase = {
      factuurnummer: "26-999", leverancier_id: 2, factuurdatum: "2026-04-01", vervaldatum: "2026-05-01",
      boekcode: "K01",
      crediteurenrekening_id: 4, voorbelasting_rekening_id: 2,
      regels: [{ omschrijving: "Kosten", grootboekrekening_id: 5, netto_bedrag: 100, btw_percentage: 21 }],
    };
    assert.equal((await request("/inkoopfacturen", "POST", { ...purchase, boekcode: "K001" })).status, 400);
    assert.equal((await request("/inkoopfacturen", "POST", {
      ...purchase, factuurdatum: "2027-01-01",
    })).status, 409);
    const createdPurchase = await request("/inkoopfacturen", "POST", purchase);
    assert.equal(createdPurchase.status, 201);
    assert.equal(createdPurchase.body.journaalpost.description, "Kosten");
    assert.equal(createdPurchase.body.boekcode, "K01");
    assert.equal(createdPurchase.body.journaalpost.code, "K01");
    const loadedPurchase = await request(`/inkoopfacturen/${createdPurchase.body.id}`, "GET");
    assert.equal(loadedPurchase.body.boekcode, "K01");
    const privatePurchase = {
      ...purchase,
      factuurnummer: "26-998",
      boekcode: null,
      regels: [
        { omschrijving: "Zakelijk gebruik", grootboekrekening_id: 5, netto_bedrag: 21.31, btw_percentage: 21 },
        { omschrijving: "Privégebruik", grootboekrekening_id: 14, netto_bedrag: 25.79, btw_percentage: 0 },
      ],
    };
    assert.equal((await request("/inkoopfacturen", "POST", {
      ...privatePurchase,
      regels: privatePurchase.regels.map((line) =>
        line.grootboekrekening_id === 14 ? { ...line, btw_percentage: 21 } : line,
      ),
    })).status, 400);
    const createdPrivatePurchase = await request(
      "/inkoopfacturen",
      "POST",
      privatePurchase,
    );
    assert.equal(createdPrivatePurchase.status, 201);
    assert.equal(createdPrivatePurchase.body.subtotaal, 47.1);
    assert.equal(createdPrivatePurchase.body.btw_totaal, 4.48);
    assert.equal(createdPrivatePurchase.body.totaal, 51.58);
    assert.deepEqual(
      createdPrivatePurchase.body.journaalpost.lines.map((line) => [
        line.account,
        line.debit,
        line.credit,
      ]),
      [
        ["KOST", 21.31, 0],
        ["PRIV", 25.79, 0],
        ["BTWX", 4.48, 0],
        ["CRED", 0, 51.58],
      ],
    );
    const invoice = {
      factuurnummer: "26-001", klant_id: 1, factuurdatum: "2026-04-01", vervaldatum: "2026-05-01",
      boekcode: "D01",
      status: "draft", subtotaal: 100, btw_totaal: 21, totaal: 121,
      debiteurenrekening_id: 1, btw_rekening_id: 2,
      regels: [{ omschrijving: "Dienst", rekeningcode: "OMZET", netto_bedrag: 100, btw_percentage: 21, btw_bedrag: 21, aantal: 1, eenheid: "", stukprijs: 100 }],
    };
    assert.equal((await request("/facturen", "POST", { ...invoice, totaal: 120 })).status, 400);
    assert.equal((await request("/facturen", "POST", { ...invoice, factuurdatum: "2026-02-30" })).status, 400);
    assert.equal((await request("/facturen", "POST", { ...invoice, boekcode: "D001" })).status, 400);
    assert.equal((await request("/facturen", "POST", {
      ...invoice, factuurdatum: "2027-01-01",
    })).status, 409);
    for (const code of ["DEBI", "BTWX", "INACTIEF"]) {
      const forbidden = {
        ...invoice,
        btw_rekening_id: null,
        btw_totaal: 0,
        totaal: 100,
        regels: [{ ...invoice.regels[0], rekeningcode: code, btw_percentage: 0, btw_bedrag: 0 }],
      };
      assert.equal((await request("/facturen", "POST", forbidden)).status, 400, code);
    }
    const mixedAccountsInvoice = {
      ...invoice,
      regels: [
        { ...invoice.regels[0], rekeningcode: "KOTO", netto_bedrag: 60, btw_bedrag: 12.6, stukprijs: 60 },
        { ...invoice.regels[0], rekeningcode: "TOUR", netto_bedrag: 30, btw_bedrag: 6.3, stukprijs: 30 },
        { ...invoice.regels[0], rekeningcode: "CRED", netto_bedrag: 10, btw_bedrag: 2.1, stukprijs: 10 },
      ],
    };
    const mixedAccounts = await request("/facturen", "POST", mixedAccountsInvoice);
    assert.equal(mixedAccounts.status, 201);
    const [mixedLines] = await connection.query(
      `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag, jr.externe_id
       FROM journaalregels jr JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ? ORDER BY jr.regelnummer`,
      [mixedAccounts.body.journaalpost_id],
    );
    assert.deepEqual(mixedLines.map((line) => [
      line.rekeningcode, Number(line.debet_bedrag), Number(line.credit_bedrag), line.externe_id,
    ]), [
      ["DEBI", 121, 0, 1], ["KOTO", 0, 60, null], ["TOUR", 0, 30, null],
      ["CRED", 0, 10, 1], ["BTWX", 0, 21, null],
    ]);
    assert.equal((await request(`/facturen/${mixedAccounts.body.id}`, "DELETE")).status, 204);
    const createdInvoice = await request("/facturen", "POST", invoice);
    assert.equal(createdInvoice.status, 201);
    const [[createdInvoicePosting]] = await connection.query(
      "SELECT omschrijving, boekcode FROM journaalposten WHERE id = ?",
      [createdInvoice.body.journaalpost_id],
    );
    assert.equal(createdInvoicePosting.omschrijving, "Dienst");
    assert.equal(createdInvoicePosting.boekcode, "D01");
    const listedInvoice = (await request("/facturen", "GET")).body.find(
      (row) => Number(row.id) === Number(createdInvoice.body.id),
    );
    assert.equal(listedInvoice.boekcode, "D01");
    const commissionInvoice = {
      ...invoice,
      factuurnummer: "26-002",
      subtotaal: 300,
      btw_totaal: 0,
      totaal: 300,
      regels: [
        {
          ...invoice.regels[0],
          netto_bedrag: 400,
          btw_percentage: 0,
          btw_bedrag: 0,
          stukprijs: 400,
        },
        {
          ...invoice.regels[0],
          omschrijving: "Commissie",
          netto_bedrag: -100,
          btw_percentage: 0,
          btw_bedrag: 0,
          stukprijs: -100,
        },
      ],
    };
    const createdCommissionInvoice = await request("/facturen", "POST", commissionInvoice);
    assert.equal(createdCommissionInvoice.status, 201);
    const invoicePath = `/facturen/${createdInvoice.body.id}`;
    assert.equal((await request(invoicePath, "PATCH", { ...invoice, factuurnummer: "26-002" })).status, 409);
    assert.equal((await request(invoicePath, "PATCH", { ...invoice, factuurnummer: " " })).status, 400);
    assert.equal((await request(invoicePath, "PATCH", { ...invoice, factuurnummer: "A".repeat(28) })).status, 400);
    assert.equal((await request(invoicePath, "PATCH", { ...invoice, factuurnummer: "26/005" })).status, 400);
    const changedNumber = await request(invoicePath, "PATCH", { ...invoice, factuurnummer: "26-005" });
    assert.equal(changedNumber.status, 200);
    assert.equal(changedNumber.body.journaalpost_id, createdInvoice.body.journaalpost_id);
    const [[renumberedPosting]] = await connection.query(
      `SELECT f.factuurnummer, j.boeknummer, j.referentie,
              (SELECT omschrijving FROM journaalregels WHERE journaalpost_id = j.id AND regelnummer = 1) AS omschrijving
       FROM facturen f JOIN journaalposten j ON j.id = f.journaalpost_id WHERE f.id = ?`,
      [createdInvoice.body.id],
    );
    assert.equal(renumberedPosting.factuurnummer, "26-005");
    assert.equal(renumberedPosting.boeknummer, "VF-26-005");
    assert.equal(renumberedPosting.referentie, "26-005");
    assert.equal(renumberedPosting.omschrijving, "Verkoopfactuur 26-005");
    const [conflictingPosting] = await connection.query(
      "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving) VALUES ('2026-04-02', 'VF-26-006', 'Bestaande boeking')",
    );
    assert.equal((await request(invoicePath, "PATCH", { ...invoice, factuurnummer: "26-006" })).status, 409);
    const [[afterConflict]] = await connection.query(
      "SELECT factuurnummer, journaalpost_id FROM facturen WHERE id = ?",
      [createdInvoice.body.id],
    );
    assert.equal(afterConflict.factuurnummer, "26-005");
    assert.equal(afterConflict.journaalpost_id, createdInvoice.body.journaalpost_id);
    await connection.query("DELETE FROM journaalposten WHERE id = ?", [conflictingPosting.insertId]);
    const [referencedPosting] = await connection.query(
      "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, referentie) VALUES ('2026-04-02', 'REF-TEST', 'Referentie', '26-005')",
    );
    assert.equal((await request(invoicePath, "PATCH", invoice)).status, 409);
    await connection.query("UPDATE journaalposten SET referentie = '26-001' WHERE id = ?", [referencedPosting.insertId]);
    assert.equal((await request(invoicePath, "PATCH", invoice)).status, 409);
    await connection.query("DELETE FROM journaalposten WHERE id = ?", [referencedPosting.insertId]);
    assert.equal((await request(invoicePath, "PATCH", invoice)).status, 200);
    const [[commissionInvoicePosting]] = await connection.query(
      "SELECT omschrijving FROM journaalposten WHERE id = ?",
      [createdCommissionInvoice.body.journaalpost_id],
    );
    assert.equal(commissionInvoicePosting.omschrijving, "Dienst");
    const [commissionPostingLines] = await connection.query(
      `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ?`,
      [createdCommissionInvoice.body.journaalpost_id],
    );
    const debtorPosting = commissionPostingLines.find(
      (line) => line.rekeningcode === "DEBI",
    );
    const revenuePostingLines = commissionPostingLines.filter(
      (line) => line.rekeningcode === "OMZET",
    );
    assert.equal(Number(debtorPosting.debet_bedrag), 300);
    assert.equal(Number(debtorPosting.credit_bedrag), 0);
    assert.equal(revenuePostingLines.length, 2);
    assert.ok(revenuePostingLines.some(
      (line) => Number(line.debet_bedrag) === 0 && Number(line.credit_bedrag) === 400,
    ));
    assert.ok(revenuePostingLines.some(
      (line) => Number(line.debet_bedrag) === 100 && Number(line.credit_bedrag) === 0,
    ));
    assert.equal((await request(`/facturen/${createdCommissionInvoice.body.id}`, "DELETE")).status, 204);
    const negativeInvoice = {
      ...invoice,
      factuurnummer: "26-002",
      subtotaal: -100,
      btw_totaal: 0,
      totaal: -100,
      regels: [{
        ...invoice.regels[0],
        netto_bedrag: -100,
        btw_percentage: 0,
        btw_bedrag: 0,
        stukprijs: -100,
      }],
    };
    const createdNegativeInvoice = await request("/facturen", "POST", negativeInvoice);
    assert.equal(createdNegativeInvoice.status, 201);
    const [negativePostingLines] = await connection.query(
      `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ?`,
      [createdNegativeInvoice.body.journaalpost_id],
    );
    const negativeDebtorLine = negativePostingLines.find(
      (line) => line.rekeningcode === "DEBI",
    );
    const negativeRevenueLine = negativePostingLines.find(
      (line) => line.rekeningcode === "OMZET",
    );
    assert.equal(Number(negativeDebtorLine.debet_bedrag), 0);
    assert.equal(Number(negativeDebtorLine.credit_bedrag), 100);
    assert.equal(Number(negativeRevenueLine.debet_bedrag), 100);
    assert.equal(Number(negativeRevenueLine.credit_bedrag), 0);
    assert.equal((await request(`/facturen/${createdNegativeInvoice.body.id}`, "DELETE")).status, 204);

    const { id, journaalpost_id: postingId } = createdInvoice.body;
    assert.equal((await request(`/facturen/${id}/status`, "PATCH", { status: "open" })).status, 200);
    const [[openedInvoice]] = await connection.query(
      "SELECT status, betaaldatum FROM facturen WHERE id = ?",
      [id],
    );
    assert.equal(openedInvoice.status, "open");
    assert.equal(openedInvoice.betaaldatum, null);
    assert.equal((await request(`/facturen/${id}`, "PATCH", { ...invoice, factuurnummer: "26-005", status: "open" })).status, 409);
    assert.equal((await request(`/facturen/${id}`, "PATCH", invoice)).status, 409);
    const updated = {
      ...invoice,
      status: "open",
      boekcode: "D17",
      subtotaal: 200,
      btw_totaal: 42,
      totaal: 242,
      regels: [{
        ...invoice.regels[0],
        omschrijving: "Aangepaste dienst",
        netto_bedrag: 200,
        btw_bedrag: 42,
        stukprijs: 200,
      }],
    };
    assert.equal((await request(`/facturen/${id}`, "PATCH", updated)).status, 200);
    const [[updatedInvoicePosting]] = await connection.query(
      "SELECT omschrijving, boekcode FROM journaalposten WHERE id = ?",
      [postingId],
    );
    assert.equal(updatedInvoicePosting.omschrijving, "Aangepaste dienst");
    assert.equal(updatedInvoicePosting.boekcode, "D17");
    const [[totals]] = await connection.query("SELECT SUM(debet_bedrag) AS debet, SUM(credit_bedrag) AS credit FROM journaalregels WHERE journaalpost_id = ?", [postingId]);
    assert.equal(Number(totals.debet), 242);
    assert.equal(Number(totals.credit), 242);
    assert.equal((await request(`/journaalposten/${postingId}`, "DELETE")).status, 409);

    const [salesPaymentPosting] = await connection.query(
      `INSERT INTO journaalposten
       (boekdatum, boeknummer, omschrijving, referentie)
       VALUES ('2026-04-03', 'PAY-SALES-TEST', 'Betaling factuur 26-001', '26-001')`,
    );
    const [salesPaymentBank] = await connection.query(
      `INSERT INTO banktransacties
       (rekening_iban, bank_referentie, boekdatum, bedrag, valuta, tegenpartij,
        omschrijving, tegenpartij_externe_id, status, journaalpost_id, grootboekrekening_code)
       VALUES ('NL00BANK0000000000', 'PAY-SALES-TEST', '2026-04-03', 242,
        'EUR', 'Klant', 'Betaling factuur 26-001', 1, 'geboekt', ?, 'BANK')`,
      [salesPaymentPosting.insertId],
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 6, NULL, 'Ontvangst', 242, 0),
              (?, 2, 1, 1, 'Betaling debiteur', 0, 242)`,
      [salesPaymentPosting.insertId, salesPaymentPosting.insertId],
    );
    await connection.query(
      "UPDATE banktransacties SET tegenpartij_externe_id = NULL WHERE id = ?",
      [salesPaymentBank.insertId],
    );
    const bankRowsWithJournalExternal = await request("/banktransacties");
    const linkedBankPayment = bankRowsWithJournalExternal.body.find(
      (row) => String(row.id) === String(salesPaymentBank.insertId),
    );
    assert.equal(linkedBankPayment.tegenpartij_externe_id, 1);
    assert.equal(linkedBankPayment.tegenpartij_externe_naam, "Klant");
    await connection.query(
      "UPDATE banktransacties SET tegenpartij_externe_id = 1 WHERE id = ?",
      [salesPaymentBank.insertId],
    );
    await connection.query(
      "UPDATE banktransacties SET omschrijving = 'Betaling zonder kenmerk' WHERE id = ?",
      [salesPaymentBank.insertId],
    );
    assert.equal((await request(
      `/banktransacties/${salesPaymentBank.insertId}/factuurbetaling`,
      "POST",
      { type: "verkoop", invoice_id: id },
    )).status, 409);
    await connection.query(
      "UPDATE banktransacties SET omschrijving = 'Betaling factuur 26-001' WHERE id = ?",
      [salesPaymentBank.insertId],
    );
    const confirmedSalesPayment = await request(
      `/banktransacties/${salesPaymentBank.insertId}/factuurbetaling`,
      "POST",
      { type: "verkoop", invoice_id: id },
    );
    assert.equal(confirmedSalesPayment.status, 200);
    assert.equal(confirmedSalesPayment.body.factuurnummer, "26-001");
    const [[paidSalesInvoice]] = await connection.query(
      "SELECT status, betaaldatum FROM facturen WHERE id = ?",
      [id],
    );
    assert.equal(paidSalesInvoice.status, "paid");
    assert.equal(String(paidSalesInvoice.betaaldatum).slice(0, 10), "2026-04-03");
    assert.equal((await request(
      `/banktransacties/${salesPaymentBank.insertId}/journaalpost/${salesPaymentPosting.insertId}`,
      "DELETE",
    )).status, 409);
    const unlinkedSalesPayment = await request(
      `/banktransacties/${salesPaymentBank.insertId}/factuurbetaling`,
      "DELETE",
    );
    assert.equal(unlinkedSalesPayment.status, 200);
    assert.equal(unlinkedSalesPayment.body.status, "open");
    const [[reopenedSalesInvoice]] = await connection.query(
      "SELECT status, betaaldatum FROM facturen WHERE id = ?",
      [id],
    );
    assert.equal(reopenedSalesInvoice.status, "open");
    assert.equal(reopenedSalesInvoice.betaaldatum, null);
    await connection.query(
      "UPDATE banktransacties SET omschrijving = 'Betaling zonder kenmerk' WHERE id = ?",
      [salesPaymentBank.insertId],
    );
    await connection.query(
      "UPDATE banktransacties SET bedrag = 241 WHERE id = ?",
      [salesPaymentBank.insertId],
    );
    assert.equal((await request(
      `/banktransacties/${salesPaymentBank.insertId}/factuurbetaling`,
      "POST",
      { type: "verkoop", invoice_id: id, manual: true },
    )).status, 409);
    await connection.query(
      "UPDATE banktransacties SET bedrag = 242, tegenpartij_externe_id = 2 WHERE id = ?",
      [salesPaymentBank.insertId],
    );
    assert.equal((await request(
      `/banktransacties/${salesPaymentBank.insertId}/factuurbetaling`,
      "POST",
      { type: "verkoop", invoice_id: id, manual: true },
    )).status, 409);
    await connection.query(
      "UPDATE banktransacties SET tegenpartij_externe_id = 1 WHERE id = ?",
      [salesPaymentBank.insertId],
    );
    await connection.query(
      "UPDATE journaalregels SET grootboekrekening_id = 4 WHERE journaalpost_id = ? AND externe_id = 1",
      [salesPaymentPosting.insertId],
    );
    assert.equal((await request(
      `/banktransacties/${salesPaymentBank.insertId}/factuurbetaling`,
      "POST",
      { type: "verkoop", invoice_id: id, manual: true },
    )).status, 409);
    await connection.query(
      "UPDATE journaalregels SET grootboekrekening_id = 1 WHERE journaalpost_id = ? AND externe_id = 1",
      [salesPaymentPosting.insertId],
    );
    await connection.query(
      "UPDATE banktransacties SET bedrag = 242.03 WHERE id = ?",
      [salesPaymentBank.insertId],
    );
    await connection.query(
      "UPDATE journaalregels SET credit_bedrag = 242.03 WHERE journaalpost_id = ? AND externe_id = 1",
      [salesPaymentPosting.insertId],
    );
    await connection.query(
      "UPDATE journaalregels SET debet_bedrag = 242.03 WHERE journaalpost_id = ? AND grootboekrekening_id = 6",
      [salesPaymentPosting.insertId],
    );
    const manuallyConfirmedSalesPayment = await request(
      `/banktransacties/${salesPaymentBank.insertId}/factuurbetaling`,
      "POST",
      { type: "verkoop", invoice_id: id, manual: true },
    );
    assert.equal(manuallyConfirmedSalesPayment.status, 200);
    assert.equal(manuallyConfirmedSalesPayment.body.payment_difference.amount, 0.03);
    assert.equal(manuallyConfirmedSalesPayment.body.payment_difference.account_code, "VSCH");
    const [[salesDifferenceLines]] = await connection.query(
      `SELECT
         SUM(CASE WHEN grootboekrekening_id = 1 THEN credit_bedrag ELSE 0 END) AS debiteuren,
         SUM(CASE WHEN grootboekrekening_id = 9 THEN credit_bedrag ELSE 0 END) AS verschil,
         SUM(debet_bedrag) AS debet,
         SUM(credit_bedrag) AS credit
       FROM journaalregels WHERE journaalpost_id = ?`,
      [salesPaymentPosting.insertId],
    );
    assert.equal(Number(salesDifferenceLines.debiteuren), 242);
    assert.equal(Number(salesDifferenceLines.verschil), 0.03);
    assert.equal(Number(salesDifferenceLines.debet), 242.03);
    assert.equal(Number(salesDifferenceLines.credit), 242.03);
    const manuallyUnlinkedSalesPayment = await request(
      `/banktransacties/${salesPaymentBank.insertId}/factuurbetaling`,
      "DELETE",
    );
    assert.equal(manuallyUnlinkedSalesPayment.status, 200);
    assert.equal(manuallyUnlinkedSalesPayment.body.payment_difference.amount, 0.03);
    const [[restoredSalesPaymentLine]] = await connection.query(
      "SELECT credit_bedrag FROM journaalregels WHERE journaalpost_id = ? AND grootboekrekening_id = 1",
      [salesPaymentPosting.insertId],
    );
    assert.equal(Number(restoredSalesPaymentLine.credit_bedrag), 242.03);
    const [[removedSalesDifferenceLine]] = await connection.query(
      "SELECT COUNT(*) AS aantal FROM journaalregels WHERE journaalpost_id = ? AND grootboekrekening_id = 9",
      [salesPaymentPosting.insertId],
    );
    assert.equal(removedSalesDifferenceLine.aantal, 0);
    await connection.query("DELETE FROM banktransacties WHERE id = ?", [salesPaymentBank.insertId]);
    await connection.query("DELETE FROM journaalregels WHERE journaalpost_id = ?", [salesPaymentPosting.insertId]);
    await connection.query("DELETE FROM journaalposten WHERE id = ?", [salesPaymentPosting.insertId]);

    const [payment] = await connection.query("INSERT INTO journaalposten (boekdatum,boeknummer,omschrijving,referentie) VALUES ('2026-04-02','BANK-TEST','Betaling','26-001')");
    await connection.query("INSERT INTO banktransacties (id,rekening_iban,bank_referentie,boekdatum,bedrag,valuta,tegenpartij,omschrijving,status,journaalpost_id,grootboekrekening_code) VALUES (1,'NL00BANK0000000000','test','2026-04-02',242,'EUR','test','test','geboekt',?,'BANK')", [payment.insertId]);
    assert.equal((await request(`/facturen/${id}`, "DELETE")).status, 409);
    assert.equal((await request(`/banktransacties/1/journaalpost/${payment.insertId}`, "DELETE")).status, 409);
    await connection.query("DELETE FROM banktransacties WHERE id = 1");
    await connection.query("DELETE FROM journaalposten WHERE id = ?", [payment.insertId]);
    assert.equal((await request(`/facturen/${id}`, "DELETE")).status, 204);
    const [[remaining]] = await connection.query("SELECT COUNT(*) AS aantal FROM journaalposten WHERE id = ?", [postingId]);
    assert.equal(remaining.aantal, 0);
    const purchaseUpdate = {
      ...purchase,
      boekcode: "K02",
      regels: [{
        ...purchase.regels[0],
        omschrijving: "Aangepaste kosten",
        netto_bedrag: 200,
      }],
    };
    assert.equal((await request(`/inkoopfacturen/${createdPurchase.body.id}`, "PATCH", purchaseUpdate)).status, 200);
    const [[updatedPurchasePosting]] = await connection.query(
      "SELECT omschrijving, boekcode FROM journaalposten WHERE id = ?",
      [createdPurchase.body.journaalpost_id],
    );
    assert.equal(updatedPurchasePosting.omschrijving, "Aangepaste kosten");
    assert.equal(updatedPurchasePosting.boekcode, "K02");
    const [purchasePaymentPosting] = await connection.query(
      `INSERT INTO journaalposten
       (boekdatum, boeknummer, omschrijving, referentie)
       VALUES ('2026-04-03', 'PAY-PURCHASE-TEST', 'Betaling factuur 26-999', '26-999')`,
    );
    const [purchasePaymentBank] = await connection.query(
      `INSERT INTO banktransacties
       (rekening_iban, bank_referentie, boekdatum, bedrag, valuta, tegenpartij,
        omschrijving, tegenpartij_externe_id, status, journaalpost_id, grootboekrekening_code)
       VALUES ('NL00BANK0000000000', 'PAY-PURCHASE-TEST', '2026-04-03', -242,
        'EUR', 'Leverancier', 'Betaling factuur 26-999', 2, 'geboekt', ?, 'BANK')`,
      [purchasePaymentPosting.insertId],
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id, externe_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 4, 2, 'Betaling crediteur', 242, 0),
              (?, 2, 6, NULL, 'Bank', 0, 242)`,
      [purchasePaymentPosting.insertId, purchasePaymentPosting.insertId],
    );
    const confirmedPurchasePayment = await request(
      `/banktransacties/${purchasePaymentBank.insertId}/factuurbetaling`,
      "POST",
      { type: "inkoop", invoice_id: createdPurchase.body.id },
    );
    assert.equal(confirmedPurchasePayment.status, 200);
    const [[paidPurchaseInvoice]] = await connection.query(
      "SELECT betaaldatum FROM inkoopfacturen WHERE id = ?",
      [createdPurchase.body.id],
    );
    assert.equal(String(paidPurchaseInvoice.betaaldatum).slice(0, 10), "2026-04-03");
    const unlinkedPurchasePayment = await request(
      `/banktransacties/${purchasePaymentBank.insertId}/factuurbetaling`,
      "DELETE",
    );
    assert.equal(unlinkedPurchasePayment.status, 200);
    await connection.query(
      "UPDATE banktransacties SET bedrag = -242.03 WHERE id = ?",
      [purchasePaymentBank.insertId],
    );
    await connection.query(
      "UPDATE journaalregels SET debet_bedrag = 242.03 WHERE journaalpost_id = ? AND externe_id = 2",
      [purchasePaymentPosting.insertId],
    );
    await connection.query(
      "UPDATE journaalregels SET credit_bedrag = 242.03 WHERE journaalpost_id = ? AND grootboekrekening_id = 6",
      [purchasePaymentPosting.insertId],
    );
    const confirmedPurchaseDifference = await request(
      `/banktransacties/${purchasePaymentBank.insertId}/factuurbetaling`,
      "POST",
      { type: "inkoop", invoice_id: createdPurchase.body.id },
    );
    assert.equal(confirmedPurchaseDifference.status, 200);
    assert.equal(confirmedPurchaseDifference.body.payment_difference.amount, 0.03);
    const [[purchaseDifferenceLines]] = await connection.query(
      `SELECT
         SUM(CASE WHEN grootboekrekening_id = 4 THEN debet_bedrag ELSE 0 END) AS crediteuren,
         SUM(CASE WHEN grootboekrekening_id = 9 THEN debet_bedrag ELSE 0 END) AS verschil,
         SUM(debet_bedrag) AS debet,
         SUM(credit_bedrag) AS credit
       FROM journaalregels WHERE journaalpost_id = ?`,
      [purchasePaymentPosting.insertId],
    );
    assert.equal(Number(purchaseDifferenceLines.crediteuren), 242);
    assert.equal(Number(purchaseDifferenceLines.verschil), 0.03);
    assert.equal(Number(purchaseDifferenceLines.debet), 242.03);
    assert.equal(Number(purchaseDifferenceLines.credit), 242.03);
    const unlinkedPurchaseDifference = await request(
      `/banktransacties/${purchasePaymentBank.insertId}/factuurbetaling`,
      "DELETE",
    );
    assert.equal(unlinkedPurchaseDifference.status, 200);
    const [[restoredPurchasePaymentLine]] = await connection.query(
      "SELECT debet_bedrag FROM journaalregels WHERE journaalpost_id = ? AND grootboekrekening_id = 4",
      [purchasePaymentPosting.insertId],
    );
    assert.equal(Number(restoredPurchasePaymentLine.debet_bedrag), 242.03);
    const [[removedPurchaseDifferenceLine]] = await connection.query(
      "SELECT COUNT(*) AS aantal FROM journaalregels WHERE journaalpost_id = ? AND grootboekrekening_id = 9",
      [purchasePaymentPosting.insertId],
    );
    assert.equal(removedPurchaseDifferenceLine.aantal, 0);
    const [[reopenedPurchaseInvoice]] = await connection.query(
      "SELECT betaaldatum FROM inkoopfacturen WHERE id = ?",
      [createdPurchase.body.id],
    );
    assert.equal(reopenedPurchaseInvoice.betaaldatum, null);
    await connection.query("DELETE FROM banktransacties WHERE id = ?", [purchasePaymentBank.insertId]);
    await connection.query("DELETE FROM journaalregels WHERE journaalpost_id = ?", [purchasePaymentPosting.insertId]);
    await connection.query("DELETE FROM journaalposten WHERE id = ?", [purchasePaymentPosting.insertId]);
    assert.equal((await request(`/inkoopfacturen/${createdPurchase.body.id}`, "DELETE")).status, 204);

    const orphanInvoice = await request("/facturen", "POST", invoice);
    assert.equal(orphanInvoice.status, 201);
    const orphanPostingId = orphanInvoice.body.journaalpost_id;
    await connection.query("DELETE FROM journaalregels WHERE journaalpost_id = ?", [orphanPostingId]);
    await connection.query("SET FOREIGN_KEY_CHECKS = 0");
    await connection.query("DELETE FROM journaalposten WHERE id = ?", [orphanPostingId]);
    await connection.query("SET FOREIGN_KEY_CHECKS = 1");
    const repairedInvoice = {
      ...invoice,
      subtotaal: 150,
      btw_totaal: 31.5,
      totaal: 181.5,
      regels: [{ ...invoice.regels[0], netto_bedrag: 150, btw_bedrag: 31.5, stukprijs: 150 }],
    };
    assert.equal((await request(`/facturen/${orphanInvoice.body.id}`, "PATCH", repairedInvoice)).status, 200);
    const [[repairedRecord]] = await connection.query(
      "SELECT journaalpost_id FROM facturen WHERE id = ?",
      [orphanInvoice.body.id],
    );
    assert.notEqual(Number(repairedRecord.journaalpost_id), Number(orphanPostingId));
    assert.equal((await request(`/facturen/${orphanInvoice.body.id}`, "DELETE")).status, 204);

    const reconstructedPayload = { ...invoice, factuurnummer: "26-001" };
    const reconstructed = await request("/facturen", "POST", reconstructedPayload);
    assert.equal(reconstructed.status, 201);
    const reconstructedId = reconstructed.body.id;
    const originalPostingId = reconstructed.body.journaalpost_id;
    await connection.query("UPDATE facturen SET gereconstrueerd = 1, status = 'paid' WHERE id = ?", [reconstructedId]);
    assert.equal((await request(`/facturen/${reconstructedId}/status`, "PATCH", { status: "open" })).status, 409);
    await connection.query("UPDATE journaalposten SET boeknummer = 'BAN-TEST', boekcode = 'D01' WHERE id = ?", [originalPostingId]);
    const [[originalLine]] = await connection.query("SELECT id FROM factuurregels WHERE factuur_id = ?", [reconstructedId]);
    const details = {
      ontvanger_email: "test@example.invalid", vervaldatum: "2026-05-01",
      regels: [{ id: originalLine.id, omschrijving: "Gecorrigeerde omschrijving" }],
    };
    assert.equal((await request(`/facturen/${reconstructedId}/reconstructiegegevens`, "PATCH", details)).status, 200);
    const [[afterDetails]] = await connection.query(
      "SELECT f.totaal, f.status, f.vervaldatum, fr.omschrijving FROM facturen f JOIN factuurregels fr ON fr.factuur_id = f.id WHERE f.id = ?", [reconstructedId],
    );
    assert.equal(Number(afterDetails.totaal), 121);
    assert.equal(afterDetails.status, "paid");
    assert.equal(afterDetails.vervaldatum, "2026-05-01");
    assert.equal(afterDetails.omschrijving, "Gecorrigeerde omschrijving");
    assert.equal((await request(`/facturen/${reconstructedId}/reconstructiegegevens`, "PATCH", { ...details, regels: [{ ...details.regels[0], id: originalLine.id + 1000 }] })).status, 409);
    const changedReconstruction = { ...updated, factuurnummer: "26-001", status: "open" };
    assert.equal((await request(`/facturen/${reconstructedId}`, "PATCH", changedReconstruction)).status, 409);
    await connection.query("UPDATE facturen SET status = 'unknown' WHERE id = ?", [reconstructedId]);
    assert.equal((await request(`/facturen/${reconstructedId}`, "PATCH", changedReconstruction)).status, 409);
    await connection.query("UPDATE facturen SET status = 'open' WHERE id = ?", [reconstructedId]);
    const [linkedPayment] = await connection.query("INSERT INTO journaalposten (boekdatum,boeknummer,omschrijving,referentie) VALUES ('2026-04-02','BANK-TEST-2','Betaling','26-001')");
    assert.equal((await request(`/facturen/${reconstructedId}`, "PATCH", changedReconstruction)).status, 409);
    await connection.query("DELETE FROM journaalposten WHERE id = ?", [linkedPayment.insertId]);
    await connection.query(
      "INSERT INTO banktransacties (id,rekening_iban,bank_referentie,boekdatum,bedrag,valuta,tegenpartij,omschrijving,status,journaalpost_id,grootboekrekening_code) VALUES (2,'NL00BANK0000000000','test2','2026-04-02',121,'EUR','test','test','geboekt',?,'BANK')",
      [originalPostingId],
    );
    assert.equal((await request(`/facturen/${reconstructedId}`, "PATCH", changedReconstruction)).status, 409);
    await connection.query("DELETE FROM banktransacties WHERE id = 2");
    await connection.query("UPDATE facturen SET totaal = 120 WHERE id = ?", [reconstructedId]);
    const mismatch = await request(`/facturen/${reconstructedId}`, "PATCH", changedReconstruction);
    assert.equal(mismatch.status, 409);
    assert.match(mismatch.body.fout, /meer dan deze factuur|sluit niet aan/);
    const [[unchangedPosting]] = await connection.query(
      "SELECT SUM(debet_bedrag) AS debet FROM journaalregels WHERE journaalpost_id = ?", [originalPostingId],
    );
    assert.equal(Number(unchangedPosting.debet), 121);
    await connection.query("UPDATE facturen SET totaal = 121 WHERE id = ?", [reconstructedId]);
    const changed = await request(`/facturen/${reconstructedId}`, "PATCH", changedReconstruction);
    assert.equal(changed.status, 200);
    assert.equal(changed.body.journaalpost_id, originalPostingId);
    assert.equal(changed.body.regel_ids.length, 1);
    const [[afterChange]] = await connection.query(
      `SELECT f.gereconstrueerd, f.totaal, j.boeknummer, j.boekcode, j.omschrijving AS posting_description,
         (SELECT SUM(debet_bedrag) FROM journaalregels WHERE journaalpost_id = j.id) AS debet,
         (SELECT SUM(credit_bedrag) FROM journaalregels WHERE journaalpost_id = j.id) AS credit
       FROM facturen f JOIN journaalposten j ON j.id = f.journaalpost_id WHERE f.id = ?`,
      [reconstructedId],
    );
    assert.equal(afterChange.gereconstrueerd, 1);
    assert.equal(Number(afterChange.totaal), 242);
    assert.equal(afterChange.boeknummer, "BAN-TEST");
    assert.equal(afterChange.boekcode, "D17");
    assert.equal(afterChange.posting_description, "Dienst");
    assert.equal(Number(afterChange.debet), 242);
    assert.equal(Number(afterChange.credit), 242);
    const reconstructedWithExternalAccount = {
      ...changedReconstruction,
      regels: [{ ...changedReconstruction.regels[0], rekeningcode: "CRED" }],
    };
    assert.equal((await request(`/facturen/${reconstructedId}`, "PATCH", reconstructedWithExternalAccount)).status, 200);
    assert.equal((await request(`/facturen/${reconstructedId}`, "PATCH", changedReconstruction)).status, 200);

    const platformBooking = {
      factuurnummer: "26-002",
      klant_id: 1,
      factuurdatum: "2026-04-03",
      vervaldatum: "2026-05-03",
      omschrijving: "Platformtour",
      tourprijs: 400,
      commissie_percentage: 25,
      bewaar_commissie_standaard: true,
      omzet_rekening_id: 3,
      kosten: [
        {
          omschrijving: "Crediteurkosten",
          bedrag_inclusief_btw: 30,
          betaalwijze: "crediteur",
          externe_id: 2,
        },
        {
          omschrijving: "Kaskosten",
          bedrag_inclusief_btw: 25,
          betaalwijze: "kas",
          tegenrekening_id: 7,
        },
        {
          omschrijving: "Bankkosten",
          bedrag_inclusief_btw: 25,
          betaalwijze: "bank",
          banktransactie_id: bankRow.id,
        },
      ],
    };
    assert.equal((await request("/platformtourboekingen", "POST", {
      ...platformBooking, factuurdatum: "2027-01-01",
    })).status, 409);
    await connection.query(
      "UPDATE banktransacties SET boekdatum = '2027-01-01' WHERE id = ?", [bankRow.id],
    );
    assert.equal((await request("/platformtourboekingen", "POST", platformBooking)).status, 409);
    await connection.query(
      "UPDATE banktransacties SET boekdatum = '2026-04-01' WHERE id = ?", [bankRow.id],
    );
    const createdPlatformBooking = await request(
      "/platformtourboekingen",
      "POST",
      platformBooking,
    );
    assert.equal(createdPlatformBooking.status, 201);
    assert.equal(createdPlatformBooking.body.postings[0].description, "Platformtour");
    assert.equal(createdPlatformBooking.body.invoice.totaal, 300);
    assert.equal(createdPlatformBooking.body.invoice.status, "open");
    assert.equal(createdPlatformBooking.body.marge.bruto_inclusief_btw, 220);
    assert.equal(createdPlatformBooking.body.marge.omzet_exclusief_btw, 181.82);
    assert.equal(createdPlatformBooking.body.marge.btw, 38.18);
    assert.ok(createdPlatformBooking.body.marge.journaalpost_id);
    const platformInvoiceId = createdPlatformBooking.body.invoice.id;
    const platformInvoicePostingId = createdPlatformBooking.body.invoice.journaalpost_id;
    const platformMarginPostingId = createdPlatformBooking.body.marge.journaalpost_id;
    const [platformInvoiceLines] = await connection.query(
      `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ?`,
      [platformInvoicePostingId],
    );
    assert.ok(platformInvoiceLines.some(
      (line) => line.rekeningcode === "DEBI" &&
        Number(line.debet_bedrag) === 300 && Number(line.credit_bedrag) === 0,
    ));
    assert.ok(platformInvoiceLines.some(
      (line) => line.rekeningcode === "TOUR" &&
        Number(line.debet_bedrag) === 100 && Number(line.credit_bedrag) === 0,
    ));
    assert.ok(platformInvoiceLines.some(
      (line) => line.rekeningcode === "TOUR" &&
        Number(line.debet_bedrag) === 0 && Number(line.credit_bedrag) === 400,
    ));
    const [marginLines] = await connection.query(
      `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag, jr.btw_percentage, jr.btw_bedrag
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ?`,
      [platformMarginPostingId],
    );
    assert.ok(marginLines.some(
      (line) => line.rekeningcode === "TOUR" && Number(line.debet_bedrag) === 220,
    ));
    assert.ok(marginLines.some(
      (line) => line.rekeningcode === "OMZET" &&
        Number(line.credit_bedrag) === 181.82 &&
        Number(line.btw_percentage) === 21 &&
        Number(line.btw_bedrag) === 38.18,
    ));
    const [[linkedPlatformBank]] = await connection.query(
      "SELECT status, journaalpost_id FROM banktransacties WHERE id = ?",
      [bankRow.id],
    );
    const [[platformBankCost]] = await connection.query(
      "SELECT journaalpost_id FROM platformtourkosten WHERE banktransactie_id = ?",
      [bankRow.id],
    );
    assert.equal(linkedPlatformBank.status, "geboekt");
    assert.equal(
      Number(linkedPlatformBank.journaalpost_id),
      Number(platformBankCost.journaalpost_id),
    );
    await connection.query(
      "UPDATE banktransacties SET status = 'nieuw', journaalpost_id = NULL WHERE id = ?",
      [bankRow.id],
    );
    assert.equal((await request(`/banktransacties/${bankRow.id}`, "DELETE")).status, 409);
    await connection.query(
      "UPDATE banktransacties SET status = 'geboekt', journaalpost_id = ? WHERE id = ?",
      [platformBankCost.journaalpost_id, bankRow.id],
    );
    assert.equal((await request(
      `/facturen/${platformInvoiceId}`,
      "PATCH",
      { ...invoice, factuurnummer: platformBooking.factuurnummer },
    )).status, 409);
    assert.equal((await request(
      `/journaalposten/${platformMarginPostingId}`,
      "DELETE",
    )).status, 409);
    assert.equal((await request(
      `/banktransacties/${bankRow.id}/journaalpost/${platformBankCost.journaalpost_id}`,
      "DELETE",
    )).status, 409);
    const platformPostingIds = createdPlatformBooking.body.postings.map(
      (posting) => Number(posting.id),
    );
    assert.equal((await request(
      `/facturen/${platformInvoiceId}`,
      "DELETE",
    )).status, 204);
    const [[restoredBank]] = await connection.query(
      `SELECT status, journaalpost_id, bedrag, bank_referentie
       FROM banktransacties WHERE id = ?`,
      [bankRow.id],
    );
    assert.equal(restoredBank.status, "nieuw");
    assert.equal(restoredBank.journaalpost_id, null);
    assert.equal(Number(restoredBank.bedrag), -25);
    assert.equal(restoredBank.bank_referentie, bankImport.bank_referentie);
    const [[deletedPlatform]] = await connection.query(
      `SELECT
         (SELECT COUNT(*) FROM facturen WHERE id = ?) AS facturen,
         (SELECT COUNT(*) FROM platformtourboekingen WHERE factuur_id = ?) AS boekingen,
         (SELECT COUNT(*) FROM platformtourkosten WHERE factuur_id = ?) AS kosten`,
      [platformInvoiceId, platformInvoiceId, platformInvoiceId],
    );
    assert.equal(Number(deletedPlatform.facturen), 0);
    assert.equal(Number(deletedPlatform.boekingen), 0);
    assert.equal(Number(deletedPlatform.kosten), 0);
    const postingPlaceholders = platformPostingIds.map(() => "?").join(", ");
    const [[remainingPlatformPostings]] = await connection.query(
      `SELECT COUNT(*) AS aantal FROM journaalposten
       WHERE id IN (${postingPlaceholders})`,
      platformPostingIds,
    );
    assert.equal(Number(remainingPlatformPostings.aantal), 0);

    const vatMigrationPostings = new Map();
    for (const bookCode of ["D01", "X01", "X2", "X3", "B01"]) {
      const [posting] = await connection.query(
        `INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, boekcode)
         VALUES ('2026-03-31', ?, 'BTW-verwerking', ?)`,
        [`VAT-MIGRATION-${bookCode}`, bookCode],
      );
      const isSales = bookCode !== "B01";
      await connection.query(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id,
          omschrijving, debet_bedrag, credit_bedrag)
         VALUES (?, 1, 11, 'BTW verkoop', 0, 21),
                (?, 2, ?, 'Tegenboeking', ?, ?)`,
        [
          posting.insertId,
          posting.insertId,
          isSales ? 3 : 5,
          isSales ? 0 : 21,
          isSales ? 21 : 0,
        ],
      );
      vatMigrationPostings.set(bookCode, posting.insertId);
    }
    const [bankVatPaymentPosting] = await connection.query(
      `INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, boekcode)
       VALUES ('2026-03-31', 'VAT-BANK-PAYMENT', 'Btw-betaling', 'D02')`,
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 11, 'BTW-afdracht', 21, 0),
              (?, 2, 6, 'Bankbetaling', 0, 21)`,
      [bankVatPaymentPosting.insertId, bankVatPaymentPosting.insertId],
    );
    await connection.query(
      `INSERT INTO banktransacties
       (rekening_iban, bank_referentie, boekdatum, bedrag, valuta,
        tegenpartij, omschrijving, status, journaalpost_id, grootboekrekening_code)
       VALUES ('NL00BANK0000000000', 'VAT-BANK-PAYMENT', '2026-03-31', -21,
         'EUR', 'Belastingdienst', 'BTW-afdracht', 'geboekt', ?, 'BANK')`,
      [bankVatPaymentPosting.insertId],
    );
    vatMigrationPostings.set("BANKPAY", bankVatPaymentPosting.insertId);
    const [vatRefundPosting] = await connection.query(
      `INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, boekcode)
       VALUES ('2026-07-29', 'VAT-REFUND-2026-07-29', 'BTW-terugstorting', 'D02')`,
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 11, 'BTW-terugstorting', 0, 25.46),
              (?, 2, 6, 'Bankontvangst', 25.46, 0)`,
      [vatRefundPosting.insertId, vatRefundPosting.insertId],
    );
    await connection.query(
      `INSERT INTO banktransacties
       (rekening_iban, bank_referentie, boekdatum, bedrag, valuta,
        tegenpartij, omschrijving, status, journaalpost_id, grootboekrekening_code)
       VALUES ('NL00BANK0000000000', 'VAT-REFUND-2026-07-29', '2026-07-29', 25.46,
         'EUR', 'Belastingdienst', 'BTW-terugstorting', 'geboekt', ?, 'BANK')`,
      [vatRefundPosting.insertId],
    );
    vatMigrationPostings.set("REFUND", vatRefundPosting.insertId);
    const [ziggoCorrectionPosting] = await connection.query(
      `INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving, boekcode)
       VALUES ('2026-08-21', 'VAT-ZIGGO-2026-08-21', 'Herstel Ziggo Prive', 'C37')`,
    );
    await connection.query(
      `INSERT INTO journaalregels
       (journaalpost_id, regelnummer, grootboekrekening_id,
        omschrijving, debet_bedrag, credit_bedrag)
       VALUES (?, 1, 11, 'BTW V21 - Herstel Ziggo Zakelijk', 0, 1.62),
              (?, 2, 5, 'Herstel Ziggo Zakelijk', 1.62, 0)`,
      [ziggoCorrectionPosting.insertId, ziggoCorrectionPosting.insertId],
    );
    vatMigrationPostings.set("ZIGGO", ziggoCorrectionPosting.insertId);
    await connection.query(fs.readFileSync(
      path.join(root, "server/migrations/026_btwv_naar_btwx.sql"),
      "utf8",
    ));
    for (const [bookCode, postingId] of vatMigrationPostings) {
      const [[line]] = await connection.query(
        `SELECT rekeningcode FROM journaalregels jr
         JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
         WHERE jr.journaalpost_id = ? AND jr.regelnummer = 1`,
        [postingId],
      );
      assert.equal(
        line.rekeningcode,
        ["D01", "REFUND", "ZIGGO"].includes(bookCode) ? "BTWX" : "BTWV",
      );
    }
    const [[refundBankLine]] = await connection.query(
      `SELECT gr.rekeningcode, jr.debet_bedrag, jr.credit_bedrag
       FROM journaalregels jr
       JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
       WHERE jr.journaalpost_id = ? AND jr.regelnummer = 2`,
      [vatRefundPosting.insertId],
    );
    assert.equal(refundBankLine.rekeningcode, "BANK");
    assert.equal(Number(refundBankLine.debet_bedrag), 25.46);
    assert.equal(Number(refundBankLine.credit_bedrag), 0);

    const [jotaRefundPosting] = await connection.query(
      `INSERT INTO journaalposten
       (boekdatum, boeknummer, omschrijving, boekcode, regelnummer)
       VALUES ('2026-07-29', 'B07-20260729-285', 'Moonflash Limited refund', 'B07', 48)`,
    );
    const [nearMatchPosting] = await connection.query(
      `INSERT INTO journaalposten
       (boekdatum, boeknummer, omschrijving, boekcode, regelnummer)
       VALUES ('2026-07-29', 'B07-20260729-286', 'Other B07 posting', 'B07', 49)`,
    );
    for (const postingId of [jotaRefundPosting.insertId, nearMatchPosting.insertId]) {
      await connection.query(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id,
          omschrijving, debet_bedrag, credit_bedrag)
         VALUES (?, 1, 11, 'BTW-regel', 0, 25.46),
                (?, 2, 5, 'Tegenboeking', 25.46, 0)`,
        [postingId, postingId],
      );
    }
    await connection.query(fs.readFileSync(
      path.join(root, "server/migrations/027_btwx_jota_refund.sql"),
      "utf8",
    ));
    for (const [postingId, expectedAccount] of [
      [jotaRefundPosting.insertId, "BTWX"],
      [nearMatchPosting.insertId, "BTWV"],
    ]) {
      const [[vatLine]] = await connection.query(
        `SELECT gr.rekeningcode
         FROM journaalregels jr
         JOIN grootboekrekeningen gr ON gr.id = jr.grootboekrekening_id
         WHERE jr.journaalpost_id = ? AND jr.regelnummer = 1`,
        [postingId],
      );
      assert.equal(vatLine.rekeningcode, expectedAccount);
    }
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      server.kill("SIGTERM");
      await once(server, "exit");
    }
    if (created) await connection.query(`DROP DATABASE \`${database}\``);
    await connection.end();
  }
});
