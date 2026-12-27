// Server-sent events over fetch, so the same code runs in browsers and in
// Expo apps (expo/fetch streams responses; React Native's fetch does not).
// Reconnects with Last-Event-ID, so nothing sent meanwhile is missed.

export interface StreamHandlers {
  onNotification(id: string): void;
  onCount(unread: number): void;
  onState(live: boolean): void;
}

export interface StreamOptions extends StreamHandlers {
  url: string;
  fetch: typeof fetch;
  // Waits between reconnects; tests make them short.
  minDelayMs?: number;
  maxDelayMs?: number;
}

export interface SseMessage {
  id?: string;
  event: string;
  data: string;
}

// Splits a text stream into messages; keeps what is left of an unfinished one.
export function parseSse(buffer: string): { messages: SseMessage[]; rest: string } {
  const messages: SseMessage[] = [];
  const blocks = buffer.replace(/\r\n?/g, '\n').split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    const message: SseMessage = { event: 'message', data: '' };
    let hasData = false;
    for (const line of block.split('\n')) {
      if (line === '' || line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'id') message.id = value;
      else if (field === 'event') message.event = value;
      else if (field === 'data') {
        message.data += hasData ? `\n${value}` : value;
        hasData = true;
      }
    }
    if (hasData) messages.push(message);
  }
  return { messages, rest };
}

// Opens the stream and keeps it open until the returned function is called.
export function openStream(options: StreamOptions): () => void {
  const minDelay = options.minDelayMs ?? 1_000;
  const maxDelay = options.maxDelayMs ?? 30_000;
  let lastEventId: string | undefined;
  let delay = minDelay;
  let stopped = false;
  let controller: AbortController | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const connect = async (): Promise<void> => {
    controller = new AbortController();
    let opened = false;
    try {
      const response = await options.fetch(options.url, {
        headers: { accept: 'text/event-stream', ...(lastEventId ? { 'last-event-id': lastEventId } : {}) },
        signal: controller.signal,
      });
      // Not logged in, or not allowed: trying again won't help soon.
      if (response.status === 401 || response.status === 403) {
        schedule(maxDelay * 2);
        return;
      }
      if (!response.ok || !response.body) throw new Error(`stream answered ${response.status}`);
      opened = true;
      delay = minDelay;
      options.onState(true);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parsed = parseSse(buffer + decoder.decode(value, { stream: true }));
        buffer = parsed.rest;
        for (const message of parsed.messages) handle(message);
      }
    } catch {
      // Dropped or refused: try again below.
    }
    if (opened) options.onState(false);
    if (!stopped) schedule(delay);
    delay = Math.min(delay * 2, maxDelay);
  };

  const handle = (message: SseMessage): void => {
    try {
      const data = JSON.parse(message.data) as { id?: string; unread?: number };
      if (message.event === 'notification' && typeof data.id === 'string') {
        if (message.id) lastEventId = message.id;
        options.onNotification(data.id);
      } else if (message.event === 'count' && typeof data.unread === 'number') {
        options.onCount(data.unread);
      }
    } catch {
      // A message we don't understand is skipped.
    }
  };

  const schedule = (ms: number): void => {
    if (stopped) return;
    // Between half and all of the delay, so many clients don't come back at once.
    timer = setTimeout(() => void connect(), ms * (0.5 + Math.random() / 2));
  };

  void connect();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    controller?.abort();
  };
}
