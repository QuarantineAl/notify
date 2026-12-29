import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import { requestId } from './request-id.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const request = (id?: string) => ({ headers: id === undefined ? {} : { 'x-request-id': id } }) as unknown as Request;

describe('requestId', () => {
  it.each(['a', 'req_1-B', 'x'.repeat(64)])('keeps the id the request came with: %s', (id) => {
    expect(requestId(request(id))).toBe(id);
  });

  it.each([undefined, '', 'x'.repeat(65), 'two words', 'line\nbreak', 'end\n', 'ana@example.test'])(
    'makes a new one instead of %j',
    (id) => {
      expect(requestId(request(id))).toMatch(UUID);
    },
  );

  it('says the same id each time it is asked about a request, and another for the next request', () => {
    const one = request();
    expect(requestId(one)).toBe(requestId(one));
    expect(requestId(request())).not.toBe(requestId(one));
  });
});
