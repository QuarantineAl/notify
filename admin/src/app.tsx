import { useEffect, useRef, useState } from 'react';
import { access, api } from './api.js';
import { Button } from './components/button.js';
import { Dialog } from './components/dialog.js';
import { PageTitle } from './components/page-title.js';
import { useValue } from './value.js';

export function App() {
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
              <a href="/" aria-current="page">
                Customers
              </a>
            </nav>
          )}
          <span className="me">
            {myAddress && <span className="address small">{myAddress}</span>}
            {/* The login proxy's address, not a page of ours. */}
            <a href="/oauth2/sign_out">Sign out</a>
          </span>
        </div>
      </header>
      <main>{mayEnter ? <Customers /> : <RoleNeeded />}</main>
      {state === 'login-ended' && <LoginEnded />}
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
      // `access` says it when the login is the reason.
      () => {},
    );
    return () => left.abort();
  }, []);
  return address;
}

function Customers() {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <div className="headline">
      <PageTitle page="Customers" ref={heading}>
        Customers
      </PageTitle>
      <p>There is nothing to see here yet.</p>
    </div>
  );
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
function LoginEnded() {
  const close = () => access.set('ok');
  return (
    <Dialog title="Your login has ended" onClose={close}>
      <p>Sign in again to go on. What you typed and did not save is lost then. To copy it first, close this.</p>
      <div className="actions">
        <a className="button main" href="/oauth2/start?rd=/">
          Sign in again
        </a>
        <Button onClick={close}>Close</Button>
      </div>
    </Dialog>
  );
}
