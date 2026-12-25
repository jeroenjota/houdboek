<script setup>
import { computed, inject, nextTick, ref } from "vue";
import CreateExternalModal from "../components/CreateExternalModal.vue";
import DataTable from "../components/DataTable.vue";
import FooterInfo from "../components/FooterInfo.vue";
import JournalEntriesModal from "../components/JournalEntriesModal.vue";
import { Pencil, Plus, Search } from "@lucide/vue";

const {
  externen,
  externeBeginstanden,
  ledgerAccounts,
  yearLedgerEntries,
  openingBalancesAvailable,
  openCreateExternalModal,
  customerCount,
  supplierCount,
  money,
  navigateToJournalRow,
} = inject("bookkeeping");
const search = ref("");
const categoryFilter = ref("");
const sortColumn = ref("type");
const sortDirection = ref("asc");
const editingRow = ref(null);
const selectedExternal = ref(null);
let entriesDialogOpener = null;

const typeLabel = (relatietype) =>
  relatietype === "klant"
    ? "Debiteur"
    : relatietype === "leverancier"
      ? "Crediteur"
      : "Beide";
const typeOrder = { klant: 0, beide: 1, leverancier: 2 };

const externalTotalsById = computed(() => {
  const totals = new Map(externen.value.map((party) => [
    String(party.id),
    {
      debitCents: 0,
      creditCents: 0,
      openingCents: 0,
      amountsAvailable: true,
      balanceAvailable: openingBalancesAvailable.value,
    },
  ]));

  for (const entry of yearLedgerEntries.value) {
    for (const line of entry.lines) {
      if (line.externalId == null || line.externalId === "") continue;
      const summary = totals.get(String(line.externalId));
      if (!summary) continue;
      const debitCents = Math.round(Number(line.debit || 0) * 100);
      const creditCents = Math.round(Number(line.credit || 0) * 100);
      if (!Number.isSafeInteger(debitCents) || !Number.isSafeInteger(creditCents)) {
        summary.amountsAvailable = false;
        summary.balanceAvailable = false;
        continue;
      }
      summary.debitCents += debitCents;
      summary.creditCents += creditCents;
      if (
        !Number.isSafeInteger(summary.debitCents) ||
        !Number.isSafeInteger(summary.creditCents)
      ) {
        summary.amountsAvailable = false;
        summary.balanceAvailable = false;
      }
    }
  }

  for (const opening of externeBeginstanden.value) {
    const summary = totals.get(String(opening.externe_id));
    if (!summary) continue;
    const account = ledgerAccounts.find(
      (candidate) => String(candidate.id) === String(opening.grootboekrekening_id),
    );
    const openingCents = Math.round(Number(opening.bedrag) * 100);
    if (!account || !Number.isSafeInteger(openingCents)) {
      summary.balanceAvailable = false;
      continue;
    }
    summary.openingCents += openingCents *
      (account.normalSide === "debit" ? 1 : -1);
    if (!Number.isSafeInteger(summary.openingCents)) {
      summary.balanceAvailable = false;
    }
  }

  return new Map([...totals].map(([id, summary]) => [
    id,
    {
      debit: summary.amountsAvailable ? summary.debitCents / 100 : undefined,
      credit: summary.amountsAvailable ? summary.creditCents / 100 : undefined,
      balance: summary.amountsAvailable && summary.balanceAvailable
        ? (summary.openingCents + summary.debitCents - summary.creditCents) / 100
        : undefined,
    },
  ]));
});

const filteredExternen = computed(() => {
  const query = search.value.trim().toLocaleLowerCase("nl-NL");
  return externen.value
    .map((party) => ({
      ...party,
      ...externalTotalsById.value.get(String(party.id)),
    }))
    .filter((party) => {
      const matchesSearch = [
        party.naam,
        party.contactpersoon,
        party.emailadres,
        party.rekeningnummer,
        party.telefoon,
        party.adres1,
        party.adres2,
        party.postcode,
        party.plaats,
        party.land_code,
      ]
        .join(" ")
        .toLocaleLowerCase("nl-NL")
        .includes(query);
      const matchesCategory =
        !categoryFilter.value ||
        party.relatietype === categoryFilter.value;
      return matchesSearch && matchesCategory;
    })
    .slice()
    .sort((left, right) => {
      const values = {
        type: [
          typeLabel(left.relatietype),
          typeLabel(right.relatietype),
        ],
        name: [left.naam, right.naam],
        contact: [left.contactpersoon || "", right.contactpersoon || ""],
        email: [left.emailadres || "", right.emailadres || ""],
        phone: [left.telefoon || "", right.telefoon || ""],
        debit: [left.debit, right.debit],
        credit: [left.credit, right.credit],
        balance: [left.balance, right.balance],
      };
      const [leftValue, rightValue] = values[sortColumn.value];
      const numericColumn = ["debit", "credit", "balance"].includes(sortColumn.value);
      const result =
        sortColumn.value === "type"
          ? typeOrder[left.relatietype] - typeOrder[right.relatietype]
          : numericColumn
            ? Number(leftValue ?? 0) - Number(rightValue ?? 0)
          : String(leftValue).localeCompare(
              String(rightValue),
              "nl-NL",
              { numeric: true, sensitivity: "base" },
            );
      return sortDirection.value === "asc" ? result : -result;
    });
});

function sortBy(column) {
  if (sortColumn.value === column) {
    sortDirection.value = sortDirection.value === "asc" ? "desc" : "asc";
  } else {
    sortColumn.value = column;
    sortDirection.value = "asc";
  }
}

function sortIndicator(column) {
  if (sortColumn.value !== column) return "↕";
  return sortDirection.value === "asc" ? "↑" : "↓";
}

const ariaSort = (column) => {
  if (sortColumn.value === column) {
    return sortDirection.value === "asc" ? "ascending" : "descending";
  }
  return "none";
};

function openEditor(row) {
  editingRow.value = row;
}

function cancelEdit() {
  editingRow.value = null;
}

function openExternalEntries(party, event) {
  entriesDialogOpener = event.currentTarget;
  selectedExternal.value = party;
}

async function closeExternalEntries() {
  selectedExternal.value = null;
  await nextTick();
  if (entriesDialogOpener?.isConnected) entriesDialogOpener.focus();
}

function showTransaction(key) {
  selectedExternal.value = null;
  navigateToJournalRow(key);
}
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header
      class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <h1 class="text-2xl font-semibold tracking-[-1.1px]">
        Klanten & leveranciers
      </h1>
      <button
        class="primary-button text-(--color-surface) border-(--color-border) flex h-10 items-center gap-2 rounded-lg border px-4 text-xs font-semibold"
        @click="openCreateExternalModal()">
        <Plus :size="16" /> Nieuwe externe
      </button>
      <div class="flex flex-row items-center gap-2">
        <label
          class="border-(--color-border) bg-(--color-input-bg) flex h-9 items-center gap-2 rounded-lg border px-2.5">
          <Search :size="14" class="text-(--color-primary)" />
          <input
            v-model="search"
            class="placeholder:text-(--color-placeholder) text-(--color-primary) w-40 border-0 bg-transparent text-lg outline-none"
            placeholder="Zoek externe"
            aria-label="Zoek externe" />
        </label>
        <select
          v-model="categoryFilter"
          class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary) w-50 h-9 rounded-lg p-1 py-1 text-lg outline-none"
          aria-label="Filter op categorie">
          <option value="">Alle</option>
          <option value="klant">Debiteuren</option>
          <option value="leverancier">Crediteuren</option>
          <option value="beide">Beide</option>
        </select>
      </div>
    </header>

    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <DataTable
        class="min-h-0 flex-1 px-2"
        table-class="table-fixed min-w-[1100px]">
        <colgroup>
          <col class="w-[17%]" />
          <col class="w-[8%]" />
          <col class="w-[12%]" />
          <col class="w-[16%]" />
          <col class="w-[8%]" />
          <col class="w-[10%]" />
          <col class="w-[10%]" />
          <col class="w-[14%]" />
          <col class="w-[5%]" />
        </colgroup>
        <thead class="bg-(--color-table-background) sticky top-0 z-10">
          <tr class="table-head border-(--color-border)">
            <th :aria-sort="ariaSort('name')">
              <button
                type="button"
                  class="font-semibold"
                  @click="sortBy('name')">
                  NAAM
                  <span aria-hidden="true">{{ sortIndicator("name") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('type')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('type')">
                  TYPE
                  <span aria-hidden="true">{{ sortIndicator("type") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('contact')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('contact')">
                  CONTACTPERSOON
                  <span aria-hidden="true">{{ sortIndicator("contact") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('email')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('email')">
                  E-MAIL
                  <span aria-hidden="true">{{ sortIndicator("email") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('phone')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('phone')">
                  TEL
                  <span aria-hidden="true">{{ sortIndicator("phone") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('debit')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('debit')">
                  DEBET
                  <span aria-hidden="true">{{ sortIndicator("debit") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('credit')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('credit')">
                  CREDIT
                  <span aria-hidden="true">{{ sortIndicator("credit") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('balance')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('balance')">
                  SALDO
                  <span aria-hidden="true">{{ sortIndicator("balance") }}</span>
                </button>
              </th>
              <th>Acties</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="party in filteredExternen"
              :key="party.id"
              tabindex="-1"
              class="table-row cursor-pointer"
              @click="openExternalEntries(party, $event)">
              <td class="font-medium text-slate-700">
                <button
                  type="button"
                  class="underline"
                  :aria-label="`Boekingen voor externe ${party.naam} bekijken`"
                  @click.stop="openExternalEntries(party, $event)">
                  {{ party.naam }}
                </button>
              </td>
              <td>
                <span
                  class="status-pill"
                  :class="
                    party.relatietype === 'leverancier'
                      ? 'pill-betaald'
                      : 'pill-openstaand'
                  ">
                  {{ typeLabel(party.relatietype) }}
                </span>
              </td>
              <td>{{ party.contactpersoon || "—" }}</td>
              <td>{{ party.emailadres || "—" }}</td>
              <td>{{ party.telefoon || "—" }}</td>
              <td class="text-right">{{ party.debit === undefined ? "—" : money(party.debit) }}</td>
              <td class="text-right">{{ party.credit === undefined ? "—" : money(party.credit) }}</td>
              <td class="text-right">{{ party.balance === undefined ? "—" : money(party.balance) }}</td>
              <td class="pr-3 text-right">
                <button
                  class="table-action"
                  :aria-label="`Externe ${party.naam} aanpassen`"
                  title="Aanpassen"
                  @click.stop="openEditor(party)">
                  <Pencil :size="13" />
                </button>
              </td>
            </tr>
            <tr v-if="!filteredExternen.length">
              <td colspan="9" class="py-12 text-center text-xs text-slate-400">
                Geen externen gevonden.
              </td>
            </tr>
          </tbody>
        </DataTable>
    </section>
    <FooterInfo
      footer-title="Relatiebeheer"
      :footer-text-items="[
        `${customerCount} debiteuren en `,
        `${supplierCount} crediteuren`,
      ]"
      :footer-right-text="`Totaal: ${externen.length}`" />
    <CreateExternalModal
      :open="!!editingRow"
      :editing="editingRow"
      @close="cancelEdit"
      @saved="cancelEdit" />
    <JournalEntriesModal
      :external="selectedExternal"
      @close="closeExternalEntries"
      @select="showTransaction" />
  </div>
</template>
