<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import {
  collection, doc, onSnapshot,
  type DocumentReference, type DocumentSnapshot, type Query, type QuerySnapshot, type Unsubscribe,
} from 'firebase/firestore'
import { db, ensureUser } from '../firebase'
import * as api from '../room'
import type { Guess, Member, Result, Room } from '../room'
import type { Exclusion } from '../draw'
import Gacha from '../components/Gacha.vue'

type WithId<T> = T & { id: string }

const props = defineProps<{ id: string }>()

const uid = ref('')
const room = ref<WithId<Room> | null>(null)
const me = ref<WithId<Member> | null | undefined>(undefined) // undefined=讀取中, null=尚未加入
const members = ref<WithId<Member>[]>([])
const exclusions = ref<WithId<Exclusion>[]>([])
const myResult = ref<WithId<Result> | null>(null)
const myGuess = ref<WithId<Guess> | null>(null)
const results = ref<WithId<Result>[]>([])
const guesses = ref<WithId<Guess>[]>([])
const nickname = ref('')
const picked = ref('')
const pair = ref({ a: '', b: '' })
const busy = ref(false)
const error = ref('')
const copied = ref(false)

const status = computed(() => room.value?.status)
const isHost = computed(() => room.value?.hostUid === uid.value)
const nameOf = (id: string) => members.value.find((m) => m.id === id)?.nickname ?? '？'

const unsubs: Record<string, Unsubscribe> = {}
function watchRef(key: string, ref_: DocumentReference, apply: (s: DocumentSnapshot) => void): void
function watchRef(key: string, ref_: Query, apply: (s: QuerySnapshot) => void): void
function watchRef(key: string, ref_: DocumentReference | Query, apply: (s: DocumentSnapshot & QuerySnapshot) => void) {
  if (unsubs[key]) return
  const next = (s: DocumentSnapshot | QuerySnapshot) => {
    // 等伺服器確認寫入後才套用，否則接著訂閱的資料會被安全規則擋掉
    if (!s.metadata.hasPendingWrites) apply(s as DocumentSnapshot & QuerySnapshot)
  }
  const fail = (e: Error) => {
    delete unsubs[key] // 允許之後重新訂閱
    error.value = e.message
  }
  const opts = { includeMetadataChanges: true }
  // onSnapshot 的多載不接受聯集型別，依種類分開呼叫
  unsubs[key] = ref_.type === 'document' ? onSnapshot(ref_, opts, next, fail) : onSnapshot(ref_, opts, next, fail)
}
const one = <T>(s: DocumentSnapshot) => (s.exists() ? { id: s.id, ...s.data() } as WithId<T> : null)
const many = <T>(s: QuerySnapshot) => s.docs.map((d) => ({ id: d.id, ...d.data() }) as WithId<T>)
const path = (...p: string[]) => doc(db, 'rooms', props.id, ...p)
const list = (name: string) => collection(db, 'rooms', props.id, name)

ensureUser().then((user) => {
  uid.value = user.uid
  watchRef('room', path(), (s) => {
    room.value = one<Room>(s)
    if (!room.value) error.value = '找不到這個房間'
  })
  watchRef('me', path('members', user.uid), (s) => (me.value = one<Member>(s)))
}).catch((e) => (error.value = e.message))

// 依身分與狀態訂閱資料，避免讀取規則不允許的內容
watch([status, me, isHost], () => {
  if (!room.value) return
  if (me.value || isHost.value) watchRef('members', list('members'), (s) => (members.value = many<Member>(s)))
  if (isHost.value) watchRef('exclusions', list('exclusions'), (s) => (exclusions.value = many<Exclusion>(s)))
  if (!me.value) return
  if (status.value && ['drawn', 'guessing', 'revealed'].includes(status.value)) {
    watchRef('myResult', path('results', uid.value), (s) => (myResult.value = one<Result>(s)))
  }
  if (status.value && ['guessing', 'revealed'].includes(status.value)) {
    watchRef('myGuess', path('guesses', uid.value), (s) => (myGuess.value = one<Guess>(s)))
  }
  if (status.value === 'revealed') {
    watchRef('results', list('results'), (s) => (results.value = many<Result>(s)))
    watchRef('guesses', list('guesses'), (s) => (guesses.value = many<Guess>(s)))
  }
})
onUnmounted(() => Object.values(unsubs).forEach((off) => off()))

async function run(fn: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try { await fn() } catch (e) { error.value = (e as Error).message } finally { busy.value = false }
}
async function copyLink() {
  await navigator.clipboard.writeText(location.href)
  copied.value = true
}
const hasPair = (a: string, b: string) => exclusions.value.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))
function addPair() {
  const { a, b } = pair.value
  run(() => api.addExclusion(props.id, a, b))
  pair.value = { a: '', b: '' }
}
function confirmReveal() {
  if (window.confirm('揭曉後就不能再猜了，確定嗎？')) run(() => api.setStatus(props.id, 'revealed'))
}

const isCorrect = (g: WithId<Guess>) => results.value.find((r) => r.id === g.giverUid)?.receiverUid === g.id
const winners = computed(() => guesses.value.filter(isCorrect).map((g) => nameOf(g.id)))
const riseDelay = (i: number) => ({ animationDelay: `${Math.round(Math.sqrt(Math.min(i, 8)) * 120)}ms` }) // 揭曉名單逐行出現，間隔遞減
</script>

<template>
  <p v-if="error" class="card text-red-600">{{ error }}</p>
  <p v-if="!room || me === undefined" class="text-center text-white">讀取中…</p>

  <template v-else>
    <section class="card">
      <h2 class="text-lg font-bold">{{ room.title }}</h2>
      <p class="text-sm">預算 {{ room.budget }} 元・交換日 {{ room.date }}</p>
      <button class="btn-sub" @click="copyLink">{{ copied ? '已複製' : '複製邀請連結' }}</button>
      <p class="text-xs text-slate-500">請固定用同一個瀏覽器開啟，換瀏覽器會認不出你。</p>
    </section>

    <form v-if="!me && status === 'open'" class="card" @submit.prevent="run(() => api.join(id, uid, nickname.trim()))">
      <input v-model="nickname" class="field" placeholder="你的暱稱" maxlength="12" pattern=".*\S.*" required />
      <button class="btn" :disabled="busy">加入</button>
    </form>
    <p v-else-if="!me" class="card">這個房間已經抽籤，無法加入。如果你原本有加入，請用當時的瀏覽器開啟。</p>

    <section v-if="me && status && ['drawn', 'guessing'].includes(status)" class="card">
      <Gacha v-if="myResult" :name="nameOf(myResult.receiverUid)" :storage-key="`opened:${id}`" />
    </section>

    <section v-if="me && status === 'guessing'" class="card">
      <h3 class="font-bold">猜猜誰送你禮物？</h3>
      <p v-if="myGuess">你猜的是 <b>{{ nameOf(myGuess.giverUid) }}</b>，等主辦人揭曉。</p>
      <form v-else class="space-y-3" @submit.prevent="run(() => api.guess(id, uid, picked))">
        <select v-model="picked" class="field" required>
          <option value="" disabled>選一個人</option>
          <option v-for="m in members.filter((x) => x.id !== uid)" :key="m.id" :value="m.id">{{ m.nickname }}</option>
        </select>
        <button class="btn" :disabled="busy">送出（不能修改）</button>
      </form>
    </section>

    <section v-if="me && status === 'revealed'" class="card">
      <h3 class="font-bold">🎉 揭曉</h3>
      <ul class="space-y-1">
        <li v-for="(r, i) in results" :key="r.id" class="rise" :style="riseDelay(i)">{{ nameOf(r.id) }} → {{ nameOf(r.receiverUid) }}</li>
      </ul>
      <p class="rise font-bold" :style="riseDelay(results.length)">神偵探：{{ winners.length ? winners.join('、') : '沒有人猜中' }}</p>
    </section>

    <section v-if="(me || isHost) && status !== 'revealed'" class="card">
      <h3 class="font-bold">參加者（{{ members.length }}）</h3>
      <TransitionGroup tag="ul" name="join" class="space-y-1">
        <li v-for="m in members" :key="m.id" class="flex justify-between">
          <span>{{ m.nickname }}<small v-if="m.id === uid">（你）</small></span>
          <button v-if="isHost && status === 'open' && m.id !== uid" class="btn-sub" @click="run(() => api.kick(id, m.id))">移除</button>
        </li>
      </TransitionGroup>
    </section>

    <section v-if="isHost && status !== 'revealed'" class="card border-4 border-amber-400">
      <h3 class="font-bold">主辦人</h3>
      <template v-if="status === 'open'">
        <p class="text-sm">不能互抽的組合（情侶、室友）</p>
        <div v-for="x in exclusions" :key="x.id" class="flex justify-between">
          <span>{{ nameOf(x.a) }} ✕ {{ nameOf(x.b) }}</span>
          <button class="btn-sub" @click="run(() => api.removeExclusion(id, x.id))">刪除</button>
        </div>
        <form class="flex gap-2" @submit.prevent="addPair">
          <select v-for="k in ['a', 'b']" :key="k" v-model="pair[k]" class="field" required>
            <option value="" disabled>選人</option>
            <option v-for="m in members" :key="m.id" :value="m.id">{{ m.nickname }}</option>
          </select>
          <button class="btn-sub" :disabled="!pair.a || !pair.b || pair.a === pair.b || hasPair(pair.a, pair.b)">新增</button>
        </form>
        <button class="btn" :disabled="busy || members.length < 3" @click="run(() => api.startDraw(id))">開始抽籤（至少 3 人）</button>
      </template>
      <button v-else-if="status === 'locked'" class="btn" :disabled="busy" @click="run(() => api.setStatus(id, 'open'))">抽籤中斷了？解除鎖定</button>
      <button v-else-if="status === 'drawn'" class="btn" :disabled="busy" @click="run(() => api.setStatus(id, 'guessing'))">交換當天：開放猜測</button>
      <button v-else class="btn" :disabled="busy" @click="confirmReveal">揭曉答案</button>
    </section>
  </template>
</template>
