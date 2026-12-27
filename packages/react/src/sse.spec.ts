import { describe, expect, it } from 'vitest';
import { parseSse } from './sse.js';

describe('parseSse', () => {
  it('splits messages, skips comments and keeps an unfinished one', () => {
    const { messages, rest } = parseSse(
      'retry: 5000\n\n: ping\n\nid: 7\nevent: notification\ndata: {"id":"a"}\n\nevent: count\ndata: {"unread":2}\n\nevent: cou',
    );
    expect(messages).toEqual([
      { id: '7', event: 'notification', data: '{"id":"a"}' },
      { event: 'count', data: '{"unread":2}' },
    ]);
    expect(rest).toBe('event: cou');
  });

  it('reads CRLF line ends', () => {
    expect(parseSse('event: count\r\ndata: {"unread":1}\r\n\r\n').messages).toEqual([
      { event: 'count', data: '{"unread":1}' },
    ]);
  });
});
