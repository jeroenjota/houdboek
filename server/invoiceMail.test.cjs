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

test("verzendt één PDF en onderscheidt weigering van een onzekere uitkomst", async () => {
  const { sendInvoiceMail } = await mail;
  const pdf = Buffer.from("%PDF-test");
  const message = {
    recipient: "klant@example.test", subject: "Factuur", text: "Uw factuur",
    pdf, invoiceNumber: "26/123",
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

  const reject = (error) => () => ({
    sendMail: async () => { throw error; },
    close: () => {},
  });
  await assert.rejects(sendInvoiceMail(message, reject({ code: "EAUTH", responseCode: 535 }), config),
    (error) => error.uncertain === false && /geweigerd/.test(error.message));
  await assert.rejects(sendInvoiceMail(message, reject({ code: "ETIMEDOUT" }), config),
    (error) => error.uncertain === true && /Controleer eerst/.test(error.message));
});
