import { createApp } from 'vue'
import { createPinia } from 'pinia'
import '@fontsource-variable/literata/wght.css'
import '@fontsource-variable/literata/wght-italic.css'
import 'vue-sonner/style.css'
import App from '@/app/App.vue'
import '@/styles/main.css'

createApp(App).use(createPinia()).mount('#app')
