<script setup>
import { inject } from "vue";
import {
  Plus,
} from "@lucide/vue";

const {
  showExternalModal,
  externalFormError,
  externen,
  customerCount,
  supplierCount,
} = inject("bookkeeping");
</script>

<template>
  <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
    <div>
      <p class="mb-1.5 text-[11px] font-medium text-slate-400">
        RELATIES
      </p>
      <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
        Klanten & leveranciers
      </h1>
      <p class="mt-1 text-[13px] text-slate-500">
        Beheer de externen die je aan debiteuren- en
        crediteurenboekingen koppelt.
      </p>
    </div>
    <button
      class="primary-button flex h-10 items-center gap-2 rounded-lg px-4 text-[12px] font-semibold text-white"
      @click="
        externalFormError = '';
        showExternalModal = true;
      ">
      <Plus :size="16" /> Nieuwe externe
    </button>
  </div>
  <div class="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">Klanten / debiteuren</p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ customerCount }}
        <span class="text-[12px] font-normal text-slate-400"
          >relaties</span
        >
      </p>
    </div>
    <div
      class="stat-card rounded-xl border border-slate-200/80 bg-white p-5">
      <p class="text-[11px] text-slate-500">
        Leveranciers / crediteuren
      </p>
      <p class="mt-3 text-[22px] font-semibold">
        {{ supplierCount }}
        <span class="text-[12px] font-normal text-slate-400"
          >relaties</span
        >
      </p>
    </div>
  </div>
  <section
    class="overflow-hidden rounded-xl border border-slate-200/80 bg-white">
    <div class="border-b border-slate-100 px-5 py-4">
      <h2 class="text-[13px] font-semibold">Relatiebeheer</h2>
      <p class="mt-1 text-[10px] text-slate-400">
        Deze lijst wordt gebruikt bij boekingen op Debiteuren en
        Crediteuren.
      </p>
    </div>
    <div class="overflow-x-auto">
      <table class="min-w-175 w-full text-left">
        <thead>
          <tr class="table-head">
            <th>NAAM</th>
            <th>TYPE</th>
            <th>CONTACTPERSOON</th>
            <th>E-MAIL</th>
            <th>GROOTBOEKREKENING</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="party in externen"
            :key="party.id"
            class="table-row">
            <td class="font-medium text-slate-700">{{ party.name }}</td>
            <td>
              <span
                class="status-pill"
                :class="
                  party.type === 'supplier'
                    ? 'pill-betaald'
                    : 'pill-openstaand'
                "
                >{{
                  party.type === "customer"
                    ? "Klant / debiteur"
                    : party.type === "supplier"
                      ? "Leverancier / crediteur"
                      : "Beide"
                }}</span
              >
            </td>
            <td>{{ party.contact || "—" }}</td>
            <td>{{ party.email || "—" }}</td>
            <td>
              {{
                party.type === "customer"
                  ? "1300 · Debiteuren"
                  : party.type === "supplier"
                    ? "1400 · Crediteuren"
                    : "1300 · Debiteuren / 1400 · Crediteuren"
              }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
