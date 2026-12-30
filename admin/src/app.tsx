import { useEffect, useRef, useState } from 'react';
import { address, type Address } from './address.js';
import { access, api } from './api.js';
import { Button } from './components/button.js';
import { Dialog } from './components/dialog.js';
import { Icon, type IconName } from './components/icon.js';
import { Link } from './components/link.js';
import { PageTitle } from './components/page-title.js';
import { Customers } from './customers/customers.js';
import { HistoryPage } from './history/history.js';
import { useValue } from './value.js';

const PAGES: { href: '/' | '/history'; name: string; icon: IconName }[] = [
  { href: '/', name: 'Customers', icon: 'customers' },
  { href: '/history', name: 'History', icon: 'history' },
];

export function App() {
  const place = useValue(address);
  const state = useValue(access);
  const myAddress = useMyAddress();
  const mayEnter = state !== 'role-needed';

  return (
    <>
      <header className="bar">
        <div>
          <span className="brand">
            <svg viewBox="0 0 32 32" aria-hidden="true">
              <path d="M20 28H10a6 6 0 0 1-6-6V10a6 6 0 0 1 6-6h12a6 6 0 0 1 6 6v10M18 18 29 29" />
              <path className="dot" d="M10 10h8v8h-8z" />
            </svg>
            notify
          </span>
          {mayEnter && (
            <nav aria-label="Pages">
              {PAGES.map(({ href, name, icon }) => (
                <Link key={href} href={href} aria-current={currentOf(href, place.path)}>
                  <Icon name={icon} />
                  {name}
                </Link>
              ))}
            </nav>
          )}
          <span className="me">
            {myAddress && <span className="address small">{myAddress}</span>}
            {/* The login proxy's address, not a page of ours. */}
            <a href="/oauth2/sign_out">Sign out</a>
          </span>
        </div>
      </header>
      <main>
        {!mayEnter && <RoleNeeded />}
        {mayEnter && place.path === '/history' && <HistoryPage />}
        {mayEnter && place.path !== '/history' && <Customers place={place} myAddress={myAddress} />}
      </main>
      {state === 'login-ended' && <LoginEnded from={place.path} />}
    </>
  );
}

// A customer's page belongs to Customers, but isn't that page itself.
function currentOf(href: Address, open: Address): 'page' | 'true' | undefined {
  if (href === open) return 'page';
  return href === '/' && open !== '/history' ? 'true' : undefined;
}

// Null when the login has none. Undefined as long as nobody knows.
function useMyAddress(): string | null | undefined {
  const [mine, setMine] = useState<string | null>();
  useEffect(() => {
    const left = new AbortController();
    api.me(left.signal).then(
      ({ email }) => setMine(email),
      // `access` says it when the login is the reason.
      () => {},
    );
    return () => left.abort();
  }, []);
  return mine;
}

function RoleNeeded() {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <div className="headline">
      <PageTitle page="No access" ref={heading}>
        You may not open this page
      </PageTitle>
      <p>
        Your login works, but it lacks the role <code>notify:admin</code>. Whoever manages the logins can give it to
        you. Then sign out and in again.
      </p>
    </div>
  );
}

// Over the page, which stays as it was: what was typed can still be copied.
function LoginEnded({ from }: { from: Address }) {
  const close = () => access.set('login-end-read');
  return (
    <Dialog title="Your login has ended" onClose={close}>
      <p>Sign in again to go on. What you typed and did not save is lost then. To copy it first, close this.</p>
      <div className="actions">
        <a className="button main" href={`/oauth2/start?rd=${from}`}>
          Sign in again
        </a>
        <Button onClick={close}>Close</Button>
      </div>
    </Dialog>
  );
}
