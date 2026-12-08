import { defineContentScript } from 'wxt/utils/define-content-script';
import '../extension/content/i18n.js';
import './content-shared/content-ui.css';
import SelectionIsland from './content-shared/SelectionIsland.vue';
import { mountVueIsland } from './content-shared/vue-island';

export default defineContentScript({
  matches: ['*://*/*'],
  runAt: 'document_idle',
  allFrames: true,
  cssInjectionMode: 'ui',
  async main(ctx) {
    await mountVueIsland(ctx, 'myna-selection-ui', SelectionIsland);
  },
});
