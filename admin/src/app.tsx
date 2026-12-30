import { useEffect, useRef, useState } from 'react';
import { type Path, path } from './address.js';
import { access, api } from './api.js';
import { Button } from './components/button.js';
import { Dialog } from './components/dialog.js';
import { Icon, type IconName } from './components/icon.js';
import { Link } from './components/link.js';
import { PageTitle } from './components/page-title.js';
import { Overview } from './overview/overview.js';
import { Settings } from './settings/settings.js';
import { useValue } from './value.js';

const PAGES: { href: Path; name: string; icon: IconName }[] = [
  { href: '/', name: 'Overview', icon: 'overview' },
  { href: '/settings', name: 'Settings', icon: 'settings' },
];

export function App() {
  const open = useValue(path);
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
                <Link key={href} href={href} aria-current={href === open ? 'page' : undefined}>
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
      <main>{mayEnter ? open === '/settings' ? <Settings /> : <Overview /> : <RoleNeeded />}</main>
      {state === 'login-ended' && <LoginEnded from={open} />}
    </>
  );
}

// Null as long as it isn't known. Then it is only not shown.
function useMyAddress(): string | null {
  const [address, setAddress] = useState<string | null>(null);
  useEffect(() => {
    const left = new AbortController();
    api.me(left.signal).then(
      ({ email }) => setAddress(email),
      // The page that is open asks for more, and says what is wrong.
      () => {},
    );
    return () => left.abort();
  }, []);
  return address;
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
function LoginEnded({ from }: { from: Path }) {
  const close = () => access.set('ok');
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
