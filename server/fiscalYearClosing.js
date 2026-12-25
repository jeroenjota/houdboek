const maxCents = 999999999999999n;

export class FiscalYearClosingError extends Error {}

function cents(value, label) {
  const text = String(value ?? "");
  const match = /^(-?)(\d{1,13})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new FiscalYearClosingError(`${label} is geen geldig bedrag in centen.`);
  const amount = BigInt(match[2]) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
  return match[1] ? -amount : amount;
}

function amount(value) {
  if (value > maxCents || value < -maxCents) {
    throw new FiscalYearClosingError("Een berekende beginstand is te groot om op te slaan.");
  }
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
}

function id(value, label) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new FiscalYearClosingError(`${label} is ongeldig.`);
  }
  return number;
}

function signedOpening(account, value) {
  return account.normalSide === "debit" ? value : -value;
}

export function calculateFiscalYearClosing({
  year,
  accounts,
  externalOpenings,
  entries,
  resultAccountId,
}) {
  if (!Number.isInteger(year) || year < 1000 || year >= 9999) {
    throw new FiscalYearClosingError("Het af te sluiten boekjaar is ongeldig.");
  }
  if (!Array.isArray(accounts) || !Array.isArray(externalOpenings) || !Array.isArray(entries)) {
    throw new FiscalYearClosingError("De administratie voor de jaarafsluiting is onvolledig.");
  }

  const byId = new Map();
  const accountBalances = new Map();
  let openingTotal = 0n;
  for (const account of accounts) {
    const accountId = id(account.id, "Grootboekrekening");
    if (byId.has(accountId) ||
        !["BALANS", "W&V"].includes(account.category) ||
        !["debit", "credit"].includes(account.normalSide) ||
        typeof account.externalRequired !== "boolean") {
      throw new FiscalYearClosingError("Een grootboekrekening heeft ongeldige of dubbele instellingen.");
    }
    const opening = cents(account.openingBalance, "Beginstand");
    if (account.category === "W&V" && opening !== 0n) {
      throw new FiscalYearClosingError("Een winst-en-verliesrekening heeft een beginstand; controleer de administratie.");
    }
    const signed = signedOpening(account, opening);
    openingTotal += signed;
    byId.set(accountId, account);
    accountBalances.set(accountId, signed);
  }
  if (openingTotal !== 0n) {
    throw new FiscalYearClosingError("De beginbalans is niet in evenwicht.");
  }
  const resultId = id(resultAccountId, "Resultaatrekening");
  const resultAccount = byId.get(resultId);
  if (!resultAccount || resultAccount.category !== "BALANS" || resultAccount.externalRequired || resultAccount.active !== true) {
    throw new FiscalYearClosingError("Kies een actieve balansrekening zonder verplichte externe voor het resultaat.");
  }

  const externalBalances = new Map();
  function addExternal(accountId, externalId, movement) {
    const key = `${accountId}:${externalId}`;
    const existing = externalBalances.get(key);
    externalBalances.set(key, {
      accountId,
      externalId,
      signed: (existing?.signed ?? 0n) + movement,
    });
  }
  const seenOpenings = new Set();
  for (const opening of externalOpenings) {
    const accountId = id(opening.accountId, "Grootboekrekening");
    const externalId = id(opening.externalId, "Externe");
    const account = byId.get(accountId);
    const key = `${accountId}:${externalId}`;
    if (!account || !account.externalRequired || account.category !== "BALANS" || seenOpenings.has(key)) {
      throw new FiscalYearClosingError("Een externe beginstand heeft geen geldige, unieke balansrekening.");
    }
    seenOpenings.add(key);
    addExternal(accountId, externalId, signedOpening(account, cents(opening.amount, "Externe beginstand")));
  }
  for (const account of accounts) {
    if (!account.externalRequired) continue;
    let total = 0n;
    for (const external of externalBalances.values()) {
      if (external.accountId === Number(account.id)) total += external.signed;
    }
    if (total !== accountBalances.get(Number(account.id))) {
      throw new FiscalYearClosingError("De externe beginstanden sluiten niet aan op de grootboekrekening.");
    }
  }

  for (const entry of entries) {
    if (typeof entry.date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(entry.date) ||
        Number(entry.date.slice(0, 4)) !== year ||
        Number.isNaN(Date.parse(`${entry.date}T00:00:00Z`)) ||
        new Date(`${entry.date}T00:00:00Z`).toISOString().slice(0, 10) !== entry.date ||
        !Array.isArray(entry.lines) || !entry.lines.length) {
      throw new FiscalYearClosingError("Een journaalpost heeft een ongeldige boekdatum of ontbrekende regels.");
    }
    let entryTotal = 0n;
    for (const line of entry.lines) {
      const accountId = id(line.accountId, "Grootboekrekening");
      const account = byId.get(accountId);
      if (!account) throw new FiscalYearClosingError("Een journaalregel verwijst naar een ontbrekende grootboekrekening.");
      const debit = cents(line.debit, "Debetbedrag");
      const credit = cents(line.credit, "Creditbedrag");
      if (debit < 0n || credit < 0n || (debit !== 0n && credit !== 0n)) {
        throw new FiscalYearClosingError("Een journaalregel heeft ongeldige debet- of creditbedragen.");
      }
      const movement = debit - credit;
      entryTotal += movement;
      accountBalances.set(accountId, accountBalances.get(accountId) + movement);
      if (account.externalRequired && movement !== 0n) {
        if (account.category !== "BALANS") {
          throw new FiscalYearClosingError("Een winst-en-verliesrekening met verplichte externe kan niet worden overgedragen.");
        }
        addExternal(accountId, id(line.externalId, "Externe"), movement);
      }
    }
    if (entryTotal !== 0n) throw new FiscalYearClosingError("Een journaalpost is niet in evenwicht.");
  }

  let profit = 0n;
  for (const account of accounts) {
    if (account.category === "W&V") profit -= accountBalances.get(Number(account.id));
  }
  accountBalances.set(resultId, accountBalances.get(resultId) - profit);

  const openingBalances = accounts
    .filter((account) => account.category === "BALANS")
    .map((account) => ({
      accountId: Number(account.id),
      amount: amount(signedOpening(account, accountBalances.get(Number(account.id)))),
    }));
  const nextExternalOpenings = [...externalBalances.values()]
    .filter((opening) => opening.signed !== 0n)
    .map((opening) => ({
      accountId: opening.accountId,
      externalId: opening.externalId,
      amount: amount(signedOpening(byId.get(opening.accountId), opening.signed)),
    }));

  return { year, nextYear: year + 1, profit: amount(profit), openingBalances, externalOpenings: nextExternalOpenings };
}
