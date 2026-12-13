<script setup>
import { inject } from "vue";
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
  money,
  statusClass,
  filteredInvoices,
  openAmount,
  notify,
  openEmail,
  editInvoice,
  resetInvoiceForm,
} = inject("bookkeeping");
</script>

<template>
  <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
    <div>
      <p class="mb-1.5 text-[11px] font-medium text-slate-400">
        VERKOOP
      </p>
      <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
        Facturen
      </h1>
      <p class="mt-1 text-[13px] text-slate-500">
        Beheer en verstuur je facturen.
      </p>
    </div>
    <button
      class="primary-button flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white"
      @click="
        resetInvoiceForm();
        showInvoiceModal = true;
      ">
      <Plus :size="16" /> Nieuwe factuur
    </button>
  </div>
  <div class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Totaal openstaand</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ money(openAmount) }}
      </p>
    </div>
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Betaald deze maand</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{
          money(
            invoices
              .filter((i) => i.status === "Betaald")
              .reduce((sum, i) => sum + i.amount, 0),
          )
        }}
      </p>
    </div>
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Open facturen</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ invoices.filter((i) => i.status !== "Betaald").length }}
        <span class="text-[12px] font-normal text-slate-400"
          >facturen</span
        >
      </p>
    </div>
  </div>
  <section
    class="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
    <div
      class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div class="flex items-center gap-2">
        <h2 class="text-[13px] font-semibold">Alle facturen</h2>
        <span
          class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500"
          >{{ filteredInvoices.length }}</span
        >
      </div>
      <div class="flex items-center gap-2">
        <label
          class="flex h-8 items-center gap-2 rounded-lg border border-slate-200 px-2.5"
          ><Search :size="14" class="text-slate-400" /><input
            v-model="query"
            class="w-36 border-0 bg-transparent text-[11px] outline-none placeholder:text-slate-400"
            placeholder="Zoek facturen..."
        /></label>
        <button
          class="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[10px] font-medium text-slate-600"
          @click="notify('Alle statussen worden getoond.')">
          <Filter :size="13" /> Filter
        </button>
      </div>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full min-w-[700px] text-left">
        <thead>
          <tr class="table-head">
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
            <td class="font-medium text-slate-700">
              {{ invoice.number
              }}<span
                class="mt-0.5 block text-[10px] font-normal text-slate-400"
                >{{ invoice.description }}</span
              >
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
            <td class="font-semibold text-slate-800">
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
              class="py-12 text-center text-[12px] text-slate-400">
              Geen facturen gevonden.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div
      class="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-[10px] text-slate-400">
      <span
        >{{ filteredInvoices.length }} van
        {{ invoices.length }} facturen</span
      >
      <div class="flex items-center gap-2">
        <button class="page-button" aria-label="Vorige pagina">
          <ChevronLeft :size="14" /></button
        ><span>Pagina 1 van 1</span
        ><button class="page-button" aria-label="Volgende pagina">
          <ChevronRight :size="14" />
        </button>
      </div>
    </div>
  </section>
  <p class="mt-4 flex items-center gap-1.5 text-[10px] text-slate-400">
    <CircleHelp :size="13" /> Mailen en downloaden zijn in deze MVP nog
    demo-acties.
  </p>
</template>
