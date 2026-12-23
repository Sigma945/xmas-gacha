import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import Home from './views/Home.vue'
import Room from './views/Room.vue'
import './style.css'

const router = createRouter({
  history: createWebHashHistory(), // GitHub Pages 重新整理不會 404
  routes: [
    { path: '/', component: Home },
    { path: '/room/:id', component: Room, props: true },
  ],
})

createApp(App).use(router).mount('#app')
