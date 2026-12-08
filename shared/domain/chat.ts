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
  summary?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  streaming?: boolean;
  toolCalls?: ToolCallView[];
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

function appendSystem(state: ChatState, text: string, role: 'system' | 'assistant' = 'system'): ChatState {
  return {
    ...state,
    messages: [...state.messages, { id: crypto.randomUUID(), role, text }],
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
      const text = String(event.text ?? '').trim();
      return text ? appendSystem(state, `thinking: ${text}`) : state;
    }
    case 'info': {
      const text = String(event.message ?? '').trim();
      return text ? appendSystem(state, text) : state;
    }
    case 'tool_use': {
      const tool = String(event.tool ?? 'tool');
      return updateActiveAssistant(state, (message) => ({
        ...message,
        toolCalls: [
          ...(message.toolCalls ?? []),
          {
            id: typeof event.id === 'string' ? event.id : undefined,
            tool,
            label: typeof event.label === 'string' ? event.label : undefined,
            status: 'running',
          },
        ],
      }));
    }
    case 'tool_result': {
      return updateActiveAssistant(state, (message) => ({
        ...message,
        toolCalls: (message.toolCalls ?? []).map((call) => {
          const idMatches = event.id && call.id === event.id;
          const fallbackMatch = !event.id && call.status === 'running' && call.tool === event.tool;
          if (!idMatches && !fallbackMatch) return call;
          return {
            ...call,
            status: event.ok === false ? 'failed' : 'done',
            summary: typeof event.summary === 'string' ? event.summary : undefined,
          };
        }),
      }));
    }
    case 'error': {
      const text = String(event.message ?? 'error');
      const withError = appendSystem(state, text);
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
