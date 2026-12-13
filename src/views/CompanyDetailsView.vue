<script setup>
import { inject, ref, watch } from "vue";
import { Building2 } from "@lucide/vue";

const {
  companyDetails,
  companyDetailsLoading,
  companyDetailsLoadError,
  updateCompanyDetails,
} = inject("bookkeeping");

const form = ref({ ...companyDetails.value });
const dirty = ref(false);
const saving = ref(false);
const readingLogo = ref(false);
const formError = ref("");

watch(
  companyDetails,
  (details) => {
    if (!dirty.value) form.value = { ...details };
  },
  { immediate: true },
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
</script>

<template>
  <div class="mb-7">
    <p class="mb-1.5 text-[11px] font-medium text-slate-400">INSTELLINGEN</p>
    <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
      Bedrijfsgegevens
    </h1>
    <p class="mt-1 text-[13px] text-slate-500">
      Beheer de gegevens die bij deze boekhouding horen.
    </p>
  </div>

  <form
    class="space-y-5"
    @input="dirty = true"
    @submit.prevent="saveDetails">
    <section class="rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div class="mb-5 flex items-center gap-3">
        <span
          class="flex h-9 w-9 items-center justify-center rounded-lg bg-[#edf4ee] text-[#54735c]">
          <Building2 :size="17" />
        </span>
        <div>
          <h2 class="text-[13px] font-semibold">Bedrijf</h2>
          <p class="mt-0.5 text-[11px] text-slate-500">
            Naam en officiële registraties
          </p>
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

    <section class="rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <h2 class="text-[13px] font-semibold">Bedrijfslogo</h2>
      <p class="mt-1 text-[11px] text-slate-500">
        Logo voor facturen en rapportages. PNG, JPG of WebP, maximaal 1 MB.
      </p>
      <div class="mt-4 flex flex-wrap items-center gap-4">
        <div
          class="flex h-20 w-36 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-2">
          <img
            v-if="form.bedrijfslogo"
            :src="form.bedrijfslogo"
            alt="Voorbeeld van het bedrijfslogo"
            class="max-h-full max-w-full object-contain" />
          <span v-else class="text-[11px] text-slate-400">Geen logo ingesteld</span>
        </div>
        <div class="flex items-center gap-2">
          <label
            class="inline-flex h-9 cursor-pointer items-center rounded-lg border border-slate-200 px-3 text-[11px] font-medium text-slate-600 hover:bg-slate-50">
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
            class="h-9 rounded-lg px-3 text-[11px] font-medium text-slate-500 hover:bg-slate-50"
            @click="
              form.bedrijfslogo = null;
              dirty = true;
            ">
            Verwijderen
          </button>
        </div>
      </div>
    </section>

    <section class="rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <h2 class="mb-4 text-[13px] font-semibold">Contact en bank</h2>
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
    </section>

    <section class="rounded-xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <h2 class="mb-4 text-[13px] font-semibold">Adres</h2>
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

    <p
      v-if="companyDetailsLoadError"
      class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-[11px] font-medium text-[#a46e48]">
      Bedrijfsgegevens konden niet worden geladen:
      {{ companyDetailsLoadError }} Voer zo nodig migratie
      <code>002_bedrijfsgegevens.sql</code> uit.
    </p>
    <p
      v-if="formError"
      class="rounded-lg bg-[#fbf1e9] px-3 py-2 text-[11px] font-medium text-[#a46e48]">
      {{ formError }}
    </p>

    <div class="flex items-center justify-between gap-4">
      <p v-if="companyDetailsLoading" class="text-[11px] text-slate-400">
        Gegevens laden...
      </p>
      <span v-else></span>
      <button
        type="submit"
        class="primary-button h-10 rounded-lg px-4 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        :disabled="saving || readingLogo || companyDetailsLoading">
        {{ saving ? "Opslaan..." : "Bedrijfsgegevens opslaan" }}
      </button>
    </div>
  </form>
</template>
