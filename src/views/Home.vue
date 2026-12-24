<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { errorText } from '../firebase'
import { createRoom, type Mode } from '../room'

const router = useRouter()
const form = reactive({ title: '聖誕交換禮物', budget: '500', date: '2026-12-25', nickname: '', mode: 'people' as Mode })
const busy = ref(false)
const error = ref('')

async function submit() {
  busy.value = true
  error.value = ''
  try {
    router.push(`/room/${await createRoom({ ...form, nickname: form.nickname.trim() })}`)
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="card" @submit.prevent="submit">
    <h2 class="text-lg font-bold">建立房間</h2>
    <label class="block">活動名稱<input v-model="form.title" class="field" required /></label>
    <label class="block">預算上限（元）<input v-model="form.budget" class="field" inputmode="numeric" required /></label>
    <label class="block">交換日期<input v-model="form.date" type="date" class="field" required /></label>
    <fieldset class="space-y-1">
      <legend>玩法</legend>
      <label class="block"><input v-model="form.mode" type="radio" value="people" /> 抽人：打開扭蛋看你要送誰</label>
      <label class="block"><input v-model="form.mode" type="radio" value="gift" /> 猜禮物：打開扭蛋看禮物的注音提示</label>
    </fieldset>
    <label class="block">你的暱稱<input v-model="form.nickname" class="field" maxlength="12" pattern=".*\S.*" required /></label>
    <button class="btn" :disabled="busy">建立</button>
    <p v-if="error" class="text-red-600">{{ error }}</p>
  </form>
</template>
