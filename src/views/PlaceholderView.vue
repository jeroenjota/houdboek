<script setup>
import { inject } from "vue";
import {
  ArrowLeft,
  ArrowUpRight,
  CircleHelp,
  Settings,
} from "@lucide/vue";

const {
  activePage,
  navigate,
} = inject("bookkeeping");
</script>

<template>
  <div class="mb-7">
    <p class="mb-1.5 text-[11px] font-medium text-slate-400">
      HOUDBOEK
    </p>
    <h1 class="text-[27px] font-semibold tracking-[-1.1px]">
      {{ activePage }}
    </h1>
  </div>
  <section
    class="rounded-xl border border-slate-200/80 bg-white px-6 py-14 text-center">
    <span
      class="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#edf4ee] text-[#54735c]"
      ><component
        :is="
          activePage === 'Rapportages'
            ? ArrowUpRight
            : activePage === 'Instellingen'
              ? Settings
              : CircleHelp
        "
        :size="20"
    /></span>
    <h2 class="mt-4 text-[15px] font-semibold">
      {{ activePage }} komt eraan
    </h2>
    <p
      class="mx-auto mt-2 max-w-[370px] text-[12px] leading-relaxed text-slate-500">
      Dit onderdeel is nog niet ingericht in de eerste MVP. Je kunt wel
      alvast facturen maken en de demo-bankkoppeling bekijken.
    </p>
    <button
      class="primary-button mt-5 inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[11px] font-semibold text-white"
      @click="navigate('Overzicht')">
      <ArrowLeft :size="14" /> Terug naar overzicht
    </button>
  </section>
</template>
