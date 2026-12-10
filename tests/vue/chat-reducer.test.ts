import { describe, expect, it } from 'vitest';
import {
  buildChatMessage,
  initialChatState,
  reduceChatEvent,
  startUserTurn,
} from '../../shared/domain/chat';

describe('chat reducer', () => {
  it('appends streamed tokens to the active assistant projection', () => {
    let state = startUserTurn(initialChatState(), 'hello');
    state = reduceChatEvent(state, { kind: 'token', text: 'read' });
    state = reduceChatEvent(state, { kind: 'token', text: 'ing' });

    expect(state.messages).toHaveLength(2);
    expect(state.messages[1].text).toBe('reading');
    expect(state.streaming).toBe(true);
  });

  it('tracks tool lifecycle without Chrome APIs', () => {
    let state = startUserTurn(initialChatState(), 'inspect');
    state = reduceChatEvent(state, { kind: 'tool_use', id: 't1', tool: 'read_page' });
    state = reduceChatEvent(state, { kind: 'tool_result', id: 't1', ok: true, summary: 'done' });

    expect(state.messages[1].toolCalls?.[0]).toMatchObject({
      tool: 'read_page',
      status: 'done',
      summary: 'done',
    });
  });

  it('done closes the active assistant projection', () => {
    let state = startUserTurn(initialChatState(), 'hello');
    state = reduceChatEvent(state, { kind: 'token', text: 'answer' });
    state = reduceChatEvent(state, { kind: 'done' });

    expect(state.streaming).toBe(false);
    expect(state.activeAssistantId).toBeNull();
    expect(state.messages[1].streaming).toBe(false);
  });

  it('builds the minimal existing wire shape', () => {
    expect(buildChatMessage('c1', 'hello')).toEqual({
      type: 'chat',
      chatId: 'c1',
      text: 'hello',
    });
  });

  it('includes current-tab context when provided', () => {
    const context = {
      currentTab: { tabId: 7, url: 'https://example.com', title: 'Example' },
      tabs: [],
    };
    expect(buildChatMessage('c1', 'hello', context)).toEqual({
      type: 'chat',
      chatId: 'c1',
      text: 'hello',
      context,
    });
  });

  it('includes attachments when provided', () => {
    const attachments = [{ name: 'a.txt', mimeType: 'text/plain', base64: 'aGk=' }];
    expect(buildChatMessage('c1', 'hello', undefined, attachments)).toEqual({
      type: 'chat',
      chatId: 'c1',
      text: 'hello',
      attachments,
    });
  });
});

describe('thinking events', () => {
  it('accumulate into the active assistant message, never as a raw system message', () => {
    let state = startUserTurn(initialChatState(), 'hello');
    state = reduceChatEvent(state, { kind: 'thinking', text: 'reasoning step one. ' });
    state = reduceChatEvent(state, { kind: 'thinking', text: 'step two.' });
    const assistant = state.messages.find((m) => m.role === 'assistant');
    expect(assistant?.thinking).toBe('reasoning step one. step two.');
    // regression: thinking must not leak into the visible message text or
    // spawn 'thinking: …' system rows (shipped bug — raw implementation detail
    // rendered as plain chat content)
    expect(state.messages.some((m) => m.text.startsWith('thinking:'))).toBe(false);
    expect(assistant?.text).toBe('');
  });

  it('thinking before any assistant turn still lands somewhere visible', () => {
    let state = initialChatState();
    state = reduceChatEvent(state, { kind: 'thinking', text: 'orphan thought' });
    expect(state.messages.some((m) => m.text.includes('orphan thought'))).toBe(true);
  });
});

describe('error events', () => {
  it('mark the system chip as an error so the UI can render retry affordances', () => {
    let state = startUserTurn(initialChatState(), 'do something');
    state = reduceChatEvent(state, { kind: 'error', message: 'The agent is shutting down; retry in a moment' });
    const sys = state.messages.find((m) => m.role === 'system');
    // regression: errors must carry the error flag — the panel keys its retry
    // button and error styling off it (shipped bug: errors were dead-end text)
    expect(sys?.error).toBe(true);
    expect(state.streaming).toBe(false);
  });

  it('non-error system messages are not flagged', () => {
    let state = startUserTurn(initialChatState(), 'hi');
    state = reduceChatEvent(state, { kind: 'info', message: 'session started' } as never);
    const sys = state.messages.find((m) => m.role === 'system');
    expect(sys?.error).toBeFalsy();
  });
});
