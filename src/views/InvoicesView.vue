<script setup>
import { computed, inject, onMounted, reactive, ref } from "vue";
import DataTable from "../components/DataTable.vue";
import FooterInfo from "../components/FooterInfo.vue";
import CreatePurchaseInvoiceModal from "../components/CreatePurchaseInvoiceModal.vue";
import CreatePlatformTourBookingModal from "../components/CreatePlatformTourBookingModal.vue";
import InvoicePreviewModal from "../components/InvoicePreviewModal.vue";
import { invoiceDueDate } from "../invoiceDueDate.mjs";
import { purchaseInvoiceStatus, sortInvoices } from "../invoiceSorting.mjs";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  FileText,
  Filter,
  Mail,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "@lucide/vue";

const {
  query,
  showInvoiceModal,
  invoices,
  yearInvoices,
  purchaseInvoices,
  yearPurchaseInvoices,
  purchaseInvoicesLoadError,
  removePurchaseInvoice,
  money,
  shortDate,
  statusClass,
  filteredInvoices,
  openAmount,
  notify,
  openEmail,
  editInvoice,
  updateReconstructedInvoiceDetails,
  accountRoleSettings,
  accountRoleSettingsLoading,
  accountRoleSettingsLoadError,
  removeInvoice,
  resetInvoiceForm,
  invoiceNavigationTarget,
} = inject("bookkeeping");

const invoiceType = ref("verkoop");
const sortSettings = reactive({
  verkoop: { column: "", direction: "asc" },
  inkoop: { column: "", direction: "asc" },
});
const activeSort = computed(() => sortSettings[invoiceType.value]);
const invoiceColumns = computed(() => [
  { key: "number", label: "FACTUUR" },
  {
    key: "party",
    label: invoiceType.value === "verkoop" ? "KLANT" : "LEVERANCIER",
  },
  { key: "date", label: "DATUM" },
  { key: "due", label: "VERVALDATUM" },
  { key: "amount", label: "BEDRAG" },
  { key: "status", label: "STATUS" },
]);
function sortBy(column) {
  if (activeSort.value.column === column) {
    activeSort.value.direction =
      activeSort.value.direction === "asc" ? "desc" : "asc";
  } else {
    activeSort.value.column = column;
    activeSort.value.direction = "asc";
  }
}
function sortIndicator(column) {
  if (activeSort.value.column !== column) return "↕";
  return activeSort.value.direction === "asc" ? "↑" : "↓";
}
function ariaSort(column) {
  if (activeSort.value.column !== column) return "none";
  return activeSort.value.direction === "asc" ? "ascending" : "descending";
}
const showPurchaseModal = ref(false);
const showPlatformTourBookingModal = ref(false);
const editingPurchaseInvoice = ref(null);
const reconstructedInvoice = ref(null);
const reconstructedForm = ref(null);
const reconstructedError = ref("");
const savingReconstructed = ref(false);
const invoicePreview = ref(null);
const purchaseQuery = ref("");
function openReconstructedInvoice(invoice) {
  reconstructedInvoice.value = invoice;
  reconstructedForm.value = {
    ontvanger_email: invoice.email ?? "",
    vervaldatum: invoice.dueIso ?? "",
    regels: invoice.lines.map((line) => ({
      id: line.id,
      omschrijving: line.description,
    })),
  };
  reconstructedError.value = "";
}
function calculateReconstructedDueDate() {
  try {
    if (
      accountRoleSettingsLoading.value ||
      accountRoleSettingsLoadError.value
    ) {
      throw new Error("De boekhoudinstellingen zijn niet beschikbaar.");
    }
    reconstructedForm.value.vervaldatum = invoiceDueDate(
      reconstructedInvoice.value.dateIso,
      accountRoleSettings.value.paymentTermDays,
    );
    reconstructedError.value = "";
  } catch (error) {
    reconstructedError.value = error.message;
  }
}
async function saveReconstructedDetails() {
  if (savingReconstructed.value) return;
  savingReconstructed.value = true;
  reconstructedError.value = "";
  try {
    await updateReconstructedInvoiceDetails(reconstructedInvoice.value, {
      ...reconstructedForm.value,
      vervaldatum: reconstructedForm.value.vervaldatum || null,
    });
    reconstructedInvoice.value = null;
  } catch (error) {
    reconstructedError.value = `Factuurgegevens opslaan mislukt: ${error.message}`;
  } finally {
    savingReconstructed.value = false;
  }
}
function editPurchaseInvoice(invoice) {
  editingPurchaseInvoice.value = invoice;
  showPurchaseModal.value = true;
}
onMounted(() => {
  const target = invoiceNavigationTarget.value;
  if (!target) return;
  invoiceNavigationTarget.value = null;
  invoiceType.value = target.type;
  if (target.type === "inkoop") {
    purchaseQuery.value = target.number;
    const invoice = purchaseInvoices.value.find(
      (item) => Number(item.id) === Number(target.id),
    );
    if (invoice) editPurchaseInvoice(invoice);
    else notify(`Inkoopfactuur ${target.number} is niet meer beschikbaar.`);
    return;
  }
  const invoice = invoices.value.find((item) => item.number === target.number);
  if (!invoice) {
    notify(`Factuur ${target.number} is niet meer beschikbaar.`);
  } else if (invoice.isReconstructed) {
    openReconstructedInvoice(invoice);
  } else {
    editInvoice(invoice.number);
  }
});
const activeQuery = computed({
  get: () =>
    invoiceType.value === "verkoop" ? query.value : purchaseQuery.value,
  set: (value) => {
    if (invoiceType.value === "verkoop") query.value = value;
    else purchaseQuery.value = value;
  },
});
const filteredPurchaseInvoices = computed(() => {
  const search = purchaseQuery.value.trim().toLocaleLowerCase("nl-NL");
  return yearPurchaseInvoices.value.filter((invoice) =>
    [invoice.factuurnummer, invoice.leverancier_naam]
      .join(" ")
      .toLocaleLowerCase("nl-NL")
      .includes(search),
  );
});
const sortedSalesInvoices = computed(() =>
  sortInvoices(
    filteredInvoices.value,
    "verkoop",
    sortSettings.verkoop.column,
    sortSettings.verkoop.direction,
  ),
);
const sortedPurchaseInvoices = computed(() =>
  sortInvoices(
    filteredPurchaseInvoices.value,
    "inkoop",
    sortSettings.inkoop.column,
    sortSettings.inkoop.direction,
  ),
);
const paidTotal = computed(() =>
  invoices.value
    .filter((invoice) => {
      if (invoice.status !== "Betaald") return false;
      if (!invoice.paymentDate) return true;
      const now = new Date();
      const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      return invoice.paymentDate.startsWith(month);
    })
    .reduce((sum, invoice) => sum + invoice.amount, 0),
);
const openInvoiceCount = computed(
  () =>
    invoices.value.filter(
      (invoice) =>
        invoice.status !== "Betaald" && invoice.status !== "Onbekend",
    ).length,
);
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header
      class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <div class="flex shrink-0 gap-2">
        <h1 class="text-2xl font-semibold tracking-[-1.1px]">Facturen</h1>
        <div class="mb-3 pl-3">
          <button
            type="button"
            class="rounded-lg border px-3 py-2 text-xs font-semibold"
            :class="
              invoiceType === 'verkoop'
                ? 'bg-(--color-table-background) text-(--color-primary)'
                : ''
            "
            @click="invoiceType = 'verkoop'">
            Verkoopfacturen
          </button>
          <button
            type="button"
            class="ml-3 rounded-lg border px-3 py-2 text-xs font-semibold"
            :class="
              invoiceType === 'inkoop'
                ? 'bg-(--color-table-background) text-(--color-primary)'
                : ''
            "
            @click="invoiceType = 'inkoop'">
            Inkoopfacturen
          </button>
        </div>
      </div>
      <div class="flex gap-2">
        <button
          type="button"
          class="primary-button text-(--color-surface) border-(--color-border) hover:bg-(--color-hover) flex h-8 items-center gap-2 rounded-lg border px-4 text-xs font-semibold"
          :disabled="invoiceType === 'inkoop' && !!purchaseInvoicesLoadError"
          @click="
            if (invoiceType === 'verkoop') {
              resetInvoiceForm();
              showInvoiceModal = true;
            } else {
              editingPurchaseInvoice = null;
              showPurchaseModal = true;
            }
          ">
          <Plus :size="16" />
          {{
            invoiceType === "verkoop"
              ? "Nieuwe verkoopfactuur"
              : "Nieuwe inkoopfactuur"
          }}
        </button>
        <button
          v-if="invoiceType === 'verkoop'"
          type="button"
          class="primary-button text-(--color-surface) border-(--color-border) hover:bg-(--color-hover) flex h-8 items-center gap-2 rounded-lg border px-4 text-xs font-semibold"
          @click="showPlatformTourBookingModal = true">
          <Plus :size="15" />
          Platformtourboeking
        </button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label
          class="border-(--color-border) bg-(--color-input-bg) flex h-8 items-center gap-2 rounded-lg border px-2.5">
          <Search :size="14" class="text-(--color-primary)" />
          <input
            v-model="activeQuery"
            class="placeholder:text-(--color-placeholder) text-(--color-primary) w-40 border-0 bg-transparent text-lg outline-none"
            placeholder="Zoek facturen"
            aria-label="Zoek facturen" />
        </label>
        <button
          type="button"
          v-if="invoiceType === 'verkoop'"
          class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium"
          @click="notify('Alle statussen worden getoond.')">
          <Filter :size="13" /> Filter
        </button>
      </div>
    </header>
    <template v-if="invoiceType === 'verkoop'">
      <section
        class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
        <div
          class="border-(--color-border) flex shrink-0 items-center gap-2 border-b px-5 py-3">
          <p class="text-(--color-primary) text-base font-semibold">
            Facturen dit boekjaar en openstaand uit eerdere jaren
          </p>
          <span
            class="bg-(--color-input-bg) text-primary rounded-full border px-2 py-0.5 text-xs">
            {{ filteredInvoices.length }}
          </span>
        </div>
        <DataTable class="min-h-0 flex-1 px-2" table-class="min-w-[700px]">
          <thead>
            <tr class="table-head border-(--color-border)">
              <th
                v-for="column in invoiceColumns"
                :key="column.key"
                :aria-sort="ariaSort(column.key)">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy(column.key)">
                  {{ column.label }}
                  <span aria-hidden="true">{{
                    sortIndicator(column.key)
                  }}</span>
                </button>
              </th>
              <th class="text-right">Acties</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="invoice in sortedSalesInvoices"
              :key="invoice.number"
              class="table-row">
              <td class="text-(--color-primary) font-medium">
                {{ invoice.number }}
              </td>
              <td>
                <span class="flex items-center gap-2">{{
                  invoice.customer
                }}</span>
              </td>
              <td>{{ invoice.date }}</td>
              <td>{{ invoice.due }}</td>
              <td class="text-(--color-primary) font-semibold">
                {{ money(invoice.amount) }}
              </td>
              <td>
                <span
                  class="status-pill invoice-status-pill"
                  :class="`pill-${statusClass(invoice.status)}`"
                  ><i
                    class="status-dot"
                    :class="`status-${statusClass(invoice.status)}`"></i
                  >{{ invoice.status }}</span
                >
              </td>
              <td>
                <span class="flex items-center justify-end gap-2">
                  <button
                    class="table-action"
                    :aria-label="`Afdrukvoorbeeld factuur ${invoice.number}`"
                    title="Factuur afdrukken / PDF"
                    @click="invoicePreview = invoice">
                    <FileText :size="14" />
                  </button>
                  <button
                    v-if="invoice.isReconstructed"
                    class="table-action"
                    :aria-label="`Factuur ${invoice.number} aanpassen`"
                    title="Gereconstrueerde factuur aanpassen"
                    @click="openReconstructedInvoice(invoice)">
                    <Pencil :size="13" />
                  </button>
                  <button
                    v-else-if="
                      invoice.lines?.length && !invoice.isPlatformBooking
                    "
                    class="table-action"
                    :aria-label="`Factuur ${invoice.number} aanpassen`"
                    :title="
                      invoice.status === 'Betaald'
                        ? 'Factuur en afboekingen bekijken'
                        : 'Factuur aanpassen'
                    "
                    @click="editInvoice(invoice.number)">
                    <Pencil :size="13" />
                  </button>
                  <button
                    v-if="!invoice.isReconstructed"
                    class="table-action text-[#a46e48]"
                    :disabled="invoice.status === 'Betaald'"
                    :aria-label="`Factuur ${invoice.number} verwijderen`"
                    :title="
                      invoice.status === 'Betaald'
                        ? 'Ontkoppel eerst de betaling op de Bankpagina'
                        : 'Factuur verwijderen'
                    "
                    @click="removeInvoice(invoice.number)">
                    <Trash2 :size="14" />
                  </button>
                  <button
                    v-if="invoice.status === 'Betaald'"
                    class="table-action"
                    @click="notify(`${invoice.number} is betaald.`)">
                    <Check :size="14" /></button
                  ><button
                    v-else-if="!invoice.isPlatformBooking"
                    class="table-action"
                    title="Mail factuur"
                    @click="openEmail(invoice)">
                    <Mail :size="14" />
                  </button>
                </span>
              </td>
            </tr>
            <tr v-if="!filteredInvoices.length">
              <td colspan="7" class="py-12 text-center text-xs text-slate-600">
                Geen facturen gevonden.
              </td>
            </tr>
          </tbody>
        </DataTable>
        <div
          class="border-(--color-border) flex shrink-0 items-center justify-between border-t px-5 py-3 text-xs text-slate-600">
          <span>
            {{ filteredInvoices.length }} van {{ yearInvoices.length }} facturen
          </span>
          <div class="flex items-center gap-2">
            <button
              type="button"
              class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) rounded-md border p-1"
              aria-label="Vorige pagina">
              <ChevronLeft :size="14" />
            </button>
            <span>Pagina 1 van 1</span>
            <button
              type="button"
              class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) rounded-md border p-1"
              aria-label="Volgende pagina">
              <ChevronRight :size="14" />
            </button>
          </div>
        </div>
      </section>
      <p class="mt-2 flex shrink-0 items-center gap-1.5 text-xs text-slate-100">
        <CircleHelp :size="13" /> Afdrukken of opslaan als PDF gaat via de
        browser. Mailen verloopt via de ingestelde SMTP-server.
      </p>
      <FooterInfo
        footer-title="Factuuroverzicht"
        :footer-text-items="[
          `Actueel openstaand (alle jaren) ${money(openAmount)}`,
          `Betaald deze maand ${money(paidTotal)}`,
          `Open facturen ${openInvoiceCount}`,
        ]"
        :footer-right-text="`Totaal: ${yearInvoices.length}`" />
    </template>
    <template v-else>
      <section
        class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
        <div
          class="border-(--color-border) flex shrink-0 items-center gap-2 border-b px-5 py-3">
          <h2 class="text-base font-semibold">Inkoopfacturen</h2>
          <span
            class="bg-(--color-input-bg) rounded-full px-2 py-0.5 text-xs"
            >{{ filteredPurchaseInvoices.length }}</span
          >
        </div>
        <p
          v-if="purchaseInvoicesLoadError"
          class="m-4 rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">
          Inkoopfacturen konden niet worden geladen:
          {{ purchaseInvoicesLoadError }}. Controleer of migraties 012 en 023
          zijn uitgevoerd en ververs de pagina.
        </p>
        <DataTable
          v-else
          class="min-h-0 flex-1 px-2"
          table-class="min-w-[700px]">
          <thead>
            <tr class="table-head border-(--color-border)">
              <th
                v-for="column in invoiceColumns"
                :key="column.key"
                :aria-sort="ariaSort(column.key)">
                <button
                  type="button"
                  class="font-semibold"
                  @click="sortBy(column.key)">
                  {{ column.label }}
                  <span aria-hidden="true">{{
                    sortIndicator(column.key)
                  }}</span>
                </button>
              </th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="invoice in sortedPurchaseInvoices"
              :key="invoice.id"
              class="table-row">
              <td class="font-medium">
                {{ invoice.factuurnummer }}
                <span v-if="Number(invoice.totaal) < 0" class="text-xs font-normal">(creditnota)</span>
              </td>
              <td>{{ invoice.leverancier_naam }}</td>
              <td>{{ shortDate(invoice.factuurdatum.slice(0, 10)) }}</td>
              <td>{{ shortDate(invoice.vervaldatum.slice(0, 10)) }}</td>
              <td class="font-semibold">{{ money(invoice.totaal) }}</td>
              <td>
                <span
                  class="status-pill invoice-status-pill"
                  :class="`pill-${statusClass(purchaseInvoiceStatus(invoice))}`">
                  <i
                    class="status-dot"
                    :class="`status-${statusClass(purchaseInvoiceStatus(invoice))}`"></i>
                  {{ purchaseInvoiceStatus(invoice) }}
                </span>
              </td>
              <td class="text-right">
                <button
                  class="table-action"
                  :aria-label="`Inkoopfactuur ${invoice.factuurnummer} aanpassen`"
                  :title="
                    invoice.betaaldatum
                      ? 'Inkoopfactuur en afboekingen bekijken'
                      : 'Inkoopfactuur aanpassen'
                  "
                  @click="editPurchaseInvoice(invoice)">
                  <Pencil :size="13" />
                </button>
                <button
                  class="table-action text-[#a46e48]"
                  :disabled="!!invoice.betaaldatum"
                  :aria-label="`Inkoopfactuur ${invoice.factuurnummer} verwijderen`"
                  :title="
                    invoice.betaaldatum
                      ? 'Ontkoppel eerst de betaling op de Bankpagina'
                      : 'Inkoopfactuur verwijderen'
                  "
                  @click="removePurchaseInvoice(invoice)">
                  <Trash2 :size="14" />
                </button>
              </td>
            </tr>
            <tr v-if="!filteredPurchaseInvoices.length">
              <td colspan="7" class="py-12 text-center text-xs text-slate-600">
                Geen inkoopfacturen gevonden.
              </td>
            </tr>
          </tbody>
        </DataTable>
      </section>
      <p class="mt-2 text-xs text-slate-100">
        Mogelijke bankbetalingen kun je op de Bankpagina controleren en
        bevestigen.
      </p>
      <FooterInfo
        footer-title="Inkoopfacturen"
        :footer-text-items="[]"
        :footer-right-text="`Totaal: ${purchaseInvoices.length}`" />
    </template>
    <CreatePurchaseInvoiceModal
      :open="showPurchaseModal"
      :invoice="editingPurchaseInvoice"
      @close="showPurchaseModal = false" />
    <CreatePlatformTourBookingModal
      :open="showPlatformTourBookingModal"
      @close="showPlatformTourBookingModal = false" />
    <InvoicePreviewModal
      v-if="invoicePreview"
      :invoice="invoicePreview"
      @close="invoicePreview = null" />
    <div
      v-if="reconstructedInvoice"
      class="modal-backdrop fixed inset-0 z-40 flex items-center justify-center p-4"
      @click.self="reconstructedInvoice = null">
      <section
        class="modal-card bg-(--color-backdrop) max-w-160 max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reconstructed-invoice-title">
        <div class="mb-5 flex items-center justify-between">
          <h2 id="reconstructed-invoice-title" class="text-lg font-semibold">
            Factuur {{ reconstructedInvoice.number }}
          </h2>
          <button
            type="button"
            class="table-action"
            aria-label="Sluiten"
            @click="reconstructedInvoice = null">
            <X :size="16" />
          </button>
        </div>
        <p>
          {{ reconstructedInvoice.customer }} · {{ reconstructedInvoice.date }}
        </p>
        <p class="mt-1 text-sm">
          Financiële wijzigingen zijn geblokkeerd bij een betaalde, gekoppelde
          of onbekende betaalstatus.
        </p>
        <form @submit.prevent="saveReconstructedDetails">
          <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label class="form-label"
              >E-mailadres
              <input
                v-model.trim="reconstructedForm.ontvanger_email"
                class="form-input"
                type="email"
                maxlength="255" />
            </label>
            <label class="form-label"
              >Vervaldatum
              <input
                v-model="reconstructedForm.vervaldatum"
                class="form-input"
                type="date" />
            </label>
          </div>
          <button
            type="button"
            class="mt-2 text-xs underline"
            @click="calculateReconstructedDueDate">
            Bereken vervaldatum vanaf boekdatum met ingestelde betaaltermijn
          </button>
          <table class="mt-4 w-full text-left">
            <thead>
              <tr>
                <th>Omschrijving</th>
                <th class="text-right">Bedrag</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(line, index) in reconstructedInvoice.lines"
                :key="index">
                <td>
                  <input
                    v-model.trim="reconstructedForm.regels[index].omschrijving"
                    class="form-input"
                    maxlength="255"
                    required
                    :aria-label="`Omschrijving regel ${index + 1}`" />
                </td>
                <td class="text-right">{{ money(line.total) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <th>Totaal</th>
                <th class="text-right">
                  {{ money(reconstructedInvoice.amount) }}
                </th>
              </tr>
            </tfoot>
          </table>
          <p class="mt-4 text-sm">
            Omschrijvingen op de oorspronkelijke journaalpost blijven
            ongewijzigd.
          </p>
          <p v-if="reconstructedInvoice.paymentDate" class="mt-1 text-sm">
            Betaald op {{ shortDate(reconstructedInvoice.paymentDate) }}.
          </p>
          <p
            v-if="reconstructedError"
            role="alert"
            class="mt-2 text-sm text-[#a46e48]">
            {{ reconstructedError }}
          </p>
          <div class="mt-4 flex flex-wrap justify-end gap-2">
            <button
              v-if="
                !['paid', 'unknown'].includes(reconstructedInvoice.statusCode)
              "
              type="button"
              class="button"
              @click="
                editInvoice(reconstructedInvoice.number);
                reconstructedInvoice = null;
              ">
              Financieel aanpassen
            </button>
            <button
              type="submit"
              class="primary-button h-9 rounded-lg px-4 text-xs font-semibold"
              :disabled="savingReconstructed">
              {{
                savingReconstructed ? "Opslaan..." : "Factuurgegevens opslaan"
              }}
            </button>
          </div>
        </form>
      </section>
    </div>
  </div>
</template>
