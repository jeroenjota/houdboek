<script setup>
import { computed, inject, nextTick, onMounted, ref, watch } from "vue";
import {
  ArrowDownLeft,
  Check,
  CircleHelp,
  Landmark,
  Link2,
  Pencil,
  Square,
  Trash2,
  Unlink2,
  UserRoundPlus,
} from "@lucide/vue";
import FooterInfo from "../components/FooterInfo.vue";
import DataTable from "../components/DataTable.vue";
import ProcessBankModal from "../components/ProcessBankModal.vue";
import { calculateBankTotals } from "../bankTotals.mjs";
import {
  findInvoicePaymentSuggestions,
  findManualInvoicePaymentCandidates,
} from "../invoicePaymentSuggestions.mjs";

const {
  bankImportEntries,
  yearBankEntries,
  openingBalancesAvailable,
  bankImportLoadError,
  bankImportLoading,
  startDataLoading,
  startDataLoadError,
  purchaseInvoicesLoading,
  purchaseInvoicesLoadError,
  invoices,
  purchaseInvoices,
  ledgerEntries,
  externen,
  ledgerAccounts,
  accountRoleSettings,
  accountRoleSettingsLoading,
  accountRoleSettingsLoadError,
  money,
  shortDate,
  notify,
  importBankXml,
  openCreateExternalModal,
  linkBankCounterparty,
  bookBankTransaction,
  editBankTransaction,
  removeBankPosting,
  removeBankTransaction,
  confirmBankInvoicePayment,
  unlinkBankInvoicePayment,
  confirmBankInvoiceAllocation,
  unlinkBankInvoiceAllocation,
  bankNavigationTarget,
} = inject("bookkeeping");

const showProcessBankModal = ref(false);
const removingBankId = ref(null);
const processingUnavailable = computed(() =>
  bankImportLoading.value || bankImportLoadError.value ||
  startDataLoading.value || startDataLoadError.value ||
  purchaseInvoicesLoading.value || purchaseInvoicesLoadError.value ||
  accountRoleSettingsLoading.value || accountRoleSettingsLoadError.value,
);

async function showTargetBankTransaction() {
  if (bankImportLoading.value || bankNavigationTarget.value === null) return;
  const id = bankNavigationTarget.value;
  bankNavigationTarget.value = null;
  await nextTick();
  const row = document.getElementById(`bankregel-${id}`);
  if (!row) {
    notify("De gekoppelde bankregel is niet meer beschikbaar.");
    return;
  }
  row.scrollIntoView({ block: "center" });
  row.focus({ preventScroll: true });
}
onMounted(showTargetBankTransaction);
watch(bankImportLoading, showTargetBankTransaction);

const bankTotals = computed(() => {
  if (
    bankImportLoading.value ||
    bankImportLoadError.value ||
    accountRoleSettingsLoading.value
  ) {
    return null;
  }
  if (accountRoleSettingsLoadError.value) {
    return {
      error:
        "Het openingsaldo is niet beschikbaar: de boekhoudinstellingen konden niet worden geladen.",
    };
  }
  const totals = calculateBankTotals(
    yearBankEntries.value,
    ledgerAccounts,
    accountRoleSettings.value.bankAccountId,
  );
  if (!openingBalancesAvailable.value) {
    return {
      ...totals,
      opening: undefined,
      balance: undefined,
      error: totals.error || "De beginstanden van dit boekjaar zijn nog niet geïnitialiseerd.",
    };
  }
  return totals;
});
const displayTotal = (value) =>
  typeof value === "number" ? money(value) : "—";
const bankStatusFilter = ref("all");
const bankSearchQuery = ref("");
const sortColumn = ref("date");
const sortDirection = ref("desc");
const bankSortCollator = new Intl.Collator("nl-NL", {
  numeric: true,
  sensitivity: "base",
});
const bankEntriesWithRunningBalance = computed(() => {
  const opening = bankTotals.value?.opening;
  const hasOpeningBalance = typeof opening === "number";
  let runningCents = hasOpeningBalance ? Math.round(opening * 100) : 0;
  const balances = new Map();
  const chronologicalEntries = yearBankEntries.value
    .slice()
    .sort(
      (left, right) =>
        String(left.boekdatum)
          .slice(0, 10)
          .localeCompare(String(right.boekdatum).slice(0, 10)) ||
        Number(left.id) - Number(right.id),
    );
  for (const transaction of chronologicalEntries) {
    runningCents += Math.round(Number(transaction.bedrag) * 100);
    balances.set(
      Number(transaction.id),
      hasOpeningBalance ? runningCents / 100 : undefined,
    );
  }
  return yearBankEntries.value.map((transaction) => ({
    ...transaction,
    runningBalance: balances.get(Number(transaction.id)),
  }));
});
const filteredBankImportEntries = computed(() => {
  const query = bankSearchQuery.value.trim().toLocaleLowerCase("nl-NL");
  return bankEntriesWithRunningBalance.value
    .filter(
      (transaction) =>
        bankStatusFilter.value === "all" ||
        transaction.status === bankStatusFilter.value,
    )
    .filter((transaction) => {
      if (!query) return true;
      return [
        transaction.boekdatum,
        transaction.boekcode,
        transaction.regelnummer,
        transaction.omschrijving,
        transaction.tegenpartij,
        transaction.tegenpartij_rekeningnummer,
        transaction.tegenpartij_externe_naam,
        transaction.bank_referentie,
        transaction.bedrag,
        transaction.status === "geboekt" ? "geboekt" : "nog te boeken",
      ].some((value) =>
        String(value ?? "")
          .toLocaleLowerCase("nl-NL")
          .includes(query),
      );
    })
    .sort((left, right) => {
      let result = 0;
      if (sortColumn.value === "date") {
        result = String(left.boekdatum)
          .slice(0, 10)
          .localeCompare(String(right.boekdatum).slice(0, 10));
      } else if (sortColumn.value === "code") {
        result = bankSortCollator.compare(
          String(left.boekcode ?? ""),
          String(right.boekcode ?? ""),
        );
      } else if (sortColumn.value === "counterparty") {
        result = bankSortCollator.compare(
          String(left.tegenpartij_rekeningnummer ?? ""),
          String(right.tegenpartij_rekeningnummer ?? ""),
        );
      }
      if (result === 0) result = Number(left.id) - Number(right.id);
      return sortDirection.value === "asc" ? result : -result;
    });
});

function sortBy(column) {
  if (sortColumn.value === column) {
    sortDirection.value = sortDirection.value === "asc" ? "desc" : "asc";
    return;
  }
  sortColumn.value = column;
  sortDirection.value = "asc";
}

function sortIndicator(column) {
  if (sortColumn.value !== column) return "↕";
  return sortDirection.value === "asc" ? "↑" : "↓";
}

function ariaSort(column) {
  if (sortColumn.value !== column) return "none";
  return sortDirection.value === "asc" ? "ascending" : "descending";
}

function clearBankSearchAndStatus() {
  bankSearchQuery.value = "";
  bankStatusFilter.value = "all";
}
const paymentSuggestions = computed(() =>
  findInvoicePaymentSuggestions({
    bankTransactions: bankImportEntries.value,
    salesInvoices: invoices.value,
    purchaseInvoices: purchaseInvoices.value,
    journalEntries: ledgerEntries.value,
    accounts: ledgerAccounts,
  }),
);
const paymentSuggestionsByBankId = computed(
  () =>
    new Map(
      paymentSuggestions.value.map((suggestion) => [
        String(suggestion.bankTransactionId),
        suggestion,
      ]),
    ),
);
const manualPaymentCandidatesByBankId = computed(() => {
  const candidatesByBankId = new Map();
  for (const transaction of bankImportEntries.value) {
    const bankId = String(transaction.id);
    if (paymentSuggestionsByBankId.value.has(bankId)) continue;
    const candidates = findManualInvoicePaymentCandidates(transaction, {
      salesInvoices: invoices.value,
      purchaseInvoices: purchaseInvoices.value,
      journalEntries: ledgerEntries.value,
      accounts: ledgerAccounts,
    });
    if (candidates.length) candidatesByBankId.set(bankId, candidates);
  }
  return candidatesByBankId;
});
const paymentSuggestionFor = (transaction) =>
  paymentSuggestionsByBankId.value.get(String(transaction.id));
const manualPaymentCandidatesFor = (transaction) =>
  manualPaymentCandidatesByBankId.value.get(String(transaction.id)) ?? [];
const manualPaymentTransaction = ref(null);
const selectedManualPaymentKey = ref("");
const manualPaymentSaving = ref(false);
const manualPaymentCandidates = computed(() =>
  manualPaymentTransaction.value
    ? manualPaymentCandidatesFor(manualPaymentTransaction.value)
    : [],
);
const selectedManualPayment = computed(
  () =>
    manualPaymentCandidates.value.find(
      (candidate) =>
        `${candidate.type}:${candidate.invoiceId}` ===
        selectedManualPaymentKey.value,
    ) ?? null,
);
const confirmedPaymentLabel = (transaction) => {
  if (transaction.verdeling_actief) {
    return transaction.verdeling_facturen?.join(", ") || "Factuurverdeling onvolledig";
  }
  const salesInvoice = invoices.value.find(
    (invoice) => String(invoice.id) === String(transaction.verkoopfactuur_id),
  );
  if (salesInvoice) return `${salesInvoice.number}`;
  const purchaseInvoice = purchaseInvoices.value.find(
    (invoice) => String(invoice.id) === String(transaction.inkoopfactuur_id),
  );
  return purchaseInvoice ? `${purchaseInvoice.factuurnummer}` : "";
};
function confirmPayment(transaction, suggestion) {
  const invoiceType =
    suggestion.type === "verkoop" ? "verkoopfactuur" : "inkoopfactuur";
  const differenceNotice = suggestion.difference
    ? ` De betaling wijkt ${money(Math.abs(suggestion.difference))} ${suggestion.difference > 0 ? "naar boven" : "naar beneden"} af; dit verschil wordt geboekt op VSCH.`
    : "";
  if (
    !window.confirm(
      `Bankbetaling ${money(suggestion.bankAmount)} koppelen aan ${invoiceType} ${suggestion.invoiceNumber} (factuur ${money(suggestion.amount)}) en als betaald markeren?${differenceNotice}`,
    )
  )
    return;
  confirmBankInvoicePayment(transaction, suggestion);
}
function undoPayment(transaction) {
  if (
    !window.confirm(
      "De bevestigde factuurbetaling ontkoppelen en de eerdere factuurstatus herstellen?",
    )
  )
    return;
  if (transaction.verdeling_actief) {
    unlinkBankInvoiceAllocation(transaction);
  } else {
    unlinkBankInvoicePayment(transaction);
  }
}
const allocationTransaction = ref(null);
const allocationInvoiceIds = ref([]);
const allocationWriteOff = ref(false);
const allocationSaving = ref(false);
watch(allocationInvoiceIds, () => {
  allocationWriteOff.value = false;
}, { deep: true });
const allocationCandidatesFor = (transaction) => {
  if (!transaction?.tegenpartij_externe_id) return [];
  return invoices.value.filter((invoice) =>
    String(invoice.customerId) === String(transaction.tegenpartij_externe_id) &&
    !["paid", "cancelled", "unknown"].includes(invoice.statusCode) &&
    Number(invoice.amount) > 0 && invoice.journalEntryId,
  );
};
const allocationCandidates = computed(() =>
  allocationCandidatesFor(allocationTransaction.value),
);
const allocationTotalCents = computed(() =>
  allocationCandidates.value
    .filter((invoice) => allocationInvoiceIds.value.includes(invoice.id))
    .reduce((sum, invoice) => sum + Math.round(Number(invoice.amount) * 100), 0),
);
const allocationDifferenceCents = computed(() =>
  Math.round(Number(allocationTransaction.value?.bedrag ?? 0) * 100) - allocationTotalCents.value,
);
const canSaveAllocation = computed(() =>
  allocationInvoiceIds.value.length > 0 &&
  Math.abs(allocationDifferenceCents.value) <= 10 &&
  (allocationDifferenceCents.value === 0 || allocationWriteOff.value),
);
function openAllocation(transaction) {
  if (!transaction.verdeling_beschikbaar) {
    notify("Voer eerst migratie 024 voor verdeelde factuurbetalingen uit.");
    return;
  }
  allocationTransaction.value = transaction;
  allocationInvoiceIds.value = [];
  allocationWriteOff.value = false;
}
function closeAllocation() {
  if (!allocationSaving.value) allocationTransaction.value = null;
}
async function saveAllocation() {
  if (!allocationTransaction.value || !canSaveAllocation.value || allocationSaving.value) return;
  allocationSaving.value = true;
  try {
    if (await confirmBankInvoiceAllocation(
      allocationTransaction.value,
      allocationInvoiceIds.value.map(Number),
      allocationWriteOff.value,
    )) {
      allocationTransaction.value = null;
    }
  } finally {
    allocationSaving.value = false;
  }
}
function openManualPayment(transaction) {
  manualPaymentTransaction.value = transaction;
  selectedManualPaymentKey.value = "";
}
function closeManualPayment() {
  if (manualPaymentSaving.value) return;
  manualPaymentTransaction.value = null;
  selectedManualPaymentKey.value = "";
}
async function confirmManualPayment() {
  if (
    !manualPaymentTransaction.value ||
    !selectedManualPayment.value ||
    manualPaymentSaving.value
  )
    return;
  manualPaymentSaving.value = true;
  try {
    const linked = await confirmBankInvoicePayment(
      manualPaymentTransaction.value,
      { ...selectedManualPayment.value, manual: true },
    );
    if (linked) {
      manualPaymentTransaction.value = null;
      selectedManualPaymentKey.value = "";
    }
  } finally {
    manualPaymentSaving.value = false;
  }
}

function addCounterpartyExternal(transaction) {
  if (!transaction.tegenpartij_rekeningnummer) return;
  openCreateExternalModal(
    (external) => linkBankCounterparty(transaction, external),
    {
      naam: transaction.tegenpartij,
      rekeningnummer: transaction.tegenpartij_rekeningnummer,
      relatietype: Number(transaction.bedrag) > 0 ? "klant" : "leverancier",
    },
  );
}

function linkableExternals(transaction) {
  const iban = String(transaction.tegenpartij_rekeningnummer ?? "")
    .replaceAll(/\s/g, "")
    .toUpperCase();
  return externen.value.filter((external) => {
    const externalIban = String(external.rekeningnummer ?? "")
      .replaceAll(/\s/g, "")
      .toUpperCase();
    return !externalIban || externalIban === iban;
  });
}

async function linkExistingExternal(transaction, event) {
  const external = externen.value.find(
    (party) => String(party.id) === event.target.value,
  );
  event.target.value = "";
  if (!external) return;
  await linkBankCounterparty(transaction, external);
}

async function deleteBankTransaction(transaction) {
  if (removingBankId.value !== null) return;
  if (!window.confirm(
    `Bankregel van ${shortDate(transaction.boekdatum.slice(0, 10))} voor ${money(Number(transaction.bedrag))} definitief verwijderen? Het banksaldo verandert en de regel kan bij een volgende import opnieuw verschijnen.`,
  )) return;
  removingBankId.value = transaction.id;
  try {
    await removeBankTransaction(transaction);
    notify("De bankregel is definitief verwijderd.");
  } catch (error) {
    notify(`Verwijderen niet bevestigd: ${error.message} Vernieuw de bankregels voordat je opnieuw probeert.`);
  } finally {
    removingBankId.value = null;
  }
}

async function handleBankXmlFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const result = await importBankXml(await file.text());
    const messages = [
      result.added
        ? `${result.added} transactie(s) ingelezen`
        : "Geen nieuwe transacties",
    ];
    if (result.skipped)
      messages.push(`${result.skipped} overgeslagen als dubbel`);
    if (result.supplemented) {
      messages.push(
        `bij ${result.supplemented} bestaande regel(s) het tegenpartij-IBAN of de externe koppeling aangevuld`,
      );
    }
    notify(`${messages.join("; ")}.`);
    if (!processingUnavailable.value) showProcessBankModal.value = true;
    else notify("Bankregels ingelezen, maar het verwerkingsscherm is niet beschikbaar zolang de boekhoudgegevens niet zijn geladen.");
  } catch (error) {
    notify(`XML import mislukt: ${error.message}`);
  } finally {
    event.target.value = "";
  }
}
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header
      class="mb-2 grid w-full shrink-0 grid-cols-1 items-center gap-2 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      <h1 class="shrink-0 text-2xl font-semibold tracking-[-1.1px]">Bank</h1>
      <div class="flex flex-wrap items-center justify-center gap-2">
        <label class="flex shrink-0 items-center gap-1.5 text-white">
          Selecteer
          <select
            v-model="bankStatusFilter"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) max-w-32 h-8"
            aria-label="Filter banktransacties op status">
            <option value="all">Alle bankregels</option>
            <option value="nieuw">Nog te boeken</option>
            <option value="geboekt">Geboekt</option>
          </select>
        </label>
        <label
          class="flex shrink-0 items-center gap-1.5 text-white"
          for="bank-search">
          Zoek
          <input
            id="bank-search"
            v-model="bankSearchQuery"
            type="search"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) max-w-28 h-8 w-full"
            placeholder="Zoek…" />
        </label>
        <button
          type="button"
          class="primary-button rounded-lg px-3 py-2 text-xs font-semibold"
          :disabled="processingUnavailable"
          @click="showProcessBankModal = true">
          Bankregels verwerken
        </button>
      </div>
      <div class="flex flex-col items-end gap-1 lg:justify-self-end">
        <div class="flex shrink-0 items-center gap-2">
          <h2 class="whitespace-nowrap text-xs font-semibold">
            Geïmporteerde regels
          </h2>
          <span
            class="bg-(--color-input-bg) rounded-full px-2 py-0.5 text-xs text-slate-600">
            {{ yearBankEntries.length }}
          </span>
        </div>
        <label
          class="primary-button text-(--color-surface) border-(--color-border) flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-semibold">
          <input
            class="sr-only"
            type="file"
            accept=".xml,application/xml,text/xml"
            @change="handleBankXmlFile" />
          <ArrowDownLeft :size="15" />
          Importeer XML
        </label>
      </div>
    </header>

    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div
        v-if="bankImportLoadError"
        class="m-4 rounded-lg border border-[#e9c9b8] bg-[#fbf1e9] px-4 py-3 text-xs text-[#8f5738]">
        Bankregels konden niet worden geladen: {{ bankImportLoadError }}
        Controleer of migraties 009, 010, 011 en 023 zijn uitgevoerd.
      </div>
      <div
        v-else-if="bankImportLoading"
        class="flex min-h-0 flex-1 items-center justify-center px-5 py-12 text-sm text-slate-600">
        Bankregels laden…
      </div>
      <DataTable
        v-else-if="filteredBankImportEntries.length"
        class="min-h-0 flex-1 px-2"
        table-class="bank-table min-w-[1110px] table-fixed border-collapse border border-(--color-border)">
        <colgroup>
          <col class="w-[8%]" />
          <col class="w-[4%]" />
          <col class="w-[2%]" />
          <col class="w-[25%]" />
          <col class="w-[12%]" />
          <col class="w-[8%]" />
          <col class="w-[6%]" />
          <col class="w-[6%]" />
          <col class="w-[7%]" />
          <col class="w-[5%]" />
          <col class="w-[5%]" />
          <col class="w-[6%]" />
        </colgroup>
        <thead>
          <tr class="table-head border border-slate-900">
            <th class="text-center" :aria-sort="ariaSort('date')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('date')">
                DATUM
                <span aria-hidden="true">{{ sortIndicator("date") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('code')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('code')">
                Cod
                <span aria-hidden="true">{{ sortIndicator("code") }}</span>
              </button>
            </th>
            <th>#</th>
            <th>OMSCHRIJVING</th>
            <th :aria-sort="ariaSort('counterparty')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('counterparty')">
                Tegen
                <span aria-hidden="true">
                  {{ sortIndicator("counterparty") }}
                </span>
              </button>
            </th>
            <th>Naam</th>
            <th class="text-right">DEBET</th>
            <th class="text-right">CREDIT</th>
            <th class="text-right">LOPEND</th>
            <th class="text-center">Info</th>
            <th class="text-center">Geboekt</th>
            <th class="text-center">Acties</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="transaction in filteredBankImportEntries"
            :id="`bankregel-${transaction.id}`"
            :key="transaction.id"
            tabindex="-1"
            class="table-row h-1">
            <td class="whitespace-nowrap text-center">
              {{ shortDate(transaction.boekdatum.slice(0, 10)) }}
            </td>
            <td class="text-center">{{ transaction.boekcode || "—" }}</td>
            <td class="text-center">{{ transaction.regelnummer ?? "—" }}</td>
            <td>
              <span class="block truncate" :title="transaction.omschrijving">{{
                transaction.omschrijving.substring(0, 40)
              }}</span>
            </td>
            <td>
              <span
                class="block truncate font-medium"
                :title="transaction.tegenpartij"
                >{{ transaction.tegenpartij_rekeningnummer }}
              </span>
            </td>
            <td>
              <span
                v-if="transaction.tegenpartij_externe_naam"
                class="text-primary mt-0.5 block truncate"
                :title="transaction.tegenpartij_externe_naam">
                {{ transaction.tegenpartij_externe_naam }}
              </span>
              <button
                v-else-if="transaction.tegenpartij_rekeningnummer"
                type="button"
                class="table-action mt-1 inline-flex items-center gap-1"
                :aria-label="`Externe aanmaken voor bankregel ${transaction.bank_referentie}`"
                @click="addCounterpartyExternal(transaction)">
                <UserRoundPlus :size="13" /> Nieuwe externe (optioneel)
              </button>
              <select
                v-if="
                  !transaction.tegenpartij_externe_naam &&
                  transaction.tegenpartij_rekeningnummer &&
                  linkableExternals(transaction).length
                "
                class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) mt-1 max-w-full p-1 text-[10px]"
                :aria-label="`Bestaande externe koppelen aan bankregel ${transaction.bank_referentie}`"
                @change="linkExistingExternal(transaction, $event)">
                <option value="">Bestaande externe</option>
                <option
                  v-for="external in linkableExternals(transaction)"
                  :key="external.id"
                  :value="external.id">
                  {{ external.naam }}
                </option>
              </select>
              <span
                v-if="!transaction.tegenpartij_externe_naam"
                class="text-primary mt-1 block text-[10px]">
              </span>
              <span
                v-if="transaction.tegenpartij_rekeningnummer"
                class="text-primary mt-0.5 block truncate text-xs"
                :title="transaction.tegenpartij_rekeningnummer">
                <!-- {{ transaction.tegenpartij_rekeningnummer }} -->
              </span>
            </td>
            <td class="whitespace-nowrap text-right font-semibold">
              {{
                Number(transaction.bedrag) > 0
                  ? money(Number(transaction.bedrag))
                  : ""
              }}
            </td>
            <td class="whitespace-nowrap text-right font-semibold">
              {{
                Number(transaction.bedrag) < 0
                  ? money(-Number(transaction.bedrag))
                  : ""
              }}
            </td>
            <td class="whitespace-nowrap text-right font-semibold">
              {{ displayTotal(transaction.runningBalance) }}
            </td>
            <td class="text-center">
              <span
                v-if="paymentSuggestionFor(transaction)"
                class="mt-1 block text-xs text-[#54735c]">
                Mogelijke betaling:
                {{
                  paymentSuggestionFor(transaction).type === "verkoop"
                    ? "verkoopfactuur"
                    : "inkoopfactuur"
                }}
                {{ paymentSuggestionFor(transaction).invoiceNumber }} ·
                {{ paymentSuggestionFor(transaction).partyName }}
                <template v-if="paymentSuggestionFor(transaction).difference">
                  · betaling
                  {{
                    money(
                      Math.abs(paymentSuggestionFor(transaction).difference),
                    )
                  }}
                  {{
                    paymentSuggestionFor(transaction).difference > 0
                      ? "hoger"
                      : "lager"
                  }}
                  dan factuur; verschil naar VSCH
                </template>
              </span>
              <span
                v-else-if="
                  transaction.verkoopfactuur_id || transaction.inkoopfactuur_id ||
                  transaction.verdeling_actief
                "
                class="text-primary mt-1 block">
                {{ confirmedPaymentLabel(transaction) }}
              </span>
            </td>
            <td class="text-center">
              <span
                class="inline-flex items-center justify-center"
                role="img"
                :aria-label="
                  transaction.status === 'geboekt' ? 'Geboekt' : 'Nog te boeken'
                "
                :title="
                  transaction.status === 'geboekt' ? 'Geboekt' : 'Nog te boeken'
                ">
                <Check
                  v-if="transaction.status === 'geboekt'"
                  :size="16"
                  class="text-var-(--color-primary)" />
                <Square v-else :size="16" class="text-[#927141]" />
              </span>
            </td>
            <td class="text-center">
              <span v-if="transaction.status === 'nieuw'" class="inline-flex items-center gap-1">
                <button
                  type="button"
                  class="bg-teal-700 inline-flex h-6 items-center rounded-lg px-2 text-xs font-semibold text-white"
                  :disabled="removingBankId !== null"
                  :aria-label="`Journaalpost maken voor bankregel ${transaction.bank_referentie}`"
                  @click="bookBankTransaction(transaction)">
                  Boek
                </button>
                <button
                  type="button"
                  class="table-action inline-flex h-5 w-5 items-center justify-center text-[#a46e48]"
                  :disabled="removingBankId !== null"
                  :aria-label="`Bankregel ${transaction.bank_referentie} definitief verwijderen`"
                  title="Bankregel definitief verwijderen"
                  @click="deleteBankTransaction(transaction)">
                  <Trash2 :size="14" aria-hidden="true" />
                </button>
              </span>
              <span v-else class="inline-flex flex-wrap justify-end gap-1">
                <button
                  v-if="paymentSuggestionFor(transaction)"
                  type="button"
                  class="primary-button text-(--color-surface) inline-flex h-5 w-5 items-center justify-center rounded-lg"
                  :aria-label="`Betaling van factuur ${paymentSuggestionFor(transaction).invoiceNumber} bevestigen`"
                  :title="`Betaling van factuur ${paymentSuggestionFor(transaction).invoiceNumber} bevestigen`"
                  @click="
                    confirmPayment(
                      transaction,
                      paymentSuggestionFor(transaction),
                    )
                  ">
                  <Link2 :size="14" aria-hidden="true" />
                </button>
                <button
                  v-else-if="manualPaymentCandidatesFor(transaction).length"
                  type="button"
                  class="table-action inline-flex h-5 w-5 items-center justify-center"
                  :aria-label="`Factuurbetaling voor bankregel ${transaction.bank_referentie} handmatig koppelen`"
                  :title="`Factuurbetaling voor bankregel ${transaction.bank_referentie} handmatig koppelen`"
                  @click="openManualPayment(transaction)">
                  <Link2 :size="14" aria-hidden="true" />
                </button>
                <button
                  v-else-if="Number(transaction.bedrag) > 0 &&
                    !transaction.verkoopfactuur_id && !transaction.inkoopfactuur_id &&
                    !transaction.verdeling_actief &&
                    allocationCandidatesFor(transaction).length > 0"
                  type="button"
                  class="table-action inline-flex h-5 items-center justify-center px-2"
                  :aria-label="`Facturen selecteren voor bankregel ${transaction.bank_referentie}`"
                  title="Facturen voor deze betaling selecteren"
                  @click="openAllocation(transaction)">
                  <Link2 :size="14" aria-hidden="true" /> Facturen
                </button>
                <button
                  v-if="
                    transaction.verkoopfactuur_id ||
                    transaction.inkoopfactuur_id ||
                    transaction.verdeling_actief
                  "
                  type="button"
                  class="table-action inline-flex h-5 w-5 items-center justify-center"
                  :aria-label="`Factuurbetaling van bankregel ${transaction.bank_referentie} ontkoppelen`"
                  :title="`Factuurbetaling van bankregel ${transaction.bank_referentie} ontkoppelen`"
                  @click="undoPayment(transaction)">
                  <Unlink2 :size="14" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="table-action inline-flex h-5 w-5 items-center justify-center"
                  :disabled="
                    transaction.verkoopfactuur_id ||
                    transaction.inkoopfactuur_id ||
                    transaction.verdeling_actief
                  "
                  :aria-label="`Bankboeking ${transaction.journaalpost_id} aanpassen`"
                  :title="`Bankboeking ${transaction.journaalpost_id} aanpassen`"
                  @click="editBankTransaction(transaction)">
                  <Pencil :size="14" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="table-action inline-flex h-5 w-5 items-center justify-center text-[#a46e48]"
                  :disabled="
                    transaction.verkoopfactuur_id ||
                    transaction.inkoopfactuur_id ||
                    transaction.verdeling_actief
                  "
                  :aria-label="`Bankboeking ${transaction.journaalpost_id} verwijderen`"
                  :title="`Bankboeking ${transaction.journaalpost_id} verwijderen`"
                  @click="removeBankPosting(transaction)">
                  <Trash2 :size="14" aria-hidden="true" />
                </button>
              </span>
            </td>
          </tr>
        </tbody>
      </DataTable>
      <div
        v-else-if="yearBankEntries.length"
        class="flex min-h-0 flex-1 flex-col items-center justify-center px-5 py-12 text-center">
        <p class="text-sm font-medium">Geen bankregels gevonden</p>
        <button
          type="button"
          class="table-action mt-2"
          @click="clearBankSearchAndStatus">
          Wis zoekopdracht en statusfilter
        </button>
      </div>
      <div
        v-else
        class="flex min-h-0 flex-1 flex-col items-center justify-center px-5 py-12 text-center">
        <span
          class="bg-(--color-input-bg) text-(--color-primary) flex h-11 w-11 items-center justify-center rounded-full">
          <Landmark :size="19" />
        </span>
        <p class="mt-3 text-sm font-medium">Nog geen bankregels geïmporteerd</p>
        <p class="mt-1 text-xs text-slate-600">
          Importeer een CAMT.053-bankafschrift om transacties te bekijken.
        </p>
      </div>
    </section>

    <ProcessBankModal v-if="showProcessBankModal" @close="showProcessBankModal = false" />

    <div
      v-if="allocationTransaction"
      class="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      @click.self="closeAllocation">
      <section
        class="modal-card bg-(--color-backdrop) w-full max-w-xl rounded-2xl p-6 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="allocation-title">
        <div class="mb-4 flex items-center justify-between gap-4">
          <h2 id="allocation-title" class="text-lg font-semibold">Factuurbetaling verdelen</h2>
          <button type="button" aria-label="Sluiten" :disabled="allocationSaving" @click="closeAllocation">×</button>
        </div>
        <p class="mb-3 text-sm">
          Selecteer de volledig betaalde verkoopfacturen van deze debiteur.
          Het totaal moet overeenkomen met de bankbetaling van {{ money(Number(allocationTransaction.bedrag)) }}.
          Een tegenboeking op X wordt hierbij naar de debiteurenrekening verplaatst.
        </p>
        <p v-if="!allocationTransaction.tegenpartij_externe_id" class="mb-3 text-sm text-[#a46e48]" role="alert">
          Koppel eerst de banktegenpartij aan de juiste externe.
        </p>
        <p v-else-if="!allocationCandidates.length" class="mb-3 text-sm text-[#a46e48]">
          Geen openstaande verkoopfacturen voor deze debiteur gevonden.
        </p>
        <div v-else class="max-h-64 space-y-2 overflow-y-auto">
          <label
            v-for="invoice in allocationCandidates"
            :key="invoice.id"
            class="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
            <span class="flex items-center gap-2">
              <input v-model="allocationInvoiceIds" type="checkbox" :value="invoice.id" :disabled="allocationSaving" />
              {{ invoice.number }} · {{ invoice.customer }}
            </span>
            <span class="whitespace-nowrap">{{ money(invoice.amount) }}</span>
          </label>
        </div>
        <p class="mt-4 text-sm">
          Geselecteerd: {{ money(allocationTotalCents / 100) }} ·
          Verschil: {{ money(allocationDifferenceCents / 100) }}
        </p>
        <label
          v-if="allocationInvoiceIds.length && allocationDifferenceCents !== 0 &&
            Math.abs(allocationDifferenceCents) <= 10"
          class="mt-3 flex items-start gap-2 text-sm">
          <input v-model="allocationWriteOff" type="checkbox" :disabled="allocationSaving" />
          Boek dit verschil af op VSCH.
        </label>
        <p v-else-if="allocationInvoiceIds.length && Math.abs(allocationDifferenceCents) > 10" class="mt-2 text-xs text-[#a46e48]">
          Het verschil mag maximaal € 0,10 zijn. Deelbetalingen worden nog niet ondersteund.
        </p>
        <div class="mt-5 flex justify-end gap-2 border-t pt-4">
          <button type="button" class="h-5 rounded-lg border px-3 text-xs" :disabled="allocationSaving" @click="closeAllocation">
            Annuleren
          </button>
          <button
            type="button"
            class="primary-button h-5 rounded-lg px-4 text-xs"
            :disabled="!canSaveAllocation || allocationSaving"
            @click="saveAllocation">
            {{ allocationSaving ? "Koppelen..." : "Facturen als betaald koppelen" }}
          </button>
        </div>
      </section>
    </div>

    <div
      v-if="manualPaymentTransaction"
      class="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      @click.self="closeManualPayment">
      <section
        class="modal-card bg-(--color-backdrop) w-full max-w-xl rounded-2xl p-6 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-payment-title">
        <div class="mb-4 flex items-center justify-between gap-4">
          <h2 id="manual-payment-title" class="text-lg font-semibold">
            Factuurbetaling handmatig koppelen
          </h2>
          <button
            type="button"
            aria-label="Sluiten"
            :disabled="manualPaymentSaving"
            @click="closeManualPayment">
            ×
          </button>
        </div>
        <p class="mb-4 text-sm">
          Het factuurnummer ontbreekt of de automatische match is niet
          eenduidig. Kies de juiste factuur. Bedrag, tegenpartij en
          grootboekrekening worden gecontroleerd; een verschil tot €0,10 wordt
          op betalings- en afrondingsverschillen (VSCH) geboekt.
        </p>
        <label class="form-label">
          Factuur
          <select
            v-model="selectedManualPaymentKey"
            class="form-input"
            :disabled="manualPaymentSaving"
            required>
            <option value="">Selecteer factuur</option>
            <option
              v-for="candidate in manualPaymentCandidates"
              :key="`${candidate.type}:${candidate.invoiceId}`"
              :value="`${candidate.type}:${candidate.invoiceId}`">
              {{ candidate.type === "verkoop" ? "Verkoop" : "Inkoop" }}
              {{ candidate.invoiceNumber }} — {{ candidate.partyName }} —
              factuur {{ money(candidate.amount) }}
              <template v-if="candidate.difference">
                — betaling {{ money(candidate.bankAmount) }} ({{
                  money(Math.abs(candidate.difference))
                }}
                {{ candidate.difference > 0 ? "te veel" : "te weinig" }})
              </template>
            </option>
          </select>
        </label>
        <p
          v-if="!manualPaymentCandidates.length"
          role="alert"
          class="mt-3 text-sm text-[#a46e48]">
          Er is geen open factuur met exact dit bedrag en deze externe op de
          juiste debiteuren- of crediteurenrekening gevonden.
        </p>
        <div class="mt-5 flex justify-end gap-2 border-t pt-4">
          <button
            type="button"
            class="h-5 rounded-lg border px-3 text-xs"
            :disabled="manualPaymentSaving"
            @click="closeManualPayment">
            Annuleren
          </button>
          <button
            type="button"
            class="primary-button h-5 rounded-lg px-4 text-xs"
            :disabled="!selectedManualPayment || manualPaymentSaving"
            @click="confirmManualPayment">
            {{ manualPaymentSaving ? "Koppelen..." : "Koppelen en bevestigen" }}
          </button>
        </div>
      </section>
    </div>

    <p class="mt-2 flex shrink-0 items-center gap-1.5 text-xs text-slate-100">
      <CircleHelp :size="13" />
      Pak ZIP-bestanden eerst uit en importeer het CAMT.053 XML-bestand. De
      totalen zijn gebaseerd op alle geïmporteerde bankregels.
    </p>
    <p
      v-if="bankTotals?.error"
      class="mt-1 shrink-0 text-xs text-[#8f5738]"
      role="alert">
      {{ bankTotals.error }}
    </p>
    <FooterInfo
      footer-title="Bank"
      :footer-text-items="[
        `Openingsaldo ${displayTotal(bankTotals?.opening)}`,
        `Debet ${displayTotal(bankTotals?.debit)}`,
        `Credit ${displayTotal(bankTotals?.credit)}`,
        `Huidig saldo ${displayTotal(bankTotals?.balance)}`,
      ]"
      :footer-right-text="`${filteredBankImportEntries.length} van ${yearBankEntries.length} bankregels`" />
  </div>
</template>

<style scoped>
:deep(.bank-table th),
:deep(.bank-table td) {
  padding: 0.5rem;
  border: 1px solid var(--color-slate-500);
}

:deep(.bank-table thead) {
  box-shadow: 0 2px 0 var(--color-slate-800);
}
</style>
