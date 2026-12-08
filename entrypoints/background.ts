import { defineBackground } from 'wxt/utils/define-background';
import '../extension/content/i18n.js';
import '../extension/background/sw.js';

export default defineBackground({
  type: 'module',
  main() {
    // The legacy system layer is imported above for the preview build. New
    // browser-facing behavior should move behind adapters in shared/adapters.
  },
});
