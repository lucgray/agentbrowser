import { defineContentScript } from 'wxt/utils/define-content-script';
import '../extension/content/i18n.js';
import './content-shared/content-ui.css';
import VideoAskIsland from './content-shared/VideoAskIsland.vue';
import { mountVueIsland } from './content-shared/vue-island';

export default defineContentScript({
  matches: ['*://*/*'],
  runAt: 'document_idle',
  allFrames: true,
  cssInjectionMode: 'ui',
  async main(ctx) {
    const ui = await mountVueIsland(ctx, 'myna-video-ask-ui', VideoAskIsland);
    document.addEventListener('fullscreenchange', () => {
      const host = document.fullscreenElement || document.body || document.documentElement;
      if (ui.shadowHost.parentNode !== host) host.appendChild(ui.shadowHost);
    });
  },
});
