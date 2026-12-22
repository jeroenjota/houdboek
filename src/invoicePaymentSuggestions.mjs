const MAX_PAYMENT_DIFFERENCE_CENTS = 10;
const PAYMENT_DIFFERENCE_ACCOUNT_CODE = "VSCH";

const cents = (value) => {
  const amount = Math.round(Number(value) * 100);
  return Number.isSafeInteger(amount) ? amount : null;
};

function containsInvoiceNumber(text, invoiceNumber) {
  const number = String(invoiceNumber ?? "").trim();
  if (!number) return false;
  const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Z0-9])${escaped}(?=$|[^A-Z0-9])`, "i")
    .test(String(text ?? ""));
}

function hasExactCounterpartyLine(entry, externalId, accountCode, side, amount) {
  const oppositeSide = side === "debit" ? "credit" : "debit";
  return (entry?.lines ?? []).filter((line) =>
    String(line.externalId) === String(externalId) &&
    line.account === accountCode &&
    cents(line[side]) === amount &&
    cents(line[oppositeSide] ?? 0) === 0,
  ).length === 1;
}

function makeCandidate(
  transaction,
  invoice,
  type,
  journalEntries,
  accounts,
  requireReference = true,
) {
  const isSales = type === "verkoop";
  const externalId = isSales ? invoice.customerId : invoice.leverancier_id;
  const invoiceAmount = cents(isSales ? invoice.amount : invoice.totaal);
  const bankAmount = cents(transaction.bedrag);
  const expectedSign = isSales ? 1 : -1;
  const paymentDifference = bankAmount === null || invoiceAmount === null
    ? null
    : Math.abs(bankAmount) - invoiceAmount;
  if (invoice.hasJournalSettlements ||
      !externalId || invoiceAmount === null || invoiceAmount <= 0 ||
      bankAmount === null || Math.sign(bankAmount) !== expectedSign ||
      paymentDifference === null ||
      Math.abs(paymentDifference) > MAX_PAYMENT_DIFFERENCE_CENTS ||
      String(transaction.tegenpartij_externe_id) !== String(externalId) ||
      (requireReference && !containsInvoiceNumber(
        `${transaction.omschrijving ?? ""} ${transaction.bank_referentie ?? ""}`,
        isSales ? invoice.number : invoice.factuurnummer,
      ))) {
    return null;
  }
  if (paymentDifference !== 0 && !accounts.some((account) =>
    account.code === PAYMENT_DIFFERENCE_ACCOUNT_CODE &&
    account.category === "W&V" &&
    !account.externalRequired,
  )) return null;

  const invoicePostingId = isSales ? invoice.journalEntryId : invoice.journaalpost_id;
  const invoicePosting = journalEntries.find(
    (entry) => String(entry.id) === String(invoicePostingId),
  );
  const paymentPosting = journalEntries.find(
    (entry) => String(entry.id) === String(transaction.journaalpost_id),
  );
  if (!invoicePosting || !paymentPosting) return null;

  const invoiceSide = isSales ? "debit" : "credit";
  const paymentSide = isSales ? "credit" : "debit";
  const controlAccounts = accounts.filter((account) =>
    account.externalRequired &&
    account.category === "BALANS" &&
    account.normalSide === invoiceSide,
  );
  const matchingAccounts = controlAccounts.filter((account) =>
    hasExactCounterpartyLine(
      invoicePosting,
      externalId,
      account.code,
      invoiceSide,
      invoiceAmount,
    ) &&
    hasExactCounterpartyLine(
      paymentPosting,
      externalId,
      account.code,
      paymentSide,
      Math.abs(bankAmount),
    ),
  );
  if (matchingAccounts.length !== 1) return null;

  return {
    bankTransactionId: transaction.id,
    type,
    invoiceId: invoice.id,
    invoiceNumber: isSales ? invoice.number : invoice.factuurnummer,
    partyName: isSales ? invoice.customer : invoice.leverancier_naam,
    amount: invoiceAmount / 100,
    bankAmount: Math.abs(bankAmount) / 100,
    difference: paymentDifference / 100,
    accountCode: matchingAccounts[0].code,
    externalId,
  };
}

export function findInvoicePaymentSuggestions({
  bankTransactions,
  salesInvoices,
  purchaseInvoices,
  journalEntries,
  accounts,
}) {
  const candidates = [];
  const entryList = journalEntries ?? [];
  const accountList = accounts ?? [];
  for (const transaction of bankTransactions ?? []) {
    if (transaction.status !== "geboekt" ||
        transaction.verkoopfactuur_id || transaction.inkoopfactuur_id ||
        transaction.verdeling_actief) continue;

    for (const invoice of salesInvoices ?? []) {
      if (["paid", "cancelled", "unknown"].includes(invoice.statusCode)) continue;
      const candidate = makeCandidate(
        transaction,
        invoice,
        "verkoop",
        entryList,
        accountList,
      );
      if (candidate) candidates.push(candidate);
    }

    for (const invoice of purchaseInvoices ?? []) {
      if (invoice.betaaldatum) continue;
      const candidate = makeCandidate(
        transaction,
        invoice,
        "inkoop",
        entryList,
        accountList,
      );
      if (candidate) candidates.push(candidate);
    }
  }

  const candidatesByBank = new Map();
  const candidatesByInvoice = new Map();
  for (const candidate of candidates) {
    candidatesByBank.set(
      candidate.bankTransactionId,
      (candidatesByBank.get(candidate.bankTransactionId) ?? 0) + 1,
    );
    const invoiceKey = `${candidate.type}:${candidate.invoiceId}`;
    candidatesByInvoice.set(
      invoiceKey,
      (candidatesByInvoice.get(invoiceKey) ?? 0) + 1,
    );
  }
  return candidates.filter((candidate) =>
    candidatesByBank.get(candidate.bankTransactionId) === 1 &&
    candidatesByInvoice.get(`${candidate.type}:${candidate.invoiceId}`) === 1,
  );
}

export function findManualInvoicePaymentCandidates(transaction, {
  salesInvoices,
  purchaseInvoices,
  journalEntries,
  accounts,
}) {
  if (transaction?.status !== "geboekt" ||
      transaction.verkoopfactuur_id || transaction.inkoopfactuur_id ||
      transaction.verdeling_actief) return [];

  const candidates = [];
  for (const invoice of salesInvoices ?? []) {
    if (["paid", "cancelled", "unknown"].includes(invoice.statusCode)) continue;
    const candidate = makeCandidate(
      transaction,
      invoice,
      "verkoop",
      journalEntries ?? [],
      accounts ?? [],
      false,
    );
    if (candidate) candidates.push(candidate);
  }
  for (const invoice of purchaseInvoices ?? []) {
    if (invoice.betaaldatum) continue;
    const candidate = makeCandidate(
      transaction,
      invoice,
      "inkoop",
      journalEntries ?? [],
      accounts ?? [],
      false,
    );
    if (candidate) candidates.push(candidate);
  }
  return candidates;
}
