<script setup>
import { computed, inject, ref, watch } from "vue";
import { Building2 } from "@lucide/vue";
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
  updateCompanyDetails,
} = inject("bookkeeping");

const form = ref({ ...companyDetails.value });
const accountRoleForm = ref({
  vatAccountId: "",
  bankAccountId: "",
  fiscalYear: new Date().getFullYear(),
  invoiceStartNumber: 1,
  paymentTermDays: null,
  salesAccountIds: [],
});
const dirty = ref(false);
const saving = ref(false);
const accountRoleSettingsDirty = ref(false);
const accountRoleSettingsSaving = ref(false);
const readingLogo = ref(false);
const formError = ref("");
const accountRoleSettingsError = ref("");
const vatSettingsMismatch = computed(() => {
  const { inputVatAccountId, outputVatAccountId, configured } =
    accountRoleSettings.value;
  const accountForId = (id) =>
    ledgerAccounts.find((account) => String(account.id) === String(id));
  const hasVatSetting = Boolean(inputVatAccountId || outputVatAccountId);
  return inputVatAccountId !== outputVatAccountId ||
    (hasVatSetting && accountForId(inputVatAccountId)?.code !== "BTWX") ||
    (configured && !hasVatSetting);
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
        vatAccountId: settings.inputVatAccountId === settings.outputVatAccountId
          ? settings.inputVatAccountId
          : "",
        bankAccountId: settings.bankAccountId,
        fiscalYear: settings.fiscalYear,
        invoiceStartNumber: settings.invoiceStartNumber,
        paymentTermDays: settings.paymentTermDays,
        salesAccountIds: [...settings.salesAccountIds],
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
      salesAccountIds: [...saved.salesAccountIds],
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
    <header class="mb-2 flex shrink-0 flex-wrap items-end justify-between gap-4">
      <h1 class="text-2xl font-semibold tracking-[-1.1px]">Instellingen</h1>
    </header>

    <div class="min-h-0 flex-1 space-y-3 overflow-y-auto">
  <form
    class="grid grid-cols-1 gap-3 xl:grid-cols-5"
    @input="dirty = true"
    @submit.prevent="saveDetails">
    <section class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) col-span-1 rounded-xl border p-2">
      <div class="mb-2 flex items-center gap-3">
        <div>
          <h2 class="text-(--color-primary) text-base font-semibold">Bedrijf</h2>
        </div>
      </div>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="form-label sm:col-span-2">
          Bedrijfsnaam
          <input
            v-model.trim="form.bedrijfsnaam"
            class="form-input"
            maxlength="150"
            autocomplete="organization"
            required />
        </label>
        <label class="form-label sm:col-span-2">
          Contactpersoon
          <input
            v-model.trim="form.contactpersoon"
            class="form-input"
            maxlength="150"
            autocomplete="name" />
        </label>
        <label class="form-label">
          KvK-nummer
          <input
            v-model.trim="form.kvk_nummer"
            class="form-input"
            maxlength="20"
            inputmode="numeric" />
        </label>
        <label class="form-label">
          BTW-nummer
          <input
            v-model.trim="form.btw_nummer"
            class="form-input"
            maxlength="30" />
        </label>
      </div>
    </section>
    <section class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) col-span-1 rounded-xl border p-2">
      <h2 class="text-(--color-primary) mb-2 text-base font-semibold">Adres</h2>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="form-label sm:col-span-2">
          Straat
          <input
            v-model.trim="form.straat"
            class="form-input"
            maxlength="150"
            autocomplete="address-line1" />
        </label>
        <label class="form-label">
          Huisnummer
          <input
            v-model.trim="form.huisnummer"
            class="form-input"
            maxlength="20" />
        </label>
        <label class="form-label">
          Postcode
          <input
            v-model.trim="form.postcode"
            class="form-input"
            maxlength="16"
            autocomplete="postal-code" />
        </label>
        <label class="form-label">
          Plaats
          <input
            v-model.trim="form.plaats"
            class="form-input"
            maxlength="100"
            autocomplete="address-level2" />
        </label>
        <label class="form-label">
          Land
          <input
            v-model.trim="form.land"
            class="form-input"
            maxlength="100"
            autocomplete="country-name" />
        </label>
      </div>
    </section>


    <section class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) col-span-1 rounded-xl border p-2">
      <h2 class="text-(--color-primary) text-base font-semibold">Bedrijfslogo</h2>
      <p class="text-surface mt-1 text-xs">
        Logo voor facturen en rapportages. PNG, JPG of WebP, maximaal 1 MB.
      </p>
      <div class="mt-4 flex flex-wrap items-center gap-4">
        <div
          class="bg-(--color-input-bg) border-(--color-border) flex h-20 w-36 items-center justify-center overflow-hidden rounded-lg border p-2">
          <img
            v-if="form.bedrijfslogo"
            :src="form.bedrijfslogo"
            alt="Voorbeeld van het bedrijfslogo"
            class="max-h-full max-w-full object-contain" />
          <span v-else class="text-xs text-slate-400">Geen logo ingesteld</span>
        </div>
        <div class="flex items-center gap-2">
          <label
            class="hover:bg-(--color-hover) border-(--color-border) bg-(--color-input-bg) text-(--color-primary) inline-flex h-9 cursor-pointer items-center rounded-lg border px-3 text-xs font-medium">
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
            class="hover:bg-(--color-hover) text-surface h-9 rounded-lg px-3 text-xs font-medium"
            @click="
              form.bedrijfslogo = null;
              dirty = true;
            ">
            Verwijderen
          </button>
        </div>
      </div>
    </section>

    <section class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) col-span-2 rounded-xl border p-2">
      <h2 class="text-(--color-primary) mb-2 text-base font-semibold">Contact en bank</h2>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="form-label">
          IBAN
          <input
            v-model.trim="form.iban"
            class="form-input"
            maxlength="34"
            autocomplete="off"
            placeholder="NL00 BANK 0000 0000 00" />
        </label>
        <label class="form-label">
          Telefoon
          <input
            v-model.trim="form.telefoon"
            class="form-input"
            maxlength="30"
            type="tel"
            autocomplete="tel" />
        </label>
        <label class="form-label">
          E-mailadres
          <input
            v-model.trim="form.emailadres"
            class="form-input"
            maxlength="254"
            type="email"
            autocomplete="email" />
        </label>
        <label class="form-label">
          Website
          <input
            v-model.trim="form.website"
            class="form-input"
            maxlength="255"
            type="url"
            placeholder="https://" />
        </label>
      </div>
    <div class="flex items-center justify-center gap-4 xl:col-span-2">
      <p v-if="companyDetailsLoading" class="text-xs text-slate-400">
        Gegevens laden...
      </p>
      <span v-else></span>
      <button
        type="submit"
        class="primary-button text-(--color-surface) border-(--color-border) mt-6 h-10 rounded-lg border px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
        :disabled="saving || readingLogo || companyDetailsLoading">
        {{ saving ? "Opslaan..." : "Bedrijfsgegevens opslaan" }}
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

  <section
    class="text-(--color-surface) bg-(--color-secondary) border-(--color-border) col-span-1 rounded-xl border p-2">
    <div class="mb-2">
      <h2 class="text-(--color-primary) text-base font-semibold">Boekhoud instellingen</h2>
    </div>

    <form class="space-y-5" @input="accountRoleSettingsDirty = true" @submit.prevent="saveAccountRoleSettings">
      <div class="grid grid-cols-2 gap-4 sm:grid-cols-11">
        <label class="form-label">
          Boekjaar
          <input
            v-model.number="accountRoleForm.fiscalYear"
            class="form-input"
            type="number"
            min="2000"
            max="9999"
            step="1"
            required />
        </label>
        <label class="form-label">
          Startnummer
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
            max="65535"
            step="1"
            required />
        </label>
        <label class="form-label col-span-3">
          Standaard bankrekening
          <select v-model="accountRoleForm.bankAccountId" class="form-input">
            <option value="">Niet ingesteld</option>
            <option
              v-for="account in ledgerAccounts.filter((item) => item.category === 'BALANS')"
              :key="account.id"
              :value="String(account.id)">
              {{ account.code }} — {{ account.name }}
            </option>
          </select>
        </label>
        <label class="form-label col-span-3">
          Btw-verzamelrekening
          <select v-model="accountRoleForm.vatAccountId" class="form-input">
            <option value="">Niet ingesteld</option>
            <option
              v-for="account in ledgerAccounts.filter((item) => item.code === 'BTWX' && item.category === 'BALANS' && !item.externalRequired)"
              :key="account.id"
              :value="String(account.id)">
              {{ account.code }} — {{ account.name }}
            </option>
          </select>
        </label>
      </div>
      <p v-if="vatSettingsMismatch" class="text-xs text-[#a46e48]">
        Gebruik BTWX als btw-verzamelrekening voor inkoop en verkoop.
      </p>
      <p class="text-xs">
        Btw op inkoop en verkoop wordt op BTWX geboekt. Gebruik BTWV alleen voor
        de handmatige kwartaalafsluiting.
      </p>

      <fieldset>
        <h2 class="">
          Verkooprekeningen
        </h2>
        <div
          class="bg-(--color-input-bg) border-(--color-border) mt-3 grid max-h-64 grid-cols-1 gap-x-5 gap-y-2 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
          <label
            v-for="account in ledgerAccounts"
            :key="account.id"
            class="flex min-w-0 items-start gap-2 text-xs text-slate-600">
            <input
              v-model="accountRoleForm.salesAccountIds"
              type="checkbox"
              :value="String(account.id)"
              class="mt-0.5 accent-[#54735c]" />
            <span class="wrap-break-word min-w-0">
              {{ account.reknr }} · {{ account.code }} — {{ account.name }}
            </span>
          </label>
          <p v-if="!ledgerAccounts.length" class="text-xs text-slate-400">
            Er zijn geen grootboekrekeningen beschikbaar.
          </p>
        </div>
      </fieldset>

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
        <p v-if="accountRoleSettingsLoading" class="text-xs text-slate-400">
          Boekhoud instellingen laden...
        </p>
        <span v-else></span>
        <button
          type="submit"
          class="primary-button text-(--color-surface) border-(--color-border) h-10 rounded-lg border px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          :disabled="accountRoleSettingsSaving || accountRoleSettingsLoading || !ledgerAccounts.length">
          {{
            accountRoleSettingsSaving
              ? "Opslaan..."
              : "Boekhoud instellingen opslaan"
          }}
        </button>
      </div>
    </form>
  </section>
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

.form-input {
  min-height: 2.5rem;
}
</style>
