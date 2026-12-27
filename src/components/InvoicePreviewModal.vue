<script setup>
import { computed, inject, onMounted, onUnmounted, ref, watch } from "vue";
import { Printer, X } from "@lucide/vue";
import { invoicePaymentDays, invoiceTaxSummary } from "../invoiceTemplate.mjs";
import fontLicenseUrl from "@expo-google-fonts/eb-garamond/LICENSE_FONT?url";

const props = defineProps({ invoice: { type: Object, required: true } });
const emit = defineEmits(["close"]);
const { companyDetails, companyDetailsLoading, companyDetailsLoadError, externen, money, shortDate } =
  inject("bookkeeping");
const closeButton = ref(null);
let previousTitle = "";
const customer = computed(() =>
  externen.value.find((party) => String(party.id) === String(props.invoice.customerId)),
);
const customerAddress = computed(() => customer.value
  ? [
      customer.value.adres1,
      customer.value.adres2,
      [customer.value.postcode, customer.value.plaats].filter(Boolean).join(" "),
      customer.value.land_code && customer.value.land_code !== "NL" ? customer.value.land_code : "",
    ].filter(Boolean)
  : []);
const companyAddress = computed(() => [
  [companyDetails.value.straat, companyDetails.value.huisnummer].filter(Boolean).join(" "),
  [companyDetails.value.postcode, companyDetails.value.plaats].filter(Boolean).join(" "),
  companyDetails.value.land && companyDetails.value.land.toLowerCase() !== "nederland"
    ? companyDetails.value.land
    : "",
].filter(Boolean));
const taxSummary = computed(() => invoiceTaxSummary(props.invoice));
const detailedLines = computed(() => !props.invoice.isReconstructed || !!taxSummary.value);
const paymentDays = computed(() => invoicePaymentDays(props.invoice.dateIso, props.invoice.dueIso));
const isPaid = computed(() => props.invoice.statusCode === "paid" || props.invoice.status === "Betaald");
const canPrint = computed(() =>
  !companyDetailsLoading.value && !companyDetailsLoadError.value && !!companyDetails.value.bedrijfsnaam?.trim(),
);
const quantity = (value) => value === null || value === undefined || value === "" || !Number.isFinite(Number(value))
  ? "—"
  : new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 3 }).format(Number(value));
const knownMoney = (value) => value === null || value === undefined || value === "" || !Number.isFinite(Number(value))
  ? "Onbekend"
  : money(Number(value));
function printInvoice() {
  window.print();
}

watch(() => props.invoice.number, (number) => {
  document.title = number;
});

onMounted(() => {
  previousTitle = document.title;
  document.title = props.invoice.number;
  document.body.classList.add("invoice-print-open");
  closeButton.value?.focus();
});
onUnmounted(() => {
  document.title = previousTitle;
  document.body.classList.remove("invoice-print-open");
});
</script>

<template>
  <Teleport to="body">
    <div class="invoice-print-preview" @click.self="emit('close')" @keydown.esc="emit('close')">
      <section class="invoice-preview-window" role="dialog" aria-modal="true" aria-labelledby="invoice-preview-title">
        <div class="invoice-preview-toolbar">
          <div>
            <h2 id="invoice-preview-title">Afdrukvoorbeeld {{ invoice.number }}</h2>
            <p>Gebruikt de huidige bedrijfsgegevens en klantkaart.</p>
            <p><a :href="fontLicenseUrl" target="_blank" rel="noopener noreferrer">EB Garamond-licentie</a></p>
            <p v-if="companyDetailsLoading">Bedrijfsgegevens laden...</p>
            <p v-else-if="companyDetailsLoadError" role="alert">Bedrijfsgegevens konden niet worden geladen: {{ companyDetailsLoadError }}</p>
            <p v-else-if="!companyDetails.bedrijfsnaam?.trim()" role="alert">Vul eerst de bedrijfsnaam in bij Instellingen.</p>
            <p v-if="!customerAddress.length" role="alert">Het klantadres is niet beschikbaar.</p>
          </div>
          <div class="invoice-preview-actions">
            <button type="button" class="invoice-print-button" :disabled="!canPrint" @click="printInvoice">
              <Printer :size="16" /> Afdrukken / PDF
            </button>
            <button ref="closeButton" type="button" class="invoice-close-button" aria-label="Sluiten" @click="emit('close')">
              <X :size="18" />
            </button>
          </div>
        </div>
        <div class="invoice-preview-scroll">
          <article class="invoice-sheet">
            <header class="invoice-header">
              <div class="invoice-logo">
                <img v-if="companyDetails.bedrijfslogo" :src="companyDetails.bedrijfslogo" alt="Bedrijfslogo" />
              </div>
              <div class="invoice-company">
                <strong>{{ companyDetails.bedrijfsnaam || "Bedrijfsnaam niet ingesteld" }}</strong>
                <div v-for="line in companyAddress" :key="line">{{ line }}</div>
                <div v-if="companyDetails.telefoon">telefoon: {{ companyDetails.telefoon }}</div>
                <div v-if="companyDetails.emailadres">email: {{ companyDetails.emailadres }}</div>
                <div v-if="companyDetails.iban">IBAN: {{ companyDetails.iban }}</div>
                <div v-if="companyDetails.btw_nummer">BTW-nr: {{ companyDetails.btw_nummer }}</div>
                <div v-if="companyDetails.kvk_nummer">KvK nr: {{ companyDetails.kvk_nummer }}</div>
              </div>
            </header>
            <!-- <h1 class="invoice-title">{{ invoice.isPlatformBooking ? "INTERNE PLATFORMBOEKING" : "FACTUUR" }}</h1>
            <p v-if="invoice.isPlatformBooking" class="invoice-reconstruction">
              Intern overzicht voor de administratie; niet verzenden als factuur. De omzet-btw over de reisbureaumarge wordt apart geboekt na aftrek van commissie en tourkosten.
            </p> -->
            <p v-if="invoice.isReconstructed" class="invoice-reconstruction">
              Reconstructie uit boekingen — geen originele factuur. De datum is de boekdatum.
              <template v-if="!taxSummary"> De btw-specificatie is niet bekend.</template>
              <template v-if="!invoice.dueIso"> De vervaldatum is niet bekend.</template>
            </p>
            <p v-else-if="!taxSummary" class="invoice-reconstruction">
              De btw-specificatie is niet beschikbaar of sluit niet aan op het factuurtotaal.
            </p>
            <div class="invoice-recipient-row">
              <div class="invoice-recipient">
                <strong>{{ invoice.customer }}</strong>
                <div v-for="line in customerAddress" :key="line">{{ line }}</div>
                <div v-if="!customerAddress.length">Adres niet beschikbaar</div>
              </div>
              <dl class="invoice-meta">
                <dt>Factuurnr:</dt><dd>{{ invoice.number }}</dd>
                <dt>{{ invoice.isReconstructed ? "Boekdatum:" : "Datum:" }}</dt><dd>{{ shortDate(invoice.dateIso) }}</dd>
                <dt>Vervaldatum:</dt><dd>{{ invoice.dueIso ? shortDate(invoice.dueIso) : "Onbekend" }}</dd>
              </dl>
            </div>
            <table class="invoice-lines">
              <colgroup>
                <col class="invoice-col-description" />
                <col v-if="detailedLines" class="invoice-col-quantity" />
                <col v-if="detailedLines" class="invoice-col-unit" />
                <col v-if="detailedLines" class="invoice-col-price" />
                <col class="invoice-col-total" />
              </colgroup>
              <thead>
                <tr>
                  <th>Beschrijving</th>
                  <th v-if="detailedLines" class="invoice-number">#</th>
                  <th v-if="detailedLines">item</th>
                  <th v-if="detailedLines" class="invoice-number">prijs</th>
                  <th class="invoice-number">{{ detailedLines ? "Totaal EUR" : "Bedrag" }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(line, index) in invoice.lines" :key="index">
                  <td>{{ line.description }}</td>
                  <td v-if="detailedLines" class="invoice-number">{{ quantity(line.quantity) }}</td>
                  <td v-if="detailedLines">{{ line.unit }}</td>
                  <td v-if="detailedLines" class="invoice-number">{{ knownMoney(line.unitPrice) }}</td>
                  <td class="invoice-number">{{ knownMoney(detailedLines ? line.netAmount : line.total) }}</td>
                </tr>
                <tr v-if="!invoice.lines?.length"><td :colspan="detailedLines ? 5 : 2">Geen factuurregels beschikbaar.</td></tr>
              </tbody>
            </table>
            <div class="invoice-totals">
              <template v-if="taxSummary">
                <div><span>Totaal netto</span><span></span><span>{{ money(taxSummary.net) }}</span></div>
                <div v-for="group in taxSummary.groups" :key="group.rate">
                  <span>BTW {{ quantity(group.rate) }}% over</span><span>{{ money(group.net) }}</span><span>{{ money(group.vat) }}</span>
                </div>
              </template>
              <div v-else><span>BTW-specificatie</span><span></span><span>Onbekend</span></div>
              <div class="invoice-grand-total"><span>TOTAAL</span><span></span><span>{{ knownMoney(invoice.amount) }}</span></div>
            </div>
            <footer class="invoice-footer">
              <template v-if="invoice.isPlatformBooking">
                Interne afrekening voor de platformboeking. Niet verzenden.
              </template>
              <template v-else-if="invoice.isReconstructed">
                Dit overzicht is ter controle en vervangt de oorspronkelijke factuur niet.
              </template>
              <template v-else-if="isPaid">
                Deze factuur is betaald<span v-if="invoice.paymentDate"> op {{ shortDate(invoice.paymentDate) }}</span>.
              </template>
              <template v-else>
                <p>Bedankt voor uw opdracht.</p>
                <p v-if="paymentDays !== null">Wij zien uw betaling graag tegemoet binnen {{ paymentDays }} dagen na factuurdatum<span v-if="companyDetails.iban"><br/> op rekeningnummer {{ companyDetails.iban }}<template v-if="companyDetails.bedrijfsnaam"> tnv {{ companyDetails.bedrijfsnaam }}</template></span>.</p>
                <p v-else-if="invoice.dueIso">Wij zien uw betaling graag tegemoet uiterlijk {{ shortDate(invoice.dueIso) }}<span v-if="companyDetails.iban"><br/>op rekeningnummer {{ companyDetails.iban }}</span>.</p>
                <p v-else>De vervaldatum is niet bekend.</p>
              </template>
            </footer>
          </article>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
@font-face { font-family: "Houdboek EB Garamond"; src: url("@expo-google-fonts/eb-garamond/400Regular/EBGaramond_400Regular.ttf") format("truetype"); font-style: normal; font-weight: 400; }
@font-face { font-family: "Houdboek EB Garamond"; src: url("@expo-google-fonts/eb-garamond/700Bold/EBGaramond_700Bold.ttf") format("truetype"); font-style: normal; font-weight: 700; }
.invoice-print-preview { position: fixed; inset: 0; z-index: 100; display: flex; justify-content: center; padding: 1rem; background: rgb(0 0 0 / 65%); }
.invoice-preview-window { display: flex; width: min(100%, 980px); min-height: 0; flex-direction: column; border-radius: 12px; background: #e5e7eb; color: #111827; overflow: hidden; }
.invoice-preview-toolbar { display: flex; justify-content: space-between; gap: 1rem; padding: 0.8rem 1rem; background: #fff; font: 14px/1.4 system-ui, sans-serif; }
.invoice-preview-toolbar h2 { margin: 0; color: #111827; font-size: 16px; font-weight: 600; }
.invoice-preview-toolbar p { margin: 0.2rem 0 0; }
.invoice-preview-toolbar [role="alert"] { color: #9a3412; }
.invoice-preview-actions { display: flex; align-items: flex-start; gap: 0.5rem; flex-shrink: 0; }
.invoice-print-button, .invoice-close-button { display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; border: 1px solid #6b7280; border-radius: 6px; padding: 0.5rem 0.65rem; background: #fff; color: #111827; cursor: pointer; }
.invoice-print-button:disabled { opacity: 0.5; cursor: not-allowed; }
.invoice-preview-scroll { min-height: 0; overflow: auto; padding: 16px; }
.invoice-sheet { page: invoice; box-sizing: border-box; width: 210mm; min-height: 297mm; margin: 0 auto; padding: 12mm 18mm; background: white; color: black; box-shadow: 0 2px 12px rgb(0 0 0 / 18%); font: 11pt/1.3 "Houdboek EB Garamond", serif; }
.invoice-header { display: flex; min-height: 31mm; justify-content: space-between; gap: 10mm; border-bottom: 0.5pt solid #4d70e6; }
.invoice-logo { width: 56mm; height: 29mm; }
.invoice-logo img { width: 100%; height: 100%; object-fit: contain; object-position: left top; }
.invoice-company { max-width: 90mm; text-align: right; overflow-wrap: anywhere; font-size: 9pt; }
.invoice-title { margin: 2mm 0 1mm; color: black; text-align: center; font-size: 20pt; line-height: 1.15; font-weight: bold; }
.invoice-reconstruction { margin: 2mm 0; padding: 2mm; border: 0.5pt solid #8a5a16; color: #673d00; font: 9pt/1.3 Arial, sans-serif; }
.invoice-recipient-row { display: flex; justify-content: space-between; gap: 8mm; min-height: 42mm; margin-top: 2mm; }
.invoice-recipient { max-width: 90mm; overflow-wrap: anywhere; font-size: 13pt; }
.invoice-meta { display: grid; grid-template-columns: auto auto; align-content: start; column-gap: 9mm; margin: 0; font-size: 12pt; }
.invoice-meta dt, .invoice-meta dd { margin: 0; }
.invoice-meta dd { font-weight: bold; }
.invoice-lines { width: 100%; border-collapse: collapse; table-layout: fixed; }
.invoice-col-description { width: 54.5%; }
.invoice-col-quantity { width: 7%; }
.invoice-col-unit { width: 8.5%; }
.invoice-col-price { width: 15%; }
.invoice-col-total { width: 15%; }
.invoice-lines th, .invoice-lines td { padding: 0.6mm 1mm; vertical-align: top; overflow-wrap: anywhere; text-align: left; }
.invoice-lines thead { border-bottom: 0.5pt solid #4d70e6; }
.invoice-lines tbody tr { border-bottom: 0.5pt solid #4d70e6; }
.invoice-lines .invoice-number { text-align: right; }
.invoice-totals { width: 50%; margin: 6mm 0 0 auto; border-top: 0.5pt solid #4d70e6; }
.invoice-totals > div { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; column-gap: 3mm; padding: 0.5mm 1mm; }
.invoice-totals > div span:nth-child(n+2) { text-align: right; white-space: nowrap; }
.invoice-grand-total { margin-top: 4mm; border-top: 0.5pt solid #4d70e6; border-bottom: 2pt double #4d70e6; }
.invoice-footer { margin-top: 10mm; text-align: center; }
.invoice-footer p { margin: 1mm 0; }
@media (max-width: 640px) {
  .invoice-print-preview { padding: 0; }
  .invoice-preview-toolbar { flex-wrap: wrap; }
}
@media print {
  .invoice-print-preview, .invoice-preview-window, .invoice-preview-scroll { display: block; position: static; width: auto; min-height: 0; padding: 0; overflow: visible; background: white; }
  .invoice-preview-toolbar { display: none; }
  .invoice-sheet { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; }
  .invoice-lines thead { display: table-header-group; }
  .invoice-lines tr, .invoice-totals { break-inside: avoid; }
}
</style>

<style>
@page invoice { size: A4; margin: 12mm 18mm; }
@media print {
  body.invoice-print-open #app { display: none !important; }
  body.invoice-print-open { background: white; }
}
</style>
