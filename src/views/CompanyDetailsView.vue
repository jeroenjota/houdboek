<script setup>
import { computed, inject, ref, watch } from "vue";
import { Building2 } from "@lucide/vue";
import FiscalYearClosingPreviewModal from "../components/FiscalYearClosingPreviewModal.vue";
import FooterInfo from "../components/FooterInfo.vue";

const {
  accountRoleSettings,
  accountRoleSettingsLoading,
  accountRoleSettingsLoadError,
  companyDetails,
  companyDetailsLoading,
  companyDetailsLoadError,
  ledgerAccounts,
  updateAccountRoleSettings,
  carryForwardOpeningBalances,
  updateCompanyDetails,
  previewFiscalYearClosing,
  finalizeFiscalYear,
  reopenFiscalYear,
  ledgerEntries,
} = inject("bookkeeping");

const yearFinalized = computed(() =>
  ledgerEntries.value.some(
    (entry) => entry.number === `JAAR-${accountRoleSettings.value.fiscalYear}`,
  ),
);
const finalizing = ref(false);
const finalizeError = ref("");

async function toggleFinalized() {
  finalizing.value = true;
  finalizeError.value = "";
  try {
    const year = accountRoleSettings.value.fiscalYear;
    if (yearFinalized.value) await reopenFiscalYear(year);
    else {
      await finalizeFiscalYear(
        year,
        closingResultAccountId.value,
        closingPrivateAccountId.value,
      );
    }
  } catch (error) {
    finalizeError.value = error.message;
  } finally {
    finalizing.value = false;
  }
}

const form = ref({ ...companyDetails.value });
const accountRoleForm = ref({
  vatAccountId: "",
  bankAccountId: "",
  fiscalYear: new Date().getFullYear(),
  invoiceStartNumber: 1,
  paymentTermDays: null,
});
const dirty = ref(false);
const saving = ref(false);
const accountRoleSettingsDirty = ref(false);
const accountRoleSettingsSaving = ref(false);
const readingLogo = ref(false);
const formError = ref("");
const accountRoleSettingsError = ref("");
const closingResultAccountId = ref("");
const closingPrivateAccountId = ref("");
const closingPreview = ref(null);
const closingPreviewError = ref("");
const closingPreviewLoading = ref(false);
const showClosingPreviewModal = ref(false);
const carryingForward = ref(false);
const carryForwardError = ref("");
let closingPreviewVersion = 0;
const closingResultAccounts = computed(() =>
  ledgerAccounts.filter(
    (account) => account.category === "BALANS" && !account.externalRequired,
  ),
);
const closingResultAccount = computed(() =>
  ledgerAccounts.find(
    (account) => String(account.id) === String(closingResultAccountId.value),
  ),
);
const closingPrivateAccount = computed(() =>
  ledgerAccounts.find(
    (account) => String(account.id) === String(closingPrivateAccountId.value),
  ),
);
const closingAccountsMatch = computed(
  () =>
    closingResultAccountId.value &&
    closingResultAccountId.value === closingPrivateAccountId.value,
);

watch(
  [() => accountRoleSettings.value.fiscalYear, closingResultAccountId, closingPrivateAccountId],
  () => {
    closingPreviewVersion += 1;
    closingPreview.value = null;
    closingPreviewError.value = "";
    carryForwardError.value = "";
    closingPreviewLoading.value = false;
    showClosingPreviewModal.value = false;
  },
);

async function loadClosingPreview() {
  const version = ++closingPreviewVersion;
  closingPreviewLoading.value = true;
  closingPreview.value = null;
  closingPreviewError.value = "";
  try {
    const preview = await previewFiscalYearClosing(
      accountRoleSettings.value.fiscalYear,
      closingResultAccountId.value,
    );
    if (!preview.openingBalances.some(
      (opening) => opening.accountId === Number(closingPrivateAccountId.value),
    )) {
      throw new Error("De gekozen privérekening is geen beschikbare balansrekening.");
    }
    if (version === closingPreviewVersion) {
      closingPreview.value = preview;
      showClosingPreviewModal.value = true;
    }
  } catch (error) {
    if (version === closingPreviewVersion)
      closingPreviewError.value = error.message;
  } finally {
    if (version === closingPreviewVersion) closingPreviewLoading.value = false;
  }
}

async function saveNextYearOpeningBalances() {
  if (!closingPreview.value) return;
  carryingForward.value = true;
  carryForwardError.value = "";
  try {
    const saved = await carryForwardOpeningBalances(
      closingPreview.value.nextYear,
      closingResultAccountId.value,
    );
    if (saved) showClosingPreviewModal.value = false;
  } catch (error) {
    carryForwardError.value = error.message;
  } finally {
    carryingForward.value = false;
  }
}
const vatSettingsMismatch = computed(() => {
  const { inputVatAccountId, outputVatAccountId, configured } =
    accountRoleSettings.value;
  const accountForId = (id) =>
    ledgerAccounts.find((account) => String(account.id) === String(id));
  const hasVatSetting = Boolean(inputVatAccountId || outputVatAccountId);
  return (
    inputVatAccountId !== outputVatAccountId ||
    (hasVatSetting && accountForId(inputVatAccountId)?.code !== "BTWX") ||
    (configured && !hasVatSetting)
  );
});

watch(
  companyDetails,
  (details) => {
    if (!dirty.value) form.value = { ...details };
  },
  { immediate: true },
);

watch(
  accountRoleSettings,
  (settings) => {
    if (!accountRoleSettingsDirty.value) {
      accountRoleForm.value = {
        vatAccountId:
          settings.inputVatAccountId === settings.outputVatAccountId
            ? settings.inputVatAccountId
            : "",
        bankAccountId: settings.bankAccountId,
        fiscalYear: settings.fiscalYear,
        invoiceStartNumber: settings.invoiceStartNumber,
        paymentTermDays: settings.paymentTermDays,
      };
    }
  },
  { immediate: true, deep: true },
);

function selectLogo(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  formError.value = "";
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    formError.value = "Kies een PNG-, JPG- of WebP-afbeelding.";
    event.target.value = "";
    return;
  }
  if (file.size > 1024 * 1024) {
    formError.value = "Het logo mag maximaal 1 MB groot zijn.";
    event.target.value = "";
    return;
  }

  readingLogo.value = true;
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === "string") {
      form.value.bedrijfslogo = reader.result;
      dirty.value = true;
    } else {
      formError.value = "Het logo kon niet worden ingelezen.";
    }
    readingLogo.value = false;
  };
  reader.onerror = () => {
    formError.value = "Het logo kon niet worden ingelezen.";
    readingLogo.value = false;
  };
  reader.readAsDataURL(file);
  event.target.value = "";
}

async function saveDetails() {
  saving.value = true;
  formError.value = "";
  try {
    const saved = await updateCompanyDetails(form.value);
    form.value = { ...saved };
    dirty.value = false;
  } catch (error) {
    formError.value = error.message;
  } finally {
    saving.value = false;
  }
}

async function saveAccountRoleSettings() {
  accountRoleSettingsSaving.value = true;
  accountRoleSettingsError.value = "";
  try {
    const saved = await updateAccountRoleSettings({
      ...accountRoleForm.value,
      inputVatAccountId: accountRoleForm.value.vatAccountId,
      outputVatAccountId: accountRoleForm.value.vatAccountId,
    });
    accountRoleForm.value = {
      vatAccountId: saved.inputVatAccountId,
      bankAccountId: saved.bankAccountId,
      fiscalYear: saved.fiscalYear,
      invoiceStartNumber: saved.invoiceStartNumber,
      paymentTermDays: saved.paymentTermDays,
    };
    accountRoleSettingsDirty.value = false;
  } catch (error) {
    accountRoleSettingsError.value = error.message;
  } finally {
    accountRoleSettingsSaving.value = false;
  }
}
</script>

<template>
  <div class="flex h-[calc(100dvh-5.25rem)] min-h-0 flex-col">
    <header class="justify-left mb-2 flex shrink-0 flex-wrap items-end gap-4">
      <h1 class="text-2xl font-semibold tracking-[-1.1px]">
        Bedrijf en boekhouding
      </h1>
      <div class="flex items-center justify-center gap-4 xl:col-span-2">
        <p v-if="companyDetailsLoading" class="text-xs text-slate-400">
          Gegevens laden...
        </p>
        <span v-else></span>
      </div>
    </header>

    <div class="min-h-0 flex-1 space-y-2 overflow-y-auto">
      <form
        class="grid grid-cols-5 gap-3"
        @input="dirty = true"
        @submit.prevent="saveDetails">
        <section
          class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) col-span-2 rounded-xl border p-2">
          <div class="mb-2 flex items-center gap-3">
            <div>
              <h2 class="text-(--color-primary) text-base font-semibold">
                Adres
              </h2>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <label class="form-label form-label-inline">
              Naam
              <input
                v-model.trim="form.bedrijfsnaam"
                class="form-input"
                maxlength="150"
                placeholder="Bedrijfsnaam"
                autocomplete="organization"
                required />
            </label>
            <label class="form-label form-label-inline">
              Contactpersoon
              <input
                v-model.trim="form.contactpersoon"
                class="form-input"
                maxlength="150"
                placeholder="Contactpersoon"
                autocomplete="name" />
            </label>
          </div>
          <div
            class="col-span-2 mt-2 grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-1">
            <span class="text-sm font-medium">Straat</span>
            <div class="grid min-w-0 grid-cols-[minmax(0,1fr)_3.5rem]">
              <input
                v-model.trim="form.straat"
                class="form-input"
                maxlength="150"
                placeholder="Straatnaam"
                aria-label="Straatnaam"
                autocomplete="address-line1" />
              <input
                v-model.trim="form.huisnummer"
                class="form-input"
                maxlength="20"
                placeholder="Huisnummer"
                aria-label="Huisnummer"
                autocomplete="address-line2" />
            </div>
          </div>
          <div
            class="col-span-2 mt-2 grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-1">
            <span class="text-sm font-medium">Plaats</span>
            <div class="grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] gap-1">
              <input
                v-model.trim="form.postcode"
                class="form-input"
                maxlength="16"
                placeholder="Postcode"
                aria-label="Postcode"
                autocomplete="postal-code" />
              <input
                v-model.trim="form.plaats"
                class="form-input"
                maxlength="100"
                placeholder="Plaats"
                aria-label="Plaats"
                autocomplete="address-level2" />
            </div>
          </div>
        </section>
        <section
          class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) col-span-1 rounded-xl border p-2">
          <h2 class="text-(--color-primary) text-base font-semibold">
            Bedrijfslogo
          </h2>
          <p class="text-surface mt-1 text-xs">
            Logo voor facturen en rapportages. PNG, JPG of WebP, maximaal 1 MB.
          </p>
          <div class="justify-left mt-4 flex items-center gap-4">
            <div
              class="border-(--color-border) w-sm h-sm flex items-center justify-center overflow-hidden rounded-lg border bg-slate-300 p-2">
              <img
                v-if="form.bedrijfslogo"
                :src="form.bedrijfslogo"
                alt="Voorbeeld van het bedrijfslogo"
                class="object-stretch max-h-full max-w-full" />
              <span v-else class="text-primary text-sm"
                >Geen logo ingesteld</span
              >
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <label
                class="hover:bg-(--color-hover) border-(--color-border) inline-flex h-9 w-32 cursor-pointer items-center rounded-lg border px-3 font-medium">
                {{ readingLogo ? "Logo lezen..." : "Logo kiezen" }}
                <input
                  class="sr-only"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  :disabled="readingLogo"
                  @change="selectLogo" />
              </label>
              <button
                v-if="form.bedrijfslogo"
                type="button"
                class="hover:bg-(--color-hover) border-(--color-border) inline-flex h-9 w-32 cursor-pointer items-center rounded-lg border px-3 font-medium"
                @click="
                  form.bedrijfslogo = null;
                  dirty = true;
                ">
                Wis logo
              </button>
            </div>
          </div>
        </section>
        <section
          class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) col-span-2 rounded-xl border p-2">
          <h2 class="text-(--color-primary) mb-2 text-base font-semibold">
            Contact & info
          </h2>
          <div class="grid grid-cols-2 gap-2">
            <div class="col-span-2 grid min-w-0 grid-cols-2 gap-2">
              <div
                class="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] items-center gap-2">
                <span class="text-sm font-medium">Telefoon</span>
                <input
                  v-model.trim="form.telefoon"
                  class="form-input"
                  maxlength="100"
                  placeholder="Telefoon"
                  aria-label="Telefoon"
                  autocomplete="tel" />
              </div>
              <div
                class="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] items-center gap-2">
                <span class="text-sm font-medium">E-mail</span>
                <input
                  v-model.trim="form.emailadres"
                  class="form-input"
                  maxlength="100"
                  placeholder="E-mail"
                  aria-label="E-mail"
                  autocomplete="email" />
              </div>
            </div>
            <div class="col-span-2 grid min-w-0 grid-cols-2 gap-2">
              <div
                class="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] items-center gap-2">
                <span class="text-sm font-medium">Website</span>
                <input
                  v-model.trim="form.website"
                  class="form-input"
                  maxlength="100"
                  placeholder="Website"
                  aria-label="Website"
                  autocomplete="url" />
              </div>
              <div
                class="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] items-center gap-2">
                <span class="text-sm font-medium">IBAN</span>
                <input
                  v-model.trim="form.iban"
                  class="form-input"
                  maxlength="34"
                  placeholder="NL00 BANK 0000 0000 00"
                  aria-label="IBAN"
                  autocomplete="off" />
              </div>
            </div>

            <div class="col-span-2 grid min-w-0 grid-cols-2 gap-2">
              <div
                class="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] items-center gap-2">
                <span class="text-sm font-medium">KvK-nummer</span>
                <input
                  v-model.trim="form.kvk_nummer"
                  class="form-input"
                  maxlength="100"
                  placeholder="KvK-nummer"
                  aria-label="KvK-nummer"
                  autocomplete="off" />
              </div>
              <div
                class="grid min-w-0 grid-cols-[4rem_minmax(0,1fr)] items-center gap-2">
                <span class="text-sm font-medium">BTW-nummer</span>
                <input
                  v-model.trim="form.btw_nummer"
                  class="form-input"
                  maxlength="100"
                  placeholder="BTW-nummer"
                  aria-label="BTW-nummer"
                  autocomplete="off" />
              </div>
            </div>
            <div class=""></div>
            <button
              type="submit"
              class="primary-button hover:bg-(--color-hover) text-(--color-surface) border-(--color-border) mt-2 h-10 w-full rounded-lg border px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="saving || readingLogo || companyDetailsLoading">
              {{ saving ? "Opslaan..." : "Bedrijfsgegevens Opslaan" }}
            </button>
          </div>
        </section>

        <p
          v-if="companyDetailsLoadError"
          class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48] xl:col-span-2">
          Bedrijfsgegevens konden niet worden geladen:
          {{ companyDetailsLoadError }} Voer zo nodig migratie
          <code>002_bedrijfsgegevens.sql</code> uit.
        </p>
        <p
          v-if="formError"
          class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48] xl:col-span-2">
          {{ formError }}
        </p>
      </form>

      <div class="grid grid-cols-2 gap-3">
        <section
          class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) grid grid-cols-1 rounded-xl border p-2">
          <form
            class="space-y-2"
            @input="accountRoleSettingsDirty = true"
            @submit.prevent="saveAccountRoleSettings">
            <h2 class="text-(--color-primary) text-base font-semibold">
              Boekhoud instellingen
            </h2>
            <p v-if="vatSettingsMismatch" class="text-xs text-[#a46e48]">
              Gebruik BTWX als btw-verzamelrekening voor inkoop en verkoop.
            </p>
            <p
              v-if="accountRoleSettingsLoadError"
              class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48]">
              Boekhoudinstellingen konden niet worden geladen:
              {{ accountRoleSettingsLoadError }} Voer zo nodig migraties
              <code>006_boekhoudinstellingen.sql</code>,
              <code>011_bankrekening_en_extern_iban.sql</code> en daarna
              <code>013_factuurnummer_instellingen.sql</code> en
              <code>019_betaaltermijn.sql</code> uit.
            </p>
            <p
              v-if="accountRoleSettingsError"
              class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-xs font-medium text-[#a46e48]">
              {{ accountRoleSettingsError }}
            </p>
            <div class="flex items-center justify-center gap-4">
              <p
                v-if="accountRoleSettingsLoading"
                class="text-xs text-slate-400">
                Boekhoud instellingen laden...
              </p>
            </div>
            <div class="grid grid-cols-5 gap-4">
              <label class="form-label">
                Boekjaar
                <input
                  v-model.number="accountRoleForm.fiscalYear"
                  class="form-input"
                  type="number"
                  list="beschikbare-boekjaren"
                  min="2000"
                  max="9999"
                  step="1"
                  required />
                <datalist id="beschikbare-boekjaren">
                  <option
                    v-for="year in accountRoleSettings.fiscalYears"
                    :key="year"
                    :value="year" />
                </datalist>
              </label>
              <label class="form-label">
                Start factuurnr
                <input
                  v-model.number="accountRoleForm.invoiceStartNumber"
                  class="form-input"
                  type="number"
                  min="1"
                  max="999999999"
                  step="1"
                  required />
              </label>
              <label class="form-label">
                Betaaltermijn
                <input
                  v-model.number="accountRoleForm.paymentTermDays"
                  class="form-input"
                  type="number"
                  min="0"
                  max="365"
                  step="1"
                  required />
              </label>
              <label class="form-label">
                Bankrekening
                <select
                  v-model="accountRoleForm.bankAccountId"
                  class="form-input">
                  <option value="">Niet ingesteld</option>
                  <option
                    v-for="account in ledgerAccounts.filter(
                      (item) => item.category === 'BALANS',
                    )"
                    :key="account.id"
                    :value="String(account.id)">
                    {{ account.code }}
                  </option>
                </select>
              </label>
              <label class="form-label">
                Btw rekening
                <select
                  v-model="accountRoleForm.vatAccountId"
                  class="form-input">
                  <option value="">Niet ingesteld</option>
                  <option
                    v-for="account in ledgerAccounts.filter(
                      (item) =>
                        item.code === 'BTWX' &&
                        item.category === 'BALANS' &&
                        !item.externalRequired,
                    )"
                    :key="account.id"
                    :value="String(account.id)">
                    {{ account.code }}
                  </option>
                </select>
              </label>
              <div class="col-span-4 mt-4"></div>
              <div class="col-span-1">
                <button
                  type="submit"
                  class="primary-button hover:bg-(--color-hover) text-(--color-surface) border-(--color-border) mt-2 h-10 rounded-lg border px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
                  :disabled="
                    accountRoleSettingsSaving ||
                    accountRoleSettingsLoading ||
                    !ledgerAccounts.length
                  ">
                  {{ accountRoleSettingsSaving ? "Opslaan..." : "Opslaan" }}
                </button>
              </div>
            </div>
          </form>
        </section>

        <section
          class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) rounded-xl border p-3">
          <h2 class="text-(--color-primary) text-base font-semibold">
            Jaarafsluiting
          </h2>
          <p class="mt-2 text-xs">
            Maak eerst een proefbalans voor {{ accountRoleSettings.fiscalYear }}.
            Bij definitief maken worden resultaat en privésaldo per 31-12 naar
            de vermogensrekening geboekt.
          </p>
          <!-- <p class="mt-3 rounded-lg bg-[#fbf1e9] p-3 text-xs text-[#a46e48]">
            Het resultaat wordt in de voorgestelde beginbalans verwerkt op de
            vermogensrekening. Het privésaldo blijft op de privérekening staan;
            verreken dit zo nodig handmatig.
          </p> -->

          <div class="flex justify-between">
            <label class="form-label mt-3">
              Vermogensrekening voor resultaat
              <select v-model="closingResultAccountId" class="form-input">
                <option value="">Selecteer een rekening</option>
                <option
                  v-for="account in closingResultAccounts"
                  :key="account.id"
                  :value="String(account.id)">
                  {{ account.code }} — {{ account.name }}
                </option>
              </select>
            </label>
            <label class="form-label mt-3">
              Rekening voor privéboekingen
              <select v-model="closingPrivateAccountId" class="form-input">
                <option value="">Selecteer een rekening</option>
                <option
                  v-for="account in closingResultAccounts"
                  :key="account.id"
                  :value="String(account.id)">
                  {{ account.code }} — {{ account.name }}
                </option>
              </select>
            </label>
            <p v-if="closingAccountsMatch" role="alert" class="mt-2 text-xs text-[#a46e48]">
              Kies verschillende rekeningen voor eigen vermogen en privé.
            </p>
          </div>
          <button
            type="button"
            class="primary-button hover:bg-(--color-hover) text-(--color-surface) border-(--color-border) mt-2 h-10 rounded-lg border px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            :disabled="
              !closingResultAccountId ||
              !closingPrivateAccountId ||
              !closingResultAccount ||
              !closingPrivateAccount ||
              closingAccountsMatch ||
              closingPreviewLoading ||
              !accountRoleSettings.openingBalancesAvailable
            "
            @click="loadClosingPreview">
            {{
              closingPreviewLoading ? "Berekenen..." : "Proefbalans maken"
            }}
          </button>
          <button
            type="button"
            class="primary-button hover:bg-(--color-hover) text-(--color-surface) border-(--color-border) ml-2 mt-2 h-10 rounded-lg border px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            :disabled="
              finalizing ||
              (!yearFinalized &&
                (!closingResultAccount ||
                  !closingPrivateAccount ||
                  closingAccountsMatch ||
                  !accountRoleSettings.openingBalancesAvailable))
            "
            @click="toggleFinalized">
            {{
              yearFinalized
                ? "Definitief ongedaan maken"
                : "Jaarverslag definitief maken"
            }}
          </button>
          <p v-if="yearFinalized" class="mt-2 text-xs">
            Boekjaar {{ accountRoleSettings.fiscalYear }} is definitief. Wil je
            nog iets wijzigen, maak dit dan eerst ongedaan.
          </p>
          <p
            v-if="finalizeError"
            role="alert"
            class="mt-3 rounded-lg bg-[#fbf1e9] p-3 text-xs text-[#a46e48]">
            Niet gelukt: {{ finalizeError }}
          </p>
          <p
            v-if="!accountRoleSettings.openingBalancesAvailable"
            class="mt-2 text-xs">
            De beginstanden van dit boekjaar zijn niet beschikbaar.
          </p>
          <p
            v-if="closingPreviewError"
            role="alert"
            class="mt-3 rounded-lg bg-[#fbf1e9] p-3 text-xs text-[#a46e48]">
            Proefbalans niet mogelijk: {{ closingPreviewError }}
          </p>
          <p
            v-if="carryForwardError"
            role="alert"
            class="mt-3 rounded-lg bg-[#fbf1e9] p-3 text-xs text-[#a46e48]">
            Beginstanden niet overgenomen: {{ carryForwardError }}
          </p>
          <button
            v-if="closingPreview"
            type="button"
            class="primary-button hover:bg-(--color-hover) text-(--color-surface) border-(--color-border) mt-3 h-10 rounded-lg border px-4 text-xs font-semibold"
            @click="showClosingPreviewModal = true">
            Proefbalans bekijken
          </button>
        </section>
        <FiscalYearClosingPreviewModal
          v-if="showClosingPreviewModal && closingPreview && closingResultAccount && closingPrivateAccount"
          :preview="closingPreview"
          :result-account="closingResultAccount"
          :private-account="closingPrivateAccount"
          :saving-opening-balances="carryingForward"
          :opening-balance-save-error="carryForwardError"
          @close="showClosingPreviewModal = false"
          @carry-forward="saveNextYearOpeningBalances" />
      </div>
    </div>
    <FooterInfo
      footer-title="Instellingen"
      :footer-text-items="[]"
      footer-right-text="Bedrijfsgegevens en boekingsrekeningen" />
  </div>
</template>

<style scoped>
.form-label {
  display: grid;
  gap: 0.25rem;
  font-size: 0.875rem;
  font-weight: 500;
}

.form-label-inline {
  grid-template-columns: minmax(3rem, auto) minmax(0, 1fr);
  align-items: center;
  /* column-gap: 0.75rem; */
}

.form-input {
  min-height: 2.5rem;
}
</style>
