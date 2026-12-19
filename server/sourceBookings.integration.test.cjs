const { test } = require("node:test");
const assert = require("node:assert/strict");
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
    for (const table of [
      "journaalposten", "journaalregels", "banktransacties", "facturen", "factuurregels",
      "inkoopfacturen", "inkoopfactuurregels", "grootboekrekeningen", "externen",
      "boekhoudinstellingen", "producten_diensten",
    ]) {
      const [[schema]] = await connection.query(`SHOW CREATE TABLE \`${source}\`.\`${table}\``);
      await connection.query(schema["Create Table"]);
    }
    await connection.query("SET FOREIGN_KEY_CHECKS = 1");
    await connection.query(`INSERT INTO grootboekrekeningen
      (id, rekeningcode, naam, categorie, normale_zijde, externe_verplicht)
      VALUES (1,'DEBI','Debiteuren','BALANS','debit',1), (2,'BTWX','Btw','BALANS','credit',0),
      (3,'OMZET','Omzet','W&V','credit',0), (4,'CRED','Crediteuren','BALANS','credit',1),
      (5,'KOST','Kosten','W&V','debit',0), (6,'BANK','Bank','BALANS','debit',0)`);
    await connection.query("INSERT INTO externen (id,code,naam,relatietype) VALUES (1,'K','Klant','klant'),(2,'L','Leverancier','leverancier')");
    await connection.query("INSERT INTO boekhoudinstellingen (id,voorbelasting_rekening_id,af_te_dragen_rekening_id,verkooprekening_ids,geconfigureerd,boekjaar,start_factuurnummer) VALUES (1,2,2,'[3]',1,2026,1)");

    const probe = net.createServer();
    await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    server = spawn(process.execPath, ["server/index.js"], {
      cwd: root,
      env: { ...process.env, DB_NAME: database, API_PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(() => { throw new Error("De testserver is gestopt."); }),
    ]);
    const base = `http://127.0.0.1:${port}/api`;
    async function request(url, method, data) {
      const response = await fetch(base + url, {
        method,
        headers: { "content-type": "application/json" },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
      return { status: response.status, body: response.status === 204 ? null : await response.json() };
    }
    const purchase = {
      factuurnummer: "26-999", leverancier_id: 2, factuurdatum: "2026-04-01", vervaldatum: "2026-05-01",
      crediteurenrekening_id: 4, voorbelasting_rekening_id: 2,
      regels: [{ omschrijving: "Kosten", grootboekrekening_id: 5, netto_bedrag: 100, btw_percentage: 21 }],
    };
    const createdPurchase = await request("/inkoopfacturen", "POST", purchase);
    assert.equal(createdPurchase.status, 201);
    const invoice = {
      factuurnummer: "26-001", klant_id: 1, factuurdatum: "2026-04-01", vervaldatum: "2026-05-01",
      status: "draft", subtotaal: 100, btw_totaal: 21, totaal: 121,
      debiteurenrekening_id: 1, btw_rekening_id: 2,
      regels: [{ omschrijving: "Dienst", rekeningcode: "OMZET", netto_bedrag: 100, btw_percentage: 21, btw_bedrag: 21, aantal: 1, eenheid: "", stukprijs: 100 }],
    };
    assert.equal((await request("/facturen", "POST", { ...invoice, totaal: 120 })).status, 400);
    assert.equal((await request("/facturen", "POST", { ...invoice, factuurdatum: "2026-02-30" })).status, 400);
    const createdInvoice = await request("/facturen", "POST", invoice);
    assert.equal(createdInvoice.status, 201);
    const { id, journaalpost_id: postingId } = createdInvoice.body;
    const updated = { ...invoice, subtotaal: 200, btw_totaal: 42, totaal: 242, regels: [{ ...invoice.regels[0], netto_bedrag: 200, btw_bedrag: 42, stukprijs: 200 }] };
    assert.equal((await request(`/facturen/${id}`, "PATCH", updated)).status, 200);
    const [[totals]] = await connection.query("SELECT SUM(debet_bedrag) AS debet, SUM(credit_bedrag) AS credit FROM journaalregels WHERE journaalpost_id = ?", [postingId]);
    assert.equal(Number(totals.debet), 242);
    assert.equal(Number(totals.credit), 242);
    assert.equal((await request(`/journaalposten/${postingId}`, "DELETE")).status, 409);

    const [payment] = await connection.query("INSERT INTO journaalposten (boekdatum,boeknummer,omschrijving,referentie) VALUES ('2026-04-02','BANK-TEST','Betaling','26-001')");
    await connection.query("INSERT INTO banktransacties (id,rekening_iban,bank_referentie,boekdatum,bedrag,valuta,tegenpartij,omschrijving,status,journaalpost_id,grootboekrekening_code) VALUES (1,'NL00BANK0000000000','test','2026-04-02',242,'EUR','test','test','geboekt',?,'BANK')", [payment.insertId]);
    assert.equal((await request(`/facturen/${id}`, "DELETE")).status, 409);
    assert.equal((await request(`/banktransacties/1/journaalpost/${payment.insertId}`, "DELETE")).status, 409);
    await connection.query("DELETE FROM banktransacties WHERE id = 1");
    await connection.query("DELETE FROM journaalposten WHERE id = ?", [payment.insertId]);
    assert.equal((await request(`/facturen/${id}`, "DELETE")).status, 204);
    const [[remaining]] = await connection.query("SELECT COUNT(*) AS aantal FROM journaalposten WHERE id = ?", [postingId]);
    assert.equal(remaining.aantal, 0);
    const purchaseUpdate = { ...purchase, regels: [{ ...purchase.regels[0], netto_bedrag: 200 }] };
    assert.equal((await request(`/inkoopfacturen/${createdPurchase.body.id}`, "PATCH", purchaseUpdate)).status, 200);
    assert.equal((await request(`/inkoopfacturen/${createdPurchase.body.id}`, "DELETE")).status, 204);

    const reconstructedPayload = { ...invoice, factuurnummer: "26-001" };
    const reconstructed = await request("/facturen", "POST", reconstructedPayload);
    assert.equal(reconstructed.status, 201);
    const reconstructedId = reconstructed.body.id;
    const originalPostingId = reconstructed.body.journaalpost_id;
    await connection.query("UPDATE facturen SET gereconstrueerd = 1, status = 'paid' WHERE id = ?", [reconstructedId]);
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
      `SELECT f.gereconstrueerd, f.totaal, j.boeknummer, j.boekcode,
         (SELECT SUM(debet_bedrag) FROM journaalregels WHERE journaalpost_id = j.id) AS debet,
         (SELECT SUM(credit_bedrag) FROM journaalregels WHERE journaalpost_id = j.id) AS credit
       FROM facturen f JOIN journaalposten j ON j.id = f.journaalpost_id WHERE f.id = ?`,
      [reconstructedId],
    );
    assert.equal(afterChange.gereconstrueerd, 1);
    assert.equal(Number(afterChange.totaal), 242);
    assert.equal(afterChange.boeknummer, "BAN-TEST");
    assert.equal(afterChange.boekcode, "D01");
    assert.equal(Number(afterChange.debet), 242);
    assert.equal(Number(afterChange.credit), 242);
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      server.kill("SIGTERM");
      await once(server, "exit");
    }
    if (created) await connection.query(`DROP DATABASE \`${database}\``);
    await connection.end();
  }
});
