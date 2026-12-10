export type ConnectionState = 'connecting' | 'connected' | 'disconnected';

export type ChatEvent =
  | { kind: 'token'; text?: string }
  | { kind: 'status'; state?: string; label?: string }
  | { kind: 'thinking'; text?: string }
  | { kind: 'tool_use'; id?: string; tool?: string; label?: string; args?: unknown }
  | { kind: 'tool_result'; id?: string; tool?: string; ok?: boolean; summary?: string }
  | { kind: 'info'; message?: string }
  | { kind: 'error'; message?: string }
  | { kind: 'done' }
  | { kind: string; [key: string]: unknown };

export interface ToolCallView {
  id?: string;
  tool: string;
  label?: string;
  status: 'running' | 'done' | 'failed';
  args?: unknown;
  summary?: string;
  startedAt?: number;
  endedAt?: number;
}

// A turn is one chronological sequence of steps: thinking segments and tool
// calls interleave in the order the agent actually produced them. The flat
// thinking/toolCalls mirrors above predate this and stay for compatibility;
// steps is what the panel renders.
export type TurnStep =
  | { kind: 'thinking'; id: string; text: string; startedAt: number }
  | ({ kind: 'tool' } & ToolCallView);

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  streaming?: boolean;
  error?: boolean;
  thinking?: string;
  toolCalls?: ToolCallView[];
  steps?: TurnStep[];
}

export interface ChatState {
  messages: ChatMessage[];
  activeAssistantId: string | null;
  streaming: boolean;
}

export function initialChatState(): ChatState {
  return { messages: [], activeAssistantId: null, streaming: false };
}

export function startUserTurn(state: ChatState, text: string): ChatState {
  const user: ChatMessage = { id: crypto.randomUUID(), role: 'user', text };
  const assistant: ChatMessage = {
    id: crypto.randomUUID(),
    role: 'assistant',
    text: '',
    streaming: true,
    toolCalls: [],
  };
  return {
    messages: [...state.messages, user, assistant],
    activeAssistantId: assistant.id,
    streaming: true,
  };
}

function updateActiveAssistant(state: ChatState, update: (message: ChatMessage) => ChatMessage): ChatState {
  if (!state.activeAssistantId) return state;
  return {
    ...state,
    messages: state.messages.map((message) => (
      message.id === state.activeAssistantId ? update(message) : message
    )),
  };
}

function appendSystem(state: ChatState, text: string, role: 'system' | 'assistant' = 'system', error = false): ChatState {
  return {
    ...state,
    messages: [...state.messages, { id: crypto.randomUUID(), role, text, ...(error ? { error: true } : {}) }],
  };
}

export function reduceChatEvent(state: ChatState, event: ChatEvent): ChatState {
  switch (event.kind) {
    case 'token': {
      const text = String(event.text ?? '');
      if (!text) return state;
      return updateActiveAssistant(state, (message) => ({ ...message, text: message.text + text }));
    }
    case 'thinking': {
      // thinking belongs to the active assistant turn as structured data — the
      // panel renders it as a collapsible reasoning element, never as raw
      // 'thinking: …' message text (that leaked implementation detail shipped
      // once; tests/repo/chat-domain guards the regression).
      const text = String(event.text ?? '');
      if (!text.trim()) return state;
      if (!state.activeAssistantId) return appendSystem(state, text.trim());
      return updateActiveAssistant(state, (message) => {
        const steps = [...(message.steps ?? [])];
        const last = steps[steps.length - 1];
        if (last && last.kind === 'thinking') {
          steps[steps.length - 1] = { ...last, text: last.text + text };
        } else {
          steps.push({ kind: 'thinking', id: crypto.randomUUID(), text, startedAt: Date.now() });
        }
        return {
          ...message,
          thinking: (message.thinking ?? '') + text,
          steps,
        };
      });
    }
    case 'info': {
      const text = String(event.message ?? '').trim();
      return text ? appendSystem(state, text) : state;
    }
    case 'tool_use': {
      const tool = String(event.tool ?? 'tool');
      return updateActiveAssistant(state, (message) => {
        const call: ToolCallView = {
          id: typeof event.id === 'string' ? event.id : undefined,
          tool,
          label: typeof event.label === 'string' ? event.label : undefined,
          status: 'running',
          args: event.args,
          startedAt: Date.now(),
        };
        return {
          ...message,
          toolCalls: [...(message.toolCalls ?? []), call],
          steps: [...(message.steps ?? []), { kind: 'tool', ...call }],
        };
      });
    }
    case 'tool_result': {
      const applyResult = <T extends ToolCallView>(call: T): T => {
        const idMatches = event.id && call.id === event.id;
        const fallbackMatch = !event.id && call.status === 'running' && call.tool === event.tool;
        if (!idMatches && !fallbackMatch) return call;
        return {
          ...call,
          status: event.ok === false ? 'failed' : 'done',
          summary: typeof event.summary === 'string' ? event.summary : undefined,
          endedAt: Date.now(),
        };
      };
      return updateActiveAssistant(state, (message) => ({
        ...message,
        toolCalls: (message.toolCalls ?? []).map((call) => applyResult(call)),
        steps: (message.steps ?? []).map((step) => (
          step.kind === 'tool' ? { ...applyResult(step), kind: 'tool' } : step
        )),
      }));
    }
    case 'error': {
      const text = String(event.message ?? 'error');
      const withError = appendSystem(state, text, 'system', true);
      return {
        ...withError,
        messages: withError.messages.map((message) => (
          message.id === state.activeAssistantId ? { ...message, streaming: false } : message
        )),
        activeAssistantId: null,
        streaming: false,
      };
    }
    case 'done':
      return {
        ...state,
        messages: state.messages.map((message) => (
          message.id === state.activeAssistantId ? { ...message, streaming: false } : message
        )),
        activeAssistantId: null,
        streaming: false,
      };
    default:
      return state;
  }
}

export interface ChatWireContext {
  currentTab: {
    tabId: number;
    url: string;
    title: string;
  };
  tabs: Array<{
    tabId: number;
    url: string;
    title: string;
  }>;
}

export interface ChatWireAttachment {
  name: string;
  mimeType: string;
  base64: string;
}

export function buildChatMessage(
  chatId: string,
  text: string,
  context?: ChatWireContext,
  attachments?: ChatWireAttachment[],
  backend?: { adapter?: string | null, model?: string | null },
) {
  const message: Record<string, unknown> = { type: 'chat', chatId, text };
  if (context) message.context = context;
  if (attachments?.length) message.attachments = attachments;
  if (backend?.adapter) message.adapter = backend.adapter;
  if (backend?.model) message.model = backend.model;
  return message;
}
