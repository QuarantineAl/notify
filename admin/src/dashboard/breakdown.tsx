import { useRef } from 'react';
import type { Channel, Counts, DashboardView } from '../../../service/src/admin/admin.contract.js';
import type { Address } from '../address.js';
import type { Dashboard } from '../api.js';
import { Icon } from '../components/icon.js';
import { Link } from '../components/link.js';
import { Section } from '../components/section.js';
import { Table } from '../components/table.js';
import { changeFilters, type Filters, writeFilters } from '../filters.js';
import { capital, CHANNEL_NAMES, CHANNELS, counted, inWords, number } from '../words.js';
import { share } from './number-words.js';

type By = DashboardView['table']['by'];
type Row = DashboardView['table']['rows'][number];

const NAMES: Record<By, string> = { customer: 'Customer', app: 'App', type: 'Type' };

interface BreakdownProps {
  view: Dashboard;
  // Of the numbers in `view`.
  filters: Filters;
  onOpen: (address: Address) => void;
}

// From customers to apps to types: opening a row sets the filter.
export function Breakdown({ view, filters, onOpen }: BreakdownProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const { by, rows } = view.table;
  const channels = CHANNELS.filter(
    (channel) => (!filters.channel || channel === filters.channel) && (channel === 'push' || by !== 'type'),
  );
  // Without a worker nobody knows whether a state is still true.
  const isOld = view.problems.some(({ kind }) => kind === 'worker');
  const isLast = by === 'type' && filters.type !== undefined;

  const addressOf = (row: Row): Address => `/${writeFilters(changeFilters(filters, { [by]: row.key }, view.choices))}`;
  const open = (row: Row) => {
    onOpen(addressOf(row));
    // The row goes away.
    title.current?.focus({ preventScroll: true });
  };

  return (
    <Section title={`By ${by}`} titleRef={title}>
      {channels.length ? (
        <Table
          look={by !== 'type' ? 'numbers' : filters.channel ? 'numbers by-type' : 'numbers by-type no-email'}
          heads={[
            NAMES[by],
            ...channels.map((channel) => CHANNEL_NAMES[channel]),
            'Failed',
            ...(by === 'type' ? [] : ['State']),
          ]}
          rows={rows.map((row) => ({
            key: row.key,
            onOpen: isLast ? undefined : () => open(row),
            cells: [
              isLast ? (
                row.name
              ) : (
                <Link className="crumb" href={addressOf(row)} onGo={() => open(row)}>
                  {row.name}
                </Link>
              ),
              ...channels.map((channel) => number(row[channel]?.sent ?? 0)),
              <FailedShare key="failed" counts={channels.map((channel) => row[channel])} />,
              ...(by === 'type' ? [] : [<RowState key="state" row={row} isOld={isOld} />]),
            ],
          }))}
        />
      ) : (
        <p className="panel pad">Emails can't be split by type: a daily email can hold several.</p>
      )}
      <Notes view={view} isWithoutEmail={by === 'type' && !filters.channel && !filters.type} />
    </Section>
  );
}

function FailedShare({ counts }: { counts: (Counts | null)[] }) {
  const sum = (what: 'sent' | 'failed') => counts.reduce((total, one) => total + (one?.[what] ?? 0), 0);
  const all = sum('sent') + sum('failed');
  return all ? share(sum('failed'), all) : <span className="mute">None</span>;
}

// Only what is known: an app without an account has nothing that fails, but
// doesn't work either.
function RowState({ row: { failing, push, email }, isOld }: { row: Row; isOld: boolean }) {
  const isSent = [push, email].some((counts) => counts && counts.sent + counts.unanswered > 0);
  if (!failing.length && !isSent) return <span className="state mute">Nothing sent</span>;
  const text = failing.length ? `${capital(inWords(failing.map(nameOfChannel)))} failing` : 'No account failing';
  return (
    <span className={`state ${isOld ? 'mute' : failing.length ? 'bad' : 'good'}`}>
      <Icon name={failing.length ? 'bad' : 'good'} />
      {isOld ? `Last known: ${text.toLowerCase()}` : text}
    </span>
  );
}

const nameOfChannel = (channel: Channel | 'bell'): string =>
  channel === 'bell' ? 'bell' : CHANNEL_NAMES[channel].toLowerCase();

// What is not in the table, and what the words of this page mean.
function Notes({ view: { table, charts, totals }, isWithoutEmail }: { view: Dashboard; isWithoutEmail: boolean }) {
  const held = (channel: Channel) => table.rows.reduce((sum, row) => sum + (row[channel]?.skipped ?? 0), 0);
  const [pushes, emails] = [held('push'), held('email')];
  const parts = [
    ...(pushes ? [counted(pushes, 'push', 'pushes')] : []),
    ...(emails ? [counted(emails, 'email', 'emails')] : []),
  ];
  const has = (one: Channel) => charts.some(({ channel }) => channel === one);
  return (
    <div className="notes">
      {isWithoutEmail && <p className="small">Without emails: one can hold several types</p>}
      {parts.length > 0 && (
        <p className="small">
          {inWords(parts)} {pushes + emails === 1 ? 'was' : 'were'} held back
        </p>
      )}
      <details>
        <summary>What do these mean?</summary>
        <ul>
          {has('push') && (
            <li>
              <b>Accepted:</b> Google or Apple took the push. That doesn't prove that it arrived.
            </li>
          )}
          {has('email') && (
            <li>
              <b>Sent:</b> the mail server took the email. That doesn't prove that it arrived.
            </li>
          )}
          {totals.unanswered > 0 && (
            <li>
              <b>Expo's answer:</b> Expo takes a push first, and says a little later what became of it.
            </li>
          )}
          {parts.length > 0 && (
            <li>
              <b>Held back:</b> nobody needed it any more, or the channel was off by then.
            </li>
          )}
          <li>
            <b>Compared:</b> today isn't over, so it is left out. Days are days in UTC.
          </li>
        </ul>
      </details>
    </div>
  );
}
