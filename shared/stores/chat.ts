import { defineStore } from 'pinia';
import {
  buildChatMessage,
  initialChatState,
  reduceChatEvent,
  startUserTurn,
  type ChatMessage,
  type ChatState,
  type ChatWireAttachment,
} from '../domain/chat';
import type { HubTransport } from '../ports/hub-transport';
import type { BrowserTabContext, TabContextSource } from '../ports/tab-context';

export interface AdapterCapability {
  name?: string
  label?: string
  models?: Array<{ id: string; label?: string }>
  defaultModel?: string | null
  provider?: string | null
  keyConfigured?: boolean
  status?: string
  detail?: string
  family?: string
  transport?: string
}

const BACKEND_STORAGE_KEY = 'myna-backend-selection'

function loadPersistedBackend(): { adapter: string | null, model: string | null } {
  try {
    const raw = globalThis.localStorage?.getItem(BACKEND_STORAGE_KEY)
    if (!raw) return { adapter: null, model: null }
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return { adapter: null, model: null }
    return {
      adapter: typeof parsed.adapter === 'string' ? parsed.adapter : null,
      model: typeof parsed.model === 'string' ? parsed.model : null,
    }
  } catch {
    return { adapter: null, model: null }
  }
}

export const useChatStore = defineStore('chat', {
  state: () => ({
    connected: false,
    chatId: crypto.randomUUID(),
    chatState: initialChatState() as ChatState,
    adapters: [] as AdapterCapability[],
    selectedAdapter: loadPersistedBackend().adapter as string | null,
    selectedModel: loadPersistedBackend().model as string | null,
    commands: [] as Array<{ name?: string }>,
    transport: null as HubTransport | null,
    currentTab: null as BrowserTabContext | null,
    currentTabIncluded: false,
    tabContextStop: null as (() => void) | null,
    history: [] as Array<{ chatId?: string, title?: string, updatedAt?: number, adapter?: string, model?: string }>,
    // a resumed dead chat keeps its transcript visible, but the adapter
    // session is gone — the next send detaches into a fresh chat id
    resumedDead: false,
  }),
  getters: {
    messages(state): ChatMessage[] {
      return state.chatState.messages;
    },
    streaming(state): boolean {
      return state.chatState.streaming;
    },
  },
  actions: {
    async connect(transport: HubTransport) {
      if (this.transport) return;
      this.transport = transport;
      transport.onConnection((connected) => {
        this.connected = connected;
      });
      transport.onMessage((message) => this.handleWireMessage(message));
      await transport.connect();
      transport.send({ type: 'get_capabilities' });
      transport.send({ type: 'chat_list' });
    },
    handleWireMessage(message: any) {
      if (!message || typeof message !== 'object') return;
      if (message.type === 'status') {
        this.connected = !!message.connected;
        return;
      }
      if (message.type === 'capabilities') {
        this.adapters = Array.isArray(message.adapters) ? message.adapters : [];
        this.commands = Array.isArray(message.commands) ? message.commands : [];
        return;
      }
      if (message.type === 'chat_event' && message.chatId === this.chatId) {
        this.chatState = reduceChatEvent(this.chatState, message.event || { kind: 'done' });
        return;
      }
      if (message.type === 'chat_list') {
        this.history = Array.isArray(message.chats) ? message.chats : [];
        return;
      }
      if (message.type === 'chat_resumed') {
        if (!message.found || !Array.isArray(message.msgs)) return;
        this.chatId = String(message.chatId || crypto.randomUUID()) as ReturnType<typeof crypto.randomUUID>;
        this.resumedDead = !message.live;
        this.chatState = {
          activeAssistantId: null,
          streaming: false,
          messages: message.msgs
            .filter((m: any) => m && typeof m.text === 'string' && (m.role === 'user' || m.role === 'assistant'))
            .map((m: any) => ({ id: crypto.randomUUID(), role: m.role, text: m.text })),
        };
      }
    },
    async connectTabContext(source: TabContextSource) {
      if (this.tabContextStop) return;
      this.currentTab = await source.getCurrentTab();
      this.tabContextStop = source.onChange(() => {
        void source.getCurrentTab().then((tab) => {
          const changed = this.currentTab?.tabId !== tab?.tabId;
          this.currentTab = tab;
          if (changed) this.currentTabIncluded = false;
        });
      });
    },
    disconnectTabContext() {
      this.tabContextStop?.();
      this.tabContextStop = null;
    },
    toggleCurrentTabIncluded() {
      if (!this.currentTab) return;
      this.currentTabIncluded = !this.currentTabIncluded;
    },
    send(text: string, attachments?: ChatWireAttachment[]) {
      const trimmed = text.trim();
      if (!trimmed || !this.connected || this.streaming || !this.transport) return false;
      const context = this.currentTabIncluded && this.currentTab
        ? { currentTab: this.currentTab, tabs: [] }
        : undefined;
      if (this.resumedDead) {
        this.chatId = crypto.randomUUID();
        this.resumedDead = false;
      }
      const wire = buildChatMessage(this.chatId, trimmed, context, attachments, {
        adapter: this.selectedAdapter,
        model: this.selectedModel,
      });
      if (!this.transport.send(wire)) return false;
      this.chatState = startUserTurn(this.chatState, trimmed);
      return true;
    },
    // Resend the most recent user message — the error path leaves the failed
    // turn visible, retry starts a fresh turn with the same text.
    retryLast() {
      const lastUser = [...this.chatState.messages].reverse().find((m) => m.role === 'user');
      if (!lastUser || this.streaming) return false;
      return this.send(lastUser.text);
    },
    resumeChat(chatId: string) {
      if (!this.transport) return false;
      return this.transport.send({ type: 'chat_resume', chatId });
    },
    refreshHistory() {
      if (!this.transport) return false;
      return this.transport.send({ type: 'chat_list' });
    },
    newChat() {
      this.chatId = crypto.randomUUID();
      this.chatState = initialChatState();
      this.resumedDead = false;
    },
    selectBackend(adapter: string | null, model: string | null) {
      this.selectedAdapter = adapter;
      this.selectedModel = model;
      try {
        globalThis.localStorage?.setItem(BACKEND_STORAGE_KEY, JSON.stringify({ adapter, model }));
      } catch (err) {
        // recoverable fallback: the picker still works, it just does not persist
        console.warn('[agentbrowser] backend selection persistence failed', err);
      }
    },
    setApiKey(provider: string, key: string) {
      if (!this.transport) return false;
      return this.transport.send({ type: 'set_key', provider, key });
    },
  },
});
