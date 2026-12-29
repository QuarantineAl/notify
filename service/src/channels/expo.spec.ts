import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ExpoPush, type PushMessage } from './expo.js';

const message: PushMessage = {
  token: 'ExponentPushToken[a]',
  title: 'Hi',
  href: '/',
  notificationId: null,
  replaces: 'e',
};

describe('ExpoPush when Expo is not well', () => {
  let server: Server | undefined;

  const answering = async (status: number, body: string): Promise<ExpoPush> => {
    server = createServer((_request, response) => response.writeHead(status).end(body));
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return new ExpoPush({ url: `http://127.0.0.1:${port}`, accessToken: 'fake', perSecond: 600 });
  };

  afterEach(async () => {
    await new Promise<void>((resolve) => (server?.listening ? server.close(() => resolve()) : resolve()));
  });

  it('can be tried again when it cannot be reached', async () => {
    const expo = await answering(200, '');
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    await expect(expo.send([message])).rejects.toMatchObject({ code: 'unreachable', retry: true });
  });

  it('can be tried again after an error page', async () => {
    const expo = await answering(502, '<html>Bad gateway</html>');
    await expect(expo.send([message])).rejects.toMatchObject({ code: 'http-502', retry: true });
  });

  it.each(['<html>cut off', '{"data":{}}', '{"data":[]}', '{"data":[{"status":"ok"}]}'])(
    'is not tried again after an answer it cannot read, since Expo may have sent it: %s',
    async (body) => {
      const expo = await answering(200, body);
      await expect(expo.send([message])).rejects.toMatchObject({ code: 'unexpected-answer', retry: false });
    },
  );

  it('never puts a phone’s token in the error', async () => {
    const expo = await answering(
      400,
      JSON.stringify({ errors: [{ code: 'VALIDATION_ERROR', message: `bad ${message.token}` }] }),
    );
    const error: Error = await expo.send([message]).then(
      () => new Error('it was accepted'),
      (thrown: Error) => thrown,
    );
    expect(error.message).toBe('Expo push: VALIDATION_ERROR');
  });

  it('takes any readable answer as a yes when it checks the token', async () => {
    const expo = await answering(200, '{"data":{}}');
    await expect(expo.check()).resolves.toBeUndefined();
  });

  it.each([
    [200, '<html>', 'unexpected-answer', true],
    [401, '{"errors":[{"code":"AUTHENTICATION_ERROR"}]}', 'AUTHENTICATION_ERROR', true],
    // About what was in the request, not about the account.
    [400, '{"errors":[{"code":"VALIDATION_ERROR"}]}', 'VALIDATION_ERROR', false],
  ])('says why the check failed (%s %s)', async (status, body, code, channelDown) => {
    const expo = await answering(status, body);
    await expect(expo.check()).rejects.toMatchObject({ code, channelDown });
  });
});
