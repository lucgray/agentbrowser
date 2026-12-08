<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { browser } from 'wxt/browser';
import {
  BookOpen, ClipboardCopy, Copy, Paintbrush, PenLine, Puzzle, Sparkles,
  Languages, MoreHorizontal, Square, Volume2, X,
} from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { t } from '../../shared/i18n';
import { ButtonGroup } from '@/components/ui/button-group';
import { MessageResponse } from '@/components/ai-elements/message';
import {
  compileElementContext,
  compileRangeContext,
  type SelectionContextPayload,
} from './selection-context';

type AnyObj = Record<string, any>;
type ToolbarAction = {
  plugin?: string;
  id: string;
  icon?: string;
  label: string;
  run: (...args: any[]) => any;
  kind?: 'palette' | 'input';
  colors?: Record<string, string>;
  get?: () => string | null;
};
type MenuEntry = ToolbarAction & { key: string; core?: boolean };
type PluginBus = {
  toolbarEnabled?: (id: string) => boolean;
  toolbarActions?: () => ToolbarAction[];
  has?: (id: string) => boolean;
  call?: (service: string, op: string, ...args: any[]) => any;
};
type FloatGuard = {
  foreignAtRect: (rect: AnyObj, pad?: number) => unknown;
  watchForeign: (rect: AnyObj, cb: () => void) => () => void;
};

const BTN_ID = 'agentbrowser-ask-btn';
const MENU_ID = 'agentbrowser-sel-menu';
const POP_ID = 'agentbrowser-sel-tr-pop';
const CHIP_ID = 'agentbrowser-sel-vocab-chip';
const VOCAB_KEY = 'abVocab';
const FLOAT_ASK_KEY = 'floatingAskEnabled';
const AUTO_SEL_KEY = 'autoSelectionEnabled';
const FLOAT_THEME_KEY = 'floatTheme';
const SPACE_TR_KEY = 'abSpaceTranslate';
const YIELD_KEY = 'abYieldForeign';
const FLOAT_THEMES = new Set(['frost', 'ink', 'paper']);
const HOST_TAG = 'myna-selection-ui';

const floatingAskEnabled = ref(true);
const autoSelectionEnabled = ref(true);
const floatTheme = ref('ink');
const spaceTrEnabled = ref(false);
const yieldForeign = ref(true);
const toolbarTick = ref(0);

const btnVisible = ref(false);
const btnRendered = ref(false);
const btnPos = ref({ left: 0, top: 0 });
const menuVisible = ref(false);
const menuPos = ref({ left: 0, top: 0 });
const menuEntries = ref<MenuEntry[]>([]);
const inputValues = ref<Record<string, string>>({});

const popVisible = ref(false);
const popPos = ref({ left: 0, top: 0 });
const popText = ref('');
const popTranslated = ref('');
const popTranslatedError = ref(false);
const popSpeaking = ref(false);
const popBusy = ref('');
const popExtra = ref<null | { mode: 'dict' | 'parse'; data: any; err?: string; annotated?: number | null }>(null);
const popMode = ref<'tr' | 'dict' | 'parse'>('tr');
const vocabSaved = ref<'unknown' | 'yes' | 'no' | 'adding'>('unknown');

const chipVisible = ref(false);
const chipPos = ref({ left: 0, top: 0 });
const chipWord = ref('');
const chipLabel = ref(t('sel.vocabChip'));

let currentSelectionContext: SelectionContextPayload | null = null;
let lastRightClickContext: SelectionContextPayload | null = null;
let lastRightClickElement: Element | null = null;
let foreignStop: (() => void) | null = null;
let lastSelBounds: DOMRect | null = null;
let lastAutoSentText = '';
let selectionStaged = false;
let suppressClearOnce = false;
let clearTimer: ReturnType<typeof setTimeout> | null = null;
let autoKeyTimer: ReturnType<typeof setTimeout> | null = null;
let spaceRun = 0;
let spaceTimer: ReturnType<typeof setTimeout> | null = null;
let mounted = true;

const plugins = () => (window as any).__abPlugins as PluginBus | undefined;
const guard = () => (window as any).__abFloatGuard as FloatGuard | undefined;
const popTitle = computed(() => t(popMode.value === 'dict' ? 'sel.dict' : popMode.value === 'parse' ? 'sel.parseShort' : 'sel.translate'));
const canDict = computed(() => isWordLike(popText.value));
const canParse = computed(() => popText.value.trim().length > 15);
const popExtraTitle = computed(() => t(popExtra.value?.mode === 'dict' ? 'sel.dict' : 'sel.parseShort'));

function logWarn(...args: unknown[]) {
  console.warn('[agentbrowser]', ...args);
}
function isContextValid() {
  return typeof browser !== 'undefined' && !!browser.runtime?.id;
}
function serviceCall(service: string, op: string, args: AnyObj = {}) {
  return browser.runtime.sendMessage({ target: 'sw', cmd: 'service_call', service, op, args }) as Promise<any>;
}
function roleColor(i: number) {
  const palette = ['#7c3aed', '#2563eb', '#0891b2', '#d97706', '#059669', '#be185d', '#dc2626', '#9333ea'];
  return palette[i % palette.length];
}
function isWordLike(text: string) {
  const t = String(text || '').trim();
  return t.length > 0 && t.length <= 60 && t.split(/\s+/).length <= 4 && !/[\n\r]/.test(t);
}
function insideOwnUi(e: Event) {
  return e.composedPath().some((node) => node instanceof HTMLElement && node.tagName.toLowerCase() === HOST_TAG);
}
function editableAt(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return null;
  if (el.isContentEditable) return el;
  const tag = String(el.tagName || '');
  if (tag === 'TEXTAREA') return el as HTMLTextAreaElement;
  if (tag === 'INPUT' && String((el as HTMLInputElement).type || '').toLowerCase() !== 'password') return el as HTMLInputElement;
  return null;
}

const barItems = computed(() => {
  toolbarTick.value;
  const P = plugins();
  const on = (id: string) => !P?.toolbarEnabled || P.toolbarEnabled(id);
  const items: Array<{ id: string; icon: any; label: string; run: (e?: MouseEvent) => any }> = [];
  if (on('core:ask')) items.push({ id: 'core:ask', icon: Sparkles, label: t('sw.menuAsk'), run: handleAskClick });
  if (on('core:translate')) items.push({ id: 'core:translate', icon: Languages, label: t('sel.translate'), run: handleTranslateClick });
  items.push({ id: 'core:more', icon: MoreHorizontal, label: t('sel.more'), run: toggleMoreMenu });
  return items;
});

function actionIcon(entry: MenuEntry) {
  if (entry.kind === 'palette') return Paintbrush;
  if (entry.kind === 'input') return PenLine;
  if (entry.id === 'copy') return ClipboardCopy;
  if (entry.id === 'speak') return Volume2;
  if (entry.id === 'dict') return BookOpen;
  if (entry.id === 'parse') return Puzzle;
  return Sparkles;
}

function buildMenuEntries() {
  const P = plugins();
  const on = (id: string) => !P?.toolbarEnabled || P.toolbarEnabled(id);
  const entries: MenuEntry[] = [];
  const core: MenuEntry[] = [
    { key: 'core:copy', id: 'copy', label: t('sel.copy'), run: () => handleCopyClick(), core: true },
    { key: 'core:speak', id: 'speak', label: t('sel.speak'), run: () => speakText(currentSelectionContext?.text || ''), core: true },
    { key: 'core:dict', id: 'dict', label: t('sel.dict'), run: () => openPopupWith('dict'), core: true },
    { key: 'core:parse', id: 'parse', label: t('sel.parse'), run: () => openPopupWith('parse'), core: true },
  ];
  for (const item of core) if (on(item.key)) entries.push(item);
  for (const action of P?.toolbarActions?.() || []) {
    const key = `${action.plugin}:${action.id}`;
    if (!on(key)) continue;
    entries.push({ ...action, key });
  }
  menuEntries.value = entries;
  inputValues.value = {};
}

async function vocabAdd(word: string) {
  const w = String(word || '').trim();
  if (!w) return false;
  try {
    const r = await browser.storage.local.get({ [VOCAB_KEY]: [] }) as AnyObj;
    const list = Array.isArray(r[VOCAB_KEY]) ? r[VOCAB_KEY] : [];
    const lower = w.toLowerCase();
    const rest = list.filter((entry: AnyObj) => String(entry?.w || '').toLowerCase() !== lower);
    rest.unshift({ w, host: location.host, ts: Date.now() });
    await browser.storage.local.set({ [VOCAB_KEY]: rest.slice(0, 500) });
    return true;
  } catch (err) {
    logWarn('vocab add failed', err);
    return false;
  }
}
async function vocabHas(word: string) {
  const w = String(word || '').trim().toLowerCase();
  if (!w) return false;
  try {
    const r = await browser.storage.local.get({ [VOCAB_KEY]: [] }) as AnyObj;
    return (Array.isArray(r[VOCAB_KEY]) ? r[VOCAB_KEY] : []).some((entry: AnyObj) => String(entry?.w || '').toLowerCase() === w);
  } catch (err) {
    logWarn('vocab read failed', err);
    return false;
  }
}
async function refreshVocabState() {
  if (!popExtra.value || popExtra.value.mode !== 'dict') return;
  vocabSaved.value = 'unknown';
  vocabSaved.value = await vocabHas(popText.value) ? 'yes' : 'no';
}
async function addPopVocab() {
  vocabSaved.value = 'adding';
  vocabSaved.value = await vocabAdd(popText.value) ? 'yes' : 'no';
}
async function addChipVocab() {
  const ok = await vocabAdd(chipWord.value);
  chipLabel.value = t(ok ? 'sel.vocabSaved' : 'sel.vocabFailed');
  setTimeout(() => { chipVisible.value = false; }, 1100);
}

function hideMoreMenu() {
  menuVisible.value = false;
}
function toggleMoreMenu() {
  if (!btnVisible.value) return;
  if (menuVisible.value) {
    hideMoreMenu();
    return;
  }
  buildMenuEntries();
  menuPos.value = { left: btnPos.value.left, top: btnPos.value.top + 34 };
  menuVisible.value = true;
}
function runMenuAction(entry: MenuEntry) {
  hideMoreMenu();
  entry.run();
}
function runMenuInput(entry: MenuEntry) {
  const text = String(inputValues.value[entry.key] || '').trim();
  if (!text) return;
  hideMoreMenu();
  entry.run(text, { selection: currentSelectionContext });
}
function runPalette(entry: MenuEntry, color: string) {
  entry.run(color);
  entry.get = () => color;
}

function disarmForeignWatcher() {
  if (foreignStop) foreignStop();
  foreignStop = null;
}
function hideButton() {
  hideMoreMenu();
  disarmForeignWatcher();
  btnVisible.value = false;
  setTimeout(() => {
    if (!btnVisible.value) btnRendered.value = false;
  }, 180);
}
function hideVocabChip() {
  chipVisible.value = false;
}
function hideTrPop() {
  hideVocabChip();
  popVisible.value = false;
  if (popSpeaking.value && window.speechSynthesis) {
    try { window.speechSynthesis.cancel(); } catch (err) { logWarn('speech cancel failed', err); }
  }
  popSpeaking.value = false;
  popBusy.value = '';
}

function barRectEstimate(left: number, top: number) {
  return { left: left - window.scrollX, top: top - window.scrollY, width: 150, height: 30 };
}
function probeRect(left: number, top: number) {
  const bar = barRectEstimate(left, top);
  const s = lastSelBounds;
  if (!s) return bar;
  const left2 = Math.min(bar.left, s.left);
  const top2 = Math.min(bar.top, s.top);
  const right2 = Math.max(bar.left + bar.width, s.right);
  const bottom2 = Math.max(bar.top + bar.height, s.bottom);
  return { left: left2, top: top2, width: right2 - left2, height: bottom2 - top2 };
}
function foreignBlocks(left: number, top: number) {
  if (!yieldForeign.value) return false;
  const g = guard();
  return !!g?.foreignAtRect?.(probeRect(left, top), 80);
}
function armForeignWatcher() {
  if (!yieldForeign.value) return;
  const g = guard();
  if (!g || foreignStop) return;
  const b = { left: btnPos.value.left - window.scrollX, top: btnPos.value.top - window.scrollY, right: btnPos.value.left - window.scrollX + 150, bottom: btnPos.value.top - window.scrollY + 30 };
  const s = lastSelBounds;
  const rect = s ? {
    left: Math.min(b.left, s.left),
    top: Math.min(b.top, s.top),
    right: Math.max(b.right, s.right),
    bottom: Math.max(b.bottom, s.bottom),
  } : b;
  foreignStop = g.watchForeign(rect, hideButton);
}

function showButtonAtSelection(selection: Selection) {
  if (!selection.rangeCount) return;
  try {
    const range = selection.getRangeAt(0);
    const rects = range.getClientRects();
    const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return;
    lastSelBounds = range.getBoundingClientRect();
    const btnWidth = 150;
    const btnHeight = 30;
    const maxLeft = window.innerWidth + window.scrollX - btnWidth - 16;
    const minLeft = window.scrollX + 16;
    const left = Math.max(minLeft, Math.min(rect.right + window.scrollX - 30, maxLeft));
    let top = rect.bottom + window.scrollY + 8;
    if (top + btnHeight > window.innerHeight + window.scrollY - 16) {
      const firstRect = rects[0] || rect;
      top = firstRect.top + window.scrollY - btnHeight - 8;
    }
    if (foreignBlocks(left, top)) return;
    btnPos.value = { left, top };
    btnRendered.value = true;
    requestAnimationFrame(() => {
      btnVisible.value = true;
      armForeignWatcher();
    });
  } catch (err) {
    logWarn('showButtonAtSelection failed', err);
    hideButton();
  }
}

function speakText(text: string) {
  if (!window.speechSynthesis || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = /[\u4e00-\u9fff]/.test(text) ? 'zh-CN' : 'en-US';
    window.speechSynthesis.speak(utterance);
  } catch (err) {
    logWarn('speech synthesis failed', err);
  }
}
function toggleSpeak() {
  if (!window.speechSynthesis) return;
  if (popSpeaking.value) {
    window.speechSynthesis.cancel();
    popSpeaking.value = false;
    return;
  }
  const text = popTranslated.value || popText.value;
  if (!text) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = /[\u4e00-\u9fff]/.test(text) ? 'zh-CN' : 'en-US';
    utterance.onend = utterance.onerror = () => { popSpeaking.value = false; };
    window.speechSynthesis.speak(utterance);
    popSpeaking.value = true;
  } catch (err) {
    logWarn('speech synthesis failed', err);
  }
}
function copyPopText() {
  navigator.clipboard.writeText(popTranslated.value || popText.value).catch((err) => logWarn('clipboard write failed', err));
}

async function analyzeAsk(mode: string, text: string) {
  return serviceCall('translate', 'analyze', { mode, text });
}
async function runDict() {
  if (popBusy.value) return;
  popBusy.value = 'dict';
  popExtra.value = null;
  try {
    const res = await analyzeAsk('dict', popText.value);
    popBusy.value = '';
    popExtra.value = res?.success && res.text
      ? { mode: 'dict', data: String(res.text) }
      : { mode: 'dict', data: null, err: t('sel.dictFailed', { error: res?.error || t('sel.errorUnknown') }) };
  } catch (err) {
    popBusy.value = '';
    popExtra.value = { mode: 'dict', data: null, err: t('sel.disconnected') };
    logWarn('dict analyze failed', err);
  }
  void refreshVocabState();
}
async function runParse() {
  if (popBusy.value) return;
  popBusy.value = 'parse';
  popExtra.value = null;
  try {
    const res = await analyzeAsk('parse', popText.value);
    popBusy.value = '';
    popExtra.value = res?.success && Array.isArray(res.segments) && res.segments.length
      ? { mode: 'parse', data: res.segments, annotated: null }
      : { mode: 'parse', data: null, err: t('sel.parseFailed', { error: res?.error || t('sel.parseNoSegments') }) };
  } catch (err) {
    popBusy.value = '';
    popExtra.value = { mode: 'parse', data: null, err: t('sel.disconnected') };
    logWarn('parse analyze failed', err);
  }
}
function annotateSegments() {
  const extra = popExtra.value;
  const api = (window as any).__abAnnotate;
  if (!extra || !Array.isArray(extra.data) || typeof api?.add !== 'function') {
    logWarn('annotate API unavailable');
    return;
  }
  let done = 0;
  extra.data.forEach((seg: AnyObj, i: number) => {
    const quote = String(seg?.text || '').trim();
    if (!quote) return;
    const result = api.add({
      quote,
      style: 'underline',
      comment: `${seg.role || t('sel.parseSegment', { index: 0 }).replace(/\d+/, '')}${seg.note ? ` — ${seg.note}` : ''}`,
      color: roleColor(i),
      author: 'agent',
    });
    if (result?.ok) done++;
  });
  extra.annotated = done;
}

function placeTrPop() {
  const anchor = btnVisible.value ? { left: btnPos.value.left - window.scrollX, bottom: btnPos.value.top - window.scrollY + 30, top: btnPos.value.top - window.scrollY } : null;
  const baseLeft = lastSelBounds
    ? lastSelBounds.left + window.scrollX
    : anchor ? anchor.left + window.scrollX : window.scrollX + 40;
  let top = anchor
    ? anchor.bottom + window.scrollY + 8
    : lastSelBounds ? lastSelBounds.bottom + window.scrollY + 8 : window.scrollY + 80;
  const maxH = Math.round(window.innerHeight * 0.62);
  if (top - window.scrollY + maxH > window.innerHeight - 12) {
    const above = (lastSelBounds ? lastSelBounds.top : anchor ? anchor.top : 200) + window.scrollY - 8 - Math.min(360, maxH);
    if (above > window.scrollY + 8) top = above;
  }
  const popW = Math.min(360, window.innerWidth - 32);
  popPos.value = {
    left: Math.max(window.scrollX + 12, Math.min(baseLeft, window.innerWidth + window.scrollX - popW - 16)),
    top,
  };
}
function resetPop(text: string, mode: 'tr' | 'dict' | 'parse', busy: string) {
  popText.value = String(text || '');
  popTranslated.value = '';
  popTranslatedError.value = false;
  popSpeaking.value = false;
  popBusy.value = busy;
  popExtra.value = null;
  popMode.value = mode;
  vocabSaved.value = 'unknown';
}
function showTrPop(text: string) {
  resetPop(text, 'tr', 'tr');
  placeTrPop();
  popVisible.value = true;
}
function openPopupWith(mode: 'dict' | 'parse') {
  if (!isContextValid() || !currentSelectionContext) return;
  resetPop(currentSelectionContext.text, mode, '');
  placeTrPop();
  popVisible.value = true;
  hideButton();
  if (mode === 'dict') void runDict();
  else void runParse();
}
async function handleTranslateClick(e?: MouseEvent) {
  e?.preventDefault();
  e?.stopPropagation();
  if (!isContextValid() || !currentSelectionContext) return;
  const text = currentSelectionContext.text;
  showTrPop(text);
  hideButton();
  try {
    const response = await serviceCall('translate', 'ask', { text });
    popBusy.value = '';
    if (response?.success && response.text) {
      popTranslated.value = String(response.text);
    } else {
      popTranslated.value = t('sel.translateFailed', { error: response?.error || t('sel.errorUnknown') });
      popTranslatedError.value = true;
    }
  } catch (err) {
    popBusy.value = '';
    popTranslated.value = t('sel.translateDisconnected');
    popTranslatedError.value = true;
    logWarn('translate service call failed', err);
  }
}
async function handleCopyClick(e?: MouseEvent) {
  e?.preventDefault();
  e?.stopPropagation();
  if (!currentSelectionContext) return;
  try {
    await navigator.clipboard.writeText(currentSelectionContext.text);
  } catch (err) {
    logWarn('clipboard write failed', err);
  }
  hideButton();
}
async function handleAskClick(e?: MouseEvent) {
  e?.preventDefault();
  e?.stopPropagation();
  if (!isContextValid() || !currentSelectionContext) return;
  const P = plugins();
  if (P?.has?.('ask')) {
    const result = P.call?.('ask', 'run', currentSelectionContext);
    if (result !== false) {
      suppressClearOnce = true;
      window.getSelection()?.removeAllRanges();
      hideButton();
      return;
    }
  }
  try {
    const response = await browser.runtime.sendMessage({
      target: 'sw',
      cmd: 'selection_ask',
      selection: currentSelectionContext,
    }) as AnyObj;
    if (response?.success) {
      selectionStaged = true;
      suppressClearOnce = true;
      window.getSelection()?.removeAllRanges();
      hideButton();
    }
  } catch (err) {
    logWarn('selection_ask send failed', err);
    hideButton();
  }
}

function autoDeliverSelection() {
  if (!autoSelectionEnabled.value || !isContextValid()) return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return;
  const payload = compileRangeContext(selection);
  if (!payload) return;
  const text = payload.text.trim();
  if (text.length < 3 || text === lastAutoSentText) return;
  lastAutoSentText = text;
  selectionStaged = true;
  browser.runtime.sendMessage({ target: 'sw', cmd: 'selection_auto', selection: payload })
    .catch((err) => logWarn('selection_auto send failed', err));
}
function handleSelectionChange() {
  if (!isContextValid()) return;
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    if (!isContextValid() || !selectionStaged) return;
    const selection = window.getSelection();
    const empty = !selection || selection.isCollapsed || !selection.toString().trim();
    if (!empty) return;
    if (suppressClearOnce) {
      suppressClearOnce = false;
      return;
    }
    selectionStaged = false;
    lastAutoSentText = '';
    browser.runtime.sendMessage({ target: 'sw', cmd: 'selection_clear' })
      .catch((err) => logWarn('selection_clear send failed', err));
  }, 120);
}
function handleMouseUp(e: MouseEvent) {
  if (!isContextValid() || insideOwnUi(e)) return;
  setTimeout(() => {
    if (!mounted || !isContextValid()) return;
    const selection = window.getSelection();
    if (!selection) return;
    const selectedText = selection.toString().trim();
    if (!selectedText || !floatingAskEnabled.value) {
      hideButton();
      return;
    }
    currentSelectionContext = compileRangeContext(selection);
    autoDeliverSelection();
    showButtonAtSelection(selection);
  }, 30);
}
function handleKeyUp(e: KeyboardEvent) {
  if (!isContextValid() || e.key === 'Escape') return;
  if (autoKeyTimer) clearTimeout(autoKeyTimer);
  autoKeyTimer = setTimeout(autoDeliverSelection, 350);
}
function replaceInputText(el: HTMLElement, text: string) {
  try {
    el.focus();
    if (el.isContentEditable) {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection?.removeAllRanges();
      selection?.addRange(range);
      if (!document.execCommand('insertText', false, text)) {
        el.innerText = text;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    } else {
      const input = el as HTMLInputElement | HTMLTextAreaElement;
      input.setSelectionRange(0, String(input.value || '').length);
      if (!document.execCommand('insertText', false, text)) {
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  } catch (err) {
    logWarn('input translate replace failed', err);
  }
}
async function translateInput(el: HTMLElement) {
  const raw = el.isContentEditable ? el.innerText : (el as HTMLInputElement | HTMLTextAreaElement).value;
  const text = String(raw || '').replace(/\s+$/, '');
  if (!text) return;
  try {
    const response = await serviceCall('translate', 'ask', { text });
    if (response?.success && response.text) replaceInputText(el, String(response.text));
    else logWarn('input translate failed', response?.error);
  } catch (err) {
    logWarn('input translate send failed', err);
  }
}
function handleKeyDown(e: KeyboardEvent) {
  if (!isContextValid()) return;
  if (e.key === 'Escape') {
    hideButton();
    hideTrPop();
    return;
  }
  if (e.code !== 'Space' || e.repeat || !spaceTrEnabled.value) return;
  const field = editableAt(e.target);
  if (!field) {
    spaceRun = 0;
    return;
  }
  spaceRun++;
  if (spaceTimer) clearTimeout(spaceTimer);
  spaceTimer = setTimeout(() => { spaceRun = 0; }, 800);
  if (spaceRun >= 3) {
    spaceRun = 0;
    e.preventDefault();
    void translateInput(field);
  }
}
function handleScroll() {
  if (!isContextValid()) return;
  hideButton();
  hideTrPop();
}
function handleMouseDown(e: MouseEvent) {
  if (!isContextValid()) return;
  const inside = insideOwnUi(e);
  if (!inside) {
    hideVocabChip();
    hideMoreMenu();
    if (popVisible.value) hideTrPop();
  }
  if (btnVisible.value && !inside) {
    setTimeout(() => {
      if (!isContextValid()) return;
      const selection = window.getSelection();
      if (!selection || !selection.toString().trim()) hideButton();
    }, 50);
  }
}
function handleContextMenu(e: MouseEvent) {
  if (!isContextValid()) return;
  const target = e.target as Element;
  lastRightClickElement = target;
  lastRightClickContext = compileElementContext(target);
  const selection = window.getSelection();
  const hasSelection = !!selection?.toString().trim();
  let contextData = lastRightClickContext;
  let isSelection = false;
  if (hasSelection && currentSelectionContext) {
    if (selection!.rangeCount) {
      try {
        const range = selection!.getRangeAt(0);
        if (range.intersectsNode(target) || target.contains(range.commonAncestorContainer)) {
          isSelection = true;
          contextData = currentSelectionContext;
        }
      } catch (err) {
        logWarn('selection/range check failed, using selection context', err);
        isSelection = true;
        contextData = currentSelectionContext;
      }
    } else {
      isSelection = true;
      contextData = currentSelectionContext;
    }
  }
  browser.runtime.sendMessage({
    target: 'sw',
    cmd: 'selection_context_cache',
    selection: contextData,
    isSelection,
  }).catch((err) => logWarn('selection_context_cache send failed', err));
}
function onPopupMouseUp() {
  setTimeout(() => {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return;
    const text = selection.toString().trim();
    if (!isWordLike(text)) return;
    chipWord.value = text;
    chipLabel.value = t('sel.vocabChip');
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    chipPos.value = { left: rect.left + window.scrollX, top: rect.bottom + window.scrollY + 4 };
    chipVisible.value = true;
  }, 10);
}
function runtimeMessage(message: any, _sender: any, sendResponse: (response: any) => void) {
  if (!message || message.type !== 'agentbrowser_get_selection_context') return undefined;
  const selection = window.getSelection();
  const hasSelection = !!selection?.toString().trim();
  let useSelection = false;
  if (hasSelection && currentSelectionContext) {
    if (selection!.rangeCount && lastRightClickElement) {
      try {
        const range = selection!.getRangeAt(0);
        useSelection = range.intersectsNode(lastRightClickElement) || lastRightClickElement.contains(range.commonAncestorContainer);
      } catch (err) {
        logWarn('range/right-click element check failed', err);
        useSelection = true;
      }
    } else useSelection = true;
  }
  const fresh = useSelection ? currentSelectionContext : compileRangeContext(selection) || lastRightClickContext;
  if (fresh) {
    sendResponse({ success: true, selection: fresh });
  } else {
    const pageText = ((document.body && document.body.innerText) || '').trim().slice(0, 3000);
    if (pageText) {
      sendResponse({
        success: true,
        selection: {
          text: pageText,
          contentType: 'text',
          surroundingBefore: '',
          surroundingAfter: '',
          parentHeading: '',
          semanticPath: 'page',
          codeBlock: null,
          tableBlock: null,
          pageUrl: window.location.href,
          pageTitle: document.title,
          isSelection: false,
          pageContext: true,
        },
      });
    } else sendResponse({ success: false });
  }
  return true;
}
function storageChanged(changes: AnyObj, area: string) {
  if (area !== 'local') return;
  if (FLOAT_ASK_KEY in changes) {
    floatingAskEnabled.value = changes[FLOAT_ASK_KEY].newValue !== false;
    if (!floatingAskEnabled.value) hideButton();
  }
  if (AUTO_SEL_KEY in changes) autoSelectionEnabled.value = changes[AUTO_SEL_KEY].newValue !== false;
  if (SPACE_TR_KEY in changes) spaceTrEnabled.value = changes[SPACE_TR_KEY].newValue === true;
  if (YIELD_KEY in changes) yieldForeign.value = changes[YIELD_KEY].newValue !== false;
  if (FLOAT_THEME_KEY in changes) {
    const v = String(changes[FLOAT_THEME_KEY].newValue || 'ink');
    floatTheme.value = FLOAT_THEMES.has(v) ? v : 'ink';
  }
  if ('pluginToolbar' in changes) toolbarTick.value++;
}

onMounted(() => {
  if (isContextValid()) {
    browser.storage.local.get({
      [FLOAT_ASK_KEY]: true,
      [AUTO_SEL_KEY]: true,
      [FLOAT_THEME_KEY]: 'ink',
      [SPACE_TR_KEY]: false,
      [YIELD_KEY]: true,
    }).then((r: AnyObj) => {
      floatingAskEnabled.value = r[FLOAT_ASK_KEY] !== false;
      autoSelectionEnabled.value = r[AUTO_SEL_KEY] !== false;
      const theme = String(r[FLOAT_THEME_KEY] || 'ink');
      floatTheme.value = FLOAT_THEMES.has(theme) ? theme : 'ink';
      spaceTrEnabled.value = r[SPACE_TR_KEY] === true;
      yieldForeign.value = r[YIELD_KEY] !== false;
    }).catch((err) => logWarn('floating-ask setting read failed', err));
    browser.storage.onChanged.addListener(storageChanged);
    browser.runtime.onMessage.addListener(runtimeMessage);
  }
  document.addEventListener('selectionchange', handleSelectionChange);
  document.addEventListener('mouseup', handleMouseUp);
  document.addEventListener('keydown', handleKeyDown);
  document.addEventListener('keyup', handleKeyUp);
  document.addEventListener('mousedown', handleMouseDown);
  document.addEventListener('contextmenu', handleContextMenu, true);
  window.addEventListener('scroll', handleScroll, { passive: true });
});

onUnmounted(() => {
  mounted = false;
  document.removeEventListener('selectionchange', handleSelectionChange);
  document.removeEventListener('mouseup', handleMouseUp);
  document.removeEventListener('keydown', handleKeyDown);
  document.removeEventListener('keyup', handleKeyUp);
  document.removeEventListener('mousedown', handleMouseDown);
  document.removeEventListener('contextmenu', handleContextMenu, true);
  window.removeEventListener('scroll', handleScroll);
  if (isContextValid()) {
    browser.storage.onChanged.removeListener(storageChanged);
    browser.runtime.onMessage.removeListener(runtimeMessage);
  }
  disarmForeignWatcher();
  if (clearTimer) clearTimeout(clearTimer);
  if (autoKeyTimer) clearTimeout(autoKeyTimer);
  if (spaceTimer) clearTimeout(spaceTimer);
});
</script>

<template>
  <div
    v-if="btnRendered"
    :id="BTN_ID"
    class="myna-floating"
    :class="{ 'is-open': btnVisible }"
    :style="{ left: `${btnPos.left}px`, top: `${btnPos.top}px` }"
  >
    <div class="myna-toolbar-shell" :data-abtheme="floatTheme">
      <ButtonGroup>
        <Button
          v-for="item in barItems"
          :key="item.id"
          type="button"
          variant="ghost"
          size="sm"
          class="h-8 rounded-lg px-2.5 text-xs"
          @mousedown.prevent
          @click="item.run"
        >
          <component :is="item.icon" :size="13" />
          <span v-if="item.id !== 'core:more'">{{ item.label }}</span>
          <span v-else class="sr-only">{{ item.label }}</span>
        </Button>
      </ButtonGroup>
    </div>
  </div>

  <div
    v-if="menuVisible"
    :id="MENU_ID"
    class="myna-menu"
    :data-abtheme="floatTheme"
    :style="{ left: `${menuPos.left}px`, top: `${menuPos.top}px` }"
  >
    <div class="myna-menu-label">{{ t('sel.actions') }}</div>
    <template v-for="entry in menuEntries" :key="entry.key">
      <div v-if="entry.kind === 'palette'" class="myna-palette-row">
        <component :is="actionIcon(entry)" :size="14" />
        <span>{{ entry.label }}</span>
        <button
          v-for="(hex, color) in entry.colors || {}"
          :key="color"
          type="button"
          class="myna-swatch"
          :class="{ 'is-selected': entry.get?.() === color }"
          :style="{ background: hex }"
          :title="String(color)"
          @mousedown.prevent
          @click.stop.prevent="runPalette(entry, String(color))"
        />
      </div>
      <div v-else-if="entry.kind === 'input'" class="myna-menu-input">
        <component :is="actionIcon(entry)" :size="14" />
        <input
          v-model="inputValues[entry.key]"
          type="text"
          :placeholder="entry.label"
          @mousedown.stop
          @keydown.stop.enter.prevent="runMenuInput(entry)"
        >
      </div>
      <Button
        v-else
        type="button"
        variant="ghost"
        size="sm"
        class="myna-menu-item"
        @mousedown.prevent
        @click.stop.prevent="runMenuAction(entry)"
      >
        <component :is="actionIcon(entry)" :size="14" />
        <span>{{ entry.label }}</span>
      </Button>
    </template>
  </div>

  <Button
    v-if="chipVisible"
    :id="CHIP_ID"
    type="button"
    size="sm"
    class="myna-vocab-chip h-7 rounded-full px-3 text-xs shadow-lg"
    :style="{ left: `${chipPos.left}px`, top: `${chipPos.top}px` }"
    @mousedown.prevent
    @click.stop.prevent="addChipVocab"
  >
    {{ chipLabel }}
  </Button>

  <div
    v-if="popVisible"
    :id="POP_ID"
    class="myna-card"
    :data-abtheme="floatTheme"
    :style="{ left: `${popPos.left}px`, top: `${popPos.top}px` }"
    @mouseup="onPopupMouseUp"
  >
    <div class="myna-card-header">
      <span class="myna-card-title">{{ popTitle }}</span>
      <Button type="button" variant="ghost" size="icon-xs" :title="t('sel.close')" @click.stop.prevent="hideTrPop">
        <X :size="14" />
      </Button>
    </div>
    <div class="myna-card-body">
      <div class="myna-source-text">{{ popText }}</div>
      <div v-if="popMode === 'tr'" class="myna-result-text" :class="{ 'is-error': popTranslatedError }">
        <span v-if="popBusy === 'tr'" class="opacity-60">{{ t('sel.translating') }}</span>
        <template v-else>{{ popTranslated || '—' }}</template>
      </div>
      <div class="myna-actions">
        <Button type="button" variant="outline" size="xs" :title="t('sel.speak')" @click.stop.prevent="toggleSpeak">
          <Square v-if="popSpeaking" :size="12" />
          <Volume2 v-else :size="12" />
          <span>{{ popSpeaking ? t('sel.stop') : t('sel.speak') }}</span>
        </Button>
        <Button type="button" variant="outline" size="xs" :title="t('sel.copy')" @click.stop.prevent="copyPopText">
          <Copy :size="12" /><span>{{ t('sel.copy') }}</span>
        </Button>
        <Button v-if="canDict" type="button" variant="outline" size="xs" :disabled="popBusy === 'dict'" :title="t('sel.dictTitle')" @click.stop.prevent="runDict">
          <BookOpen :size="12" /><span>{{ popBusy === 'dict' ? t('sel.dictBusy') : t('sel.dict') }}</span>
        </Button>
        <Button v-if="canParse" type="button" variant="outline" size="xs" :disabled="popBusy === 'parse'" :title="t('sel.parseTitle')" @click.stop.prevent="runParse">
          <Puzzle :size="12" /><span>{{ popBusy === 'parse' ? t('sel.parsing') : t('sel.parse') }}</span>
        </Button>
      </div>
      <div v-if="popExtra" class="myna-extra">
        <div class="myna-extra-title">{{ popExtraTitle }}</div>
        <div v-if="popExtra.err" class="text-xs opacity-70">{{ popExtra.err }}</div>
        <template v-else-if="popExtra.mode === 'dict'">
          <MessageResponse :content="String(popExtra.data || '')" class="text-xs" />
          <Button type="button" variant="secondary" size="xs" class="mt-2" :disabled="vocabSaved === 'yes' || vocabSaved === 'adding'" @click.stop.prevent="addPopVocab">
            {{ vocabSaved === 'yes' ? t('sel.vocabSaved') : vocabSaved === 'adding' ? t('sel.vocabAdding') : t('sel.vocabAdd') }}
          </Button>
        </template>
        <template v-else-if="popExtra.mode === 'parse' && Array.isArray(popExtra.data)">
          <div>
            <div v-for="(seg, index) in popExtra.data" :key="index" class="myna-parse-row">
              <span class="myna-parse-dot" :style="{ background: roleColor(index) }" />
              <span class="myna-parse-role">{{ seg.role || t('sel.parseSegment', { index: index + 1 }) }}</span>
              <span>{{ seg.text || '' }}</span>
              <div v-if="seg.zh" class="myna-parse-zh">{{ seg.zh }}</div>
              <div v-if="seg.note" class="myna-parse-note">{{ seg.note }}</div>
            </div>
          </div>
          <Button v-if="popExtra.annotated == null" type="button" variant="secondary" size="xs" class="mt-2" @click.stop.prevent="annotateSegments">
            {{ t('sel.parseAnnotate') }}
          </Button>
          <div v-else class="mt-2 text-xs opacity-70">{{ t('sel.parseAnnotated', { count: popExtra.annotated }) }}</div>
        </template>
      </div>
    </div>
  </div>
</template>
