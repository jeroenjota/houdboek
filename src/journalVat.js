export function calculateSplitJournalVat({
  lines,
  accountForCode,
  inputVatAccount,
  outputVatAccount,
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
    const vatAccount = account.vatDirection === "input" ? inputVatAccount : outputVatAccount;
    if (!vatAccount) {
      setError(`Stel eerst de rekening voor ${account.vatDirection === "input" ? "te vorderen" : "af te dragen"} btw in.`);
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
    line.account && [inputVatAccount?.code, outputVatAccount?.code].includes(line.account),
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
