const { test } = require("node:test");
const assert = require("node:assert/strict");

test("toont privésaldo en resultaat afzonderlijk zonder de beginbalans te wijzigen", async () => {
  const { createServer } = await import("vite");
  const { createSSRApp, h, ref } = await import("vue");
  const { renderToString } = await import("vue/server-renderer");
  const server = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });
  try {
    const { default: Modal } = await server.ssrLoadModule(
      "/src/components/FiscalYearClosingPreviewModal.vue",
    );
    for (const [privateAmount, resultAmount, resultSide, expectedBalance, expectedEquity] of [
      ["-12.30", "50.00", "credit", "EUR 12.30 debet", "EUR 37.70 credit"],
      ["8.50", "50.00", "credit", "EUR 8.50 credit", "EUR 58.50 credit"],
      ["0.00", "50.00", "credit", "EUR 0.00 debet", "EUR 50.00 credit"],
      ["0.10", "-1.00", "credit", "EUR 0.10 credit", "EUR 0.90 debet"],
      ["8.50", "50.00", "debit", "EUR 8.50 credit", "EUR 41.50 debet"],
    ]) {
      const preview = {
        year: 2026,
        nextYear: 2027,
        profit: "-20.25",
        openingBalances: [
          { accountId: 1, code: "PRIV", name: "Privé", normalSide: "credit", amount: privateAmount },
          { accountId: 2, code: "VERM", name: "Vermogen", normalSide: resultSide, amount: resultAmount },
        ],
        externalOpenings: [],
      };
      const original = structuredClone(preview);
      const app = createSSRApp({
        render: () => h(Modal, {
          preview,
          privateAccount: { id: 1, code: "PRIV", name: "Privé" },
          resultAccount: { id: 2, code: "VERM", name: "Vermogen" },
        }),
      });
      app.provide("bookkeeping", {
        companyDetails: {},
        externen: ref([]),
        money: (value) => `EUR ${value.toFixed(2)}`,
      });
      const context = {};
      await renderToString(app, context);
      const html = Object.values(context.teleports).join("");
      assert.match(html, new RegExp(`Privésaldo \\(niet verrekend\\).*?PRIV.*?${expectedBalance}`));
      assert.match(html, /Winst \/ verlies \(verwerkt\).*?VERM.*?EUR -20\.25/);
      assert.match(html, new RegExp(`Vermogen na privé en resultaat \\(prognose\\).*?VERM.*?${expectedEquity}`));
      assert.deepEqual(preview, original);
    }
  } finally {
    await server.close();
  }
});
