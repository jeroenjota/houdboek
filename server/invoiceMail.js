import nodemailer from "nodemailer";
import { maxEmailAttachmentBytes, maxEmailAttachments } from "../src/invoiceAttachments.mjs";

export class MailConfigurationError extends Error {}
export class MailDeliveryError extends Error {
  constructor(message, uncertain = false) {
    super(message);
    this.uncertain = uncertain;
  }
}

export class MailAttachmentError extends Error {}

export function invoicePdfFilename(invoiceNumber) {
  const filename = String(invoiceNumber).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  return `factuur-${filename}.pdf`;
}

export function parseMailAttachments(files) {
  if (!Array.isArray(files) || files.length > maxEmailAttachments) {
    throw new MailAttachmentError(`Selecteer maximaal ${maxEmailAttachments} extra bijlagen.`);
  }
  let total = 0;
  return files.map((file) => {
    if (!file || typeof file.naam !== "string" || !file.naam.trim() ||
        file.naam.length > 255 || /[\u0000-\u001f\u007f/\\]/.test(file.naam) ||
        typeof file.inhoud !== "string" || file.inhoud.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(file.inhoud)) {
      throw new MailAttachmentError("Een bijlage heeft een ongeldige bestandsnaam of inhoud.");
    }
    const padding = file.inhoud.endsWith("==") ? 2 : file.inhoud.endsWith("=") ? 1 : 0;
    total += file.inhoud.length / 4 * 3 - padding;
    if (total > maxEmailAttachmentBytes) {
      throw new MailAttachmentError("De extra bijlagen mogen samen maximaal 25 MB zijn.");
    }
    return { filename: file.naam, content: Buffer.from(file.inhoud, "base64") };
  });
}

export function validRecipient(value) {
  return typeof value === "string" && value.length <= 254 &&
    /^[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[^\s@<>(),;:]+$/.test(value);
}

export function allowedMailOrigin(origin, env = process.env) {
  if (!origin) return true;
  const allowed = env.MAIL_ALLOWED_ORIGINS ??
    "http://localhost:5173,http://127.0.0.1:5173,https://192.168.178.10";
  return allowed.split(",").map((value) => value.trim()).includes(origin);
}

export function smtpSettings(env = process.env) {
  const host = env.SMTP_HOST?.trim();
  const from = env.SMTP_FROM?.trim();
  const port = Number(env.SMTP_PORT);
  const secure = String(env.SMTP_SECURE ?? "").toLowerCase();
  const user = env.SMTP_USER || "";
  const password = env.SMTP_PASSWORD || "";
  if (!host || !from || /[\r\n]/.test(from) || from.length > 254 ||
      !Number.isInteger(port) || port < 1 || port > 65535 ||
      !["true", "false"].includes(secure) || Boolean(user) !== Boolean(password)) {
    throw new MailConfigurationError("Controleer de SMTP-instellingen van de API.");
  }
  return {
    from,
    transport: {
      host,
      port,
      secure: secure === "true",
      requireTLS: secure === "false",
      ...(user ? { auth: { user, pass: password } } : {}),
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 60000,
      disableFileAccess: true,
      disableUrlAccess: true,
    },
  };
}

export async function sendInvoiceMail({ recipient, subject, text, pdf, invoiceNumber, attachments = [] }, createTransport = nodemailer.createTransport, env = process.env) {
  const settings = smtpSettings(env);
  const transport = createTransport(settings.transport);
  try {
    const result = await transport.sendMail({
      from: settings.from,
      to: recipient,
      subject,
      text,
      attachments: [
        { filename: invoicePdfFilename(invoiceNumber), content: pdf, contentType: "application/pdf" },
        ...attachments,
      ],
    });
    if (!result.accepted?.length) {
      throw new MailDeliveryError("De SMTP-server heeft de ontvanger niet geaccepteerd.");
    }
  } catch (error) {
    if (error instanceof MailDeliveryError) throw error;
    const code = typeof error.code === "string" && /^[A-Z0-9_]+$/.test(error.code) ? error.code : "UNKNOWN";
    console.error("SMTP-verzending mislukt:", code, Number(error.responseCode) || "");
    if (Number(error.responseCode) >= 400 || ["EAUTH", "EENVELOPE"].includes(code)) {
      throw new MailDeliveryError("De SMTP-server heeft de verzending geweigerd. Controleer de SMTP-instellingen en ontvanger.");
    }
    throw new MailDeliveryError(
      "De verzenduitkomst is onbekend. Controleer eerst of de e-mail is aangekomen voordat je opnieuw verzendt.",
      true,
    );
  } finally {
    try {
      transport.close();
    } catch (error) {
      console.error("SMTP-verbinding sluiten mislukt:", error.code || "UNKNOWN");
    }
  }
}
