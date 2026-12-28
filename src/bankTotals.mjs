export const normalizeIban = (value) =>
  String(value ?? "").replaceAll(/\s/g, "").toUpperCase();

export function bankAccountForIban(iban, accounts, bankAccountId) {
  const normalizedIban = normalizeIban(iban);
  return accounts.find(
    (account) =>
      account.category === "BALANS" &&
      account.name.toUpperCase().includes("BANK") &&
      normalizedIban &&
      normalizeIban(account.name).includes(normalizedIban),
  ) ??
    accounts.find(
      (account) =>
        account.category === "BALANS" &&
        String(account.id) === String(bankAccountId),
    ) ??
    accounts.find((account) => account.code === "BANK");
}

export function calculateBankTotals(entries, accounts, bankAccountId) {
  let debit = 0;
  let credit = 0;
  const ibans = new Set();
  for (const entry of entries) {
    const amount = Number(entry.bedrag);
    const cents = Math.round(amount * 100);
    if (
      entry.bedrag == null ||
      (typeof entry.bedrag === "string" && !entry.bedrag.trim()) ||
      !Number.isSafeInteger(cents) ||
      Math.abs(amount * 100 - cents) > 0.0001
    ) {
      return { error: "Een bankregel heeft een ongeldig bedrag." };
    }
    if (cents > 0) debit += cents;
    else credit -= cents;
    ibans.add(normalizeIban(entry.rekening_iban));
  }
  if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit)) {
    return { error: "De banktotalen zijn te groot om te berekenen." };
  }

  const accountIbans = ibans.size ? [...ibans] : [""];
  const bankAccounts = accountIbans.map((iban) =>
    bankAccountForIban(iban, accounts, bankAccountId),
  );
  const uniqueAccounts = new Set(bankAccounts.map((account) => String(account?.id)));
  if (
    (ibans.size && ibans.has("")) ||
    bankAccounts.some((account) => !account) ||
    uniqueAccounts.size !== bankAccounts.length
  ) {
    return {
      debit: debit / 100,
      credit: credit / 100,
      error: "Het openingsaldo is niet beschikbaar: controleer de bankrekeningen in de instellingen.",
    };
  }

  let opening = 0;
  for (const account of bankAccounts) {
    const cents = Math.round(Number(account.beginningBalance) * 100);
    if (
      account.beginningBalance == null ||
      (typeof account.beginningBalance === "string" && !account.beginningBalance.trim()) ||
      !Number.isSafeInteger(cents) ||
      Math.abs(Number(account.beginningBalance) * 100 - cents) > 0.0001 ||
      !["debit", "credit"].includes(account.normalSide)
    ) {
      return {
        debit: debit / 100,
        credit: credit / 100,
        error: "Het openingsaldo van een bankrekening is ongeldig.",
      };
    }
    opening += account.normalSide === "debit" ? cents : -cents;
  }
  const balance = opening + debit - credit;
  if (!Number.isSafeInteger(opening) || !Number.isSafeInteger(balance)) {
    return { error: "Het banksaldo is te groot om te berekenen." };
  }
  return { opening: opening / 100, debit: debit / 100, credit: credit / 100, balance: balance / 100 };
}
