<script setup>
import { computed, inject, ref, watch } from "vue";
import { Link2, Unlink2 } from "@lucide/vue";
import { isInFiscalYear } from "../fiscalYear.mjs";

const props = defineProps({
  type: { type: String, required: true },
  invoiceId: { type: [Number, String], required: true },
});

const {
  getInvoiceSettlements,
  addInvoiceSettlement,
  removeInvoiceSettlement,
  accountRoleSettings,
  money,
} = inject("bookkeeping");
const data = ref(null);
const selectedKey = ref("");
const amount = ref("");
const error = ref("");
const loading = ref(false);
const saving = ref(false);
let loadVersion = 0;

const selectedPosting = computed(() =>
  availablePostings.value.find(
    (line) => `${line.journaalpost_id}:${line.regelnummer}` === selectedKey.value,
  ),
);
const availablePostings = computed(() =>
  (data.value?.journaalregels ?? []).filter((line) =>
    isInFiscalYear(line.boekdatum, accountRoleSettings.value.fiscalYear),
  ),
);
const amountLimit = computed(() =>
  Math.min(
    Number(selectedPosting.value?.beschikbaar ?? 0),
    Number(data.value?.openstaand ?? 0),
  ),
);

watch(
  () => [props.type, props.invoiceId],
  async () => {
    const version = ++loadVersion;
    loading.value = true;
    error.value = "";
    selectedKey.value = "";
    amount.value = "";
    try {
      data.value = await getInvoiceSettlements(props.type, props.invoiceId);
      if (version !== loadVersion) return;
    } catch (reason) {
      if (version === loadVersion) {
        error.value = `Afboekingen konden niet worden geladen: ${reason.message}`;
      }
    } finally {
      if (version === loadVersion) loading.value = false;
    }
  },
  { immediate: true },
);

watch(selectedKey, () => {
  if (!selectedPosting.value || !data.value) {
    amount.value = "";
    return;
  }
  amount.value = Math.min(
    Number(selectedPosting.value.beschikbaar),
    Number(data.value.openstaand),
  ).toFixed(2);
});

async function addSettlement() {
  if (!selectedPosting.value || saving.value) return;
  saving.value = true;
  error.value = "";
  try {
    await addInvoiceSettlement(props.type, props.invoiceId, {
      journaalpost_id: selectedPosting.value.journaalpost_id,
      journaalregel_nummer: selectedPosting.value.regelnummer,
      bedrag: amount.value,
    });
    selectedKey.value = "";
    try {
      data.value = await getInvoiceSettlements(props.type, props.invoiceId);
    } catch (reason) {
      error.value = `Afboeking is opgeslagen, maar de gegevens konden niet worden vernieuwd: ${reason.message}`;
    }
  } catch (reason) {
    error.value = `Afboeken mislukt: ${reason.message}`;
  } finally {
    saving.value = false;
  }
}

async function removeSettlement(settlement) {
  if (saving.value) return;
  if (!window.confirm(
    `Afboeking van ${money(settlement.bedrag)} tegen boeking ${settlement.boeknummer} ontkoppelen?`,
  )) return;
  saving.value = true;
  error.value = "";
  try {
    await removeInvoiceSettlement(props.type, props.invoiceId, settlement.id);
    try {
      data.value = await getInvoiceSettlements(props.type, props.invoiceId);
    } catch (reason) {
      error.value = `Afboeking is ontkoppeld, maar de gegevens konden niet worden vernieuwd: ${reason.message}`;
    }
  } catch (reason) {
    error.value = `Afboeking ontkoppelen mislukt: ${reason.message}`;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section class="bg-(--color-background) border-(--color-border) space-y-3 rounded-lg border p-3">
    <div>
      <h3 class="text-sm font-semibold">{{ data?.creditnota ? "Terugbetaling van creditnota koppelen" : "Factuur afboeken tegen journaalpost" }}</h3>
      <p v-if="data?.creditnota" class="mt-1 text-xs text-slate-100">
        Verrekenen met een factuur: open die factuur en boek hem af tegen deze creditnota.
        Terugbetaling ontvangen: boek de ontvangst op de crediteurenrekening van deze leverancier en koppel die hier.
      </p>
      <p v-for="offset in data?.verrekeningen" :key="offset.factuurnummer" class="mt-1 text-xs text-slate-100">
        Verrekend met factuur {{ offset.factuurnummer }}: {{ money(offset.bedrag) }}
      </p>
      <p v-if="data" class="mt-1 text-xs text-slate-100">
        Totaal {{ money(data.totaal) }} · Afgeboekt {{ money(data.afgeboekt) }} ·
        Openstaand <strong>{{ money(data.openstaand) }}</strong>
      </p>
      <p v-else-if="loading" class="mt-1 text-xs text-slate-100">Afboekingen laden…</p>
    </div>

    <div v-if="availablePostings.length" class="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_auto]">
      <label class="form-label">
        Journaalpost / regel
        <select v-model="selectedKey" class="form-input" :disabled="saving || !data.openstaand">
          <option value="">Selecteer journaalpost</option>
          <option
            v-for="line in availablePostings"
            :key="`${line.journaalpost_id}:${line.regelnummer}`"
            :value="`${line.journaalpost_id}:${line.regelnummer}`">
            {{ line.boekdatum }} · {{ line.boeknummer }} · regel {{ line.regelnummer }} ·
            {{ line.omschrijving }} · beschikbaar {{ money(line.beschikbaar) }}
          </option>
        </select>
      </label>
      <label class="form-label">
        Af te boeken
        <input v-model="amount" class="form-input" type="number" min="0.01" step="0.01" :max="amountLimit" :disabled="saving || !selectedPosting" />
      </label>
      <button
        type="button"
        class="primary-button text-(--color-surface) flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
        :disabled="saving || !selectedPosting || !data?.openstaand"
        @click="addSettlement">
        <Link2 :size="14" /> Afboeken
      </button>
    </div>
    <p v-else-if="data?.openstaand > 0" class="text-xs text-slate-100">
      Geen passende journaalregels beschikbaar in dit boekjaar. De regel moet op dezelfde debiteuren- of crediteurenrekening en tegenpartij zijn geboekt.
    </p>
    <p v-else-if="data" class="text-xs text-slate-100">Deze factuur is volledig afgeboekt.</p>

    <ul v-if="data?.afboekingen.length" class="divide-(--color-border) divide-y text-xs">
      <li v-for="settlement in data.afboekingen" :key="settlement.id" class="flex items-center justify-between gap-3 py-2">
        <span>{{ settlement.boekdatum }} · {{ settlement.boeknummer }} · regel {{ settlement.regelnummer }} · {{ money(settlement.bedrag) }}</span>
        <button
          type="button"
          class="table-action"
          :disabled="saving || !isInFiscalYear(settlement.boekdatum, accountRoleSettings.fiscalYear)"
          :aria-label="`Afboeking tegen ${settlement.boeknummer} ontkoppelen`"
          title="Afboeking ontkoppelen"
          @click="removeSettlement(settlement)">
          <Unlink2 :size="14" />
        </button>
      </li>
    </ul>
    <p v-if="data?.afboekingen.length" class="text-xs text-slate-100">
      Ontkoppel eerst alle journaalpostafboekingen voordat je de financiële factuurgegevens wijzigt.
    </p>

    <p v-if="error" role="alert" class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs text-[#a46e48]">
      {{ error }}
    </p>
  </section>
</template>
