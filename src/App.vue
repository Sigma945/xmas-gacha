<template>
  <div class="snow" aria-hidden="true" />
  <!-- relative：讓內容疊在固定定位的飄雪上面 -->
  <main class="relative mx-auto max-w-md space-y-4 p-4">
    <header class="relative mx-auto h-18 w-full max-w-[340px]">
      <!-- 紅緞帶布條：中間一段放標題，兩端往後折、剪成燕尾 -->
      <svg class="absolute inset-0 size-full drop-shadow-[0_2px_2px_rgb(0_0_0/0.25)]" viewBox="0 0 340 72" preserveAspectRatio="none" aria-hidden="true">
        <polygon class="fill-red-700" points="0,22 46,22 46,64 0,64 13,43" />
        <polygon class="fill-red-700" points="340,22 294,22 294,64 340,64 327,43" />
        <polygon class="fill-red-800" points="26,50 46,64 46,50" />
        <polygon class="fill-red-800" points="314,50 294,64 294,50" />
        <rect class="fill-red-600" x="26" y="8" width="288" height="42" />
        <line class="stroke-white/30" x1="26" x2="314" y1="13.5" y2="13.5" />
        <line class="stroke-white/30" x1="26" x2="314" y1="44.5" y2="44.5" />
      </svg>
      <h1 class="relative pt-2 text-center text-[22px] leading-[42px] font-bold text-white">聖誕扭蛋交換禮物</h1>
    </header>
    <RouterView :key="$route.path" />
  </main>
  <div class="snow-front" aria-hidden="true" />
</template>
