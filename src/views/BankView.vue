<script setup>
import { inject } from "vue";
import {
  ArrowDownLeft,
  CheckCheck,
  CircleHelp,
  Landmark,
} from "@lucide/vue";
import FooterInfo from "../components/FooterInfo.vue";

const {
  connected,
  syncing,
  bankImportEntries,
  bankImportLoadError,
  bankImportLoading,
  money,
  shortDate,
  notify,
  connectBank,
  syncBank,
  importBankXml,
  bookBankTransaction,
} = inject("bookkeeping");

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
    if (result.skipped) messages.push(`${result.skipped} overgeslagen als dubbel`);
    if (result.supplemented) {
      messages.push(`bij ${result.supplemented} bestaande regel(s) het tegenpartij-IBAN aangevuld`);
    }
    notify(`${messages.join("; ")}.`);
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
      class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-[-1.1px]">Bank</h1>
        <p class="mt-1 text-xs text-slate-100">
          Je zakelijke rekening en transacties.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label
          class="primary-button text-(--color-surface) border-(--color-border) flex h-10 cursor-pointer items-center gap-2 rounded-lg border px-4 text-xs font-semibold">
          <input
            class="sr-only"
            type="file"
            accept=".xml,application/xml,text/xml"
            @change="handleBankXmlFile" />
          <ArrowDownLeft :size="15" />
          Importeer XML
        </label>
        <button
          v-if="connected"
          type="button"
          class="text-(--color-primary) bg-(--color-input-bg) border-(--color-border) flex h-10 items-center gap-2 rounded-lg border px-4 text-xs font-semibold"
          :disabled="syncing"
          @click="syncBank">
          <ArrowDownLeft :size="15" />
          {{ syncing ? "Bijwerken…" : "Synchroniseren" }}
        </button>
      </div>
    </header>

    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) mb-3 flex shrink-0 flex-wrap items-center justify-between gap-4 rounded-xl border px-5 py-4">
      <div class="flex items-center gap-3">
        <span
          class="bg-(--color-input-bg) text-(--color-primary) flex h-10 w-10 items-center justify-center rounded-lg">
          <CheckCheck v-if="connected" :size="18" />
          <Landmark v-else :size="18" />
        </span>
        <div>
          <h2 class="text-sm font-semibold">
            {{ connected ? "Zakelijke rekening gekoppeld" : "Geen bankrekening gekoppeld" }}
          </h2>
          <p class="mt-1 text-xs text-slate-600">
            {{
              connected
                ? "Demo rekening •••• 4821 · laatst bijgewerkt zojuist"
                : "Importeer een CAMT.053-afschrift of probeer de demo-koppeling."
            }}
          </p>
        </div>
      </div>
      <button
        v-if="connected"
        type="button"
        class="text-xs font-semibold text-slate-600 hover:text-(--color-primary)"
        @click="
          connected = false;
          notify('Demo-bankrekening ontkoppeld.');
        ">
        Ontkoppelen
      </button>
      <button
        v-else
        type="button"
        class="primary-button text-(--color-surface) flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold"
        @click="connectBank">
        <Landmark :size="14" /> Probeer demo-koppeling
      </button>
    </section>

    <div class="mb-3 grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-3">
      <article
        class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) rounded-xl border p-4 sm:p-5">
        <p class="text-xs text-slate-600">Banksaldo</p>
        <p class="mt-2 text-xl font-semibold">
          {{ connected ? "€ 8.420,60" : "—" }}
        </p>
      </article>
      <article
        class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) rounded-xl border p-4 sm:p-5">
        <p class="text-xs text-slate-600">Inkomsten deze maand</p>
        <p class="mt-2 text-xl font-semibold">
          {{ connected ? "€ 6.240,00" : "—" }}
        </p>
      </article>
      <article
        class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) rounded-xl border p-4 sm:p-5">
        <p class="text-xs text-slate-600">Uitgaven deze maand</p>
        <p class="mt-2 text-xl font-semibold">
          {{ connected ? "€ 1.284,30" : "—" }}
        </p>
      </article>
    </div>

    <section
      class="text-(--color-primary) bg-(--color-table-background) border-(--color-border) flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div
        class="border-(--color-border) flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div class="flex items-center gap-2">
          <h2 class="text-base font-semibold">Geïmporteerde bankregels</h2>
          <span class="bg-(--color-input-bg) rounded-full px-2 py-0.5 text-xs text-slate-600">
            {{ bankImportEntries.length }}
          </span>
        </div>
        <p class="text-xs text-slate-600">
          De bankrekening wordt automatisch gekoppeld; kies per regel alleen de tegenrekening.
        </p>
      </div>
      <div
        v-if="bankImportLoadError"
        class="m-4 rounded-lg border border-[#e9c9b8] bg-[#fbf1e9] px-4 py-3 text-xs text-[#8f5738]">
        Bankregels konden niet worden geladen: {{ bankImportLoadError }}
        Controleer of migraties 009, 010 en 011 zijn uitgevoerd.
      </div>
      <div
        v-else-if="bankImportLoading"
        class="flex min-h-0 flex-1 items-center justify-center px-5 py-12 text-sm text-slate-600">
        Bankregels laden…
      </div>
      <div
        v-else-if="bankImportEntries.length"
        class="min-h-0 flex-1 divide-y divide-(--color-border) overflow-y-auto">
        <div
          v-for="transaction in bankImportEntries"
          :key="transaction.id"
          class="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-3.5">
          <div class="min-w-0 flex-1 basis-60">
            <p class="truncate text-sm font-medium">
              {{ transaction.tegenpartij }}
            </p>
            <p class="mt-0.5 truncate text-xs text-slate-600">
              {{ shortDate(transaction.boekdatum.slice(0, 10)) }}
              · {{ transaction.omschrijving }}
            </p>
            <p
              v-if="transaction.tegenpartij_externe_naam"
              class="mt-0.5 truncate text-[11px] text-[#54735c]">
              Gekoppeld aan {{ transaction.tegenpartij_externe_naam }}
            </p>
            <p class="mt-0.5 truncate text-[11px] text-slate-500">
              {{ transaction.rekening_iban }}
              <span v-if="transaction.tegenpartij_rekeningnummer">
                · Tegenpartij IBAN {{ transaction.tegenpartij_rekeningnummer }}
              </span>
              · {{ transaction.bank_referentie }}
            </p>
            <p
              v-if="transaction.boekcode"
              class="mt-0.5 text-[11px] font-medium text-slate-600">
              {{ transaction.boekcode }} · volgnummer {{ transaction.regelnummer }}
            </p>
          </div>
          <span
            class="shrink-0 text-sm font-semibold"
            :class="
              Number(transaction.bedrag) > 0
                ? 'text-[#4d7457]'
                : 'text-(--color-primary)'
            ">
            {{
              `${Number(transaction.bedrag) > 0 ? "+" : "−"}${money(Math.abs(Number(transaction.bedrag)))}`
            }}
          </span>
          <span
            class="rounded-full px-2.5 py-1 text-[11px] font-medium"
            :class="
              transaction.status === 'geboekt'
                ? 'bg-[#edf5ee] text-[#477352]'
                : 'bg-[#f8f1e7] text-[#927141]'
            ">
            {{ transaction.status === "geboekt" ? "Geboekt" : "Nog te boeken" }}
          </span>
          <div
            v-if="transaction.status === 'nieuw'"
            class="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
            <button
              type="button"
              class="primary-button text-(--color-surface) flex h-9 items-center rounded-lg px-3 text-xs font-semibold"
              @click="bookBankTransaction(transaction)">
              Journaalpost maken
            </button>
          </div>
          <span
            v-else
            class="w-full text-right text-xs text-slate-600 sm:w-auto">
            Journaalpost #{{ transaction.journaalpost_id }}
          </span>
        </div>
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

    <p class="mt-2 flex shrink-0 items-center gap-1.5 text-xs text-slate-100">
      <CircleHelp :size="13" />
      Een echte bankkoppeling vereist een PSD2-provider en aanvullende configuratie.
    </p>
    <FooterInfo
      footer-title="Bank"
      :footer-text-items="[]"
      :footer-right-text="`${bankImportEntries.length} bankregels`" />
  </div>
</template>
