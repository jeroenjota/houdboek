const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const net = require("node:net");

test("standaard btw op grootboekrekeningen wordt gevalideerd en opgeslagen", {
  skip: process.env.HOUDBOEK_DB_INTEGRATION !== "1",
  timeout: 60000,
}, async () => {
  const root = path.resolve(__dirname, "..");
  require("dotenv").config({ path: path.join(root, ".env"), quiet: true });
  const mysql = require("mysql2/promise");
  const source = process.env.DB_NAME || "houdboek";
  if (!/^[A-Za-z0-9_]+$/.test(source)) throw new Error("Ongeldige brondatabasenaam.");
  const database = `houdboek_btw_test_${process.pid}`;
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    decimalNumbers: true,
  });
  let created = false;
  let server;
  try {
    await connection.query(`CREATE DATABASE \`${database}\``);
    created = true;
    await connection.query(`USE \`${database}\``);
    await connection.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const table of [
      "rubrieken", "grootboekrekeningen", "externen",
      "facturen", "factuurregels", "journaalposten", "journaalregels",
    ]) {
      const [[schema]] = await connection.query(`SHOW CREATE TABLE \`${source}\`.\`${table}\``);
      await connection.query(schema["Create Table"]);
    }
    await connection.query("SET FOREIGN_KEY_CHECKS = 1");
    await connection.query(fs.readFileSync(
      path.join(root, "server/migrations/016_externe_beginstanden.sql"), "utf8",
    ));
    await connection.query("CREATE TABLE boekjaren (jaar SMALLINT UNSIGNED PRIMARY KEY, beginstanden_beschikbaar BOOLEAN NOT NULL)");
    await connection.query("CREATE TABLE boekhoudinstellingen (id INT PRIMARY KEY, boekjaar INT NOT NULL)");
    await connection.query("INSERT INTO boekjaren VALUES (2026, 1)");
    await connection.query("INSERT INTO boekhoudinstellingen VALUES (1, 2026)");
    const openingMigration = fs.readFileSync(
      path.join(root, "server/migrations/029_boekjaar_beginstanden.sql"), "utf8",
    );
    for (const statement of openingMigration.split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) {
      await connection.query(statement);
    }
    await connection.query(fs.readFileSync(path.join(root, "server/migrations/020_grootboek_standaard_btw.sql"), "utf8"));
    for (const statement of fs.readFileSync(
      path.join(root, "server/migrations/030_btw_aangiften.sql"), "utf8",
    ).split(/;\s*(?:\r?\n|$)/).map((part) => part.trim()).filter(Boolean)) {
      await connection.query(statement);
    }
    await connection.query("INSERT INTO rubrieken (id, nummer, Omschrijving) VALUES (4, 4, 'Kosten')");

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
    async function request(url, method = "GET", data) {
      const response = await fetch(`http://127.0.0.1:${port}/api${url}`, {
        method,
        headers: { "content-type": "application/json" },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      });
      return {
        status: response.status,
        body: response.status === 204 ? null : await response.json(),
      };
    }
    for (const [number, date] of [["BTW-Q1-2026", "2026-03-31"], ["BTW-Q2-2026", "2026-06-30"]]) {
      await connection.query(
        "INSERT INTO journaalposten (boekdatum, boeknummer, omschrijving) VALUES (?, ?, 'Btw-afsluiting')",
        [date, number],
      );
    }
    const reopen = async (number) => (await request(`/btw-afsluitingen/${number}`, "DELETE")).status;
    assert.equal(await reopen("BTW-Q1-2026"), 409);
    assert.equal(await reopen("BTW-Q2-2026"), 204);
    assert.equal((await request("/btw-aangiften", "POST", { boeknummer: "BTW-Q1-2026" })).status, 204);
    assert.equal(await reopen("BTW-Q1-2026"), 409);
    assert.deepEqual((await request("/btw-aangiften")).body.ingediend, ["BTW-Q1-2026"]);
    const account = {
      rekeningcode: "TEST", naam: "Testkosten", categorie: "W&V", normale_zijde: "debit",
      externe_verplicht: false, beginstand: 0, reknr: "4999",
    };
    const withoutDefault = await request("/grootboekrekeningen", "POST", { ...account, rekeningcode: "TEST2", reknr: "4998" });
    assert.equal(withoutDefault.status, 201);
    assert.equal(withoutDefault.body.standaard_btw_percentage, null);
    assert.equal((await request("/grootboekrekeningen", "POST", { ...account, standaard_btw_percentage: 12 })).status, 400);
    const createdAccount = await request("/grootboekrekeningen", "POST", { ...account, standaard_btw_percentage: 0 });
    assert.equal(createdAccount.status, 201);
    assert.equal(createdAccount.body.standaard_btw_percentage, 0);
    const url = `/grootboekrekeningen/${createdAccount.body.id}`;
    assert.equal((await request(url, "PATCH", { ...account, standaard_btw_percentage: 9 })).body.standaard_btw_percentage, 9);
    assert.equal((await request(url, "PATCH", account)).body.standaard_btw_percentage, 9);
    assert.equal((await request(url, "PATCH", { ...account, standaard_btw_percentage: "21" })).status, 400);
    const data = await request("/startgegevens");
    assert.equal(data.status, 200);
    assert.equal(data.body.grootboekrekeningen.find((item) => item.id === createdAccount.body.id).standaard_btw_percentage, 9);
    assert.equal((await request(url, "PATCH", { ...account, standaard_btw_percentage: null })).body.standaard_btw_percentage, null);
  } finally {
    if (server && server.exitCode === null && server.signalCode === null) {
      server.kill("SIGTERM");
      await once(server, "exit");
    }
    if (created) await connection.query(`DROP DATABASE \`${database}\``);
    await connection.end();
  }
});
