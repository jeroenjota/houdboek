const fs = require("node:fs/promises");
const path = require("node:path");
const dotenv = require("dotenv");
const mysql = require("mysql2/promise");

dotenv.config({ quiet: true });

const defaultYear = 2026;
const legacyCustomerAccounts = new Set([
  "AMEX", "BURNS", "GYG", "H2G", "HTG", "SIMO", "TBL", "WHOIS",
]);
const requiredColumns = [
  "Date", "Nr", "Doc", "DocInvoice", "Description", "AccountDebit",
  "AccountCredit", "Amount", "VatCode", "Cc3", "Cc3Des", "VatRate",
  "VatTaxable", "VatPosted",
];

function parseDelimitedCsv(text, delimiter) {
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      record.push(field);
      field = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      record.push(field);
      if (record.some((value) => value !== "")) records.push(record);
      record = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("Het importbestand bevat een niet-afgesloten aanhalingsteken.");
  if (field !== "" || record.length) {
    record.push(field);
    if (record.some((value) => value !== "")) records.push(record);
  }
  if (records.length < 2) throw new Error("Het importbestand bevat geen transactieregels.");

  const headers = records[0].map((header, index) =>
    (index === 0 ? header.replace(/^\uFEFF/, "") : header).trim(),
  );
  const missingHeaders = requiredColumns.filter((header) => !headers.includes(header));
  if (missingHeaders.length) {
    throw new Error(`Kolommen ontbreken in het importbestand: ${missingHeaders.join(", ")}.`);
  }

  return records.slice(1).map((cells, index) => {
    let normalizedCells = cells;
    if (cells.length > headers.length) {
      const descriptionIndex = headers.indexOf("Description");
      const debitAccountIndex = headers.indexOf("AccountDebit");
      const extraFields = cells.length - headers.length;
      if (descriptionIndex < 0 || debitAccountIndex <= descriptionIndex) {
        throw new Error(`Regel ${index + 2} heeft ${cells.length} velden; ${headers.length} verwacht.`);
      }
      normalizedCells = [
        ...cells.slice(0, descriptionIndex),
        cells.slice(descriptionIndex, debitAccountIndex + extraFields).join(delimiter),
        ...cells.slice(debitAccountIndex + extraFields),
      ];
    }
    if (normalizedCells.length !== headers.length) {
      throw new Error(`Regel ${index + 2} heeft ${cells.length} velden; ${headers.length} verwacht.`);
    }
    const row = Object.fromEntries(headers.map((header, column) => [header, normalizedCells[column]]));
    row.Cc1 ??= "";
    row.Cc1Des ??= "";
    return row;
  });
}

function detectDelimiter(text) {
  const header = text.split(/\r?\n/, 1)[0].replace(/^\uFEFF/, "");
  return [";", ",", "\t"].reduce((best, delimiter) =>
    header.split(delimiter).length > header.split(best).length ? delimiter : best,
  ";");
}

function parseTransactionFile(text) {
  return parseDelimitedCsv(text, detectDelimiter(text));
}

function parseSemicolonCsv(text) {
  return parseDelimitedCsv(text, ";");
}

function parseDecimal(value, label) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const normalized = text.replace(/\s/g, "").replace(",", ".");
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(normalized)) {
    throw new Error(`${label} bevat geen geldig getal: ${text}.`);
  }
  const number = Number(normalized);
  if (!Number.isFinite(number)) throw new Error(`${label} is ongeldig.`);
  return number;
}

function parseCents(value, label) {
  const number = parseDecimal(value, label);
  if (number === null) return null;
  const cents = Math.round(number * 100);
  if (!Number.isSafeInteger(cents) || Math.abs(number * 100 - cents) > 1e-6) {
    throw new Error(`${label} moet een bedrag in centen zijn.`);
  }
  return cents;
}

function parseDate(value, label) {
  const text = String(value ?? "").trim();
  const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!dmy && !iso) throw new Error(`${label} is geen geldige datum: ${value}.`);
  const [, year, month, day] = iso ?? [null, dmy[3], dmy[2], dmy[1]];
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    throw new Error(`${label} is geen geldige datum: ${value}.`);
  }
  return `${year}-${month}-${day}`;
}

function normalizeCode(value) {
  return String(value ?? "")
    .trim()
    .replace(/^[+-]+|[+-]+$/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function normalizeName(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function rowGroupKey(row) {
  return [row.Date.trim(), row.Nr.trim(), row.Doc.trim()].join("\u001f");
}

function journalBookCode(sourceCode) {
  const code = sourceCode.trim();
  return code === "D??" ? "D17" : code || null;
}

function sourceBookNumber(row, date, importPrefix = "J26-") {
  const sourceCode = row.Nr.trim();
  const sourceDocument = row.Doc.trim();
  const code = sourceCode
    ? sourceCode.toUpperCase().replace(/[^A-Z0-9]/g, "X")
    : "X";
  const document = sourceDocument
    ? sourceDocument.toUpperCase().replace(/[^A-Z0-9]/g, "X")
    : "X";
  const number = `${importPrefix}${code}-${date.replaceAll("-", "")}-${document}`;
  if (number.length > 30) {
    throw new Error(`Het importboeknummer is te lang voor ${sourceCode || "(leeg)"} ${sourceDocument}.`);
  }
  return number;
}

function accountExternalType(code) {
  if (code === "DEBI") return "klant";
  if (code === "CRED") return "leverancier";
  return null;
}

function externalHasType(external, expectedType) {
  return !expectedType || external.relatietype === expectedType || external.relatietype === "beide";
}

function uniqueExternal(matches, description) {
  const unique = [...new Map(matches.map((external) => [String(external.id), external])).values()];
  if (unique.length > 1) {
    throw new Error(`De externe koppeling is niet eenduidig voor ${description}.`);
  }
  return unique[0] ?? null;
}

function findExternalBySourceAccount(code, externals) {
  const normalized = normalizeCode(code);
  const matches = externals.filter((external) =>
    normalizeCode(external.code) === normalized &&
    externalHasType(external, "klant"),
  );
  return uniqueExternal(matches, `grootboekcode ${code}`);
}

function findExternalForRequiredAccount(row, targetAccountCode, externals) {
  const expectedType = accountExternalType(targetAccountCode);
  if (!expectedType) {
    throw new Error(`Geen externe-koppelstrategie voor rekening ${targetAccountCode}.`);
  }

  for (const field of ["Cc3", "Cc1"]) {
    const rawCode = row[field].trim();
    const name = row[`${field}Des`].trim();
    if (!rawCode && !name) continue;

    const code = normalizeCode(rawCode);
    let matches = code
      ? externals.filter((external) => normalizeCode(external.code) === code)
      : [];
    matches = matches.filter((external) => externalHasType(external, expectedType));
    if (!matches.length && name) {
      const normalizedName = normalizeName(name);
      matches = externals.filter((external) =>
        normalizeName(external.naam) === normalizedName &&
        externalHasType(external, expectedType),
      );
    }
    const match = uniqueExternal(matches, `${field} ${rawCode || name}`);
    if (match) return match;
  }

  throw new Error(
    `Geen ${expectedType} gevonden voor rekening ${targetAccountCode} bij ${row.Nr || "(leeg)"}: ${row.Description}.`,
  );
}

function resolveAccount(sourceCode, row, accounts, externals) {
  const code = String(sourceCode ?? "").trim().toUpperCase();
  let account = accounts.get(code);
  let externalId = null;

  if (!account && legacyCustomerAccounts.has(code)) {
    account = accounts.get("DEBI");
    const external = findExternalBySourceAccount(code, externals);
    if (!account || !external) {
      throw new Error(`Oude debiteurenrekening ${code} kan niet aan DEBI en een klant worden gekoppeld.`);
    }
    externalId = external.id;
  } else if (!account) {
    throw new Error(`Grootboekrekening ${code} bestaat niet of is inactief.`);
  }

  if (!externalId && account.externe_verplicht) {
    const external = findExternalForRequiredAccount(row, account.rekeningcode, externals);
    externalId = external.id;
  }
  if (account.externe_verplicht && !externalId) {
    throw new Error(`Voor grootboekrekening ${account.rekeningcode} ontbreekt een externe.`);
  }
  return { account, externalId };
}

function makeLine({ account, externalId, description, debitCents, creditCents, vatRate = null, vatAmountCents = null }) {
  if (!Number.isSafeInteger(debitCents) || !Number.isSafeInteger(creditCents) ||
      debitCents < 0 || creditCents < 0 || (debitCents > 0) === (creditCents > 0)) {
    throw new Error(`De journaalregel voor ${account.rekeningcode} heeft ongeldige debet- en creditbedragen.`);
  }
  return {
    accountId: account.id,
    accountCode: account.rekeningcode,
    externalId: externalId || null,
    description: description.slice(0, 255),
    debitCents,
    creditCents,
    vatRate,
    vatAmount: vatAmountCents === null ? null : vatAmountCents / 100,
  };
}

function buildSourceLines(row, accounts, externals) {
  const amountCents = parseCents(row.Amount, `Bedrag op ${row.Nr || "(leeg)"}`);
  if (amountCents === null || amountCents <= 0) {
    throw new Error(`Het bedrag moet positief zijn bij ${row.Nr || "(leeg)"}: ${row.Description}.`);
  }
  const debit = resolveAccount(row.AccountDebit, row, accounts, externals);
  const credit = resolveAccount(row.AccountCredit, row, accounts, externals);
  if (debit.account.id === credit.account.id) {
    throw new Error(`Debet- en creditrekening zijn gelijk bij ${row.Nr || "(leeg)"}: ${row.Description}.`);
  }

  const rate = parseDecimal(row.VatRate, `Btw-percentage op ${row.Nr || "(leeg)"}`);
  const vatCode = row.VatCode.trim().toUpperCase();
  const taxableValue = parseCents(row.VatTaxable, `Btw-grondslag op ${row.Nr || "(leeg)"}`);
  const postedValue = parseCents(row.VatPosted, `Geboekte btw op ${row.Nr || "(leeg)"}`);
  const hasVatData = Boolean(vatCode || taxableValue !== null || postedValue !== null);
  if (rate === null || rate === 0) {
    if (hasVatData) {
      throw new Error(`De btw-gegevens ontbreken of zijn onvolledig bij ${row.Nr || "(leeg)"}: ${row.Description}.`);
    }
    return [
      makeLine({
        ...debit,
        description: row.Description.trim(),
        debitCents: amountCents,
        creditCents: 0,
      }),
      makeLine({
        ...credit,
        description: row.Description.trim(),
        debitCents: 0,
        creditCents: amountCents,
      }),
    ];
  }

  const normalizedRate = Math.abs(rate);
  const codeMatch = /^-?([IV])(9|21)$/.exec(vatCode);
  if (![9, 21].includes(normalizedRate) || !codeMatch ||
      Number(codeMatch[2]) !== normalizedRate ||
      taxableValue === null || postedValue === null ||
      postedValue === 0 || Math.abs(taxableValue) + Math.abs(postedValue) !== amountCents) {
    throw new Error(`De btw-gegevens komen niet overeen bij ${row.Nr || "(leeg)"}: ${row.Description}.`);
  }

  const taxCents = Math.abs(postedValue);
  const taxableCents = Math.abs(taxableValue);
  const postedToDebit = postedValue > 0;
  const vatAccountCode = "BTWX";
  const vatAccount = accounts.get(vatAccountCode);
  if (!vatAccount) throw new Error(`Btw-rekening ${vatAccountCode} bestaat niet of is inactief.`);
  const baseVatAmount = -postedValue;
  const description = row.Description.trim();
  return [
    makeLine({
      ...debit,
      description,
      debitCents: postedToDebit ? taxableCents : amountCents,
      creditCents: 0,
      vatRate: postedToDebit ? normalizedRate : null,
      vatAmountCents: postedToDebit ? baseVatAmount : null,
    }),
    makeLine({
      ...credit,
      description,
      debitCents: 0,
      creditCents: postedToDebit ? amountCents : taxableCents,
      vatRate: postedToDebit ? null : normalizedRate,
      vatAmountCents: postedToDebit ? null : baseVatAmount,
    }),
    makeLine({
      account: vatAccount,
      description: `BTW ${vatCode} - ${description}`,
      debitCents: postedToDebit ? taxCents : 0,
      creditCents: postedToDebit ? 0 : taxCents,
    }),
  ];
}

function buildImportPlan({
  rows,
  invoices,
  invoiceLines,
  accounts,
  externals,
  year = defaultYear,
  includeBankPostings = false,
  existingBookNumbers = [],
}) {
  const importPrefix = `J${String(year).slice(-2)}-`;
  const importReference = `Jota${year} import`;
  const invoicesByNumber = new Map(
    invoices.map((invoice) => [String(invoice.factuurnummer), invoice]),
  );
  const invoiceLinesByNumber = new Map();
  for (const line of invoiceLines) {
    const number = String(line.factuurnummer);
    if (!invoiceLinesByNumber.has(number)) invoiceLinesByNumber.set(number, []);
    invoiceLinesByNumber.get(number).push({ ...line, matched: false });
  }

  const matchedInvoiceRows = new Set();
  const invoiceDCodeByNumber = new Map();
  const invoiceNumberByDCode = new Map();
  const missingInvoiceNumbers = new Set();
  for (const [index, row] of rows.entries()) {
    const sourceCode = row.Nr.trim();
    const invoiceNumber = row.DocInvoice.trim();
    const invoice = invoiceNumber ? invoicesByNumber.get(invoiceNumber) : null;
    if (/^D\d{2}$/.test(sourceCode) && invoiceNumber && invoice) {
      if (invoice.journaalpost_id === null || invoice.journaalpost_id === undefined) {
        throw new Error(`Factuur ${invoiceNumber} heeft nog geen gekoppelde journaalpost.`);
      }
      const previousCode = invoiceDCodeByNumber.get(invoiceNumber);
      const previousInvoice = invoiceNumberByDCode.get(sourceCode);
      if ((previousCode && previousCode !== sourceCode) ||
          (previousInvoice && previousInvoice !== invoiceNumber)) {
        throw new Error(`D-code ${sourceCode} en factuur ${invoiceNumber} zijn niet eenduidig gekoppeld.`);
      }
      if (invoice.boekcode && invoice.boekcode !== sourceCode) {
        throw new Error(
          `Journaalpost van factuur ${invoiceNumber} heeft al boekcode ${invoice.boekcode}, niet ${sourceCode}.`,
        );
      }
      invoiceDCodeByNumber.set(invoiceNumber, sourceCode);
      invoiceNumberByDCode.set(sourceCode, invoiceNumber);
    }

    if (!sourceCode.startsWith("D") || !invoiceNumber) continue;
    if (!invoice) {
      missingInvoiceNumbers.add(invoiceNumber);
      continue;
    }
    const sourceAmount = Math.abs(parseCents(row.Amount, `Bedrag op regel ${index + 2}`));
    const accountCodes = new Set([
      row.AccountDebit.trim().toUpperCase(),
      row.AccountCredit.trim().toUpperCase(),
    ]);
    const candidates = invoiceLinesByNumber.get(invoiceNumber) || [];
    const match = candidates.find((line) => {
      if (line.matched || !accountCodes.has(String(line.rekeningcode).toUpperCase())) return false;
      const net = parseCents(line.netto_bedrag, `Factuurregel ${line.id} netto`);
      const vat = parseCents(line.btw_bedrag, `Factuurregel ${line.id} btw`) ?? 0;
      return sourceAmount === Math.abs(net) || sourceAmount === Math.abs(net + vat);
    });
    if (match) {
      match.matched = true;
      matchedInvoiceRows.add(index);
    }
  }

  const unmatchedInvoiceLines = [...invoiceLinesByNumber.entries()]
    .flatMap(([number, lines]) =>
      rows.some((row) => row.DocInvoice.trim() === number)
        ? lines.filter((line) => !line.matched).map((line) => `${number}/${line.rekeningcode}`)
        : [],
    );
  if (unmatchedInvoiceLines.length) {
    throw new Error(
      `Niet alle opgeslagen factuurregels zijn in het importbestand teruggevonden: ${unmatchedInvoiceLines.join(", ")}.`,
    );
  }

  const allGroups = new Map();
  for (const row of rows) {
    const key = rowGroupKey(row);
    if (!allGroups.has(key)) allGroups.set(key, []);
    allGroups.get(key).push(row);
  }
  const bankGroupKeys = new Set(
    [...allGroups.entries()]
      .filter(([, groupRows]) => groupRows.some((row) =>
        row.AccountDebit.trim().toUpperCase() === "BANK" ||
        row.AccountCredit.trim().toUpperCase() === "BANK",
      ))
      .map(([key]) => key),
  );

  const candidateGroups = new Map();
  let bankRowsExcluded = 0;
  let bankRowsIncluded = 0;
  for (const [index, row] of rows.entries()) {
    if (bankGroupKeys.has(rowGroupKey(row))) {
      if (!includeBankPostings) {
        bankRowsExcluded += 1;
        continue;
      }
      bankRowsIncluded += 1;
    }
    if (matchedInvoiceRows.has(index)) continue;
    const key = rowGroupKey(row);
    if (!candidateGroups.has(key)) candidateGroups.set(key, []);
    candidateGroups.get(key).push(row);
  }

  const accountMap = new Map(accounts.map((account) => [
    String(account.rekeningcode).toUpperCase(),
    account,
  ]));
  const groups = [];
  let importedSourceRows = 0;
  let dRows = 0;
  let vatRows = 0;
  for (const groupRows of candidateGroups.values()) {
    const first = groupRows[0];
    const date = parseDate(first.Date, `Boekdatum ${first.Nr || "(leeg)"}`);
    if (groupRows.some((row) => row.Date !== first.Date)) {
      throw new Error("Een importboeking bevat regels met verschillende datums.");
    }
    const description = groupRows.find((row) => row.Description.trim())?.Description.trim();
    if (!description) throw new Error(`Omschrijving ontbreekt bij ${first.Nr || "(leeg)"}.`);
    const lines = groupRows.flatMap((row) => {
      if (row.VatRate.trim()) vatRows += 1;
      return buildSourceLines(row, accountMap, externals);
    });
    const debitCents = lines.reduce((sum, line) => sum + line.debitCents, 0);
    const creditCents = lines.reduce((sum, line) => sum + line.creditCents, 0);
    if (debitCents <= 0 || debitCents !== creditCents) {
      throw new Error(
        `Importboeking ${first.Nr || "(leeg)"} ${first.Doc} is niet in balans: ${debitCents} debetcent tegenover ${creditCents} creditcent.`,
      );
    }
    const bookNumber = sourceBookNumber(first, date, importPrefix);
    groups.push({
      date,
      bookNumber,
      sourceCode: first.Nr.trim(),
      bookCode: journalBookCode(first.Nr),
      sequence: /^\d+$/.test(first.Doc.trim()) ? Number(first.Doc.trim()) : null,
      description: description.slice(0, 255),
      lines,
      rowCount: groupRows.length,
      isDGroup: groupRows.some((row) => row.Nr.trim().startsWith("D")),
    });
    importedSourceRows += groupRows.length;
    dRows += groupRows.filter((row) => row.Nr.trim().startsWith("D")).length;
  }

  const existingBookNumberSet = new Set(existingBookNumbers.map(String));
  const existingImportBookNumbers = groups.filter((group) =>
    existingBookNumberSet.has(group.bookNumber),
  ).length;

  return {
    year,
    importPrefix,
    importReference,
    groups,
    missingInvoices: [...missingInvoiceNumbers].sort(),
    invoiceCodeUpdates: [...invoiceDCodeByNumber.entries()].map(([invoiceNumber, code]) => {
      const invoice = invoicesByNumber.get(invoiceNumber);
      return {
        invoiceNumber,
        postingId: invoice.journaalpost_id,
        code,
      };
    }),
    sourceRows: rows.length,
    matchedInvoiceRows: matchedInvoiceRows.size,
    bankRowsExcluded,
    bankGroupsExcluded: includeBankPostings ? 0 : bankGroupKeys.size,
    bankRowsIncluded,
    bankGroupsIncluded: includeBankPostings ? bankGroupKeys.size : 0,
    existingImportBookNumbers,
    unusedImportBookNumbers: groups.length - existingImportBookNumbers,
    importedSourceRows,
    dRows,
    vatRows,
  };
}

function buildBankImportPlan({
  rows,
  bankTransactions,
  accounts,
  externals,
  bankAccountCode,
  existingBookNumbers = [],
  year = defaultYear,
}) {
  const accountMap = new Map(accounts.map((account) => [
    String(account.rekeningcode).toUpperCase(),
    account,
  ]));
  const normalizedBankAccountCode = String(bankAccountCode ?? "").trim().toUpperCase();
  if (!accountMap.has(normalizedBankAccountCode)) {
    throw new Error("De ingestelde bankrekening bestaat niet of is inactief.");
  }

  const groupedRows = new Map();
  for (const row of rows) {
    const key = rowGroupKey(row);
    if (!groupedRows.has(key)) groupedRows.set(key, []);
    groupedRows.get(key).push(row);
  }

  const sourceGroups = [];
  for (const groupRows of groupedRows.values()) {
    const bankRows = groupRows.filter((row) =>
      ["AccountDebit", "AccountCredit"].some(
        (field) => row[field].trim().toUpperCase() === "BANK",
      ),
    );
    if (!bankRows.length) continue;
    if (groupRows.length !== 1 || bankRows.length !== 1) {
      throw new Error("Een bankgroep in het importbestand bevat meerdere regels en kan niet veilig automatisch worden gekoppeld.");
    }

    const row = bankRows[0];
    const debitIsBank = row.AccountDebit.trim().toUpperCase() === "BANK";
    const creditIsBank = row.AccountCredit.trim().toUpperCase() === "BANK";
    if (debitIsBank === creditIsBank) {
      throw new Error(`De bankrekening ontbreekt als unieke zijde bij ${row.Nr || "(leeg)"} ${row.Doc}.`);
    }
    const amountCents = parseCents(row.Amount, `Bankbedrag bij ${row.Nr || "(leeg)"}`);
    if (amountCents === null || amountCents <= 0) {
      throw new Error(`Het bankbedrag moet positief zijn bij ${row.Nr || "(leeg)"}: ${row.Description}.`);
    }
    const date = parseDate(row.Date, `Boekdatum ${row.Nr || "(leeg)"}`);
    const signedCents = debitIsBank ? amountCents : -amountCents;
    const normalizedRow = {
      ...row,
      AccountDebit: debitIsBank ? normalizedBankAccountCode : row.AccountDebit,
      AccountCredit: creditIsBank ? normalizedBankAccountCode : row.AccountCredit,
    };
    const lines = buildSourceLines(normalizedRow, accountMap, externals);
    const bankLines = lines.filter((line) => line.accountCode === normalizedBankAccountCode);
    const bankDebitCents = bankLines.reduce((sum, line) => sum + line.debitCents, 0);
    const bankCreditCents = bankLines.reduce((sum, line) => sum + line.creditCents, 0);
    const debitCents = lines.reduce((sum, line) => sum + line.debitCents, 0);
    const creditCents = lines.reduce((sum, line) => sum + line.creditCents, 0);
    if (
      bankLines.length !== 1 ||
      bankDebitCents - bankCreditCents !== signedCents ||
      debitCents !== creditCents
    ) {
      throw new Error(`De bankregel ${row.Nr || "(leeg)"} ${row.Doc} komt niet overeen met de journaalregels.`);
    }

    sourceGroups.push({
      key: `${date}\u001f${signedCents}`,
      date,
      signedCents,
      description: row.Description.trim().slice(0, 255),
      lines,
    });
  }

  const sourceGroupsByKey = new Map();
  for (const group of sourceGroups) {
    if (!sourceGroupsByKey.has(group.key)) sourceGroupsByKey.set(group.key, []);
    sourceGroupsByKey.get(group.key).push(group);
  }
  const bankTransactionsByKey = new Map();
  for (const transaction of bankTransactions) {
    const date = String(transaction.boekdatum).slice(0, 10);
    const amountCents = Math.round(Number(transaction.bedrag) * 100);
    if (!Number.isSafeInteger(amountCents)) {
      throw new Error(`Banktransactie ${transaction.id} heeft geen geldig bedrag in centen.`);
    }
    const key = `${date}\u001f${amountCents}`;
    if (!bankTransactionsByKey.has(key)) bankTransactionsByKey.set(key, []);
    bankTransactionsByKey.get(key).push(transaction);
  }

  const usedBookNumbers = new Set(existingBookNumbers.map(String));
  const groups = [];
  let ambiguousSourceGroups = 0;
  let unmatchedSourceGroups = 0;
  let alreadyBooked = 0;
  let externalConflicts = 0;
  for (const [key, matchedSourceGroups] of sourceGroupsByKey) {
    const matches = bankTransactionsByKey.get(key) ?? [];
    if (matchedSourceGroups.length !== 1 || matches.length > 1) {
      if (matches.length) ambiguousSourceGroups += matchedSourceGroups.length;
      else unmatchedSourceGroups += matchedSourceGroups.length;
      continue;
    }
    if (!matches.length) {
      unmatchedSourceGroups += 1;
      continue;
    }

    const transaction = matches[0];
    if (transaction.status !== "nieuw" || transaction.journaalpost_id != null) {
      alreadyBooked += 1;
      continue;
    }
    const sourceExternalIds = [...new Set(
      matchedSourceGroups[0].lines
        .filter((line) => line.accountCode !== normalizedBankAccountCode && line.externalId)
        .map((line) => String(line.externalId)),
    )];
    let bankExternalId = externals.some(
      (external) => String(external.id) === String(transaction.tegenpartij_externe_id ?? ""),
    )
      ? String(transaction.tegenpartij_externe_id)
      : null;
    if (!bankExternalId && transaction.tegenpartij_rekeningnummer) {
      const normalizedIban = String(transaction.tegenpartij_rekeningnummer)
        .replaceAll(/\s/g, "")
        .toUpperCase();
      const ibanMatches = externals.filter((external) =>
        String(external.rekeningnummer ?? "")
          .replaceAll(/\s/g, "")
          .toUpperCase() === normalizedIban,
      );
      if (ibanMatches.length === 1) bankExternalId = String(ibanMatches[0].id);
    }
    if (
      sourceExternalIds.length === 1 &&
      bankExternalId &&
      sourceExternalIds[0] !== bankExternalId
    ) {
      externalConflicts += 1;
      continue;
    }

    let bookNumber = `BNK-${transaction.id}`;
    let suffix = 1;
    while (usedBookNumbers.has(bookNumber)) {
      bookNumber = `BNK-${transaction.id}-${suffix}`;
      suffix += 1;
    }
    usedBookNumbers.add(bookNumber);
    const sourceGroup = matchedSourceGroups[0];
    groups.push({
      bankTransactionId: Number(transaction.id),
      bankAccountCode: normalizedBankAccountCode,
      bookNumber,
      date: sourceGroup.date,
      description: sourceGroup.description,
      lines: sourceGroup.lines,
    });
  }

  const unmatchedBankTransactions = bankTransactions.filter((transaction) => {
    const date = String(transaction.boekdatum).slice(0, 10);
    const amountCents = Math.round(Number(transaction.bedrag) * 100);
    return !sourceGroupsByKey.has(`${date}\u001f${amountCents}`);
  }).length;

  return {
    year,
    sourceGroups: sourceGroups.length,
    groups,
    ambiguousSourceGroups,
    unmatchedSourceGroups,
    unmatchedBankTransactions,
    alreadyBooked,
    externalConflicts,
  };
}

async function loadImportContext(connection, year = defaultYear) {
  const [invoices] = await connection.query(
    `SELECT f.id, f.factuurnummer, f.journaalpost_id, j.boekcode
     FROM facturen f
     LEFT JOIN journaalposten j ON j.id = f.journaalpost_id`,
  );
  const [invoiceLines] = await connection.query(
    `SELECT f.factuurnummer, fr.id, fr.netto_bedrag, fr.btw_bedrag, gr.rekeningcode
     FROM factuurregels fr
     JOIN facturen f ON f.id = fr.factuur_id
     JOIN grootboekrekeningen gr ON gr.id = fr.grootboekrekening_id
     ORDER BY f.factuurnummer, fr.regelnummer`,
  );
  const [accounts] = await connection.query(
    `SELECT id, rekeningcode, categorie, externe_verplicht
     FROM grootboekrekeningen
     WHERE actief = 1`,
  );
  const [externals] = await connection.query(
    `SELECT id, code, naam, relatietype, rekeningnummer
     FROM externen
     WHERE actief = 1`,
  );
  const [existingEntries] = await connection.query(
     "SELECT boeknummer FROM journaalposten WHERE boeknummer LIKE ?",
     [`J${String(year).slice(-2)}-%`],
  );
  return {
     invoices,
     invoiceLines,
     accounts,
     externals,
     existingBookNumbers: existingEntries.map((entry) => entry.boeknummer),
  };
}

async function loadBankImportContext(connection, year = defaultYear) {
  const context = await loadImportContext(connection, year);
  const [[settings]] = await connection.query(
    "SELECT bankrekening_id FROM boekhoudinstellingen WHERE id = 1",
  );
  const bankAccount = context.accounts.find(
    (account) => String(account.id) === String(settings?.bankrekening_id ?? ""),
  );
  if (!bankAccount || bankAccount.categorie !== "BALANS") {
    throw new Error("Stel eerst een actieve bankrekening in bij de boekhoudinstellingen.");
  }
  const [bankTransactions] = await connection.query(
    `SELECT id, boekdatum, bedrag, status, journaalpost_id,
            tegenpartij_externe_id, tegenpartij_rekeningnummer
     FROM banktransacties`,
  );
  const [existingEntries] = await connection.query(
    "SELECT boeknummer FROM journaalposten",
  );
  return {
    ...context,
    bankTransactions,
    bankAccountCode: bankAccount.rekeningcode,
    existingBookNumbers: existingEntries.map((entry) => entry.boeknummer),
  };
}

async function applyBankImportPlan(plan) {
  const port = Number(process.env.API_PORT || 3001);
  let inserted = 0;
  for (const group of plan.groups) {
    const response = await fetch(`http://127.0.0.1:${port}/api/journaalposten`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        boekdatum: group.date,
        boeknummer: group.bookNumber,
        omschrijving: group.description,
        regels: group.lines.map((line) => ({
          rekeningcode: line.accountCode,
          externe_id: line.externalId,
          omschrijving: line.description,
          debet_bedrag: line.debitCents / 100,
          credit_bedrag: line.creditCents / 100,
          btw_percentage: line.vatRate,
          btw_bedrag: line.vatAmount,
        })),
        banktransactie_id: group.bankTransactionId,
        bank_rekeningcode: group.bankAccountCode,
      }),
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(
        `Banktransactie ${group.bankTransactionId} geweigerd na ${inserted} opgeslagen journaalposten: ${result.fout || response.statusText}.`,
      );
    }
    inserted += 1;
  }
  return { inserted };
}

async function importPlan(connection, plan) {
  const importPrefix = plan.importPrefix ?? "J26-";
  const importReference = plan.importReference ?? "Jota2026 import";
  const [existingRows] = await connection.query(
    `SELECT id, boeknummer, boekdatum, boekcode, omschrijving, referentie
     FROM journaalposten
     WHERE boeknummer LIKE ?`,
    [`${importPrefix}%`],
  );
  const existing = new Map(existingRows.map((row) => [row.boeknummer, row]));
  let skippedExisting = 0;
  let inserted = 0;
  let updatedBookCodes = 0;
  for (const group of plan.groups) {
    const old = existing.get(group.bookNumber);
    if (old) {
      const oldDate = old.boekdatum instanceof Date
        ? old.boekdatum.toISOString().slice(0, 10)
        : String(old.boekdatum).slice(0, 10);
      const needsD17Alias = group.sourceCode === "D??" &&
        old.boekcode === "D??" && group.bookCode === "D17";
      if (
        (old.referentie !== importReference && old.referentie !== "" && old.referentie !== null) ||
        oldDate !== group.date ||
        (old.boekcode !== group.bookCode && !needsD17Alias) ||
        old.omschrijving !== group.description
      ) {
        throw new Error(`Boeknummer ${group.bookNumber} bestaat al en is geen herkenbare importboeking.`);
      }
      if (needsD17Alias) {
        await connection.execute(
          "UPDATE journaalposten SET boekcode = ? WHERE id = ? AND boekcode = ?",
          [group.bookCode, old.id, old.boekcode],
        );
        updatedBookCodes += 1;
      }
      skippedExisting += 1;
      continue;
    }

    const [header] = await connection.execute(
      `INSERT INTO journaalposten
       (boekdatum, boeknummer, omschrijving, referentie, boekcode, regelnummer)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        group.date,
        group.bookNumber,
        group.description,
        importReference,
        group.bookCode,
        group.sequence,
      ],
    );
    for (const [index, line] of group.lines.entries()) {
      await connection.execute(
        `INSERT INTO journaalregels
         (journaalpost_id, regelnummer, grootboekrekening_id, externe_id, omschrijving,
          debet_bedrag, credit_bedrag, btw_percentage, btw_bedrag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          header.insertId,
          index + 1,
          line.accountId,
          line.externalId,
          line.description || null,
          line.debitCents / 100,
          line.creditCents / 100,
          line.vatRate,
          line.vatAmount,
        ],
      );
    }
    inserted += 1;
  }
  return { inserted, skippedExisting, updatedBookCodes };
}

async function updateInvoiceDCodeLinks(connection, updates) {
  let updated = 0;
  let alreadyLinked = 0;
  for (const item of updates) {
    const [postings] = await connection.query(
      "SELECT boekcode FROM journaalposten WHERE id = ? FOR UPDATE",
      [item.postingId],
    );
    if (!postings.length) {
      throw new Error(`Journaalpost van factuur ${item.invoiceNumber} ontbreekt.`);
    }
    const existingCode = postings[0].boekcode;
    if (existingCode === item.code) {
      alreadyLinked += 1;
      continue;
    }
    if (existingCode !== null && existingCode !== "") {
      throw new Error(
        `Journaalpost van factuur ${item.invoiceNumber} heeft al boekcode ${existingCode}.`,
      );
    }
    const [result] = await connection.execute(
      "UPDATE journaalposten SET boekcode = ? WHERE id = ? AND (boekcode IS NULL OR boekcode = '')",
      [item.code, item.postingId],
    );
    if (result.affectedRows !== 1) {
      throw new Error(`D-code ${item.code} kon niet aan factuur ${item.invoiceNumber} worden gekoppeld.`);
    }
    updated += 1;
  }
  return { updated, alreadyLinked };
}

function printPreview(plan) {
  const totalDebitCents = plan.groups.reduce(
    (total, group) => total + group.lines.reduce((sum, line) => sum + line.debitCents, 0),
    0,
  );
  const totalCreditCents = plan.groups.reduce(
    (total, group) => total + group.lines.reduce((sum, line) => sum + line.creditCents, 0),
    0,
  );
  const dates = plan.groups.map((group) => group.date).sort();
  const formatCents = (cents) => (cents / 100).toLocaleString("nl-NL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  console.log(`Jota${plan.year}-transactie-import gecontroleerd:`);
  console.log(`  Bronregels: ${plan.sourceRows}`);
  console.log(`  Boekdatums: ${dates[0] ?? "—"} t/m ${dates.at(-1) ?? "—"}`);
  console.log(`  Bestaande factuurregels overgeslagen: ${plan.matchedInvoiceRows}`);
  console.log(`  Facturen niet in administratie, bronboekingen worden meegenomen: ${plan.missingInvoices.length}`);
  if (plan.missingInvoices.length) {
    const shown = plan.missingInvoices.slice(0, 20);
    console.log(`    ${shown.join(", ")}${shown.length < plan.missingInvoices.length ? ", …" : ""}`);
  }
  if (plan.bankGroupsIncluded) {
    console.log(`  Bankgroepen als journaalposten meegenomen: ${plan.bankGroupsIncluded} (${plan.bankRowsIncluded} regels)`);
  } else {
    console.log(`  Bankgroepen overgeslagen: ${plan.bankGroupsExcluded} (${plan.bankRowsExcluded} regels)`);
  }
  console.log(`  Overige bronregels: ${plan.importedSourceRows}`);
  console.log(`  Aanvullende D-regels, inclusief D??: ${plan.dRows}`);
  console.log(`  Regels met btw uit VatRate: ${plan.vatRows}`);
  console.log(`  Journaalposten in importplan: ${plan.groups.length}`);
  console.log(`  Boeknummers al aanwezig (worden op importherkenning gecontroleerd): ${plan.existingImportBookNumbers}`);
  console.log(`  Boeknummers nieuw: ${plan.unusedImportBookNumbers}`);
  console.log(`  Totaal debet / credit: €${formatCents(totalDebitCents)} / €${formatCents(totalCreditCents)}`);
  console.log(`  D??-posten als D17 groeperen: ${plan.groups.filter((group) => group.sourceCode === "D??").length}`);
  console.log(`  Factuurboekingen aan D-code koppelen: ${plan.invoiceCodeUpdates.length}`);
}

function printBankPreview(plan) {
  console.log(`Jota${plan.year}-bankboekingen gecontroleerd:`);
  console.log(`  Bankgroepen in bronbestand: ${plan.sourceGroups}`);
  console.log(`  Eenduidig gekoppeld en nog niet geboekt: ${plan.groups.length}`);
  console.log(`  Ambigue bronregels overgeslagen: ${plan.ambiguousSourceGroups}`);
  console.log(`  Bronregels zonder bankmatch: ${plan.unmatchedSourceGroups}`);
  console.log(`  Banktransacties zonder bronregel: ${plan.unmatchedBankTransactions}`);
  console.log(`  Tegenpartijconflicten overgeslagen: ${plan.externalConflicts}`);
  console.log(`  Al geboekt: ${plan.alreadyBooked}`);
}

async function main() {
  const args = process.argv.slice(2);
  const yearArguments = args.filter((argument) => argument.startsWith("--year="));
  if (yearArguments.length > 1) {
    throw new Error("Geef --year maar één keer op.");
  }
  const year = yearArguments.length
    ? Number(yearArguments[0].slice("--year=".length))
    : defaultYear;
  if (!Number.isInteger(year) || year < 1000 || year > 9999) {
    throw new Error("Geef een geldig boekjaar op met --year=JJJJ.");
  }
  const options = args.filter((argument) => !argument.startsWith("--year="));
  if (options.some((argument) =>
    !["--apply", "--dry-run", "--book-banks", "--include-bank-postings"].includes(argument),
  )) {
    throw new Error("Gebruik node server/importJotaTransactions.cjs [--dry-run|--apply] [--book-banks|--include-bank-postings] [--year=JJJJ].");
  }
  const bookBanks = options.includes("--book-banks");
  const includeBankPostings = options.includes("--include-bank-postings");
  const apply = options.includes("--apply");
  if (bookBanks && includeBankPostings) {
    throw new Error("Kies óf --book-banks óf --include-bank-postings.");
  }
  if (bookBanks && apply && options.includes("--dry-run")) {
    throw new Error("Gebruik bij bankboekingen óf --dry-run óf --apply, niet beide.");
  }
  const sourcePath = path.resolve(__dirname, `../import/jota${year}.Transacties.txt`);
  const rows = parseTransactionFile(await fs.readFile(sourcePath, "utf8"));
  for (const [index, row] of rows.entries()) {
    const date = parseDate(row.Date, `Boekdatum op regel ${index + 2}`);
    if (date.slice(0, 4) !== String(year)) {
      throw new Error(`Regel ${index + 2} valt niet in boekjaar ${year}.`);
    }
  }
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME || "houdboek",
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    decimalNumbers: true,
    dateStrings: ["DATE"],
  });
  const { guardVatPeriods } = await import("./vatPeriodLock.js");
  guardVatPeriods(connection);

  try {
    if (apply && !bookBanks) {
      await connection.beginTransaction();
      await connection.execute(
        "INSERT INTO boekjaren (jaar) VALUES (?) ON DUPLICATE KEY UPDATE jaar = VALUES(jaar)",
        [year],
      );
    }
    const context = bookBanks
      ? await loadBankImportContext(connection, year)
      : await loadImportContext(connection, year);
    const plan = bookBanks
      ? buildBankImportPlan({ rows, ...context, year })
      : buildImportPlan({ rows, ...context, year, includeBankPostings });
    if (bookBanks) {
      printBankPreview(plan);
      if (!apply) {
        console.log("Alleen controle uitgevoerd; de database is niet gewijzigd.");
        return;
      }
      const result = await applyBankImportPlan(plan);
      console.log(`Opgeslagen: ${result.inserted}; overgeslagen voor controle: ${plan.ambiguousSourceGroups + plan.unmatchedSourceGroups + plan.unmatchedBankTransactions + plan.externalConflicts}.`);
      return;
    }
    printPreview(plan);
    if (!apply) {
      console.log("Alleen controle uitgevoerd; de database is niet gewijzigd.");
      return;
    }
    const result = await importPlan(connection, plan);
    const invoiceCodes = await updateInvoiceDCodeLinks(connection, plan.invoiceCodeUpdates);
    await connection.commit();
    console.log(
      `Opgeslagen: ${result.inserted}; al aanwezig: ${result.skippedExisting}; ` +
      `post-D-codes bijgewerkt: ${result.updatedBookCodes}; ` +
      `factuur-D-codes bijgewerkt: ${invoiceCodes.updated}; al juist: ${invoiceCodes.alreadyLinked}.`,
    );
  } catch (error) {
    if (apply && !bookBanks) await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Import mislukt: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  buildBankImportPlan,
  buildImportPlan,
  parseSemicolonCsv,
  parseTransactionFile,
};
