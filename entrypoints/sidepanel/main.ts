import { createApp } from 'vue';
import { createPinia } from 'pinia';
import '../../extension/content/i18n.js';
import '../../extension/ui/ac-tokens.css';
import './style.css';
import App from './App.vue';

createApp(App).use(createPinia()).mount('#app');
