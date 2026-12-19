<script setup>
import { computed, inject, ref } from "vue";
import DataTable from "../components/DataTable.vue";
import FooterInfo from "../components/FooterInfo.vue";
import CreatePurchaseInvoiceModal from "../components/CreatePurchaseInvoiceModal.vue";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Filter,
  Mail,
  Pencil,
  Plus,
  Search,
} from "@lucide/vue";

const {
  query,
  showInvoiceModal,
  invoices,
  purchaseInvoices,
  purchaseInvoicesLoadError,
  money,
  shortDate,
  statusClass,
  filteredInvoices,
  openAmount,
  notify,
  openEmail,
  editInvoice,
  resetInvoiceForm,
} = inject("bookkeeping");

const invoiceType = ref("verkoop");
const showPurchaseModal = ref(false);
const purchaseQuery = ref("");
const activeQuery = computed({
  get: () => invoiceType.value === "verkoop" ? query.value : purchaseQuery.value,
  set: (value) => {
    if (invoiceType.value === "verkoop") query.value = value;
    else purchaseQuery.value = value;
  },
});
const filteredPurchaseInvoices = computed(() => {
  const search = purchaseQuery.value.trim().toLocaleLowerCase("nl-NL");
  return purchaseInvoices.value.filter((invoice) =>
    [invoice.factuurnummer, invoice.leverancier_naam]
      .join(" ")
      .toLocaleLowerCase("nl-NL")
      .includes(search),
  );
});
const paidTotal = computed(() =>
  invoices.value
    .filter((invoice) => invoice.status === "Betaald")
    .reduce((sum, invoice) => sum + invoice.amount, 0),
);
const openInvoiceCount = computed(
  () => invoices.value.filter((invoice) => invoice.status !== "Betaald").length,
);
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header
      class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-[-1.1px]">Facturen</h1>
        <p class="mt-1 text-xs text-slate-100">
          Beheer je verkoop- en inkoopfacturen.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label
          class="border-(--color-border) bg-(--color-input-bg) flex h-9 items-center gap-2 rounded-lg border px-2.5">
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
          class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) hover:bg-(--color-hover) flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium"
          @click="notify('Alle statussen worden getoond.')">
          <Filter :size="13" /> Filter
        </button>
        <button
          type="button"
          class="primary-button text-(--color-surface) border-(--color-border) flex h-10 items-center gap-2 rounded-lg border px-4 text-xs font-semibold"
          :disabled="invoiceType === 'inkoop' && !!purchaseInvoicesLoadError"
          @click="
            if (invoiceType === 'verkoop') {
              resetInvoiceForm();
              showInvoiceModal = true;
            } else {
              showPurchaseModal = true;
            }
          ">
          <Plus :size="16" /> {{ invoiceType === "verkoop" ? "Nieuwe verkoopfactuur" : "Nieuwe inkoopfactuur" }}
        </button>
      </div>
    </header>
    <div class="mb-3 flex shrink-0 gap-2">
      <button type="button" class="rounded-lg border px-3 py-2 text-xs font-semibold" :class="invoiceType === 'verkoop' ? 'bg-(--color-table-background) text-(--color-primary)' : ''" @click="invoiceType = 'verkoop'">Verkoopfacturen</button>
      <button type="button" class="rounded-lg border px-3 py-2 text-xs font-semibold" :class="invoiceType === 'inkoop' ? 'bg-(--color-table-background) text-(--color-primary)' : ''" @click="invoiceType = 'inkoop'">Inkoopfacturen</button>
    </div>
    <template v-if="invoiceType === 'verkoop'">
    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div
        class="border-(--color-border) flex shrink-0 items-center gap-2 border-b px-5 py-3">
        <h2 class="text-(--color-primary) text-base font-semibold">
          Alle facturen
        </h2>
        <span
          class="bg-(--color-input-bg) rounded-full px-2 py-0.5 text-xs text-slate-600">
          {{ filteredInvoices.length }}
        </span>
      </div>
      <DataTable class="min-h-0 flex-1 px-2" table-class="min-w-[700px]">
        <thead>
          <tr class="table-head border-(--color-border)">
            <th>FACTUUR</th>
            <th>KLANT</th>
            <th>DATUM</th>
            <th>VERVALDATUM</th>
            <th>BEDRAG</th>
            <th>STATUS</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="invoice in filteredInvoices"
            :key="invoice.number"
            class="table-row">
            <td class="text-(--color-primary) font-medium">
              {{ invoice.number
              }}
              <!-- <span
                class="mt-0.5 block text-xs font-normal text-slate-500"
                >{{ invoice.description }}</span -->
              
            </td>
            <td>
              <span class="flex items-center gap-2"
                ><i
                  class="avatar avatar-sm"
                  :class="`avatar-${invoice.color}`"
                  >{{ invoice.initials }}</i
                >{{ invoice.customer }}</span
              >
            </td>
            <td>{{ invoice.date }}</td>
            <td>{{ invoice.due }}</td>
            <td class="text-(--color-primary) font-semibold">
              {{ money(invoice.amount) }}
            </td>
            <td>
              <span
                class="status-pill"
                :class="`pill-${statusClass(invoice.status)}`"
                ><i
                  class="status-dot"
                  :class="`status-${statusClass(invoice.status)}`"></i
                >{{ invoice.status }}</span
              >
            </td>
            <td>
              <span class="flex items-center justify-end">
                <button
                  v-if="invoice.lines?.length"
                  class="table-action"
                  :aria-label="`Factuur ${invoice.number} aanpassen`"
                  title="Factuur aanpassen"
                  @click="editInvoice(invoice.number)">
                  <Pencil :size="13" />
                </button>
                <button
                  v-if="invoice.status === 'Betaald'"
                  class="table-action"
                  @click="notify(`${invoice.number} is betaald.`)">
                  <Check :size="14" /></button
                ><button
                  v-else
                  class="table-action"
                  title="Mail factuur (demo)"
                  @click="openEmail(invoice)">
                  <Mail :size="14" />
                </button>
              </span>
            </td>
          </tr>
          <tr v-if="!filteredInvoices.length">
            <td
              colspan="7"
              class="py-12 text-center text-xs text-slate-600">
              Geen facturen gevonden.
            </td>
          </tr>
        </tbody>
      </DataTable>
      <div
        class="border-(--color-border) flex shrink-0 items-center justify-between border-t px-5 py-3 text-xs text-slate-600">
        <span>
          {{ filteredInvoices.length }} van {{ invoices.length }} facturen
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
      <CircleHelp :size="13" /> Mailen en downloaden zijn in deze MVP nog
      demo-acties.
    </p>
    <FooterInfo
      footer-title="Factuuroverzicht"
      :footer-text-items="[
        `Totaal openstaand ${money(openAmount)}`,
        `Betaald deze maand ${money(paidTotal)}`,
        `Open facturen ${openInvoiceCount}`,
      ]"
      :footer-right-text="`Totaal: ${invoices.length}`" />
    </template>
    <template v-else>
      <section class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
        <div class="border-(--color-border) flex shrink-0 items-center gap-2 border-b px-5 py-3">
          <h2 class="text-base font-semibold">Inkoopfacturen</h2>
          <span class="bg-(--color-input-bg) rounded-full px-2 py-0.5 text-xs">{{ filteredPurchaseInvoices.length }}</span>
        </div>
        <p v-if="purchaseInvoicesLoadError" class="m-4 rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">
          Inkoopfacturen konden niet worden geladen: {{ purchaseInvoicesLoadError }}.
          Controleer of migratie 012 is uitgevoerd en ververs de pagina.
        </p>
        <DataTable v-else class="min-h-0 flex-1 px-2" table-class="min-w-[700px]">
          <thead><tr class="table-head border-(--color-border)"><th>FACTUUR</th><th>LEVERANCIER</th><th>DATUM</th><th>VERVALDATUM</th><th>BEDRAG</th><th>STATUS</th></tr></thead>
          <tbody>
            <tr v-for="invoice in filteredPurchaseInvoices" :key="invoice.id" class="table-row">
              <td class="font-medium">{{ invoice.factuurnummer }}</td>
              <td>{{ invoice.leverancier_naam }}</td>
              <td>{{ shortDate(invoice.factuurdatum.slice(0, 10)) }}</td>
              <td>{{ shortDate(invoice.vervaldatum.slice(0, 10)) }}</td>
              <td class="font-semibold">{{ money(invoice.totaal) }}</td>
              <td><span class="status-pill pill-openstaand">Openstaand</span></td>
            </tr>
            <tr v-if="!filteredPurchaseInvoices.length"><td colspan="6" class="py-12 text-center text-xs text-slate-600">Geen inkoopfacturen gevonden.</td></tr>
          </tbody>
        </DataTable>
      </section>
      <p class="mt-2 text-xs text-slate-100">Betalingen worden nog niet aan inkoopfacturen gekoppeld.</p>
      <FooterInfo footer-title="Inkoopfacturen" :footer-text-items="[]" :footer-right-text="`Totaal: ${purchaseInvoices.length}`" />
    </template>
    <CreatePurchaseInvoiceModal :open="showPurchaseModal" @close="showPurchaseModal = false" />
  </div>
</template>
