<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import {
  collection, doc, onSnapshot,
  type DocumentReference, type DocumentSnapshot, type Query, type QuerySnapshot, type Unsubscribe,
} from 'firebase/firestore'
import { db, ensureUser, errorText } from '../firebase'
import * as api from '../room'
import type { Gift, Guess, Hint, Member, Received, Result, Room } from '../room'
import { HINT_PATTERN, deleteAt, isHint, judge, type Exclusion, type Verdict } from '../draw'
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
// 猜禮物模式
const myHint = ref<WithId<Hint> | null>(null)
const myGift = ref<WithId<Gift> | null>(null)
const hints = ref<WithId<Hint>[]>([]) // 主辦人抽籤前用來判斷誰填好了；揭曉後所有人都讀得到
const gifts = ref<WithId<Gift>[]>([]) // 揭曉後才讀得到
const myReceived = ref<WithId<Received> | null>(null)
const answer = ref('')
const hintDraft = ref('')
const giftDraft = ref('')
const saved = ref(false)

const status = computed(() => room.value?.status)
// 活動狀態：由 status 推出來，不另存欄位（舊房間也適用）
const phase = computed(() => (status.value === 'open' ? '邀請中' : status.value === 'revealed' ? '結束' : '進行中'))
const phaseBadge = { 邀請中: 'bg-emerald-100 text-emerald-700', 進行中: 'bg-amber-100 text-amber-700', 結束: 'bg-slate-200 text-slate-600' }
const fmt = (d: Date) => `${d.getMonth() + 1}/${d.getDate()} ${d.toTimeString().slice(0, 8)}` // 12/25 17:30:08
const roomGone = ref(false) // 房間不存在（揭曉 72 小時後被刪除，或連結有誤）
const isHost = computed(() => room.value?.hostUid === uid.value)
const isGift = computed(() => room.value?.mode === 'gift')
const hintIds = computed(() => new Set(hints.value.map((h) => h.id)))
const missing = computed(() => (isGift.value ? members.value.filter((m) => !hintIds.value.has(m.id)) : [])) // 還沒填禮物的人
const nameOf = (id?: string) => members.value.find((m) => m.id === id)?.nickname ?? '？'

const unsubs: Record<string, Unsubscribe> = {}
function watchRef(key: string, ref_: DocumentReference, apply: (s: DocumentSnapshot) => void): void
function watchRef(key: string, ref_: Query, apply: (s: QuerySnapshot) => void): void
function watchRef(key: string, ref_: DocumentReference | Query, apply: (s: DocumentSnapshot & QuerySnapshot) => void) {
  if (unsubs[key]) return
  const next = (s: DocumentSnapshot | QuerySnapshot) => {
    // 等伺服器確認寫入後才套用，否則接著訂閱的資料會被安全規則擋掉；
    // 本機快取的舊資料也不套用（狀態可能過期，例如已被踢出還顯示成員），等伺服器確認是最新的再顯示
    if (!s.metadata.hasPendingWrites && !s.metadata.fromCache) apply(s as DocumentSnapshot & QuerySnapshot)
  }
  const fail = (e: Error) => {
    delete unsubs[key] // 允許之後重新訂閱
    if (!roomGone.value) error.value = errorText(e) // 房間被刪除時其他訂閱也會失敗，保留「已刪除」的說明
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
    roomGone.value = !room.value
    if (!room.value) error.value = '找不到這個房間：揭曉超過 72 小時的房間會自動刪除，或是連結有誤。'
  })
  watchRef('me', path('members', user.uid), (s) => (me.value = one<Member>(s)))
}).catch((e) => (error.value = errorText(e)))

// 依身分與狀態訂閱資料，避免讀取規則不允許的內容
watch([status, me, isHost], () => {
  if (!room.value) return
  if (me.value || isHost.value) watchRef('members', list('members'), (s) => (members.value = many<Member>(s)))
  // 互斥名單：主辦人一直看得到；成員只在邀請中讀（抽完籤就不會再變，交換當天不多花讀取）
  if (isHost.value || (me.value && status.value === 'open')) watchRef('exclusions', list('exclusions'), (s) => (exclusions.value = many<Exclusion>(s)))
  if (isHost.value && isGift.value) watchRef('hints', list('hints'), (s) => (hints.value = many<Hint>(s)))
  if (!me.value) return
  if (isGift.value) {
    // 只在輸入框還空著時帶入已存的內容，不蓋掉正在輸入的字
    watchRef('myHint', path('hints', uid.value), (s) => { myHint.value = one<Hint>(s); hintDraft.value ||= myHint.value?.hint ?? '' })
    watchRef('myGift', path('gifts', uid.value), (s) => { myGift.value = one<Gift>(s); giftDraft.value ||= myGift.value?.name ?? '' })
  }
  if (status.value && ['drawn', 'guessing', 'revealed'].includes(status.value)) {
    // 猜禮物模式只看收到的提示，不讀自己的結果（規則也擋：揭曉前不知道要送給誰）
    if (isGift.value) watchRef('myReceived', path('received', uid.value), (s) => (myReceived.value = one<Received>(s)))
    else watchRef('myResult', path('results', uid.value), (s) => (myResult.value = one<Result>(s)))
  }
  if (status.value && ['guessing', 'revealed'].includes(status.value)) {
    watchRef('myGuess', path('guesses', uid.value), (s) => (myGuess.value = one<Guess>(s)))
  }
  if (status.value === 'revealed') {
    watchRef('results', list('results'), (s) => (results.value = many<Result>(s)))
    watchRef('guesses', list('guesses'), (s) => (guesses.value = many<Guess>(s)))
    if (isGift.value) {
      watchRef('hints', list('hints'), (s) => (hints.value = many<Hint>(s)))
      watchRef('gifts', list('gifts'), (s) => (gifts.value = many<Gift>(s)))
    }
  }
})
onUnmounted(() => Object.values(unsubs).forEach((off) => off()))

async function run(fn: () => Promise<unknown>) {
  busy.value = true
  error.value = ''
  try { await fn() } catch (e) { error.value = errorText(e) } finally { busy.value = false }
}
async function copyLink() {
  await navigator.clipboard.writeText(location.href)
  copied.value = true
}
const hasPair = (a: string, b: string) => exclusions.value.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))
// 兩邊都還是成員的互斥（已移除成員留下的不算）
const activeExclusions = computed(() => {
  const ids = new Set(members.value.map((m) => m.id))
  return exclusions.value.filter((x) => ids.has(x.a) && ids.has(x.b))
})
// 每人最多 1 組互斥（避免主辦人用互斥指定配對，抽籤 Worker 也會再檢查）
const paired = computed(() => new Set(activeExclusions.value.flatMap((x) => [x.a, x.b])))
function addPair() {
  const { a, b } = pair.value
  run(() => api.addExclusion(props.id, a, b))
  pair.value = { a: '', b: '' }
}
async function saveGift() {
  saved.value = false
  await run(() => api.saveGift(props.id, uid.value, hintDraft.value.trim(), giftDraft.value.trim()))
  saved.value = !error.value
}
function confirmReveal() {
  if (window.confirm('揭曉後就不能再猜了，確定嗎？')) run(() => api.reveal(props.id))
}

const isCorrect = (g: WithId<Guess>) => results.value.find((r) => r.id === g.giverUid)?.receiverUid === g.id
const winners = computed(() => guesses.value.filter(isCorrect).map((g) => nameOf(g.id)))
// 猜禮物模式揭曉：以送禮者查提示和禮物名稱，以收禮者查猜的答案
const hintOf = (giver: string) => hints.value.find((h) => h.id === giver)?.hint ?? '？'
const giftOf = (giver: string) => gifts.value.find((g) => g.id === giver)?.name ?? '？'
const answerOf = (receiver: string) => guesses.value.find((g) => g.id === receiver)?.answer
const myGiver = computed(() => results.value.find((r) => r.receiverUid === uid.value)?.id) // 誰送我
const myReceiver = computed(() => results.value.find((r) => r.id === uid.value)?.receiverUid) // 我要送給誰
type V = Verdict | 'none' // none：沒有猜
const verdictText: Record<V, string> = { hit: '🎯 猜中了！', close: '差一點！', miss: '沒猜中', none: '沒有猜' }
const verdictBadge: Record<V, string> = {
  hit: 'bg-emerald-100 text-emerald-700', close: 'bg-amber-100 text-amber-700', miss: 'bg-slate-200 text-slate-600', none: 'bg-slate-200 text-slate-600',
}
// 揭曉時禮物名稱要自己點開；記在 localStorage，重新整理不用再點，也不重播動畫
const answerKey = `answer:${props.id}`
const answerShown = ref((() => { try { return localStorage.getItem(answerKey) === '1' } catch { return false } })())
const justOpened = ref(false)
function showAnswer() {
  answerShown.value = justOpened.value = true
  try { localStorage.setItem(answerKey, '1') } catch { /* 只影響重新整理後要不要再點一次 */ }
}
const verdictKey = (receiver: string, giver: string): V => (answerOf(receiver) ? judge(answerOf(receiver), giftOf(giver)) : 'none')
const verdictOf = (receiver: string, giver: string) => verdictText[verdictKey(receiver, giver)]
// 「看大家猜的情況」：猜中的排前面，最上面一行總結誰猜中、誰差一點
const verdictOrder: V[] = ['hit', 'close', 'miss', 'none']
const giftRows = computed(() => results.value
  .map((r) => ({ ...r, v: verdictKey(r.receiverUid, r.id) }))
  .sort((a, b) => verdictOrder.indexOf(a.v) - verdictOrder.indexOf(b.v)))
const giftSummary = computed(() => (['hit', 'close'] as const)
  .map((v) => [v === 'hit' ? '🎯 猜中' : '差一點', giftRows.value.filter((r) => r.v === v).map((r) => nameOf(r.receiverUid)).join('、')])
  .filter(([, names]) => names)
  .map(([label, names]) => `${label}：${names}`)
  .join('　') || '沒有人猜中')
const riseDelay = (i: number) => ({ animationDelay: `${Math.round(Math.sqrt(Math.min(i, 8)) * 120)}ms` }) // 揭曉名單逐行出現，間隔遞減
</script>

<template>
  <p v-if="error" class="card text-red-600">{{ error }}</p>
  <p v-if="!room || me === undefined" v-show="!error" class="text-center text-white">讀取中…</p>

  <template v-else>
    <section class="card">
      <div class="flex items-start justify-between gap-2">
        <h2 class="text-lg font-bold">{{ room.title }}</h2>
        <span class="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold" :class="phaseBadge[phase]">{{ phase }}</span>
      </div>
      <p class="text-sm">預算 {{ room.budget }} 元・交換日 {{ room.date }}</p>
      <p v-if="status === 'revealed' && room.revealedAt" class="text-sm text-slate-500">
        結束時間 {{ fmt(room.revealedAt.toDate()) }}・{{ fmt(deleteAt(room.revealedAt.toDate())) }} 之後自動刪除
      </p>
      <!-- 抽籤後就不能加入，只在邀請中提供邀請連結 -->
      <button v-if="status === 'open'" class="btn-sub" @click="copyLink">{{ copied ? '已複製' : '複製邀請連結' }}</button>
      <p class="text-xs text-slate-500">請固定用同一個瀏覽器開啟，換瀏覽器會認不出你。</p>
    </section>

    <form v-if="!me && status === 'open'" class="card" @submit.prevent="run(() => api.join(id, uid, nickname.trim()))">
      <input v-model="nickname" class="field" placeholder="你的暱稱" maxlength="12" pattern=".*\S.*" required />
      <button class="btn" :disabled="busy">加入</button>
    </form>
    <p v-else-if="!me" class="card">這個房間已經抽籤，無法加入。如果你原本有加入，請用當時的瀏覽器開啟。</p>

    <form v-if="me && isGift && status === 'open'" class="card" @submit.prevent="saveGift" @input="saved = false">
      <h3 class="font-bold">我的禮物（抽籤前都可以改）</h3>
      <label class="block">禮物提示（注音）
        <input v-model="hintDraft" class="field" :pattern="HINT_PATTERN" maxlength="20" required placeholder="ㄎㄧㄓㄖㄕ" title="只能填注音符號（ㄅ～ㄩ）、聲調和半形空白" />
      </label>
      <p class="text-xs text-slate-500">用一句話形容你的禮物，每個字只寫第一個注音。例：可以裝熱水 → ㄎㄧㄓㄖㄕ</p>
      <!-- 輸入法常把 ㄧ 換成國字「一」，肉眼分不出來，直接提示 -->
      <p v-if="hintDraft.trim() && !isHint(hintDraft.trim())" class="text-sm text-red-600">只能填注音符號：ㄧ 不是國字「一」，空白要用半形</p>
      <label class="block">禮物名稱
        <input v-model="giftDraft" class="field" maxlength="20" pattern=".*\S.*" required placeholder="保溫杯" />
      </label>
      <p class="text-xs text-slate-500">揭曉前只有你看得到</p>
      <button class="btn" :disabled="busy">儲存</button>
      <p v-if="saved" class="text-sm text-emerald-700">已儲存</p>
    </form>

    <section v-if="me && status && ['drawn', 'guessing'].includes(status)" class="card">
      <Gacha v-if="isGift && myReceived" heading="你會收到的禮物提示" :name="myReceived.hint" note="猜猜看是什麼？" :storage-key="`opened:${id}`" />
      <Gacha v-else-if="!isGift && myResult" heading="你要送禮物給" :name="nameOf(myResult.receiverUid)" note="要保密喔！" :storage-key="`opened:${id}`" />
    </section>

    <section v-if="me && status === 'guessing'" class="card">
      <template v-if="isGift">
        <h3 class="font-bold">猜猜你會收到什麼？</h3>
        <p v-if="myGuess">你猜的是 <b>{{ myGuess.answer }}</b>，等主辦人揭曉。</p>
        <form v-else class="space-y-3" @submit.prevent="run(() => api.guessGift(id, uid, answer.trim()))">
          <input v-model="answer" class="field" maxlength="20" pattern=".*\S.*" required placeholder="例如：保溫瓶" />
          <button class="btn" :disabled="busy">送出（不能修改）</button>
        </form>
      </template>
      <template v-else>
        <h3 class="font-bold">猜猜誰送你禮物？</h3>
        <p v-if="myGuess">你猜的是 <b>{{ nameOf(myGuess.giverUid) }}</b>，等主辦人揭曉。</p>
        <form v-else class="space-y-3" @submit.prevent="run(() => api.guess(id, uid, picked))">
          <select v-model="picked" class="field" required>
            <option value="" disabled>選一個人</option>
            <option v-for="m in members.filter((x) => x.id !== uid)" :key="m.id" :value="m.id">{{ m.nickname }}</option>
          </select>
          <button class="btn" :disabled="busy">送出（不能修改）</button>
        </form>
      </template>
    </section>

    <section v-if="me && status === 'revealed'" class="card">
      <h3 class="font-bold">🎉 揭曉</h3>
      <template v-if="isGift">
        <!-- 先看自己的結果，大家的清單收在下面的按鈕裡 -->
        <div v-if="myGiver" class="rise space-y-1 rounded-xl bg-amber-50 p-4">
          <p class="text-sm text-slate-500">你收到的禮物（{{ nameOf(myGiver) }} 送的）</p>
          <p class="text-lg font-bold">{{ hintOf(myGiver) }} ＝ <span v-if="answerShown" class="inline-block" :class="{ 'answer-pop': justOpened }">{{ giftOf(myGiver) }}</span><template v-else>？</template></p>
          <p>你猜：{{ answerOf(uid) ?? '（沒有猜）' }}</p>
          <p v-if="answerShown" class="w-fit text-xl font-bold" :class="{ stamp: justOpened }">{{ verdictOf(uid, myGiver) }}</p>
          <button v-else class="btn" @click="showAnswer">點一下看答案</button>
        </div>
        <p v-if="myReceiver" class="rise font-bold" :style="riseDelay(1)">你要把禮物送給：{{ nameOf(myReceiver) }}</p>
        <details v-if="answerShown || !myGiver" class="group">
          <summary class="btn-sub block text-center">
            <span class="group-open:hidden">看大家猜的情況（{{ results.length }} 人）</span><span class="hidden group-open:inline">收起</span>
          </summary>
          <p class="rise mt-3 font-bold">{{ giftSummary }}</p>
          <ul class="mt-3 space-y-2">
            <li v-for="(r, i) in giftRows" :key="r.id" class="rise rounded-xl bg-slate-50 p-3" :style="riseDelay(i + 1)">
              <div class="flex items-start justify-between gap-2">
                <p class="text-sm text-slate-500">{{ nameOf(r.id) }} → {{ nameOf(r.receiverUid) }}</p>
                <span class="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold" :class="verdictBadge[r.v]">{{ verdictText[r.v] }}</span>
              </div>
              <p class="text-lg font-bold">{{ giftOf(r.id) }}</p>
              <p class="text-sm text-slate-500">{{ hintOf(r.id) }}{{ answerOf(r.receiverUid) ? ` ・ 猜「${answerOf(r.receiverUid)}」` : '' }}</p>
            </li>
          </ul>
        </details>
      </template>
      <template v-else>
        <ul class="space-y-1">
          <li v-for="(r, i) in results" :key="r.id" class="rise" :style="riseDelay(i)">{{ nameOf(r.id) }} → {{ nameOf(r.receiverUid) }}</li>
        </ul>
        <p class="rise font-bold" :style="riseDelay(results.length)">神偵探：{{ winners.length ? winners.join('、') : '沒有人猜中' }}</p>
      </template>
    </section>

    <section v-if="(me || isHost) && status !== 'revealed'" class="card">
      <h3 class="font-bold">參加者（{{ members.length }}）</h3>
      <TransitionGroup tag="ul" name="join" class="space-y-1">
        <li v-for="m in members" :key="m.id" class="flex justify-between">
          <span>{{ m.nickname }}<small v-if="m.id === uid">（你）</small><small v-if="isHost && isGift && !hintIds.has(m.id)" class="text-amber-600">還沒填禮物</small></span>
          <button v-if="isHost && status === 'open' && m.id !== uid" class="btn-sub" @click="run(() => api.kick(id, m.id, room?.mode))">移除</button>
        </li>
      </TransitionGroup>
      <p v-if="!isHost && status === 'open' && activeExclusions.length" class="text-sm">不能互抽：{{ activeExclusions.map((x) => `${nameOf(x.a)} ✕ ${nameOf(x.b)}`).join('、') }}</p>
    </section>

    <section v-if="isHost && status !== 'revealed'" class="card border-4 border-amber-400">
      <h3 class="font-bold">主辦人</h3>
      <template v-if="status === 'open'">
        <p class="text-sm">不能互抽的組合（情侶、室友；每人最多 1 組）</p>
        <div v-for="x in exclusions" :key="x.id" class="flex justify-between">
          <span>{{ nameOf(x.a) }} ✕ {{ nameOf(x.b) }}</span>
          <button class="btn-sub" @click="run(() => api.removeExclusion(id, x.id))">刪除</button>
        </div>
        <form class="flex gap-2" @submit.prevent="addPair">
          <select v-for="k in ['a', 'b']" :key="k" v-model="pair[k]" class="field" required>
            <option value="" disabled>選人</option>
            <option v-for="m in members" :key="m.id" :value="m.id" :disabled="paired.has(m.id)">{{ m.nickname }}</option>
          </select>
          <button class="btn-sub" :disabled="!pair.a || !pair.b || pair.a === pair.b || hasPair(pair.a, pair.b) || paired.has(pair.a) || paired.has(pair.b)">新增</button>
        </form>
        <button class="btn" :disabled="busy || members.length < 3 || missing.length > 0" @click="run(() => api.startDraw(id))">開始抽籤（至少 3 人）</button>
        <p v-if="missing.length" class="text-sm">還有 {{ missing.length }} 人沒填禮物</p>
      </template>
      <button v-else-if="status === 'locked'" class="btn" :disabled="busy" @click="run(() => api.setStatus(id, 'open'))">抽籤中斷了？解除鎖定</button>
      <template v-else-if="status === 'drawn'">
        <button class="btn" :disabled="busy" @click="run(() => api.setStatus(id, 'guessing'))">交換當天：開放猜測</button>
        <p v-if="isGift" class="text-sm">大家先猜，揭曉後再照名單交換禮物</p>
      </template>
      <button v-else class="btn" :disabled="busy" @click="confirmReveal">揭曉答案</button>
    </section>
  </template>
</template>
