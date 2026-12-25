<script setup>
import { computed, inject, ref, watch } from "vue";
import { calculateOverviewData } from "../overviewData.mjs";

const {
  ledgerEntries,
  ledgerAccounts,
  startDataLoading,
  startDataLoadError,
  money,
  shortDate,
  closeVatQuarter,
  vatCloseSaving,
  accountRoleSettings,
} = inject("bookkeeping");

function latestClosedVatPeriod(year) {
  const now = new Date();
  if (year < now.getFullYear()) return `${year}-Q4`;
  if (year > now.getFullYear()) return `${year}-Q1`;
  let quarter = Math.floor(now.getMonth() / 3) + 1;
  const quarterEnd = new Date(year, quarter * 3, 0);
  const todayKey = `${year}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const quarterEndKey = `${quarterEnd.getFullYear()}-${String(quarterEnd.getMonth() + 1).padStart(2, "0")}-${String(quarterEnd.getDate()).padStart(2, "0")}`;
  if (todayKey <= quarterEndKey) {
    quarter -= 1;
    if (quarter === 0) quarter = 1;
  }
  return `${year}-Q${quarter}`;
}

const vatPeriodKey = ref("");
watch(
  () => accountRoleSettings.value.fiscalYear,
  (year) => { vatPeriodKey.value = latestClosedVatPeriod(year); },
  { immediate: true },
);
const vatPeriodOptions = computed(() => {
  const year = accountRoleSettings.value.fiscalYear;
  return Array.from({ length: 4 }, (_, offset) => {
    const quarter = 4 - offset;
    return {
      key: `${year}-Q${quarter}`,
      label: `Q${quarter} ${year}`,
    };
  });
});
const vatPeriod = computed(() => {
  const [year, quarter] = vatPeriodKey.value.split("-Q").map(Number);
  return { year, quarter };
});
const overview = computed(() =>
  calculateOverviewData({
    ledgerEntries: ledgerEntries.value,
    ledgerAccounts,
    vatPeriod: vatPeriod.value,
    fiscalYear: accountRoleSettings.value.fiscalYear,
  }),
);
const displayAmount = (value) =>
  startDataLoading.value
    ? "Laden…"
    : startDataLoadError.value
      ? "—"
      : money(value);
const wholeEuro = new Intl.NumberFormat("nl-NL", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});
const displayRoundedAmount = (value) =>
  startDataLoading.value
    ? "Laden…"
    : startDataLoadError.value
      ? "—"
      : wholeEuro.format(value);
const vatClosingError = computed(() => {
  const report = overview.value.vatReport;
  if (startDataLoading.value) return "De administratie wordt nog geladen.";
  if (startDataLoadError.value) return "De administratie is niet beschikbaar.";
  if (report.closed) {
    return `Deze kwartaalstaat is al afgesloten met boeking ${report.closingBookNumber}.`;
  }
  if (!report.periodEnded) {
    return `${report.quarterLabel} loopt nog tot en met ${shortDate(report.quarterEnd)}; afsluiten kan daarna.`;
  }
  if (report.missingAccounts.length) {
    return `Ontbrekende grootboekrekeningen: ${report.missingAccounts.join(", ")}.`;
  }
  if (Math.abs(report.reconciliationDifferenceCents) > 10) {
    return `Het niet-afgeronde verschil met BTWX is ${money(Math.abs(report.reconciliationDifference))}. Controleer de btw-boeking; dit verschil moet maximaal € 0,10 zijn.`;
  }
  if (
    ![
      report.salesHighVatRounded,
      report.salesLowVatRounded,
      report.recoverableVatRounded,
      report.vatSettlementDifference,
    ].some((amount) => Math.round(Number(amount) * 100) !== 0)
  ) {
    return "Er zijn geen btw-bedragen om af te sluiten.";
  }
  return "";
});
const canCloseVatQuarter = computed(
  () => !vatClosingError.value && !vatCloseSaving.value,
);
const vatClosingStatus = computed(() => {
  if (vatClosingError.value) return vatClosingError.value;
  if (overview.value.vatReport.vatSettlementDifferenceCents) {
    return `Afrondingsverschil ${money(Math.abs(overview.value.vatReport.vatSettlementDifference))} wordt naar VSCH geboekt.`;
  }
  return "BTWX sluit aan op de berekende kwartaalstaat.";
});
async function requestVatQuarterClose() {
  if (!canCloseVatQuarter.value) return;
  const report = overview.value.vatReport;
  const differenceNotice = report.vatSettlementDifferenceCents
    ? ` Het verschil van ${money(Math.abs(report.vatSettlementDifference))} wordt op VSCH geboekt.`
    : "";
  if (
    !window.confirm(
      `De btw-staat ${report.quarterLabel} afsluiten? Het netto bedrag ${wholeEuro.format(report.netVatRounded)} wordt op BTWV geboekt.${differenceNotice}`,
    )
  ) return;
  await closeVatQuarter(report);
}
</script>

<template>
  <div class="mb-7">
    <h1 class="text-center text-3xl font-semibold tracking-[-1.1px]">Rapportages</h1>
  </div>

  <section
    class="text-(--color-primary) panel m-auto mb-5 max-w-6xl rounded-xl border border-slate-200/80 bg-white p-5">
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="text-(--color-primary) text-2xl font-semibold">
          BTW-kwartaalstaat {{ overview.vatReport.quarterLabel }}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label class="flex items-center gap-2 text-base">
          Periode
          <select
            v-model="vatPeriodKey"
            class="rounded-md border border-slate-300 bg-white px-2 py-2">
            <option
              v-for="period in vatPeriodOptions"
              :key="period.key"
              :value="period.key">
              {{ period.label }}
            </option>
          </select>
        </label>
        <button
          class="primary-button rounded-lg border px-4 py-2 text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-50"
          :disabled="!canCloseVatQuarter"
          @click="requestVatQuarterClose">
          {{
            vatCloseSaving
              ? "Bezig met afsluiten…"
              : overview.vatReport.closed
                ? "Kwartaal afgesloten"
                : "Sluit kwartaal af"
          }}
        </button>
      </div>
    </div>

    <div class="overflow-x-auto">
      <table class="min-w-232 w-full text-base">
        <thead>
          <tr class="border-b border-slate-200 text-left text-base">
            <th class="py-2 pr-4 font-bold">Omschrijving</th>
            <th class="px-4 py-2 text-right font-bold">Omzet </th>
            <th class="px-4 py-2 text-right font-bold">BTW </th>
          </tr>
        </thead>
        <tbody>
          <tr class="border-b border-slate-100">
            <td class="py-2 pr-4">Omzet hoog (21%)</td>
            <td class="px-4 py-2 text-right">
              {{ displayRoundedAmount(overview.vatReport.salesHighBaseRounded) }}
            </td>
            <td class="px-4 py-2 text-right">
              {{ displayRoundedAmount(overview.vatReport.salesHighVatRounded) }}
            </td>
          </tr>
          <tr class="border-b border-slate-100">
            <td class="py-2 pr-4">Omzet laag (9%)</td>
            <td class="px-4 py-2 text-right">
              {{ displayRoundedAmount(overview.vatReport.salesLowBaseRounded) }}
            </td>
            <td class="px-4 py-2 text-right">
              {{ displayRoundedAmount(overview.vatReport.salesLowVatRounded) }}
            </td>
          </tr>
          <tr class="border-b border-slate-900">
            <td class="py-2 pr-4">BTW te vorderen</td>
            <td class="px-4 py-2 text-right"></td>
            <td class="px-4 py-2 text-right"></td>
            <td class="px-4 py-2 text-right">
              {{ displayRoundedAmount(overview.vatReport.recoverableVatRounded) }}
            </td>
          </tr>
          <tr class="border-b border-t border-slate-900 font-semibold">
            <td class="py-3 pr-4">
              {{
                overview.vatReport.netVatRounded < 0
                  ? "Eindbedrag te ontvangen"
                  : "Eindbedrag af te dragen"
              }}
            </td>
            <td class="px-4 py-3 text-right">
              {{ displayRoundedAmount(overview.vatReport.salesBaseTotalRounded) }}
            </td>
            <td class="px-4 py-3 text-right">—</td>
            <td class="px-4 py-3 text-right">
              {{ displayRoundedAmount(overview.vatReport.netVatRounded) }}
            </td>
            <td class="py-3 pl-4 text-right">
              —
            </td>
          </tr>
        </tbody>
      </table>
    </div>
<div class="mt-3 flex justify-between text-base">
  
      <p
        class="" :class="
          Math.abs(overview.vatReport.reconciliationDifferenceCents) > 10
            ? 'text-red-700'
            : 'text-(--color-primary)'
        ">
        {{ vatClosingStatus }}
      </p>
      <p class="">
        De bedragen overnemen in het formulier op de
        <a href="https://mijnzakelijk.belastingdienst.nl/tmx-aik-web/inloggen?flowId=uskvbxNknt" target="_blank" class="text-(--color-primary) underline">website van de belastingdienst</a>
      </p>
  
</div></section>
</template>
