// 抽籤 Worker 的純函式（不依賴 Workers 專屬型別：根目錄的 vue-tsc 會經由 tests/worker.test.ts 檢查這個檔案）

// 允許呼叫抽籤的網頁來源：正式網站和本機開發
export const ORIGINS = ['https://sigma945.github.io', 'http://localhost:5173', 'http://127.0.0.1:5181']

// 來源在允許清單內才加 CORS 標頭
export function cors(origin: string | null, headers = new Headers()) {
  if (origin && ORIGINS.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Vary', 'Origin')
  }
  return headers
}

// 回 JSON；錯誤回應也要帶 CORS 標頭，否則瀏覽器拿不到中文錯誤訊息
export function json(status: number, body: { ok: true } | { error: string }, origin: string | null): Response {
  return new Response(JSON.stringify(body), { status, headers: cors(origin, new Headers({ 'Content-Type': 'application/json; charset=utf-8' })) })
}

// 抽籤結果組成 Firestore REST documents:commit 的寫入內容
// base = projects/<專案>/databases/(default)/documents
// results、received 只能新建（不能覆寫）；最後把房間改成 drawn，房間要跟剛才讀到的版本一樣（避免同時被改回 open）
export function drawWrites(base: string, roomId: string, result: Record<string, string>, received: Record<string, string> | null, roomUpdateTime: string): object[] {
  const room = `${base}/rooms/${roomId}`
  const create = (path: string, fields: Record<string, string>) => ({
    update: { name: `${room}/${path}`, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])) },
    currentDocument: { exists: false },
  })
  return [
    ...Object.entries(result).map(([giver, receiverUid]) => create(`results/${giver}`, { receiverUid })),
    ...Object.entries(received ?? {}).map(([receiver, hint]) => create(`received/${receiver}`, { hint })),
    { update: { name: room, fields: { status: { stringValue: 'drawn' } } }, updateMask: { fieldPaths: ['status'] }, currentDocument: { updateTime: roomUpdateTime } },
  ]
}
