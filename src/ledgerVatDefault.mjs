export function applyLedgerVatDefault(line, account) {
  if (line.productId || account?.defaultVatRate == null) return;
  line.vatRate = String(account.defaultVatRate);
}
