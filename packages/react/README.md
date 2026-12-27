# @quarantineal/notify-react

Headless React hooks for the [notify](https://github.com/QuarantineAl/notify) bell, on the web and
in Expo apps: the list, the unread count, a live stream, and marking read. No styles and no
components; you draw the bell.

```sh
npm install @quarantineal/notify-react
```

notify is reached through your app's own domain at `/api/notify` (Traefik asks your app who the
person is, then forwards the request).

## Web

```tsx
import { NotifyProvider, useNotifications, useUnreadCount } from '@quarantineal/notify-react';

<NotifyProvider enabled={loggedIn} locale="sq">
  <App />
</NotifyProvider>;

function Bell() {
  const unread = useUnreadCount();
  const { items, hasMore, loadMore, markRead } = useNotifications();
  // …
}
```

## Expo

Pass a `fetch` that adds the person's bearer token, a streaming `fetch` from `expo/fetch`, and a
focus subscription on `AppState`:

```tsx
import { fetch as expoFetch } from 'expo/fetch';
import { AppState } from 'react-native';

const withToken = (f: typeof fetch): typeof fetch => async (input, init) =>
  f(input, { ...init, headers: { ...init?.headers, authorization: `Bearer ${await getToken()}` } });

<NotifyProvider
  baseUrl="https://app.example.com/api/notify"
  fetch={withToken(fetch)}
  streamFetch={withToken(expoFetch as typeof fetch)}
  subscribeFocus={(onFocus) => {
    const sub = AppState.addEventListener('change', (state) => state === 'active' && onFocus());
    return () => sub.remove();
  }}
>
  <App />
</NotifyProvider>;
```

Pass `streamFetch={null}` where responses can't be streamed: the bell then refetches every minute
and when the app comes to the front.

## What it does

- Loads the first page and the count, and keeps both fresh: the live stream (server-sent events
  read with `fetch`), a fetch every minute, and a fetch when the app comes back to the front.
- Reconnects the stream with `Last-Event-ID`, so nothing is missed while it was down.
- `markRead(ids | 'all')` shows the change at once and takes the true count from notify.
- `useNotifyStream()` tells whether the stream is open.

Apache-2.0.
