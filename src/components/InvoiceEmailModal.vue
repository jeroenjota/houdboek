<script setup>
import { inject } from "vue";
import { Mail, X } from "@lucide/vue";

const {
  emailInvoice,
  money,
  sendInvoice,
  emailRecipient,
  emailSubject,
  emailMessage,
  emailAttachments,
  addEmailAttachments,
  emailReconstructionConfirmed,
  emailError,
  emailOutcomeUnknown,
  emailSending,
} = inject("bookkeeping");
</script>

<template>
<Transition name="modal">
  <div
    v-if="emailInvoice"
    class="modal-backdrop fixed inset-0 z-40 flex items-center justify-center p-4"
    @click.self="!emailSending && (emailInvoice = null)">
    <section
      class="modal-card max-w-115 bg-(--color-backdrop) max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-2xl p-6 shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-modal-title">
      <div class="mb-5 flex items-center justify-between">
        <div class="flex items-center gap-3">
          <span
            class="bg-(--color-icon-bg) text-(--color-icon) flex h-9 w-9 items-center justify-center rounded-xl">
            <Mail :size="17" />
          </span>
          <div>
            <h2 id="email-modal-title" class="text-lg font-semibold">
              Factuur mailen
            </h2>
            <p class="mt-1 text-xs text-slate-100">
              {{ emailInvoice.number }} · {{ money(emailInvoice.amount) }}
            </p>
          </div>
        </div>
        <button
          type="button"
          class="text-slate-100"
          aria-label="Sluiten"
          :disabled="emailSending"
          @click="emailInvoice = null">
          <X :size="17" />
        </button>
      </div>
      <form class="space-y-4" @submit.prevent="sendInvoice">
        <label class="form-label"
          >E-mailadres ontvanger<input
            v-model="emailRecipient"
            required
            type="email"
            :disabled="emailSending || emailOutcomeUnknown"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            placeholder="klant@bedrijf.nl"
        /></label>
        <label class="form-label">Onderwerp
          <input v-model="emailSubject" required maxlength="200" :disabled="emailSending || emailOutcomeUnknown"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)" />
        </label>
        <label class="form-label">Bericht
          <textarea v-model="emailMessage" required maxlength="10000" rows="7"
            :disabled="emailSending || emailOutcomeUnknown"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"></textarea>
        </label>
        <label class="form-label">Extra bijlagen
          <input type="file" multiple :disabled="emailSending || emailOutcomeUnknown"
            class="form-input bg-(--color-input-bg) border-(--color-border) text-(--color-primary)"
            @change="addEmailAttachments" />
        </label>
        <ul v-if="emailAttachments.length" class="space-y-1 text-xs">
          <li v-for="(file, index) in emailAttachments" :key="index" class="flex items-center justify-between gap-2">
            <span class="break-all">{{ file.name }} ({{ (file.size / 1_000_000).toLocaleString("nl-NL", { maximumFractionDigits: 2 }) }} MB)</span>
            <button type="button" class="shrink-0 underline" :disabled="emailSending || emailOutcomeUnknown"
              :aria-label="`Bijlage ${file.name} verwijderen`" @click="emailAttachments.splice(index, 1)">Verwijderen</button>
          </li>
        </ul>
        <p class="text-xs">Extra bijlagen: maximaal 100 bestanden en samen 25 MB. De SMTP-provider kan een lagere limiet hanteren.</p>
        <p class="text-xs">De browser downloadt de factuur-PDF vóór de verzending. Controleer of de download is toegestaan en bewaar het bestand. Een concept wordt na acceptatie door de SMTP-server openstaand.</p>
        <label v-if="emailInvoice.isReconstructed" class="flex items-start gap-2 text-xs">
          <input v-model="emailReconstructionConfirmed" type="checkbox" required :disabled="emailSending || emailOutcomeUnknown" />
          Ik begrijp dat dit een gereconstrueerd overzicht is en geen originele factuur.
        </label>
        <p v-if="emailError" role="alert" class="text-sm text-red-600">{{ emailError }}</p>
        <div class="border-(--color-border) flex justify-end gap-2 border-t pt-4">
          <button
            type="button"
            class="text-(--color-surface) border-(--color-border) hover:bg-(--color-hover) h-9 rounded-lg border px-3.5 text-xs font-medium"
            :disabled="emailSending"
            @click="emailInvoice = null">
            Annuleren
          </button>
          <button
            type="submit"
            class="primary-button text-(--color-surface) flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold"
            :disabled="emailSending || emailOutcomeUnknown">
            <Mail :size="14" />
            {{ emailSending ? "Verzenden..." : "Factuur verzenden" }}
          </button>
        </div>
      </form>
    </section>
  </div>
</Transition>
</template>
