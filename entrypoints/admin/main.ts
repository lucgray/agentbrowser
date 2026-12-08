import { createApp } from 'vue';
import '../../extension/content/i18n.js';
import './style.css';
import App from './App.vue';

// The admin console is served by the hub over plain http, so chrome.storage is
// unavailable. The shared runtime no-ops its storage init here; we persist the
// uiLanguage override in localStorage instead, keeping the same key and the
// same resolution chain (override > navigator detection) as every other surface.
interface I18nRuntime {
  setOverride(value: string): void;
}
const runtime = (globalThis as { MynaI18n?: I18nRuntime }).MynaI18n;
if (runtime) {
  const original = runtime.setOverride.bind(runtime);
  runtime.setOverride = (value: string) => {
    original(value);
    localStorage.setItem('uiLanguage', value === 'en' || value === 'zh' ? value : 'auto');
  };
  const stored = localStorage.getItem('uiLanguage');
  if (stored) runtime.setOverride(stored);
}

createApp(App).mount('#app');
