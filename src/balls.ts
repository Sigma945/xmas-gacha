// 扭蛋機裡的小球：簡易 2D 物理（重力、隨機氣流、撞牆、互撞）
// 座標以機器圓心為原點，單位 px、秒
export type Ball = { x: number, y: number, vx: number, vy: number }

// ponytail: 手調數值，要改手感只改這裡
const BALL_R = 17                        // 小球半徑（34px）
export const LIMIT = 76 - BALL_R         // 球心離圓心的最大距離（機器內徑 152px）
const GRAVITY = 900                      // 重力 px/s²
const KICK = 420                         // 一次氣流最多改變多少速度 px/s
const KICK_EVERY = 0.12                  // 攪動時每顆球平均幾秒被吹一次
const BOUNCE = 0.8                       // 撞擊反彈係數
const QUIET = 30                         // 撞擊速度低於此值就不反彈，球堆才不會一直彈
const DRAG = { agitate: 0.4, settle: 5 } // 每秒速度損失比例
const MAX_STEP = 1 / 120                 // 一步最多模擬幾秒；低幀率手機會拆成多步，手感才一致

// 靜止時的球堆位置（球心座標），由舊的 3×3 排列受重力落下求得
export const HOMES: [number, number][] = [[-39, -2], [-6, -7], [24, 9], [-51, 30], [-5, 27], [57, 16], [-26, 53], [8, 58], [39, 45]]

// 前進一幀（dt 秒）；agitate = true 時隨機往上吹，false 時只受重力落下
export function stepBalls(balls: Ball[], dt: number, agitate: boolean, rand = Math.random): void {
  if (dt > MAX_STEP) {
    const n = Math.ceil(dt / MAX_STEP)
    for (let k = 0; k < n; k++) stepBalls(balls, dt / n, agitate, rand)
    return
  }
  const drag = Math.max(0, 1 - (agitate ? DRAG.agitate : DRAG.settle) * dt)
  for (const b of balls) {
    if (agitate && rand() < dt / KICK_EVERY) {
      b.vx += (rand() * 2 - 1) * KICK
      b.vy -= (0.4 + rand() * 0.6) * KICK // 氣流偏向往上吹
    }
    b.vy += GRAVITY * dt
    b.vx *= drag
    b.vy *= drag
    b.x += b.vx * dt
    b.y += b.vy * dt
  }
  for (let pass = 0; pass < 4; pass++) { // 多解幾次，球堆才不會抖
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) collide(balls[i], balls[j])
    }
    for (const b of balls) hitWall(b) // 撞牆放在互撞之後，球才不會被擠出機器
  }
}

// 兩球互撞：等質量，先推開再交換法線方向的速度
function collide(a: Ball, b: Ball) {
  const dx = a.x - b.x, dy = a.y - b.y
  const d = Math.hypot(dx, dy)
  if (d === 0 || d >= BALL_R * 2) return
  const nx = dx / d, ny = dy / d
  const push = (BALL_R * 2 - d) / 2
  a.x += nx * push; a.y += ny * push
  b.x -= nx * push; b.y -= ny * push
  const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny
  if (vn >= 0) return
  const k = ((vn < -QUIET ? 1 + BOUNCE : 1) * vn) / 2
  a.vx -= k * nx; a.vy -= k * ny
  b.vx += k * nx; b.vy += k * ny
}

// 撞到機器內壁：推回圓內，沿法線反彈
function hitWall(b: Ball) {
  const d = Math.hypot(b.x, b.y)
  if (d <= LIMIT) return
  const nx = b.x / d, ny = b.y / d
  b.x = nx * LIMIT
  b.y = ny * LIMIT
  const vn = b.vx * nx + b.vy * ny
  if (vn <= 0) return
  const k = (vn > QUIET ? 1 + BOUNCE : 1) * vn
  b.vx -= k * nx
  b.vy -= k * ny
}
