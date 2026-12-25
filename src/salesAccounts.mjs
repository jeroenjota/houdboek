export function eligibleSalesAccounts(accounts) {
  return accounts.filter(
    (account) =>
      account.category === "W&V" &&
      account.normalSide === "credit",
  );
}
