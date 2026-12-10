// Typed Vue-friendly wrapper over the classic-script runtime in
// extension/i18n.js. Entrypoints must import '../../extension/i18n.js' (or
// '../extension/i18n.js') for side effects before this wrapper is used, so
// globalThis.MynaI18n exists in the bundle. The uiLang ref makes t() reactive
// in Vue templates: reading it here registers the dependency during render.
import { ref } from 'vue';

type Vars = Record<string, string | number>;
interface MynaI18nApi {
  t(key: string, vars?: Vars): string;
  tIn?(lang: string, key: string, vars?: Vars): string;
  lang(): 'en' | 'zh' | string;
  override(): string;
  setOverride(value: string): void;
  onChange(fn: (lang: string) => void): () => void;
}

function api(): MynaI18nApi | null {
  return (globalThis as { MynaI18n?: MynaI18nApi }).MynaI18n || null;
}

export const uiLang = ref<string>(api()?.lang?.() || 'en');
export const uiOverride = ref<string>(api()?.override?.() || 'auto');

// Module evaluation order is not guaranteed across bundles: this wrapper can
// load before the classic runtime exists. Hook lazily on first use so the
// listener registration and initial state sync never miss the runtime.
let hooked = false;
function ensure(): MynaI18nApi | null {
  const rt = api();
  if (rt && !hooked) {
    hooked = true;
    uiLang.value = rt.lang?.() || uiLang.value;
    uiOverride.value = rt.override?.() || 'auto';
    rt.onChange?.((l) => {
      uiLang.value = l;
      uiOverride.value = api()?.override?.() || 'auto';
    });
  }
  return rt;
}

export function t(key: string, vars?: Vars): string {
  const rt = ensure();
  if (!rt) return key;
  // uiLang.value must be a genuine input to the computation: a bare `void
  // uiLang.value` dependency read is stripped as side-effect-free dead code by
  // production minification, which leaves computed() consumers permanently
  // cached in the first-render language. Runtime and wrapper ship together,
  // so tIn always exists — there is deliberately no void-read fallback.
  if (!rt.tIn) return rt.t(key, vars);
  return rt.tIn(uiLang.value, key, vars);
}

// Plugin manifests carry an optional zh block ({ name, description,
// paletteNames }) — data-level localization, separate from UI copy keys.
// Pick the variant for the active language, falling back to the canonical
// English field. Reactive through uiLang like t().
export function localizedData<T>(zhValue: T | undefined, fallback: T): T {
  // the comparison is a genuine uiLang read, so the dependency survives
  // minification — no void-read needed (see tests/repo/i18n-consistency)
  return (uiLang.value === 'zh' && zhValue != null && zhValue !== '') ? zhValue : fallback;
}

// Backend/agent errors arrive as finished English strings from processes we
// do not control (CLIs, ACP agents). Map the known ones onto localized copy
// at display time; anything unrecognized passes through verbatim.
const ERROR_PATTERNS: Array<[RegExp, string]> = [
  [/shutting down/i, 'panel.errShutdown'],
  [/invalid api key|run \/login/i, 'panel.errInvalidKey'],
  [/hub not connected/i, 'panel.errHubOffline'],
];

export function displayError(text: string): string {
  for (const [pattern, key] of ERROR_PATTERNS) {
    if (pattern.test(text)) return t(key);
  }
  return text;
}

export function languageOverride(): string {
  return uiOverride.value;
}

export function setLanguageOverride(value: string): void {
  ensure()?.setOverride?.(value);
  uiLang.value = api()?.lang?.() || uiLang.value;
  uiOverride.value = api()?.override?.() || 'auto';
}
