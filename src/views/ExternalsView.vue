<script setup>
import { computed, inject, nextTick, ref } from "vue";
import CreateExternalModal from "../components/CreateExternalModal.vue";
import DataTable from "../components/DataTable.vue";
import FooterInfo from "../components/FooterInfo.vue";
import JournalEntriesModal from "../components/JournalEntriesModal.vue";
import { Pencil, Plus, Search } from "@lucide/vue";

const {
  externen,
  openCreateExternalModal,
  customerCount,
  supplierCount,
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
const addressLabel = (party) => {
  const lines = [
    party.adres1,
    party.adres2,
    [party.postcode, party.plaats].filter(Boolean).join(" "),
  ].filter(Boolean);
  if (!lines.length) return "";
  if (party.land_code) lines.push(party.land_code);
  return lines.join("\n");
};

const filteredExternen = computed(() => {
  const query = search.value.trim().toLocaleLowerCase("nl-NL");
  return externen.value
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
        rekeningnummer: [
          left.rekeningnummer || "",
          right.rekeningnummer || "",
        ],
        phone: [left.telefoon || "", right.telefoon || ""],
        address: [addressLabel(left), addressLabel(right)],
        postcode: [left.postcode || "", right.postcode || ""],
        plaats: [left.plaats || "", right.plaats || ""],
      };
      const [leftValue, rightValue] = values[sortColumn.value];
      const result =
        sortColumn.value === "type"
          ? typeOrder[left.relatietype] - typeOrder[right.relatietype]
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
        table-class="table-fixed min-w-[1250px]">
        <colgroup>
          <col class="w-[14%]" />
          <col class="w-[7%]" />
          <col class="w-[12%]" />
          <col class="w-[13%]" />
          <col class="w-[11%]" />
          <col class="w-[7%]" />
          <col class="w-[19%]" />
          <col class="w-[7%]" />
          <col class="w-[7%]" />
          <col class="w-[3%]" />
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
              <th :aria-sort="ariaSort('rekeningnummer')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('rekeningnummer')">
                  IBAN
                  <span aria-hidden="true">{{ sortIndicator("rekeningnummer") }}</span>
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
              <th :aria-sort="ariaSort('address')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('address')">
                  ADRES
                  <span aria-hidden="true">{{ sortIndicator("address") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('postcode')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('postcode')">
                  POSTCODE
                  <span aria-hidden="true">{{ sortIndicator("postcode") }}</span>
                </button>
              </th>
              <th :aria-sort="ariaSort('plaats')">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy('plaats')">
                  STAD
                  <span aria-hidden="true">{{ sortIndicator("plaats") }}</span>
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
              <td>{{ party.rekeningnummer || "—" }}</td>
              <td>{{ party.telefoon || "—" }}</td>
              <td>
                <span class="block truncate">
                  {{ [party.adres1, party.adres2].filter(Boolean).join(" · ") || "—" }}
                </span>
              </td>
              <td>{{ party.postcode || "—" }}</td>
              <td>{{ party.plaats || "—" }}</td>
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
              <td colspan="10" class="py-12 text-center text-xs text-slate-400">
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
