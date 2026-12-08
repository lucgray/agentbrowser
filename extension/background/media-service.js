// Media background service: subtitle/download/learn operations behind the
// generic service_call boundary. Core video_ask remains a UI command because
// it must open the panel inside the user's click gesture.
import * as subtitle from './subtitle.js';
import { registerService } from './plugin-services.js';
import '../content/i18n.js';

const mediaDlTabs = new Map(); // download id -> {tabId,timer}
const learnChats = new Map(); // chatId -> {tabId}
let learnChatSeq = 0;
let hubSend = null;
let isHubConnected = () => false;
let startChat = null;
let getAdapter = () => null;
let hubBase = () => 'http://127.0.0.1:9010';

function wireHub(opts) {
  hubSend = opts.sendToHub;
  isHubConnected = opts.isHubConnected || isHubConnected;
  startChat = opts.startChat;
  getAdapter = opts.getAdapter || getAdapter;
  hubBase = opts.getHubHttpBase || hubBase;
}

function notifyDownload(tabId, ok, extra) {
  chrome.tabs
    .sendMessage(tabId, { target: 'video-ask', cmd: 'download_result', ok, ...extra })
    .catch((err) => console.warn('[agentbrowser] download_result delivery failed', err));
}

function download(tabId, args, sendResponse) {
  if (!args || !args.url || !/^https?:\/\//.test(args.url)) {
    sendResponse({ success: false, error: 'no tab/url' });
    return;
  }
  if (!isHubConnected()) {
    sendResponse({ success: false, error: 'hub not connected' });
    return;
  }
  const id = String(args.id || `dl-${tabId}-${Date.now()}`);
  const timer = setTimeout(() => {
    if (mediaDlTabs.delete(id)) notifyDownload(tabId, false, { error: 'download timed out' });
  }, 11 * 60 * 1000);
  mediaDlTabs.set(id, { tabId, timer });
  hubSend({ type: 'media_download', id, url: String(args.url) });
  sendResponse({ success: true, started: true });
}

function subtitleFetch(tabId, args, sendResponse) {
  subtitle
    .fetchDownload(tabId, String((args && args.kind) || 'subs'))
    .then(async (r) => {
      const url = 'data:application/octet-stream;charset=utf-8,' + encodeURIComponent(r.text);
      await chrome.downloads.download({ url, filename: r.filename, saveAs: false });
      sendResponse({ success: true, name: r.filename });
    })
    .catch((err) => sendResponse({ success: false, error: String((err && err.message) || err) }));
}

function learnCues(tabId, args, sendResponse) {
  subtitle.fetchSubs(tabId).then(
    (r) => sendResponse({ success: true, site: r.site, track: r.track, cues: r.cues }),
    (err) => sendResponse({ success: false, error: String((err && err.message) || err) })
  );
}

function learnAnalyze(tabId, args, sendResponse, sender) {
  if (!isHubConnected()) {
    sendResponse({ success: false, error: 'hub not connected' });
    return;
  }
  const kind = String((args && args.kind) || 'summary');
  const title = String((args && args.title) || (sender && sender.tab && sender.tab.title) || 'this video');
  const gather =
    kind === 'danmaku'
      ? subtitle.fetchDanmaku(tabId).then((r) => {
          const step = Math.max(1, Math.floor(r.entries.length / 350));
          const lines = r.entries
            .filter((_, i) => i % step === 0)
            .map((e) => `${Math.round(e.t)}s: ${e.text}`)
            .join('\n');
          return (
            globalThis.MynaI18n.t('prompt.danmakuSystem', { title, count: r.entries.length }) +
            globalThis.MynaI18n.t('prompt.danmakuAnalyze') +
            lines
          );
        })
      : subtitle.transcriptExcerpt(tabId).then((r) =>
          globalThis.MynaI18n.t('prompt.summarySystem', { title }) +
          globalThis.MynaI18n.t('prompt.summaryAnalyze') +
          r.text
        );
  gather
    .then((prompt) => {
      const chatId = `learn-${tabId}-${++learnChatSeq}`;
      learnChats.set(chatId, { tabId });
      startChat({
        type: 'chat',
        chatId,
        text: prompt,
        adapter: getAdapter() || undefined,
        context: {
          currentTab: {
            tabId,
            url: (sender && sender.tab && sender.tab.url) || '',
            title,
          },
        },
      });
      sendResponse({ success: true, started: true });
    })
    .catch((err) => sendResponse({ success: false, error: String((err && err.message) || err) }));
}

function onDownloadResult(payload) {
  const rec = mediaDlTabs.get(String(payload.id || ''));
  mediaDlTabs.delete(String(payload.id || ''));
  if (!rec) return false;
  clearTimeout(rec.timer);
  if (payload.ok && payload.dl) {
    const name = String(payload.file || '').split(/[\\/]/).pop() || 'video';
    chrome.downloads
      .download({ url: hubBase() + payload.dl, filename: name, saveAs: false })
      .then(() => notifyDownload(rec.tabId, true, { file: name }))
      .catch((err) => notifyDownload(rec.tabId, false, {
        error: `browser download failed: ${(err && err.message) || err}`,
      }));
  } else {
    notifyDownload(rec.tabId, !!payload.ok, { file: payload.file, error: payload.error });
  }
  return true;
}

function handleChatEvent(chatId, event) {
  const learn = learnChats.get(chatId);
  if (!learn) return false;
  chrome.tabs
    .sendMessage(learn.tabId, { target: 'video-ask', cmd: 'learn_event', event })
    .catch((err) => console.warn('[agentbrowser] learn event delivery failed', err));
  return true;
}

function onTabRemoved(tabId) {
  for (const [chatId, learn] of learnChats) {
    if (learn.tabId === tabId) learnChats.delete(chatId);
  }
}

export const mediaService = registerService('media', {
  requiresHub: false,
  wireHub,
  invoke: {
    download,
    subtitleFetch,
    learnCues,
    learnAnalyze,
  },
  onDownloadResult,
  handleChatEvent,
  onTabRemoved,
});
