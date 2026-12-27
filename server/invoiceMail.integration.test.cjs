const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const tls = require("node:tls");
const net = require("node:net");
const { spawn, execFileSync } = require("node:child_process");
const { once, EventEmitter } = require("node:events");

test("factuurmail via lokale SMTP met status, PDF en foutafhandeling", {
  skip: process.env.HOUDBOEK_DB_INTEGRATION !== "1",
  timeout: 60000,
}, async () => {
  const root = path.resolve(__dirname, "..");
  const env = require("dotenv").parse(fs.readFileSync(path.join(root, ".env")));
  const mysql = require("mysql2/promise");
  const source = env.DB_NAME || "houdboek";
  if (!/^[A-Za-z0-9_]+$/.test(source)) throw new Error("Ongeldige brondatabasenaam.");
  const database = `houdboek_mail_test_${process.pid}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "houdboek-mail-test-"));
  const key = path.join(dir, "test-key.pem");
  const cert = path.join(dir, "test-cert.pem");
  const connection = await mysql.createConnection({
    host: env.DB_HOST || "127.0.0.1", port: Number(env.DB_PORT || 3306),
    user: env.DB_USER, password: env.DB_PASSWORD,
  });
  let created = false;
  let server;
  let smtp;
  const events = new EventEmitter();
  const received = [];
  let rejectRecipient = false;
  let disconnectAfterData = false;
  let holdData = false;
  let resumeData;

  try {
    execFileSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
      "-keyout", key, "-out", cert, "-subj", "/CN=localhost",
      "-addext", "subjectAltName=IP:127.0.0.1",
    ], { stdio: "ignore" });
    smtp = tls.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (socket) => {
      socket.setEncoding("utf8");
      socket.write("220 localhost ESMTP\r\n");
      let buffer = "";
      let dataMode = false;
      socket.on("error", () => {});
      socket.on("data", (chunk) => {
        buffer += chunk;
        while (true) {
          if (dataMode) {
            const end = buffer.indexOf("\r\n.\r\n");
            if (end < 0) break;
            received.push(buffer.slice(0, end));
            buffer = buffer.slice(end + 5);
            dataMode = false;
            if (disconnectAfterData) {
              socket.destroy();
              return;
            }
            socket.write("250 Bericht geaccepteerd\r\n");
            continue;
          }
          const end = buffer.indexOf("\r\n");
          if (end < 0) break;
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          if (/^EHLO /i.test(line)) socket.write("250-localhost\r\n250 SIZE 10000000\r\n");
          else if (/^MAIL FROM:/i.test(line)) socket.write("250 Afzender geaccepteerd\r\n");
          else if (/^RCPT TO:/i.test(line)) socket.write(rejectRecipient ? "550 Ontvanger geweigerd\r\n" : "250 Ontvanger geaccepteerd\r\n");
          else if (line === "DATA") {
            dataMode = true;
            if (holdData) {
              resumeData = () => socket.write("354 Begin bericht\r\n");
              events.emit("waiting");
            } else socket.write("354 Begin bericht\r\n");
          } else if (line === "QUIT") socket.end("221 Tot ziens\r\n");
          else socket.write("250 OK\r\n");
        }
      });
    });
    await new Promise((resolve) => smtp.listen(0, "127.0.0.1", resolve));
    const smtpPort = smtp.address().port;

    await connection.query(`CREATE DATABASE \`${database}\``);
    created = true;
    for (const table of ["facturen", "factuurregels", "externen", "bedrijfsgegevens", "platformtourboekingen", "journaalposten", "factuurjournaalafboekingen"]) {
      await connection.query(`CREATE TABLE \`${database}\`.\`${table}\` LIKE \`${source}\`.\`${table}\``);
    }
    await connection.query(`USE \`${database}\``);
    await connection.query("INSERT INTO externen (id,code,naam,relatietype,emailadres) VALUES (1,'K','Testklant','klant','klant@example.test')");
    const logo = await require("sharp")({ create: { width: 160, height: 400, channels: 3, background: "#4d70e6" } }).webp().toBuffer();
    await connection.query(
      "INSERT INTO bedrijfsgegevens (id,bedrijfsnaam,iban,website,bedrijfslogo) VALUES (1,'Testbedrijf','NL00BANK0123456789',?,?)",
      ["www.example.test", `data:image/webp;base64,${logo.toString("base64")}`],
    );
    await connection.query(`INSERT INTO facturen
      (id,factuurnummer,klant_id,factuurdatum,vervaldatum,status,subtotaal,btw_totaal,totaal,gereconstrueerd)
      VALUES (1,'26-001',1,'2026-01-01','2026-01-31','draft',100,21,121,0),
             (2,'26-002',1,'2026-01-01',NULL,'unknown',10,0,10,1),
             (3,'26-003',1,'2026-01-01',NULL,'open',100,21,121,0),
             (4,'26-004',1,'2026-01-01',NULL,'draft',100,21,121,0),
             (5,'26-005',1,'2026-01-01',NULL,'draft',100,21,121,0),
             (6,'26-006',1,'2026-01-01',NULL,'draft',100,21,121,0),
             (7,'26-007',1,'2026-01-01',NULL,'paid',100,21,121,0)`);
    await connection.query(`INSERT INTO factuurregels
      (factuur_id,regelnummer,omschrijving,grootboekrekening_id,netto_bedrag,btw_percentage,btw_bedrag,aantal,eenheid,stukprijs,vermeld_bedrag)
      VALUES (1,1,'Dienst',1,100,21,21,1,'uur',100,NULL),
             (2,1,'Historische regel',1,NULL,NULL,NULL,1,'',NULL,10),
             (3,1,'Intern',1,100,21,21,1,'',100,NULL),
             (4,1,'Dienst',1,100,21,21,1,'',100,NULL),
             (5,1,'Dienst',1,100,21,21,1,'',100,NULL),
             (6,1,'Dienst',1,100,21,21,1,'',100,NULL),
             (7,1,'Dienst',1,100,21,21,1,'',100,NULL)`);
    await connection.query("INSERT INTO platformtourboekingen (factuur_id,commissie_percentage,tourprijs,marge_inclusief_btw,omzet_rekening_id,marge_journaalpost_id) VALUES (3,10,100,10,1,1)");

    const probe = net.createServer();
    await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    server = spawn(process.execPath, ["server/index.js"], {
      cwd: root,
      env: {
        ...process.env, ...env, DB_NAME: database, API_HOST: "127.0.0.1", API_PORT: String(port),
        SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtpPort), SMTP_SECURE: "true",
        SMTP_USER: "", SMTP_PASSWORD: "", SMTP_FROM: "boekhouding@example.test",
        NODE_EXTRA_CA_CERTS: cert, MAIL_ALLOWED_ORIGINS: "http://localhost:5173",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stderr.on("data", (chunk) => process.stderr.write(chunk));
    await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(() => { throw new Error("De testserver is gestopt."); }),
    ]);
    const payload = { ontvanger: "klant@example.test", onderwerp: "Test factuur", bericht: "Testbericht" };
    async function prepare(id, data = payload, origin = "http://localhost:5173") {
      const response = await fetch(`http://127.0.0.1:${port}/api/facturen/${id}/mail-pdf`, {
        method: "POST",
        headers: { "content-type": "application/json", Origin: origin },
        body: JSON.stringify({ bevestig_reconstructie: data.bevestig_reconstructie, herinnering: data.herinnering }),
      });
      if (!response.ok) return { status: response.status, body: await response.json() };
      return {
        status: response.status,
        pdf: Buffer.from(await response.arrayBuffer()),
        pdf_hash: response.headers.get("x-factuur-pdf-hash"),
        pdf_datum: response.headers.get("x-factuur-pdf-datum"),
        pdf_naam: response.headers.get("x-factuur-pdf-naam"),
      };
    }
    async function sendPrepared(id, data, prepared, origin = "http://localhost:5173") {
      const response = await fetch(`http://127.0.0.1:${port}/api/facturen/${id}/verzenden`, {
        method: "POST",
        headers: { "content-type": "application/json", Origin: origin },
        body: JSON.stringify({ ...data, pdf_hash: prepared.pdf_hash, pdf_datum: prepared.pdf_datum }),
      });
      return { status: response.status, body: await response.json() };
    }
    async function send(id, data = payload, origin = "http://localhost:5173") {
      const prepared = await prepare(id, data, origin);
      if (prepared.status !== 200) return prepared;
      return sendPrepared(id, data, prepared, origin);
    }
    const status = async (id) => {
      const [[row]] = await connection.query("SELECT status,ontvanger_email FROM facturen WHERE id = ?", [id]);
      return row;
    };

    assert.equal((await send(1, payload, "https://vreemd.example")).status, 403);
    assert.equal((await send(1, { ...payload, onderwerp: "Test\nBcc: ander@example.test" })).status, 400);
    assert.equal((await send(2)).status, 400);
    assert.equal((await send(3)).status, 409);
    assert.equal((await send(7)).status, 409);
    assert.equal(received.length, 0);

    const prepared = await prepare(1);
    assert.equal(prepared.status, 200);
    assert.equal(prepared.pdf_naam, "factuur-26-001.pdf");
    const sent = await sendPrepared(1, {
      ...payload, bijlagen: [
        { naam: "extra.txt", inhoud: Buffer.from("extra testinhoud").toString("base64") },
        { naam: "gegevens.csv", inhoud: Buffer.from("a,b\n1,2").toString("base64") },
      ],
    }, prepared);
    assert.equal(sent.status, 200);
    assert.deepEqual(await status(1), { status: "open", ontvanger_email: payload.ontvanger });
    assert.match(received[0], /Subject: Test factuur/);
    assert.match(received[0], /Testbericht/);
    assert.match(received[0], /Content-Type: application\/pdf/);
    const attachment = received[0].match(/Content-Type: application\/pdf[\s\S]*?\r\n\r\n([A-Za-z0-9+/\r\n=]+)\r\n--/);
    assert.ok(attachment);
    assert.deepEqual(Buffer.from(attachment[1].replace(/\s/g, ""), "base64"), prepared.pdf);
    assert.match(received[0], /filename=extra\.txt/);
    assert.match(received[0], /filename=gegevens\.csv/);
    assert.match(received[0], /ZXh0cmEgdGVzdGluaG91ZA==/);
    assert.match(received[0], /YSxiCjEsMg==/);
    assert.match(received[0], /Content-ID: <houdboek-bedrijfslogo>/);
    assert.match(received[0], /https:\/\/www\.example\.test\//);
    assert.match(received[0].replace(/=\r\n/g, ""), /href=3D"https:\/\/www\.example\.test\//);
    assert.match(received[0].replace(/=\r\n/g, ""), /src=3D"cid:houdboek-bedrijfslogo"/);
    const embeddedLogo = received[0].match(/Content-Type: image\/png[\s\S]*?\r\n\r\n([A-Za-z0-9+/\r\n=]+)\r\n--/);
    assert.ok(embeddedLogo);
    const embeddedLogoBytes = Buffer.from(embeddedLogo[1].replace(/\s/g, ""), "base64");
    assert.deepEqual(embeddedLogoBytes.subarray(0, 8), Buffer.from("89504e470d0a1a0a", "hex"));
    const logoMetadata = await require("sharp")(embeddedLogoBytes).metadata();
    assert.ok(logoMetadata.width <= 120 && logoMetadata.height <= 60);

    await connection.query("UPDATE bedrijfsgegevens SET website = 'javascript://example.test' WHERE id = 1");
    const badWebsite = await send(6);
    assert.equal(badWebsite.status, 422);
    assert.equal(badWebsite.body.verzenduitkomst_onzeker, false);
    assert.match(badWebsite.body.fout, /bedrijfswebsite is ongeldig/);
    assert.equal(received.length, 1);
    await connection.query("UPDATE bedrijfsgegevens SET website = 'www.example.test' WHERE id = 1");

    const stale = await prepare(6);
    await connection.query("UPDATE factuurregels SET omschrijving = 'Aangepast' WHERE factuur_id = 6");
    assert.equal((await sendPrepared(6, payload, stale)).status, 409);
    assert.equal(received.length, 1);
    await connection.query("UPDATE factuurregels SET omschrijving = 'Dienst' WHERE factuur_id = 6");
    const invalidAttachment = await sendPrepared(6, { ...payload, bijlagen: [{ naam: "../test", inhoud: "YQ==" }] }, await prepare(6));
    assert.equal(invalidAttachment.status, 400);
    assert.equal(received.length, 1);
    const tooLarge = await sendPrepared(6, {
      ...payload, bijlagen: [{ naam: "te-groot.bin", inhoud: "A".repeat(33_333_336) }],
    }, await prepare(6));
    assert.equal(tooLarge.status, 400);
    assert.match(tooLarge.body.fout, /maximaal 25 MB/);
    assert.equal(received.length, 1);
    const oversizedRequest = await sendPrepared(6, {
      ...payload, bijlagen: [{ naam: "te-groot.bin", inhoud: "A".repeat(36_000_000) }],
    }, await prepare(6));
    assert.equal(oversizedRequest.status, 413);
    assert.equal(oversizedRequest.body.verzenduitkomst_onzeker, false);
    assert.equal(received.length, 1);

    assert.equal((await send(2, { ...payload, bevestig_reconstructie: true })).status, 200);
    assert.equal((await status(2)).status, "unknown");
    const reconstructedPdf = received[1].match(/Content-Type: application\/pdf[\s\S]*?\r\n\r\n([A-Za-z0-9+/\r\n=]+)\r\n--/);
    assert.ok(reconstructedPdf);
    const pdfText = require("node:child_process").spawnSync("pdftotext", ["-", "-"], {
      input: Buffer.from(reconstructedPdf[1].replace(/\s/g, ""), "base64"), encoding: "utf8",
    });
    if (!pdfText.error) assert.match(pdfText.stdout, /geen originele factuur/);

    rejectRecipient = true;
    const rejected = await send(4);
    assert.equal(rejected.status, 502);
    assert.equal(rejected.body.verzenduitkomst_onzeker, false);
    assert.equal((await status(4)).status, "draft");
    rejectRecipient = false;
    disconnectAfterData = true;
    const uncertain = await send(4);
    assert.equal(uncertain.status, 502);
    assert.equal(uncertain.body.verzenduitkomst_onzeker, true);
    assert.equal((await status(4)).status, "draft");
    disconnectAfterData = false;

    holdData = true;
    const waiting = once(events, "waiting");
    const concurrentPdf = await prepare(4);
    const first = sendPrepared(4, payload, concurrentPdf);
    await waiting;
    assert.equal((await status(4)).status, "draft");
    assert.equal((await sendPrepared(4, payload, concurrentPdf)).status, 409);
    holdData = false;
    resumeData();
    assert.equal((await first).status, 200);
    assert.equal((await status(4)).status, "open");

    await connection.query("CREATE TRIGGER blokkeer_test BEFORE UPDATE ON facturen FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test databasefout'");
    const failedUpdate = await send(5);
    assert.equal(failedUpdate.status, 500);
    assert.equal(failedUpdate.body.verzenduitkomst_onzeker, true);
    assert.match(failedUpdate.body.fout, /geaccepteerd/);
    assert.equal((await status(5)).status, "draft");
    await connection.query("DROP TRIGGER blokkeer_test");

    await connection.query("INSERT INTO journaalposten (id,boekdatum,boeknummer,omschrijving) VALUES (1,'2026-02-01','BETALING','Deelbetaling')");
    await connection.query("INSERT INTO factuurjournaalafboekingen (factuur_id,journaalpost_id,journaalregel_nummer,bedrag) VALUES (1,1,1,30)");
    const reminderPayload = { ...payload, herinnering: true };
    const reminder = await prepare(1, reminderPayload);
    const reminderText = require("node:child_process").spawnSync("pdftotext", ["-layout", "-", "-"], {
      input: reminder.pdf, encoding: "utf8",
    });
    if (!reminderText.error) {
      assert.equal(reminderText.status, 0, reminderText.stderr);
      assert.match(reminderText.stdout, /^\s*HERINNERING\s*$/m);
      assert.match(reminderText.stdout, /26-001/);
    }
    const beforeReminder = received.length;
    const outdated = await sendPrepared(1, { ...reminderPayload, herinnering_openstaand_cent: 12100 }, reminder);
    assert.equal(outdated.status, 409);
    assert.match(outdated.body.fout, /openstaande bedrag is gewijzigd/);
    assert.equal((await sendPrepared(1, { ...reminderPayload, herinnering_openstaand_cent: 0 }, reminder)).status, 400);
    assert.equal((await sendPrepared(1, payload, reminder)).status, 409);
    assert.equal(received.length, beforeReminder);
    const reminderSent = await sendPrepared(1, {
      ...reminderPayload, onderwerp: "Herinnering factuur 26-001", bericht: "Openstaand: € 91,00",
      herinnering_openstaand_cent: 9100,
      bijlagen: [{ naam: "kosten.txt", inhoud: Buffer.from("kosten").toString("base64") }],
    }, reminder);
    assert.equal(reminderSent.status, 200);
    assert.equal(received.length, beforeReminder + 1);
    assert.match(received.at(-1), /Herinnering factuur 26-001/);
    assert.match(received.at(-1), /filename=kosten\.txt/);
    assert.match(received.at(-1), /Content-ID: <houdboek-bedrijfslogo>/);
    assert.match(received.at(-1), /https:\/\/www\.example\.test\//);
    assert.match(received.at(-1).replace(/=\r\n/g, ""), /href=3D"https:\/\/www\.example\.test\//);
    const reminderPdf = received.at(-1).match(/Content-Type: application\/pdf[\s\S]*?\r\n\r\n([A-Za-z0-9+/\r\n=]+)\r\n--/);
    assert.ok(reminderPdf);
    assert.deepEqual(Buffer.from(reminderPdf[1].replace(/\s/g, ""), "base64"), reminder.pdf);
    assert.equal((await status(1)).status, "open");

    await connection.query("UPDATE bedrijfsgegevens SET bedrijfslogo = 'ongeldig' WHERE id = 1");
    const beforeInvalidLogo = received.length;
    assert.equal((await send(6)).status, 422);
    assert.equal(received.length, beforeInvalidLogo);
    assert.equal((await status(6)).status, "draft");
  } finally {
    if (server) {
      server.kill("SIGTERM");
      await once(server, "exit");
    }
    if (smtp) await new Promise((resolve) => smtp.close(resolve));
    if (created) await connection.query(`DROP DATABASE \`${database}\``);
    await connection.end();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
