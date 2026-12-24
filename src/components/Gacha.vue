<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { HOMES, stepBalls } from '../balls'

// heading／name／note：打開後依序顯示的三行（抽人模式與猜禮物模式文字不同）
const props = defineProps<{ heading: string, name: string, note: string, storageKey: string }>()
const read = () => { try { return localStorage.getItem(props.storageKey) === '1' } catch { return false } }
const step = ref<'idle' | 'spinning' | 'capsule' | 'opening' | 'open'>(read() ? 'open' : 'idle') // idle → spinning → capsule → opening → open

const balls = ref(HOMES.map(([x, y]) => ({ x, y, vx: 0, vy: 0 })))
const AGITATE_MS = 1400 // 小球被吹動的時間；CSS 的機器搖晃（200ms × 7）和轉鈕（700ms × 2）也是 1400ms
const SETTLE_MS = 800   // 停止攪動後讓小球落下的時間，之後定住並掉出扭蛋
let raf = 0

function spin() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { step.value = 'capsule'; return } // 減少動態效果：不攪動，直接掉出扭蛋
  step.value = 'spinning'
  const start = performance.now()
  let last = start
  const tick = (now: number) => {
    // 切到背景分頁再回來時，dt 最多算 0.1 秒，避免一次補算太久
    stepBalls(balls.value, Math.min(Math.max(now - last, 0), 100) / 1000, now - start < AGITATE_MS)
    last = now
    if (now - start < AGITATE_MS + SETTLE_MS) raf = requestAnimationFrame(tick)
    else step.value = 'capsule'
  }
  raf = requestAnimationFrame(tick)
}
onBeforeUnmount(() => cancelAnimationFrame(raf))
function open() {
  step.value = 'open'
  try { localStorage.setItem(props.storageKey, '1') } catch { /* 只影響是否重播動畫 */ }
}
</script>

<template>
  <div class="flex min-h-90 flex-col items-center justify-center gap-4 text-center">
    <template v-if="step === 'open'">
      <p>{{ heading }}</p>
      <p class="pop text-4xl font-black text-red-600">🎁 {{ name }}</p>
      <p class="text-sm text-slate-500">{{ note }}</p>
    </template>

    <template v-else>
      <div :class="{ shake: step === 'spinning', 'fade-out': step === 'opening' }">
        <div class="relative h-40 w-40 overflow-hidden rounded-full border-4 border-red-600 bg-sky-50">
          <span v-for="(b, i) in balls" :key="i" class="ball" :style="{
            transform: `translate(${b.x}px, ${b.y}px)`,
            background: ['#f87171', '#facc15', '#34d399'][(i + 1) % 3],
          }" />
        </div>
        <div class="mx-auto -mt-2 flex h-20 w-32 items-center justify-center rounded-b-2xl bg-red-600">
          <div class="knob" :class="{ turn: step === 'spinning' }" />
        </div>
      </div>
      <template v-if="step === 'capsule' || step === 'opening'">
        <button class="capsule drop" :class="{ opening: step === 'opening' }" aria-label="打開扭蛋" :disabled="step === 'opening'" @click="step = 'opening'">
          <span class="half top" @animationend="open" />
          <span class="half bottom" />
        </button>
        <p :class="{ 'fade-out': step === 'opening' }">點扭蛋打開</p>
      </template>
      <button v-else class="btn" :disabled="step === 'spinning'" @click="spin">轉動扭蛋</button>
    </template>
  </div>
</template>

<style scoped>
.ball { position: absolute; left: calc(50% - 17px); top: calc(50% - 17px); width: 34px; height: 34px; border-radius: 50%; }
.shake { animation: shake 200ms linear 7; }
.knob { width: 44px; height: 12px; border-radius: 6px; background: white; }
.turn { animation: turn 700ms linear 2; }
.capsule { position: relative; width: 72px; height: 72px; cursor: pointer; transition: transform 160ms var(--motion-out); }
.capsule:active:not(:disabled) { transform: scale(0.95); }
.half { position: absolute; left: 0; width: 100%; height: 50%; border: 3px solid #b45309; }
.top { top: 0; border-radius: 36px 36px 0 0; border-bottom-width: 1.5px; background: #facc15; }
.bottom { bottom: 0; border-radius: 0 0 36px 36px; border-top-width: 1.5px; background: #fff; }
.opening .top { animation: split-top 400ms var(--motion-out) forwards; }
.opening .bottom { animation: split-bottom 400ms var(--motion-out) forwards; }
.fade-out { opacity: 0; transition: opacity 300ms var(--motion-out); }
.drop { animation: drop 500ms var(--motion-bounce); }
.pop { animation: pop 500ms var(--motion-bounce); }
@keyframes shake { 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
@keyframes turn { to { transform: rotate(360deg); } }
@keyframes drop { from { transform: translateY(-40px); opacity: 0; } }
@keyframes pop { from { transform: scale(.9); opacity: 0; } }
@keyframes split-top { to { transform: translate(-12px, -28px) rotate(-25deg); opacity: 0; } }
@keyframes split-bottom { to { transform: translate(10px, 16px) rotate(15deg); opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .drop, .pop { animation: fade 200ms ease; }
  .opening .top, .opening .bottom { animation-name: fade-out; }
}
@keyframes fade { from { opacity: 0; } }
@keyframes fade-out { to { opacity: 0; } }
</style>
