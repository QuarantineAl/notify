import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { NotifyProvider, useNotifications, useNotifyStream, useUnreadCount } from './hooks.js';
import { FakeNotify } from './testing/fake-notify.js';

function Bell() {
  const unread = useUnreadCount();
  const { live } = useNotifyStream();
  const { items, hasMore, loadMore, markRead } = useNotifications();
  return (
    <div>
      <span data-testid="unread">{unread}</span>
      <span data-testid="live">{live ? 'live' : 'polling'}</span>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            {item.title}
            {item.read ? ' (read)' : ''}
          </li>
        ))}
      </ul>
      {hasMore && <button onClick={() => void loadMore()}>more</button>}
      <button onClick={() => void markRead('all')}>read all</button>
    </div>
  );
}

describe('notify hooks', () => {
  afterEach(() => cleanup());

  function show(notify: FakeNotify, props: Partial<Parameters<typeof NotifyProvider>[0]> = {}) {
    return render(
      <NotifyProvider fetch={notify.fetch} pageSize={2} {...props}>
        <Bell />
      </NotifyProvider>,
    );
  }

  it('shows the list and the count, and loads more', async () => {
    const notify = new FakeNotify();
    ['one', 'two', 'three'].forEach((title) => notify.add(title));
    show(notify);
    await screen.findByText('three');
    expect(screen.getByTestId('unread').textContent).toBe('3');
    expect(screen.queryByText('one')).toBeNull();
    act(() => screen.getByText('more').click());
    await screen.findByText('one');
    expect(screen.queryByText('more')).toBeNull();
  });

  it('follows the stream: a new notification and a new count', async () => {
    const notify = new FakeNotify();
    show(notify);
    await waitFor(() => expect(screen.getByTestId('live').textContent).toBe('live'));
    const item = notify.add('fresh');
    act(() =>
      notify.push(`id: 1\nevent: notification\ndata: {"id":"${item.id}"}\n\nevent: count\ndata: {"unread":1}\n\n`),
    );
    await screen.findByText('fresh');
    expect(screen.getByTestId('unread').textContent).toBe('1');
  });

  it('reconnects with Last-Event-ID after the stream drops', async () => {
    const notify = new FakeNotify();
    render(
      <NotifyProvider fetch={notify.fetch}>
        <Bell />
      </NotifyProvider>,
    );
    await waitFor(() => expect(notify.streams).toHaveLength(1));
    act(() => notify.push('id: 41\nevent: notification\ndata: {"id":"x"}\n\n'));
    await waitFor(() =>
      expect(notify.requests.filter((r) => r.path.includes('/notifications')).length).toBeGreaterThan(1),
    );
    act(() => notify.dropStreams());
    await waitFor(() => expect(notify.streams).toHaveLength(1), { timeout: 3_000 });
    const reconnect = notify.requests.filter((r) => r.path.endsWith('/stream')).at(-1)!;
    expect(reconnect.headers['last-event-id']).toBe('41');
  });

  it('marks read at once and takes the count from notify', async () => {
    const notify = new FakeNotify();
    notify.add('a');
    show(notify);
    await screen.findByText('a');
    act(() => screen.getByText('read all').click());
    await screen.findByText('a (read)');
    await waitFor(() => expect(screen.getByTestId('unread').textContent).toBe('0'));
    expect(notify.requests.find((r) => r.method === 'POST')?.body).toEqual({ all: true });
  });

  it('polls when the stream can’t be used', async () => {
    const notify = new FakeNotify();
    show(notify, { streamFetch: null, pollMs: 50 });
    await waitFor(() => expect(screen.getByTestId('unread').textContent).toBe('0'));
    notify.add('later');
    await screen.findByText('later');
    expect(screen.getByTestId('live').textContent).toBe('polling');
    expect(notify.requests.some((r) => r.path.endsWith('/stream'))).toBe(false);
  });

  it('refetches when the app comes back to the front', async () => {
    const notify = new FakeNotify();
    let focus = () => {};
    show(notify, { streamFetch: null, subscribeFocus: (onFocus) => ((focus = onFocus), () => undefined) });
    await waitFor(() => expect(screen.getByTestId('unread').textContent).toBe('0'));
    notify.add('while away');
    act(() => focus());
    await screen.findByText('while away');
  });

  it('does nothing while not enabled', async () => {
    const notify = new FakeNotify();
    show(notify, { enabled: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(notify.requests).toEqual([]);
  });

  it('needs a provider', () => {
    expect(() => render(<Bell />)).toThrow(/NotifyProvider/);
  });
});
