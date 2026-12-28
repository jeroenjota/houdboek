export function calculateSplitJournalVat({
  lines,
  accountForCode,
  vatAccount,
}) {
  const postingLines = [];
  const vatLines = new Map();
  let error = "";
  const setError = (message) => { error ||= message; };

  for (const [index, line] of lines.entries()) {
    const debit = Math.round(Number(line.debit || 0) * 100);
    const credit = Math.round(Number(line.credit || 0) * 100);
    const rate = Number(line.vatRate ?? 0);
    const account = accountForCode(line.account);
    const posting = {
      account: line.account,
      debit: debit / 100,
      credit: credit / 100,
      externalId: line.externalId || "",
      vatRate: rate,
      description: line.description || "",
    };
    postingLines.push(posting);
    if (![0, 9, 21].includes(rate)) {
      setError(`Kies een geldig btw-percentage voor regel ${index + 1}.`);
      continue;
    }
    if (!rate) continue;
    if (typeof line.amountIncludesVat !== "boolean") {
      setError(`Kies inclusief of exclusief btw voor regel ${index + 1}.`);
      continue;
    }
    if (!account?.vatDirection) {
      setError(`Regel ${index + 1} heeft geen kosten- of omzetrekening voor btw.`);
      continue;
    }
    if (!vatAccount) {
      setError("De actieve grootboekrekening BTWX ontbreekt.");
      continue;
    }
    if (!Number.isFinite(debit) || !Number.isFinite(credit) || (debit > 0) === (credit > 0) || debit < 0 || credit < 0) {
      continue;
    }
    const isDebit = debit > 0;
    const entered = isDebit ? debit : credit;
    const net = line.amountIncludesVat ? Math.round(entered * 100 / (100 + rate)) : entered;
    const vat = line.amountIncludesVat ? entered - net : Math.round(net * rate / 100);
    if (net === 0) {
      setError(`Het nettobedrag van regel ${index + 1} moet groter zijn dan nul.`);
      continue;
    }
    posting.debit = isDebit ? net / 100 : 0;
    posting.credit = isDebit ? 0 : net / 100;
    posting.vatAmount = (isDebit ? -1 : 1) * vat / 100;
    if (vat) {
      const key = `${vatAccount.code}:${isDebit ? "debit" : "credit"}`;
      const vatLine = vatLines.get(key) ?? {
        account: vatAccount.code,
        debit: 0,
        credit: 0,
        externalId: "",
        vatRate: 0,
        description: account.vatDirection === "input" ? "Te vorderen btw" : "Af te dragen btw",
      };
      if (isDebit) vatLine.debit += vat;
      else vatLine.credit += vat;
      vatLines.set(key, vatLine);
    }
  }

  if (lines.some((line) => Number(line.vatRate) > 0) && lines.some((line) =>
    line.account && line.account === vatAccount?.code,
  )) {
    setError("Voer geen btw-rekening handmatig in als btw automatisch wordt berekend.");
  }

  for (const line of vatLines.values()) {
    line.debit /= 100;
    line.credit /= 100;
    postingLines.push(line);
  }
  return { lines: postingLines, error };
}

export function calculateBankJournalVat({
  transaction,
  lines,
  bankAccountCode,
  accountForCode,
  vatAccount,
  invoice,
}) {
  if (invoice && lines.some((line) => Number(line.vatRate) !== 0)) {
    return { lines: [], error: "Een gekoppelde factuurbetaling mag geen extra btw bevatten." };
  }
  const incoming = Number(transaction.bedrag) > 0;
  const amount = Math.abs(Number(transaction.bedrag));
  return calculateSplitJournalVat({
    accountForCode,
    vatAccount,
    lines: [
      {
        account: bankAccountCode,
        debit: incoming ? amount : 0,
        credit: incoming ? 0 : amount,
        vatRate: 0,
        amountIncludesVat: true,
      },
      ...lines.map((line) => ({
        account: line.account,
        debit: incoming ? 0 : Number(line.amount),
        credit: incoming ? Number(line.amount) : 0,
        externalId: line.externalId || "",
        description: line.description.trim(),
        vatRate: line.vatRate,
        amountIncludesVat: true,
      })),
    ],
  });
}
