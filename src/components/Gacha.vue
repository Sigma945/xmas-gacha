<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ name: string, storageKey: string }>()
const read = () => { try { return localStorage.getItem(props.storageKey) === '1' } catch { return false } }
const step = ref<'idle' | 'spinning' | 'capsule' | 'open'>(read() ? 'open' : 'idle') // idle → spinning → capsule → open

function spin() {
  step.value = 'spinning'
  setTimeout(() => (step.value = 'capsule'), 1600)
}
function open() {
  step.value = 'open'
  try { localStorage.setItem(props.storageKey, '1') } catch { /* 只影響是否重播動畫 */ }
}
</script>

<template>
  <div class="flex flex-col items-center gap-4 text-center">
    <template v-if="step === 'open'">
      <p>你要送禮物給</p>
      <p class="pop text-4xl font-black text-red-600">🎁 {{ name }}</p>
      <p class="text-sm text-slate-500">要保密喔！</p>
    </template>

    <template v-else>
      <div :class="{ shake: step === 'spinning' }">
        <div class="relative h-40 w-40 overflow-hidden rounded-full border-4 border-red-600 bg-sky-50">
          <span v-for="i in 9" :key="i" class="ball" :class="{ tumble: step === 'spinning' }" :style="{
            left: `${18 + ((i - 1) % 3) * 38}px`,
            top: `${58 + Math.floor((i - 1) / 3) * 30}px`,
            background: ['#f87171', '#facc15', '#34d399'][i % 3],
            animationDelay: `${i * 60}ms`,
          }" />
        </div>
        <div class="mx-auto -mt-2 flex h-20 w-32 items-center justify-center rounded-b-2xl bg-red-600">
          <div class="knob" :class="{ turn: step === 'spinning' }" />
        </div>
      </div>
      <button v-if="step === 'capsule'" class="capsule drop" aria-label="打開扭蛋" @click="open" />
      <p v-if="step === 'capsule'">點扭蛋打開</p>
      <button v-else class="btn" :disabled="step === 'spinning'" @click="spin">轉動扭蛋</button>
    </template>
  </div>
</template>

<style scoped>
.ball { position: absolute; width: 34px; height: 34px; border-radius: 50%; }
.tumble { animation: tumble .4s ease-in-out infinite alternate; }
.shake { animation: shake .2s linear infinite; }
.knob { width: 44px; height: 12px; border-radius: 6px; background: white; }
.turn { animation: turn .8s linear 2; }
.capsule { width: 72px; height: 72px; border-radius: 50%; cursor: pointer; background: linear-gradient(#facc15 50%, #fff 50%); border: 3px solid #b45309; }
.drop { animation: drop .7s cubic-bezier(.3, 1.6, .5, 1); }
.pop { animation: pop .5s cubic-bezier(.3, 1.8, .5, 1); }
@keyframes tumble { to { transform: translate(8px, -36px); } }
@keyframes shake { 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
@keyframes turn { to { transform: rotate(360deg); } }
@keyframes drop { from { transform: translateY(-90px) scale(.3); opacity: 0; } }
@keyframes pop { from { transform: scale(.2); } }
</style>
