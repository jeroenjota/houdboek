<script setup>
defineProps({
  tableClass: { type: String, default: "" },
});
</script>

<template>
  <div class="data-table min-h-0 overflow-auto">
    <table class="w-full text-left text-sm" :class="tableClass">
      <slot />
    </table>
  </div>
</template>

<style scoped>
.data-table :deep(thead) {
  position: sticky;
  top: 0;
  z-index: 10;
  background-color: var(--color-table-background);
}
</style>
