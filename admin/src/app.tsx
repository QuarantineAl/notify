import { useEffect, useRef } from 'react';
import type { MeView } from '../../service/src/admin/admin.contract.js';
import { ActivityPage } from './activity/activity.js';
import { KeptResult } from './activity/kept-result.js';
import { address, goTo, listFor, navAddress, type Path, type Place } from './address.js';
import { access } from './api.js';
import { AnswerProblem } from './components/answer-problem.js';
import { Button } from './components/button.js';
import { Copy } from './components/copy.js';
import { Dialog } from './components/dialog.js';
import { Icon, type IconName } from './components/icon.js';
import { Link } from './components/link.js';
import { PageTitle } from './components/page-title.js';
import { Customers } from './customers/customers.js';
import { DashboardPage } from './dashboard/dashboard.js';
import { HistoryPage } from './history/history.js';
import { me, useMe } from './me.js';
import { rightsKey } from './rights.js';
import type { Answer } from './use-answer.js';
import { useValue } from './value.js';

interface PageLink {
  href: Path;
  name: string;
  icon: IconName;
}
const HISTORY: PageLink = { href: '/history', name: 'History', icon: 'history' };
const DASHBOARD: PageLink = { href: '/', name: 'Dashboard', icon: 'dashboard' };
const ACTIVITY: PageLink = { href: '/activity', name: 'Activity', icon: 'activity' };
const CUSTOMERS: PageLink = { href: '/customers', name: 'Customers', icon: 'customers' };
const SETTINGS: PageLink = { href: '/settings', name: 'Settings', icon: 'settings' };
const OWNER_PAGES = [DASHBOARD, ACTIVITY, CUSTOMERS, HISTORY];
const MEMBER_PAGES = [DASHBOARD, ACTIVITY, SETTINGS, HISTORY];

const LISTS: Path[] = ['/customers', '/settings'];

export function App() {
  const place = useValue(address);
  const state = useValue(access);
  const known = useValue(me);
  const answer = useMe();
  const mine = state === 'role-needed' ? null : known;
  const isOnList = mine !== null && (mine.owner || mine.customers.length > 0);
  // Each has one address for the list. The other may be in an old bookmark.
  const list = mine && listFor(mine);
  const isOtherList = list !== null && list !== place.path && LISTS.includes(place.path);
  useEffect(() => {
    if (list && isOtherList) goTo(list, { replace: true });
  }, [list, isOtherList]);
  const top = mine && topOf(mine, place.customerId);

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
          {isOnList && (
            <nav aria-label="Pages">
              {(mine.owner ? OWNER_PAGES : MEMBER_PAGES).map(({ href, name, icon }) => (
                <Link key={href} href={navAddress(href, place)} aria-current={currentOf(href, place)}>
                  <Icon name={icon} />
                  {name}
                </Link>
              ))}
            </nav>
          )}
          <span className="me">
            {top && <span className="address small">{top}</span>}
            {/* The login proxy's address, not a page of ours. */}
            <a href="/oauth2/sign_out">Sign out</a>
          </span>
        </div>
      </header>
      <KeptResult me={mine} />
      <main>
        {state === 'role-needed' && <RoleNeeded />}
        {state !== 'role-needed' && !mine && <NotKnownYet answer={answer} />}
        {mine && !isOnList && <OnNoList id={mine.id} />}
        {isOnList &&
          (place.path === '/' ? (
            <DashboardPage key={rightsKey(mine)} me={mine} search={place.search} />
          ) : place.path === '/activity' ? (
            <ActivityPage key={rightsKey(mine)} me={mine} search={place.search} />
          ) : place.path === '/history' ? (
            <HistoryPage key={rightsKey(mine)} me={mine} />
          ) : (
            <Customers key={rightsKey(mine)} me={mine} place={place} />
          ))}
      </main>
      {state === 'login-ended' && <LoginEnded from={`${place.path}${encodeURIComponent(place.search)}`} />}
    </>
  );
}

// A customer's page belongs to the list, but isn't that page itself.
function currentOf(href: Path, { path, customerId }: Place): 'page' | 'true' | undefined {
  if (href === path) return 'page';
  return customerId && LISTS.includes(href) ? 'true' : undefined;
}

// Who is signed in, and for which customer: the only one, or the open one.
function topOf({ email, customers }: MeView, openId: string | null): string {
  const customer = customers.length === 1 ? customers[0] : customers.find(({ id }) => id === openId);
  return [customer?.name, email].filter(Boolean).join(', ');
}

// Until it is known who is signed in, there is no page to show.
function NotKnownYet({ answer }: { answer: Answer<MeView> }) {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <>
      {answer.problem && (
        <PageTitle page="Not loaded" ref={heading}>
          This page could not be loaded
        </PageTitle>
      )}
      <AnswerProblem answer={answer} title={heading} />
    </>
  );
}

// The answer to a login without a role has no id, so there is none to show.
function RoleNeeded() {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <div className="headline">
      <PageTitle page="No access" ref={heading}>
        You may not open this page
      </PageTitle>
      <p>Your login works, but you have no access here yet. Ask whoever gave you this address.</p>
      <p>Once you have access, sign out and in again.</p>
    </div>
  );
}

// Also for someone who was taken off the last one.
function OnNoList({ id }: { id: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <div className="headline">
      <PageTitle page="No access" ref={heading}>
        You are not on any customer's list
      </PageTitle>
      <p>
        Your login works. Send this id to whoever gave you this address, so that they can add you. The page opens by
        itself then.
      </p>
      <Copy text={id} />
      <p className="small">If you saw settings here before, you were taken off the list.</p>
    </div>
  );
}

// Over the page, which stays as it was: what was typed can still be copied.
// `from`: where to go on after it, for the login proxy's address.
function LoginEnded({ from }: { from: string }) {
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
