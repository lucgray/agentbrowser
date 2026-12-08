import { defineContentScript } from 'wxt/utils/define-content-script';

import '../extension/content/i18n.js';
import '../extension/ui/ac-tokens.css';
import '../extension/content/float-theme.css';
import '../extension/content/annotation.css';
import '../extension/content/brand.js';
import '../extension/content/plugin-bus.js';
import '../extension/content/float-guard.js';
import '../extension/content/annotation.js';
import '../extension/content/notes.js';
import '../extension/content/margin.js';

export default defineContentScript({
  matches: ['*://*/*'],
  runAt: 'document_idle',
  allFrames: true,
  main() {
    // Existing content features execute through the ordered imports above.
    // Future Vue/shadow-DOM islands should mount through WXT content script UI
    // instead of expanding these imperative scripts.
  },
});
