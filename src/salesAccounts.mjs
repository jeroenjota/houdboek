export function eligibleSalesAccounts(accounts) {
  return accounts.filter(
    (account) =>
      account.category === "W&V" &&
      account.normalSide === "credit",
  );
}

export function eligibleInvoiceAccounts(accounts, debtorId, vatId) {
  const excludedIds = new Set(
    [debtorId, vatId].filter((id) => id != null && id !== "").map(String),
  );
  return accounts.filter(
    (account) => account.code !== "BTWX" && !excludedIds.has(String(account.id)),
  );
}
