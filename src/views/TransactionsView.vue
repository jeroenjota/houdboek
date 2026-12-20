<script setup>
import { computed, inject, nextTick, onMounted, onUnmounted, ref } from "vue";
import JournalEntriesModal from "../components/JournalEntriesModal.vue";
import DataTable from "../components/DataTable.vue";
import FooterInfo from "../components/FooterInfo.vue";
import { Pencil, Plus, Search, Trash2 } from "@lucide/vue";
import { compareJournalPositions } from "../journalSorting.js";
import { groupJournalRows } from "../journalOverview.js";

const {
  showJournalModal,
  journalQuery,
  ledgerAccounts,
  externen,
  money,
  shortDate,
  notify,
  journalTotals,
  accountTotals,
  externalBalances,
  debtorOpenTotal,
  creditorOpenTotal,
  filteredLedgerRows,
  journalNavigationTarget,
  forcedJournalRowKey,
  bankImportLoading,
  bankImportLoadError,
  purchaseInvoicesLoadError,
  navigateToBankTransaction,
  navigateToInvoice,
  editJournalEntry,
  removeJournalEntry,
  resetJournalForm,
} = inject("bookkeeping");

const sortColumn = ref("date");
const sortDirection = ref("asc");
const selectedAccount = ref(null);
const selectedExternal = ref(null);
const selectedRowKey = ref("");
const expandedEntries = ref(new Set());
const transactionTableBody = ref(null);
let entriesDialogOpener = null;
function openAccountEntries(line, event) {
  const account = ledgerAccounts.find((item) => item.code === line.account) ?? {
    code: line.account,
    reknr: line.rekNr || "—",
    name: line.accountName,
  };
  entriesDialogOpener = event.currentTarget;
  selectedAccount.value = account;
}

function openExternalEntries(line, event) {
  const party = externen.value.find((item) => String(item.id) === String(line.externalId));
  if (!party) {
    notify("De externe is niet meer beschikbaar.");
    return;
  }
  entriesDialogOpener = event.currentTarget;
  selectedExternal.value = party;
}

async function closeEntries() {
  selectedAccount.value = null;
  selectedExternal.value = null;
  await nextTick();
  if (entriesDialogOpener?.isConnected) entriesDialogOpener.focus();
}

async function showTransaction(key) {
  selectedAccount.value = null;
  selectedExternal.value = null;
  forcedJournalRowKey.value = key;
  if (!filteredLedgerRows.value.some((line) => line.key === key)) {
    journalQuery.value = "";
  }
  selectedRowKey.value = key;
  const group = groupJournalRows(filteredLedgerRows.value)
    .find((entry) => entry.lines.some((line) => line.key === key));
  if (group?.hasDetails) {
    expandedEntries.value = new Set([...expandedEntries.value, group.number]);
  }
  await nextTick();
  const row = Array.from(transactionTableBody.value?.querySelectorAll("tr[data-ledger-key]") ?? [])
    .find((element) => element.dataset.ledgerKey === key);
  if (!row) {
    notify("De transactieregel is niet meer beschikbaar.");
    if (entriesDialogOpener?.isConnected) entriesDialogOpener.focus();
    return;
  }
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  row.focus({ preventScroll: true });
}

onMounted(() => {
  if (journalNavigationTarget.value) {
    const key = journalNavigationTarget.value;
    journalNavigationTarget.value = "";
    showTransaction(key);
  }
});

onUnmounted(() => {
  forcedJournalRowKey.value = "";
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

function toggleDetails(number) {
  const expanded = new Set(expandedEntries.value);
  if (expanded.has(number)) expanded.delete(number);
  else expanded.add(number);
  expandedEntries.value = expanded;
}

const sortedLedgerRows = computed(() => {
  const groups = groupJournalRows(filteredLedgerRows.value);
  const groupValue = (group) => {
    switch (sortColumn.value) {
      case "sequence": return Number(group.sequence ?? 0);
      case "debitAccount":
      case "creditAccount":
        return group[sortColumn.value === "debitAccount" ? "debitLines" : "creditLines"]
          .map((line) => `${line.rekNr} ${line.account}`).join(" ");
      case "external":
        return group.externalLines.map((line) => `${line.externalCode} ${line.externalName}`).join(" ");
      default: return group[sortColumn.value];
    }
  };

  return groups
    .slice()
    .sort((left, right) => {
      const leftValue = groupValue(left);
      const rightValue = groupValue(right);
      let result =
        typeof leftValue === "number" && typeof rightValue === "number"
          ? leftValue - rightValue
          : String(leftValue ?? "").localeCompare(
              String(rightValue ?? ""),
              "nl-NL",
              { numeric: true, sensitivity: "base" },
            );
      if (sortColumn.value === "date") {
        result = compareJournalPositions(left, right);
      }
      return sortDirection.value === "asc" ? result : -result;
    });
});
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header
      class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-[-1.1px]">Transacties</h1>
      </div>
      <div class="flex flex-row items-center gap-2">
        <label
          class="border-(--color-border) bg-(--color-input-bg) flex h-9 items-center gap-2 rounded-lg border px-2.5">
          <Search :size="14" class="text-(--color-primary)" />
          <input
            v-model="journalQuery"
            class="placeholder:text-(--color-placeholder) text-(--color-primary) w-40 border-0 bg-transparent text-lg outline-none"
            placeholder="Zoek transacties"
            aria-label="Zoek transacties" />
        </label>
        <button
          class="primary-button text-(--color-surface) border-(--color-border) flex h-10 items-center gap-2 rounded-lg border px-4 text-xs font-semibold"
          @click="
            resetJournalForm();
            showJournalModal = true;
          ">
          <Plus :size="16" /> Nieuwe boeking
        </button>
      </div>
    </header>
    <p v-if="bankImportLoadError || purchaseInvoicesLoadError" role="alert" class="mb-2 rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">
      Bronkoppelingen konden niet volledig worden geladen. Losse transacties kunnen daarom niet worden aangepast of verwijderd.
      {{ bankImportLoadError || purchaseInvoicesLoadError }}
    </p>
    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex-2 flex min-h-0 flex-col overflow-hidden rounded-lg border">
      <DataTable
        class="min-h-0 flex-1 px-0"
        table-class="transaction-table min-w-[1280px] bg-(--color-table-background)">
        <colgroup>
          <col class="w-[8%]" />
          <col class="w-[4%]" />
          <col class="w-[3%]" />
          <col class="w-[30%]" />
          <col class="w-[6%]" />
          <col class="w-[5%]" />
          <col class="w-[6%]" />
          <col class="w-[5%]" />
          <col class="w-[6%]" />
          <col class="w-[6%]" />
          <col class="w-[5%]" />
          <col class="w-[5%]" />
          <col class="w-[2%]" />
        </colgroup>

        <thead class="sticky top-0 z-10 px-2">
          <tr class="bg-(--color-table-header) px-2">
            <th :aria-sort="ariaSort('date')">
              <button type="button" class="font-semibold" @click="sortBy('date')">
                DATUM
                <span aria-hidden="true">{{ sortIndicator("date") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('code')">
              <button type="button" class="font-semibold" @click="sortBy('code')">
                CD
                <span aria-hidden="true">{{ sortIndicator("code") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('sequence')">
              <button type="button" class="font-semibold" @click="sortBy('sequence')">
                #
                <span aria-hidden="true">{{ sortIndicator("sequence") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('description')">
              <button
                type="button"
                class="font-semibold"
                @click="sortBy('description')">
                OMSCHRIJVING
                <span aria-hidden="true">{{ sortIndicator("description") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('debitAccount')">
              <button type="button" class="font-semibold" @click="sortBy('debitAccount')">
                NAAR
                <span aria-hidden="true">{{ sortIndicator("debitAccount") }}</span>
              </button>
            </th>
            <th class="pr-4" :aria-sort="ariaSort('debit')">
              <button
                type="button"
                class="ml-auto flex items-center justify-end gap-1 font-semibold"
                @click="sortBy('debit')">
                BEDRAG
                <span aria-hidden="true">{{ sortIndicator("debit") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('creditAccount')">
              <button type="button" class="font-semibold" @click="sortBy('creditAccount')">
                VAN
                <span aria-hidden="true">{{ sortIndicator("creditAccount") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('credit')">
              <button
                type="button"
                class="ml-auto flex items-center justify-end gap-1 pr-5 font-semibold"
                @click="sortBy('credit')">
                BEDRAG
                <span aria-hidden="true">{{ sortIndicator("credit") }}</span>
              </button>
            </th>
            <th class="pl-4" :aria-sort="ariaSort('external')">
              <button type="button" class="font-semibold" @click="sortBy('external')">
                EXT
                <span aria-hidden="true">{{ sortIndicator("external") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('reference')">
              <button type="button" class="text-center" @click="sortBy('reference')">
                FACTUUR
                <span aria-hidden="true">{{ sortIndicator("reference") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('vatRate')">
              <button
                type="button"
                class="ml-auto flex items-center justify-end gap-1 pr-5 font-semibold"
                @click="sortBy('vatRate')">
                BTW%
                <span aria-hidden="true">{{ sortIndicator("vatRate") }}</span>
              </button>
            </th>
            <th :aria-sort="ariaSort('vatAmount')">
              <button
                type="button"
                class="ml-auto flex items-center justify-end gap-1 font-semibold"
                @click="sortBy('vatAmount')">
                BTW
                <span aria-hidden="true">{{ sortIndicator("vatAmount") }}</span>
              </button>
            </th>
            <th></th>
          </tr>
        </thead>
        <tbody ref="transactionTableBody">
          <template v-for="group in sortedLedgerRows" :key="group.number">
            <tr
              class="table-row"
              :class="{
                'transaction-group-end': !expandedEntries.has(group.number),
                'transaction-selected': !group.hasDetails && group.lines.some((line) => line.key === selectedRowKey),
              }"
              :data-ledger-key="!group.hasDetails && group.lines.some((line) => line.key === selectedRowKey) ? selectedRowKey : null"
              tabindex="-1">
              <td>
                <button
                  v-if="group.hasDetails"
                  type="button"
                  class="mr-1 font-semibold"
                  :aria-expanded="expandedEntries.has(group.number)"
                  :aria-label="`Details van boeking ${group.number} ${expandedEntries.has(group.number) ? 'inklappen' : 'uitklappen'}`"
                  @click="toggleDetails(group.number)">
                  {{ expandedEntries.has(group.number) ? "▾" : "▸" }}
                </button>
                {{ shortDate(group.date) }}
              </td>
              <td class="font-medium">{{ group.code || "—" }}</td>
              <td class="font-medium">{{ group.sequence ?? "—" }}</td>
              <td class="max-w-57.5 truncate">{{ group.description }}</td>
              <template v-for="side in ['debit', 'credit']" :key="side">
                <td class="whitespace-nowrap">
                  <template v-if="group[`${side}Lines`].length === 1">
                    <button
                      type="button"
                      class="text-(--color-primary) hover:text-(--color-secondary) font-medium underline"
                      :aria-label="`Boekingen voor grootboekrekening ${group[`${side}Lines`][0].account} bekijken`"
                      @click="openAccountEntries(group[`${side}Lines`][0], $event)">
                      {{ group[`${side}Lines`][0].account }}
                    </button>
                  </template>
                  <button
                    v-else-if="group[`${side}Lines`].length > 1"
                    type="button"
                    class="font-medium underline"
                    :aria-expanded="expandedEntries.has(group.number)"
                    @click="toggleDetails(group.number)">
                    Meerdere ({{ group[`${side}Lines`].length }})
                  </button>
                  <span v-else>—</span>
                </td>
                <td class="text-right font-medium" :class="{ 'pr-4': side === 'debit' }">{{ group[side] ? money(group[side]) : "—" }}</td>
              </template>
              <td class="pl-4">
                <div class="flex flex-wrap gap-x-2">
                  <button
                    v-for="line in group.externalLines"
                    :key="line.externalId"
                    type="button"
                    class="text-(--color-primary) hover:text-(--color-secondary) font-medium underline"
                    :aria-label="`Boekingen voor externe ${line.externalName} bekijken`"
                    :title="line.externalName"
                    @click="openExternalEntries(line, $event)">
                    {{ line.externalCode.toLowerCase() || "??" }}
                  </button>
                </div>
              </td>
              <td class="text-center font-medium">{{ group.reference || "" }}</td>
              <td class="text-right font-medium">{{ group.vatRate === "Gemengd" ? "Gemengd" : `${group.vatRate}%` }}</td>
              <td class="text-right">{{ group.vatAmount ? money(group.vatAmount) : "—" }}</td>
              <td class="pr-3 text-right">
                <span class="flex items-center justify-end gap-1">
                  <button
                    v-if="group.bankTransactionId"
                    class="table-action"
                    :aria-label="`Bankregel van boeking ${group.number} openen`"
                    title="Bankregel openen"
                    @click="navigateToBankTransaction(group.bankTransactionId, group.lines[0]?.key)">
                    <Pencil :size="13" />
                  </button>
                  <button
                    v-else-if="group.reconstructedInvoiceNumber || group.invoiceNumber || group.purchaseInvoiceNumber"
                    class="table-action"
                    :aria-label="`Factuur van boeking ${group.number} openen`"
                    title="Factuur openen"
                    @click="navigateToInvoice(group.reconstructedInvoiceNumber || group.invoiceNumber || group.purchaseInvoiceNumber, group.purchaseInvoiceNumber ? 'inkoop' : 'verkoop', group.purchaseInvoiceId, group.lines[0]?.key)">
                    <Pencil :size="13" />
                  </button>
                  <button
                    v-else
                    class="table-action"
                    :disabled="bankImportLoading || !!bankImportLoadError || !!purchaseInvoicesLoadError"
                    :aria-label="`Boeking ${group.number} aanpassen`"
                    title="Boeking aanpassen"
                    @click="editJournalEntry(group.number)">
                    <Pencil :size="13" />
                  </button>
                  <button
                    v-if="!group.bankTransactionId && !group.reconstructedInvoiceNumber && !group.invoiceNumber && !group.purchaseInvoiceNumber"
                    class="table-action text-[#a46e48]"
                    :disabled="bankImportLoading || !!bankImportLoadError || !!purchaseInvoicesLoadError"
                    :aria-label="`Transactie ${group.number} verwijderen`"
                    title="Transactie verwijderen"
                    @click="removeJournalEntry(group.number)">
                    <Trash2 :size="14" />
                  </button>
                </span>
              </td>
            </tr>
            <template v-if="expandedEntries.has(group.number) && group.hasDetails">
              <tr
                v-for="(line, index) in group.lines"
                :key="line.key"
                :data-ledger-key="line.key"
                tabindex="-1"
                class="table-row"
                :class="{
                  'transaction-group-end': index === group.lines.length - 1,
                  'transaction-selected': line.key === selectedRowKey,
                }">
                <td colspan="3">Boekingsregel</td>
                <td>{{ line.description }}</td>
                <template v-for="side in ['debit', 'credit']" :key="side">
                  <td class="whitespace-nowrap">
                    <template v-if="Number(line[side]) > 0 || (side === 'debit' && !Number(line.credit))">
                      <button
                        type="button"
                        class="text-(--color-primary) hover:text-(--color-secondary) font-medium underline"
                        :aria-label="`Boekingen voor grootboekrekening ${line.account} bekijken`"
                        @click="openAccountEntries(line, $event)">
                        {{ line.rekNr }} - {{ line.account }}
                      </button>
                    </template>
                  </td>
                  <td class="text-right" :class="{ 'pr-4': side === 'debit' }">{{ line[side] ? money(line[side]) : "—" }}</td>
                </template>
                <td class="pl-4">
                  <button
                    v-if="line.externalName"
                    type="button"
                    class="text-(--color-primary) hover:text-(--color-secondary) font-medium underline"
                    :aria-label="`Boekingen voor externe ${line.externalName} bekijken`"
                    :title="line.externalName"
                    @click="openExternalEntries(line, $event)">
                    {{ line.externalCode.toLowerCase() || "??" }}
                  </button>
                </td>
                <td></td>
                <td class="text-right">{{ line.vatRate === "Gemengd" ? "Gemengd" : `${line.vatRate}%` }}</td>
                <td class="text-right">{{ line.vatAmount ? money(line.vatAmount) : "—" }}</td>
                <td></td>
              </tr>
            </template>
          </template>
          <tr v-if="!sortedLedgerRows.length">
            <td
              colspan="13"
              class="text-(--color-surface) py-12 text-center text-xs">
              Geen grootboekregels gevonden.
            </td>
          </tr>
        </tbody>
        <!-- <tfoot
          v-if="!journalQuery"
          class="border-(--color-border) bg-(--color-secondary) border-t">
          <tr class="text-(--color-surface) text-xs font-semibold">
            <td colspan="6" class="px-5 py-3">
              Totaal — debet en credit zijn in balans
            </td>
            <td class="px-3 py-3 text-right">
              {{ money(journalTotals.debit) }}
            </td>
            <td class="px-5 py-3 text-right">
              {{ money(journalTotals.credit) }}
            </td>
            <td></td>
          </tr>
        </tfoot> -->
      </DataTable>
    </section>
    <!-- <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div class="border-(--color-border) shrink-0 border-b px-5 py-3">
        <h2 class="panel-title text-base font-semibold">
          Rekeningsaldi
        </h2>
        <p class="mt-1 text-xs text-slate-500">
          Beginstanden en boekingsmutaties per grootboekrekening
        </p>
      </div>
      <DataTable
        class="min-h-0 flex-1 px-2"
        table-class="min-w-[900px]">
        <thead>
          <tr class="table-head border-(--color-border)">
            <th>REKENING</th>
            <th>GROEP</th>
            <th class="text-right">BEGINSTAND</th>
            <th class="text-right">MUTATIES DEBET</th>
            <th class="text-right">MUTATIES CREDIT</th>
            <th class="text-right">SALDO</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="account in accountTotals"
            :key="account.code"
            class="table-row">
            <td>
              <span class="text-(--color-primary) font-medium">{{
                account.code
              }}</span
              ><span class="ml-2">{{ account.name }}</span>
            </td>
            <td>{{ account.group }}</td>
            <td class="text-right">
              {{ money(account.beginningBalance) }}
            </td>
            <td class="text-right">
              {{ account.debit ? money(account.debit) : "—" }}
            </td>
            <td class="text-right">
              {{ account.credit ? money(account.credit) : "—" }}
            </td>
            <td class="text-(--color-primary) pr-5 text-right font-medium">
              {{
                account.balance
                  ? `${money(Math.abs(account.balance))} ${account.balance > 0 ? "D" : "C"}`
                  : "—"
              }}
            </td>
          </tr>
        </tbody>
      </DataTable>
    </section>
    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div
        class="border-(--color-border) flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div>
          <h2 class="panel-title text-base font-semibold">
            Debiteuren- en crediteurenboek
          </h2>
          <p class="mt-1 text-xs text-slate-500">
            Open saldo per klant of leverancier, gekoppeld aan de bijbehorende
            grootboekrekening
          </p>
        </div>
        <div class="flex flex-wrap gap-x-5 gap-y-1 text-xs">
          <span class="text-slate-500"
            >Te ontvangen
            <strong class="text-(--color-primary) ml-1">{{
              money(debtorOpenTotal)
            }}</strong></span
          >
          <span class="text-slate-500"
            >Te betalen
            <strong class="text-(--color-primary) ml-1">{{
              money(creditorOpenTotal)
            }}</strong></span
          >
        </div>
      </div>
      <DataTable
        class="min-h-0 flex-1 px-2"
        table-class="min-w-[850px]">
        <thead>
          <tr class="table-head border-(--color-border)">
            <th>EXTERNE</th>
            <th>TYPE</th>
            <th>GROOTBOEKREKENING</th>
            <th class="text-right">SALDO</th>
            <th>STATUS</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="party in externalBalances"
            :key="party.key"
            class="table-row">
            <td>
              <span class="text-(--color-primary) font-medium">{{
                party.naam
              }}</span
              ><span class="mt-0.5 block text-[9px] text-slate-400">{{
                party.emailadres || "Geen e-mailadres"
              }}</span>
            </td>
            <td>
              {{
                party.relatietype === "klant"
                  ? "Klant / debiteur"
                  : party.relatietype === "leverancier"
                    ? "Leverancier / crediteur"
                    : "Beide"
              }}
            </td>
            <td>
              <span class="text-(--color-primary) font-medium">{{
                party.accountCode
              }}</span
              ><span class="ml-1.5">{{ party.accountName }}</span>
            </td>
            <td class="text-(--color-primary) text-right font-medium">
              {{ party.balance ? money(Math.abs(party.balance)) : "—" }}
            </td>
            <td class="pr-5">
              {{
                party.hasEntries
                  ? party.balance
                    ? party.externalType === "klant"
                      ? "Te ontvangen"
                      : "Te betalen"
                    : "Vereffend"
                  : "Geen boekingen"
              }}
            </td>
          </tr>
        </tbody>
      </DataTable>
    </section> -->
    <FooterInfo
      footer-title="Boekingstotalen"
      :footer-text-items="[
        `Debet ${money(journalTotals.debit)}`,
        `Credit ${money(journalTotals.credit)}`,
      ]"
      :footer-right-text="`${ledgerAccounts.length} grootboekrekeningen`" />
    <JournalEntriesModal
      :account="selectedAccount"
      :external="selectedExternal"
      @close="closeEntries"
      @select="showTransaction" />
  </div>
</template>

<style scoped>
.panel-title {
  color: var(--color-primary);
}

:deep(.transaction-table thead th),
:deep(.transaction-table tbody .transaction-group-end td) {
  border-bottom: 2px solid var(--color-table-border);
}

:deep(.transaction-table tbody .transaction-selected td) {
  background-color: var(--color-icon-bg);
}
</style>
