<script setup>
defineProps({
  footerTitle: { type: String, default: "" },
  footerTextItems: { type: Array, default: () => [] },
  footerRightText: { type: String, default: "" },
});

</script>

<template>
  <footer
    class="bg-(--color-secondary) border-(--color-border) mt-2 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-xl border px-5 py-4">
    <h2 class="text-(--color-primary) text-lg font-semibold">{{ footerTitle }}</h2>
    <div class="flex flex-wrap items-center gap-3">
      <p
        v-for="(item, index) in footerTextItems"
        :key="index"
        class="text-(--color-surface) text-lg">
        {{ item }}
      </p>
      <!-- Vinkje of bliksempje --  -->
      <slot name="status" />
    </div>
    <p class="text-(--color-surface) text-lg">{{ footerRightText }}</p>
  </footer>
</template>

<style lang="scss" scoped></style>
