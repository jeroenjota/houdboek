<script setup>
import { inject } from "vue";
import {
  ArrowDownLeft,
  CheckCheck,
  CircleHelp,
  Landmark,
} from "@lucide/vue";

const {
  connected,
  syncing,
  transactions,
  money,
  notify,
  connectBank,
  syncBank,
} = inject("bookkeeping");
</script>

<template>
  <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
    <div>
      <p class="mb-1.5 text-[11px] font-medium text-slate-400">
        FINANCIËN
      </p>
      <h1 class="text-[27px] font-semibold tracking-[-1.1px]">Bank</h1>
      <p class="mt-1 text-[13px] text-slate-500">
        Je zakelijke rekening en transacties.
      </p>
    </div>
    <button
      v-if="connected"
      class="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-[12px] font-semibold text-slate-600"
      :disabled="syncing"
      @click="syncBank">
      <ArrowDownLeft :size="15" />
      {{ syncing ? "Bijwerken…" : "Synchroniseren" }}
    </button>
  </div>
  <section
    v-if="!connected"
    class="mb-5 rounded-xl border border-slate-200/80 bg-white p-7 sm:p-10">
    <div class="mx-auto max-w-[470px] text-center">
      <span
        class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#edf4ee] text-[#54735c]"
        ><Landmark :size="22"
      /></span>
      <h2 class="mt-5 text-[18px] font-semibold tracking-[-.4px]">
        Koppel je zakelijke rekening
      </h2>
      <p
        class="mx-auto mt-2 max-w-[390px] text-[12px] leading-relaxed text-slate-500">
        Zie je transacties op één plek en houd grip op je cashflow. In
        deze preview is de koppeling een demo.
      </p>
      <button
        class="primary-button mt-5 inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white"
        @click="connectBank">
        <Landmark :size="15" /> Probeer demo-koppeling
      </button>
      <p class="mt-4 text-[10px] text-slate-400">
        Geen echte bankgegevens worden opgehaald of opgeslagen.
      </p>
    </div>
  </section>
  <section
    v-else
    class="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#dfe8df] bg-[#f1f6f1] px-5 py-4">
    <div class="flex items-center gap-3">
      <span
        class="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#4c7656]"
        ><CheckCheck :size="17"
      /></span>
      <div>
        <h2 class="text-[12px] font-semibold">
          Zakelijke rekening gekoppeld
          <span
            class="ml-1.5 inline-flex h-1.5 w-1.5 rounded-full bg-[#5b9466]"></span>
        </h2>
        <p class="mt-1 text-[10px] text-slate-500">
          Demo rekening •••• 4821 · laatst bijgewerkt zojuist
        </p>
      </div>
    </div>
    <button
      class="text-[10px] font-semibold text-slate-500"
      @click="
        connected = false;
        notify('Demo-bankrekening ontkoppeld.');
      ">
      Ontkoppelen
    </button>
  </section>
  <div class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Banksaldo</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ connected ? "€ 8.420,60" : "—" }}
      </p>
    </div>
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Inkomsten deze maand</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ connected ? "€ 6.240,00" : "—" }}
      </p>
    </div>
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Uitgaven deze maand</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ connected ? "€ 1.284,30" : "—" }}
      </p>
    </div>
  </div>
  <section
    class="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
    <div
      class="flex items-center justify-between border-b border-slate-100 px-5 py-4">
      <div>
        <h2 class="text-[13px] font-semibold">Transacties</h2>
        <p class="mt-1 text-[10px] text-slate-400">
          {{
            connected
              ? "Voorbeeldtransacties"
              : "Koppel je rekening om transacties te bekijken"
          }}
        </p>
      </div>
      <button
        class="text-[10px] font-semibold text-[#507258]"
        @click="
          notify(
            'Transacties koppelen automatisch aan je administratie in een volgende versie.',
          )
        ">
        Regels beheren
      </button>
    </div>
    <div v-if="connected" class="divide-y divide-slate-100 px-5">
      <div
        v-for="transaction in transactions"
        :key="`${transaction.title}-${transaction.detail}`"
        class="flex items-center gap-3 py-3">
        <span
          class="transaction-avatar"
          :class="`avatar-${transaction.color}`"
          >{{ transaction.icon }}</span
        >
        <span class="min-w-0 flex-1"
          ><span class="block text-[11px] font-medium">{{
            transaction.title
          }}</span
          ><span class="mt-0.5 block text-[10px] text-slate-400">{{
            transaction.detail
          }}</span></span
        >
        <span
          class="text-[11px] font-semibold"
          :class="
            transaction.amount > 0 ? 'text-[#4d7457]' : 'text-slate-700'
          "
          >{{
            transaction.amount
              ? `${transaction.amount > 0 ? "+" : "−"}${money(Math.abs(transaction.amount))}`
              : "—"
          }}</span
        >
      </div>
    </div>
    <div
      v-else
      class="px-5 py-12 text-center text-[11px] text-slate-400">
      Nog geen bankrekening gekoppeld.
    </div>
  </section>
  <p class="mt-4 flex items-center gap-1.5 text-[10px] text-slate-400">
    <CircleHelp :size="13" /> Een echte bankkoppeling vereist een
    PSD2-provider en aanvullende configuratie.
  </p>
</template>
