<script setup>
import { computed, inject, onMounted, onUnmounted, ref } from "vue";
import { ArrowRight, Printer, X } from "@lucide/vue";

const props = defineProps({
  preview: { type: Object, required: true },
  resultAccount: { type: Object, required: true },
  privateAccount: { type: Object, required: true },
  savingOpeningBalances: { type: Boolean, default: false },
  openingBalanceSaveError: { type: String, default: "" },
});
const emit = defineEmits(["close", "carry-forward"]);
const { companyDetails, money, externen } = inject("bookkeeping");
const closeButton = ref(null);
const nonzeroOpeningBalances = computed(() =>
  (props.preview.openingBalances ?? []).filter(
    (opening) => Number(opening.amount) !== 0,
  ),
);
const privateOpeningBalance = computed(() =>
  props.preview.openingBalances.find(
    (opening) => opening.accountId === Number(props.privateAccount?.id),
  ),
);
const resultOpeningBalance = computed(() =>
  props.preview.openingBalances.find(
    (opening) => opening.accountId === Number(props.resultAccount.id),
  ),
);
const projectedEquityBalance = computed(() => {
  const signedCents = (opening) =>
    Math.round(Number(opening.amount) * 100) *
    (opening.normalSide === "debit" ? 1 : -1);
  return {
    amount: (signedCents(resultOpeningBalance.value) + signedCents(privateOpeningBalance.value)) / 100,
    normalSide: "debit",
  };
});
const accountNames = computed(
  () =>
    new Map(
      (props.preview.openingBalances ?? []).map((opening) => [
        opening.accountId,
        opening,
      ]),
    ),
);
const reportDate = new Intl.DateTimeFormat("nl-NL", {
  dateStyle: "long",
}).format(new Date());

function closingBalance(opening) {
  const signed =
    Number(opening.amount) * (opening.normalSide === "debit" ? 1 : -1);
  return `${money(Math.abs(signed))} ${signed < 0 ? "credit" : "debet"}`;
}

function externalName(externalId) {
  return (
    externen.value.find((external) => Number(external.id) === externalId)
      ?.naam ?? `Externe ${externalId}`
  );
}

function printPreview() {
  window.print();
}

onMounted(() => {
  document.body.classList.add("fiscal-year-preview-print-open");
  closeButton.value?.focus();
});

onUnmounted(() => {
  document.body.classList.remove("fiscal-year-preview-print-open");
});
</script>

<template>
  <Teleport to="body">
    <div
      class="fiscal-year-preview-backdrop"
      @click.self="emit('close')"
      @keydown.esc="emit('close')">
      <section
        class="fiscal-year-preview-window"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fiscal-year-preview-title">
        <div class="fiscal-year-preview-toolbar">
          <div>
            <h2 id="fiscal-year-preview-title">
              Jaarafsluiting {{ preview.year }} — {{ preview.finalized ? "definitief" : "proefberekening" }}
            </h2>
            <p>
              Gebruik Afdrukken en kies in de browserdialoog ‘Opslaan als PDF’.
            </p>
          </div>
          <div class="fiscal-year-preview-actions">
            <button
              type="button"
              :disabled="savingOpeningBalances"
              @click="emit('carry-forward')">
              <ArrowRight :size="16" />
              {{
                savingOpeningBalances
                  ? "Overnemen..."
                  : `Beginstanden ${preview.nextYear} overnemen`
              }}
            </button>
            <button type="button" @click="printPreview">
              <Printer :size="16" /> Afdrukken / PDF
            </button>
            <button
              ref="closeButton"
              type="button"
              aria-label="Sluiten"
              @click="emit('close')">
              <X :size="18" />
            </button>
          </div>
        </div>
        <p
          v-if="openingBalanceSaveError"
          role="alert"
          class="bg-[#fbf1e9] px-4 py-2 text-xs text-[#a46e48]">
          Beginstanden niet overgenomen: {{ openingBalanceSaveError }}
        </p>
        <div class="fiscal-year-preview-scroll">
          <article class="fiscal-year-preview-sheet">
            <header class="fiscal-year-preview-header">
              <div>
                <strong>{{ companyDetails.bedrijfsnaam || "Administratie" }}</strong>
                <p>Jaarafsluiting {{ preview.year }}</p>
              </div>
              <div class="fiscal-year-preview-tag">
                {{ preview.finalized ? "Definitief" : "Proefberekening" }}
              </div>
            </header>

            <h1>Jaarafsluiting {{ preview.year }}</h1>
            <p>
              Resultaat van het boekjaar:
              <strong>{{ money(Number(preview.profit)) }}</strong>
              (positief is winst, negatief is verlies).
            </p>
            <aside v-if="preview.finalized" class="fiscal-year-preview-notice">
              Resultaat en privésaldo zijn per 31-12-{{ preview.year }} naar de
              vermogensrekening geboekt.
            </aside>
            <aside v-else class="fiscal-year-preview-notice">
              Het resultaat is verwerkt in de voorgestelde beginbalans op de
              vermogensrekening. Het privésaldo wordt pas bij het definitief
              maken naar het vermogen geboekt. Het saldo na privé en resultaat
              hieronder is een prognose. Deze proefberekening maakt geen boekingen.
            </aside>

            <h2>Privé en resultaat</h2>
            <table>
              <thead>
                <tr>
                  <th>Omschrijving</th>
                  <th>Rekening</th>
                  <th>Bedrag</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{{ preview.finalized ? "Privésaldo (na afboeking)" : "Privésaldo (niet verrekend)" }}</td>
                  <td>{{ privateAccount.code }} — {{ privateAccount.name }}</td>
                  <td>{{ closingBalance(privateOpeningBalance) }}</td>
                </tr>
                <tr>
                  <td>Winst / verlies (verwerkt)</td>
                  <td>{{ resultAccount.code }} — {{ resultAccount.name }}</td>
                  <td>{{ money(Number(preview.profit)) }}</td>
                </tr>
                <tr>
                  <td>Vermogen na privé en resultaat{{ preview.finalized ? "" : " (prognose)" }}</td>
                  <td>{{ resultAccount.code }} — {{ resultAccount.name }}</td>
                  <td>{{ closingBalance(projectedEquityBalance) }}</td>
                </tr>
              </tbody>
            </table>

            <h2>Voorgestelde beginbalans {{ preview.nextYear }}</h2>
            <p class="fiscal-year-preview-muted">
              Alleen balansrekeningen met saldo.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Rekening</th>
                  <th>Naam</th>
                  <th>Saldo</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="opening in nonzeroOpeningBalances"
                  :key="opening.accountId">
                  <td>{{ opening.code }}</td>
                  <td>{{ opening.name }}</td>
                  <td>{{ closingBalance(opening) }}</td>
                </tr>
                <tr v-if="!nonzeroOpeningBalances.length">
                  <td colspan="3">Alle balansrekeningen staan op nul.</td>
                </tr>
              </tbody>
            </table>

            <template v-if="preview.externalOpenings.length">
              <h2>Saldo per externe</h2>
              <table>
                <thead>
                  <tr>
                    <th>Rekening</th>
                    <th>Externe</th>
                    <th>Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="opening in preview.externalOpenings"
                    :key="`${opening.accountId}:${opening.externalId}`">
                    <td>{{ accountNames.get(opening.accountId)?.code }}</td>
                    <td>{{ externalName(opening.externalId) }}</td>
                    <td>{{ money(Number(opening.amount)) }}</td>
                  </tr>
                </tbody>
              </table>
            </template>

            <footer>
              Momentopname gemaakt op {{ reportDate }}. De berekening vervalt
              zodra boekingen of beginstanden wijzigen.
            </footer>
          </article>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.fiscal-year-preview-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  justify-content: center;
  padding: 1rem;
  background: rgb(0 0 0 / 65%);
}

.fiscal-year-preview-window {
  display: flex;
  width: min(100%, 980px);
  min-height: 0;
  max-height: calc(100dvh - 2rem);
  flex-direction: column;
  overflow: hidden;
  border-radius: 12px;
  background: #e5e7eb;
  color: #111827;
}

.fiscal-year-preview-toolbar {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.8rem 1rem;
  background: white;
  font: 14px/1.4 system-ui, sans-serif;
}

.fiscal-year-preview-toolbar h2,
.fiscal-year-preview-sheet h1,
.fiscal-year-preview-sheet h2 {
  margin: 0;
  color: #111827;
}

.fiscal-year-preview-toolbar h2 {
  font-size: 16px;
  font-weight: 600;
}

.fiscal-year-preview-toolbar p {
  margin: 0.2rem 0 0;
}

.fiscal-year-preview-actions {
  display: flex;
  flex-shrink: 0;
  align-items: flex-start;
  gap: 0.5rem;
}

.fiscal-year-preview-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  border: 1px solid #6b7280;
  border-radius: 6px;
  padding: 0.5rem 0.65rem;
  background: white;
  color: #111827;
  cursor: pointer;
}

.fiscal-year-preview-scroll {
  min-height: 0;
  overflow: auto;
  padding: 16px;
}

.fiscal-year-preview-sheet {
  page: fiscal-year-preview;
  box-sizing: border-box;
  width: min(210mm, 100%);
  min-height: 297mm;
  margin: 0 auto;
  padding: 16mm 18mm;
  background: white;
  color: #111827;
  box-shadow: 0 2px 12px rgb(0 0 0 / 18%);
  font: 11pt/1.4 system-ui, sans-serif;
}

.fiscal-year-preview-header {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  border-bottom: 1px solid #94a3b8;
  padding-bottom: 0.8rem;
}

.fiscal-year-preview-header p {
  margin: 0.25rem 0 0;
}

.fiscal-year-preview-tag {
  align-self: flex-start;
  border: 1px solid #64748b;
  border-radius: 999px;
  padding: 0.2rem 0.6rem;
  font-size: 0.75rem;
}

.fiscal-year-preview-sheet h1 {
  margin-top: 1.5rem;
  font-size: 1.5rem;
}

.fiscal-year-preview-sheet h2 {
  margin-top: 1.5rem;
  font-size: 1.1rem;
}

.fiscal-year-preview-notice {
  margin-top: 1rem;
  border: 1px solid #d6a86a;
  border-radius: 6px;
  padding: 0.75rem;
  background: #fff7ed;
  color: #7c2d12;
  font-size: 0.85rem;
}

.fiscal-year-preview-muted {
  color: #475569;
  font-size: 0.85rem;
}

.fiscal-year-preview-sheet table {
  width: 100%;
  margin-top: 0.5rem;
  border-collapse: collapse;
  font-size: 0.85rem;
}

.fiscal-year-preview-sheet th,
.fiscal-year-preview-sheet td {
  border-bottom: 1px solid #cbd5e1;
  padding: 0.45rem 0.35rem;
  text-align: left;
}

.fiscal-year-preview-sheet footer {
  margin-top: 2rem;
  border-top: 1px solid #cbd5e1;
  padding-top: 0.6rem;
  color: #475569;
  font-size: 0.75rem;
}

@media (max-width: 640px) {
  .fiscal-year-preview-backdrop {
    padding: 0;
  }

  .fiscal-year-preview-toolbar {
    flex-wrap: wrap;
  }
}

@media print {
  .fiscal-year-preview-backdrop,
  .fiscal-year-preview-window,
  .fiscal-year-preview-scroll {
    position: static;
    display: block;
    width: auto;
    min-height: 0;
    max-height: none;
    overflow: visible;
    padding: 0;
    background: white;
  }

  .fiscal-year-preview-toolbar {
    display: none;
  }

  .fiscal-year-preview-sheet {
    width: auto;
    min-height: 0;
    margin: 0;
    padding: 0;
    box-shadow: none;
  }

  .fiscal-year-preview-sheet tr {
    break-inside: avoid;
  }
}
</style>

<style>
@page fiscal-year-preview {
  size: A4;
  margin: 14mm;
}

@media print {
  body.fiscal-year-preview-print-open #app {
    display: none !important;
  }

  body.fiscal-year-preview-print-open {
    background: white;
  }
}
</style>
