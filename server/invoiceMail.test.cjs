const test = require("node:test");
const assert = require("node:assert/strict");
const mail = import("./invoiceMail.js");

const config = {
  SMTP_HOST: "smtp.example.test", SMTP_PORT: "587", SMTP_SECURE: "false",
  SMTP_USER: "gebruiker", SMTP_PASSWORD: "test", SMTP_FROM: "afzender@example.test",
};

test("controleert SMTP-instellingen, ontvangers en toegestane website-origins", async () => {
  const { smtpSettings, validRecipient, allowedMailOrigin } = await mail;
  assert.equal(smtpSettings(config).transport.requireTLS, true);
  assert.equal(smtpSettings({ ...config, SMTP_PORT: "465", SMTP_SECURE: "true" }).transport.secure, true);
  assert.throws(() => smtpSettings({ ...config, SMTP_PASSWORD: "" }), /SMTP-instellingen/);
  assert.throws(() => smtpSettings({ ...config, SMTP_SECURE: "ja" }), /SMTP-instellingen/);
  assert.equal(validRecipient("klant@example.test"), true);
  assert.equal(validRecipient("klant@example.test,ander@example.test"), false);
  assert.equal(validRecipient("klant@example.test\nBcc: ander@example.test"), false);
  assert.equal(allowedMailOrigin("https://192.168.178.10", {}), true);
  assert.equal(allowedMailOrigin("https://vreemd.example", {}), false);
  assert.equal(allowedMailOrigin("https://eigen.example", { MAIL_ALLOWED_ORIGINS: "https://eigen.example" }), true);
});

test("verzendt de PDF en extra bijlagen en onderscheidt weigering van een onzekere uitkomst", async () => {
  const { sendInvoiceMail } = await mail;
  const pdf = Buffer.from("%PDF-test");
  const message = {
    recipient: "klant@example.test", subject: "Factuur", text: "Uw factuur",
    pdf, invoiceNumber: "26/123", attachments: [{ filename: "extra.txt", content: Buffer.from("extra") }],
  };
  let actual;
  let closed = false;
  await sendInvoiceMail(message, (settings) => ({
    sendMail: async (value) => { actual = { settings, value }; return { accepted: [message.recipient], rejected: [] }; },
    close: () => { closed = true; },
  }), config);
  assert.equal(closed, true);
  assert.equal(actual.settings.requireTLS, true);
  assert.equal(actual.value.to, message.recipient);
  assert.equal(actual.value.attachments[0].filename, "factuur-26_123.pdf");
  assert.equal(actual.value.attachments[0].content, pdf);
  assert.deepEqual(actual.value.attachments[1], message.attachments[0]);
  assert.equal(actual.value.html, undefined);
  assert.equal(actual.value.text, message.text);

  const reject = (error) => () => ({
    sendMail: async () => { throw error; },
    close: () => {},
  });

  test("plaatst een klein bedrijfslogo met veilige websitelink onder de e-mailtekst", async () => {
    const { sendInvoiceMail } = await mail;
    const logo = Buffer.from("logo");
    let actual;
    const transport = () => ({
      sendMail: async (value) => { actual = value; return { accepted: ["klant@example.test"] }; },
      close: () => {},
    });
    const message = {
      recipient: "klant@example.test", subject: "Factuur", text: "Beste <klant>,\n\nMet vriendelijke groet,\nBedrijf & Co\n\n ",
      pdf: Buffer.from("%PDF-test"), invoiceNumber: "26-123", logo,
      companyName: 'Bedrijf " & Co', website: "www.example.test/pagina?a=1&b=2",
    };
    await sendInvoiceMail(message, transport, config);
    assert.equal(actual.text, `${message.text}\n\nhttps://www.example.test/pagina?a=1&b=2`);
    assert.match(actual.html, /Beste &lt;klant&gt;,<br>\n<br>\nMet vriendelijke groet/);
    assert.match(actual.html, /Bedrijf &amp; Co<br><a href=/);
    assert.match(actual.html, /href="https:\/\/www\.example\.test\/pagina\?a=1&amp;b=2"/);
    assert.match(actual.html, /<img src="cid:houdboek-bedrijfslogo" alt="Bedrijf &quot; &amp; Co" style="display:block;max-width:120px;max-height:60px/);
    assert.deepEqual(actual.attachments.at(-1), {
      filename: "bedrijfslogo.png", content: logo, contentType: "image/png",
      cid: "houdboek-bedrijfslogo", contentDisposition: "inline",
    });

    await sendInvoiceMail({ ...message, website: "" }, transport, config);
    assert.equal(actual.text, message.text);
    assert.match(actual.html, /Bedrijf &amp; Co<br><img src="cid:houdboek-bedrijfslogo"/);
    assert.doesNotMatch(actual.html, /<a /);
    for (const website of ["javascript://example.test", "https://user:pass@example.test", "https://example.test/\nander"]) {
      await assert.rejects(sendInvoiceMail({ ...message, website }, transport, config), /bedrijfswebsite is ongeldig/);
    }
  });

  test("controleert bestandsnamen, base64 en de totale grootte van extra bijlagen", async () => {
    const { parseMailAttachments } = await mail;
    assert.deepEqual(parseMailAttachments([
      { naam: "eerste.txt", inhoud: "aGk=" },
      { naam: "leeg.txt", inhoud: "" },
    ]), [
      { filename: "eerste.txt", content: Buffer.from("hi") },
      { filename: "leeg.txt", content: Buffer.alloc(0) },
    ]);
    assert.throws(() => parseMailAttachments([{ naam: "../test.txt", inhoud: "YQ==" }]), /ongeldige/);
    assert.throws(() => parseMailAttachments([{ naam: "test.txt", inhoud: "a===" }]), /ongeldige/);
    assert.throws(() => parseMailAttachments(Array.from({ length: 101 }, () => ({}))), /maximaal 100/);
    const exactly = Buffer.alloc(25_000_000).toString("base64");
    assert.equal(parseMailAttachments([{ naam: "groot.bin", inhoud: exactly }])[0].content.length, 25_000_000);
    assert.throws(() => parseMailAttachments([
      { naam: "groot.bin", inhoud: exactly },
      { naam: "teveel.bin", inhoud: "YQ==" },
    ]), /maximaal 25 MB/);
  });
  await assert.rejects(sendInvoiceMail(message, reject({ code: "EAUTH", responseCode: 535 }), config),
    (error) => error.uncertain === false && /geweigerd/.test(error.message));
  await assert.rejects(sendInvoiceMail(message, reject({ code: "ETIMEDOUT" }), config),
    (error) => error.uncertain === true && /Controleer eerst/.test(error.message));
});
