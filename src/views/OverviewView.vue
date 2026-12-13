<script setup>
import { inject } from "vue";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Clock3,
  FileCheck2,
  Landmark,
  Plus,
} from "@lucide/vue";

const {
  showInvoiceModal,
  connected,
  todayLabel,
  invoices,
  transactions,
  money,
  statusClass,
  openAmount,
  notify,
  resetInvoiceForm,
  navigate,
} = inject("bookkeeping");
</script>

<template>
  <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
    <div>
      <p class="mb-1.5 text-[11px] font-medium text-slate-400">
        {{ todayLabel }}
      </p>
      <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
        Goedemorgen, Jeroen <span class="wave">✳</span>
      </h1>
      <p class="mt-1 text-[13px] text-slate-500">
        Hier is je financiële overzicht.
      </p>
    </div>
    <button
      class="primary-button flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white transition hover:bg-[#18392f]"
      @click="
        resetInvoiceForm();
        showInvoiceModal = true;
      ">
      <Plus :size="16" /> Nieuwe factuur
    </button>
  </div>

  <div
    class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
    <article
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <div class="mb-5 flex items-center justify-between">
        <span class="text-[11px] font-medium text-slate-500"
          >Omzet dit jaar</span
        >
        <span class="stat-icon bg-[#edf4ee] text-[#52715a]"
          ><ArrowUpRight :size="15"
        /></span>
      </div>
      <div class="flex items-end justify-between gap-2">
        <span class="text-[23px] font-semibold tracking-[-1px]"
          >€ 42.680</span
        >
        <span
          class="mb-1 rounded-full bg-[#edf5ee] px-2 py-1 text-[10px] font-medium text-[#477352]"
          >+12,8%</span
        >
      </div>
      <p class="mt-1.5 text-[10px] text-slate-400">vs. vorig jaar</p>
    </article>
    <article
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <div class="mb-5 flex items-center justify-between">
        <span class="text-[11px] font-medium text-slate-500"
          >Nog te ontvangen</span
        >
        <span class="stat-icon bg-[#f8f1e7] text-[#a47b3f]"
          ><Clock3 :size="15"
        /></span>
      </div>
      <div class="flex items-end justify-between gap-2">
        <span class="text-[23px] font-semibold tracking-[-1px]">{{
          money(openAmount)
        }}</span>
        <span class="mb-1 text-[10px] font-medium text-slate-400"
          >3 facturen</span
        >
      </div>
      <p class="mt-1.5 text-[10px] text-slate-400">
        waarvan 1 over de datum
      </p>
    </article>
    <article
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <div class="mb-5 flex items-center justify-between">
        <span class="text-[11px] font-medium text-slate-500"
          >Uitgaven deze maand</span
        >
        <span class="stat-icon bg-[#f4eeee] text-[#a46f6a]"
          ><ArrowDownRight :size="15"
        /></span>
      </div>
      <div class="flex items-end justify-between gap-2">
        <span class="text-[23px] font-semibold tracking-[-1px]"
          >€ 1.284</span
        >
        <span
          class="mb-1 rounded-full bg-[#f6efed] px-2 py-1 text-[10px] font-medium text-[#9b6b61]"
          >−4,2%</span
        >
      </div>
      <p class="mt-1.5 text-[10px] text-slate-400">vs. vorige maand</p>
    </article>
    <article
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <div class="mb-5 flex items-center justify-between">
        <span class="text-[11px] font-medium text-slate-500"
          >Btw-reservering</span
        >
        <span class="stat-icon bg-[#eeeff7] text-[#6e709d]"
          ><Landmark :size="15"
        /></span>
      </div>
      <div class="flex items-end justify-between gap-2">
        <span class="text-[23px] font-semibold tracking-[-1px]"
          >€ 2.946</span
        >
        <span class="mb-1 text-[10px] font-medium text-slate-400"
          >Q4 2026</span
        >
      </div>
      <p class="mt-1.5 text-[10px] text-slate-400">
        aangifte voor 31 jan 2027
      </p>
    </article>
  </div>

  <div class="mb-5 grid grid-cols-1 gap-5 xl:grid-cols-[1.55fr_1fr]">
    <section
      class="panel rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div class="mb-5 flex items-start justify-between">
        <div>
          <h2 class="text-[13px] font-semibold">
            Inkomsten & uitgaven
          </h2>
          <p class="mt-1 text-[10px] text-slate-400">
            Je cashflow over de afgelopen 6 maanden
          </p>
        </div>
        <button
          class="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1.5 text-[10px] font-medium text-slate-600"
          @click="notify('Overzicht van de laatste 6 maanden.')">
          Dit halfjaar <ChevronDown :size="12" />
        </button>
      </div>
      <div
        class="mb-4 flex items-center gap-4 text-[10px] text-slate-500">
        <span class="flex items-center gap-1.5"
          ><i class="legend-dot bg-[#486b54]"></i>Inkomsten</span
        >
        <span class="flex items-center gap-1.5"
          ><i class="legend-dot bg-[#d9e2d9]"></i>Uitgaven</span
        >
        <span class="ml-auto text-[11px] font-semibold text-slate-800"
          >€ 24.860
          <span class="font-normal text-slate-400">netto</span></span
        >
      </div>
      <div class="chart-wrap relative h-[190px]">
        <div
          class="chart-grid absolute inset-0 flex flex-col justify-between pb-6">
          <span>€ 8k</span><span>€ 6k</span><span>€ 4k</span
          ><span>€ 2k</span><span>€ 0</span>
        </div>
        <svg
          class="chart-svg absolute inset-y-0 right-0 h-[164px] w-[calc(100%-42px)] overflow-visible"
          viewBox="0 0 640 164"
          preserveAspectRatio="none"
          aria-label="Grafiek inkomsten en uitgaven">
          <defs>
            <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
              <stop
                offset="0"
                stop-color="#597b62"
                stop-opacity=".16" />
              <stop offset="1" stop-color="#597b62" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0 125 C40 117 58 98 105 102 S160 119 210 83 S264 92 315 68 S370 89 420 55 S477 78 525 36 S580 55 640 18 L640 164 L0 164 Z"
            fill="url(#area)" />
          <path
            d="M0 125 C40 117 58 98 105 102 S160 119 210 83 S264 92 315 68 S370 89 420 55 S477 78 525 36 S580 55 640 18"
            fill="none"
            stroke="#57785e"
            stroke-width="2.5"
            vector-effect="non-scaling-stroke" />
          <path
            d="M0 145 C45 138 60 128 105 130 S164 141 210 121 S263 132 315 112 S374 130 420 105 S472 122 525 91 S585 106 640 81 L640 164 L0 164 Z"
            fill="#eaf0e9"
            opacity=".8" />
          <path
            d="M0 145 C45 138 60 128 105 130 S164 141 210 121 S263 132 315 112 S374 130 420 105 S472 122 525 91 S585 106 640 81"
            fill="none"
            stroke="#bdcbbd"
            stroke-width="2"
            vector-effect="non-scaling-stroke" />
        </svg>
        <div
          class="chart-months absolute bottom-0 right-0 flex w-[calc(100%-42px)] justify-between">
          <span>jul</span><span>aug</span><span>sep</span
          ><span>okt</span><span>nov</span><span>dec</span>
        </div>
      </div>
    </section>

    <section
      class="panel rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div class="mb-4 flex items-start justify-between">
        <div>
          <h2 class="text-[13px] font-semibold">Facturen</h2>
          <p class="mt-1 text-[10px] text-slate-400">
            Je recente facturen
          </p>
        </div>
        <button
          class="text-[10px] font-semibold text-[#507258] hover:text-[#284936]"
          @click="navigate('Facturen')">
          Alles bekijken <ArrowRight :size="12" class="ml-0.5 inline" />
        </button>
      </div>
      <div class="divide-y divide-slate-100">
        <div
          v-for="invoice in invoices.slice(0, 4)"
          :key="invoice.number"
          class="flex items-center gap-3 py-[11px] first:pt-1">
          <span class="avatar" :class="`avatar-${invoice.color}`">{{
            invoice.initials
          }}</span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[11px] font-semibold">{{
              invoice.customer
            }}</span>
            <span class="mt-0.5 block text-[10px] text-slate-400"
              >{{ invoice.number }} · {{ invoice.due }}</span
            >
          </span>
          <span class="text-right">
            <span class="block text-[11px] font-semibold">{{
              money(invoice.amount)
            }}</span>
            <span
              class="mt-1 inline-flex items-center gap-1 text-[9px]"
              :class="
                invoice.status === 'Betaald'
                  ? 'text-[#598064]'
                  : invoice.status === 'Te laat'
                    ? 'text-[#b87853]'
                    : 'text-slate-400'
              ">
              <i
                class="status-dot"
                :class="`status-${statusClass(invoice.status)}`"></i
              >{{ invoice.status }}
            </span>
          </span>
        </div>
      </div>
      <button
        class="mt-3 flex w-full items-center justify-center gap-1.5 border-t border-slate-100 pt-3 text-[10px] font-medium text-slate-500 hover:text-slate-800"
        @click="navigate('Facturen')">
        Bekijk alle facturen <ArrowRight :size="12" />
      </button>
    </section>
  </div>

  <div class="grid grid-cols-1 gap-5 xl:grid-cols-[1.55fr_1fr]">
    <section
      class="panel rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div class="mb-4 flex items-start justify-between">
        <div>
          <h2 class="text-[13px] font-semibold">Recente transacties</h2>
          <p class="mt-1 text-[10px] text-slate-400">
            Wat er binnenkomt en uitgaat
          </p>
        </div>
        <button
          class="text-[10px] font-semibold text-[#507258] hover:text-[#284936]"
          @click="navigate('Bank')">
          Naar bank <ArrowRight :size="12" class="ml-0.5 inline" />
        </button>
      </div>
      <div
        v-if="!connected"
        class="mb-4 flex items-center justify-between gap-3 rounded-lg border border-dashed border-slate-200 bg-[#fbfcfa] px-4 py-3">
        <span class="flex items-center gap-2 text-[11px] text-slate-500"
          ><Landmark :size="15" class="text-[#6b876d]" />Koppel je bank
          voor actueel inzicht</span
        >
        <button
          class="shrink-0 text-[10px] font-semibold text-[#507258]"
          @click="navigate('Bank')">
          Bank koppelen <ArrowRight :size="11" class="ml-1 inline" />
        </button>
      </div>
      <div class="divide-y divide-slate-100">
        <div
          v-for="transaction in transactions.slice(0, 3)"
          :key="`${transaction.title}-${transaction.detail}`"
          class="flex items-center gap-3 py-2.5">
          <span
            class="transaction-avatar"
            :class="`avatar-${transaction.color}`"
            >{{ transaction.icon }}</span
          >
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[11px] font-medium">{{
              transaction.title
            }}</span>
            <span
              class="mt-0.5 block truncate text-[10px] text-slate-400"
              >{{ transaction.detail }}</span
            >
          </span>
          <span
            class="text-[11px] font-semibold"
            :class="
              transaction.amount > 0
                ? 'text-[#4d7457]'
                : 'text-slate-700'
            "
            >{{
              transaction.amount
                ? `${transaction.amount > 0 ? "+" : "−"}${money(Math.abs(transaction.amount))}`
                : "—"
            }}</span
          >
        </div>
      </div>
    </section>
    <section
      class="attention-card rounded-xl border border-[#ebe4d7] bg-[#fbf8f2] p-5 sm:p-6">
      <div class="flex items-start gap-3">
        <span
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-[#a07c4a]"
          ><FileCheck2 :size="16"
        /></span>
        <div>
          <h2 class="text-[12px] font-semibold">Even opletten</h2>
          <p class="mt-1 text-[10px] leading-relaxed text-slate-500">
            Je btw-aangifte voor Q4 komt eraan. Je hebt nog tot 31
            januari 2027.
          </p>
        </div>
      </div>
      <div
        class="mt-4 flex items-center justify-between border-t border-[#eae3d7] pt-3">
        <span class="text-[10px] text-slate-500"
          >Geschatte btw-afdracht</span
        >
        <span class="text-[12px] font-semibold">€ 2.946</span>
      </div>
      <button
        class="mt-3 text-[10px] font-semibold text-[#8b7049]"
        @click="navigate('Rapportages')">
        Bekijk btw-overzicht
        <ArrowRight :size="12" class="ml-0.5 inline" />
      </button>
    </section>
  </div>
</template>
