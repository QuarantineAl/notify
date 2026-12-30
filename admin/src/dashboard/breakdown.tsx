import { type ReactNode, useRef } from 'react';
import type { Channel, Counts, DashboardView } from '../../../service/src/admin/admin.contract.js';
import type { Address } from '../address.js';
import type { Dashboard } from '../api.js';
import { Icon } from '../components/icon.js';
import { Link } from '../components/link.js';
import { Section } from '../components/section.js';
import { Table } from '../components/table.js';
import { changeFilters, type Filters, writeFilters } from '../filters.js';
import { capital, CHANNEL_NAMES, CHANNELS, inWords } from '../words.js';
import { counted, number, share } from './number-words.js';

type By = DashboardView['table']['by'];
type Row = DashboardView['table']['rows'][number];

const NAMES: Record<By, string> = { customer: 'Customer', app: 'App', type: 'Type' };

interface BreakdownProps {
  view: Dashboard;
  filters: Filters;
  onChoose: (change: Partial<Filters>) => void;
}

// From customers to apps to types: opening a row sets the filter.
export function Breakdown({ view, filters, onChoose }: BreakdownProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const { by, rows } = view.table;
  const channels = CHANNELS.filter(
    (channel) => (!filters.channel || channel === filters.channel) && (channel === 'push' || by !== 'type'),
  );
  // Without a worker nobody knows whether a state is still true.
  const isOld = view.problems.some(({ kind }) => kind === 'worker');

  const open = (row: Row) => {
    onChoose({ [by]: row.key });
    // The row goes away.
    title.current?.focus({ preventScroll: true });
  };
  const nameOf = (row: Row): ReactNode => {
    if (by === 'type' && filters.type) return row.name;
    const href: Address = `/${writeFilters(changeFilters(filters, { [by]: row.key }, view.choices))}`;
    return (
      <Link className="crumb" href={href} onGo={() => open(row)}>
        {row.name}
      </Link>
    );
  };

  return (
    <Section title={`By ${by}`} titleRef={title}>
      {channels.length ? (
        <Table
          look="numbers"
          heads={[
            NAMES[by],
            ...channels.map((channel) => CHANNEL_NAMES[channel]),
            'Failed',
            ...(by === 'type' ? [] : ['State']),
          ]}
          rows={rows.map((row) => ({
            key: row.key,
            onOpen: by === 'type' && filters.type ? undefined : () => open(row),
            cells: [
              nameOf(row),
              ...channels.map((channel) => number(row[channel]?.sent ?? 0)),
              <FailedShare key="failed" counts={channels.map((channel) => row[channel])} />,
              ...(by === 'type' ? [] : [<RowState key="state" row={row} isOld={isOld} />]),
            ],
          }))}
        />
      ) : (
        <p className="panel pad">Emails can't be split by type: a daily email can hold several.</p>
      )}
      <Notes view={view} hasPush={channels.includes('push')} isWithoutEmail={by === 'type' && !filters.channel} />
    </Section>
  );
}

function FailedShare({ counts }: { counts: (Counts | null)[] }) {
  const sum = (what: 'sent' | 'failed') => counts.reduce((total, one) => total + (one?.[what] ?? 0), 0);
  const all = sum('sent') + sum('failed');
  return all ? share(sum('failed'), all) : <span className="mute">Nothing sent</span>;
}

function RowState({ row: { failing, push, email }, isOld }: { row: Row; isOld: boolean }) {
  const isUsed = [push, email].some((counts) => counts && counts.sent + counts.failed + counts.unanswered > 0);
  if (!failing.length && !isUsed) return <span className="state mute">Not used</span>;
  const text = failing.length ? `${capital(inWords(failing.map(nameOfChannel)))} failing` : 'Working';
  return (
    <span className={`state ${isOld ? 'mute' : failing.length ? 'bad' : 'good'}`}>
      <Icon name={failing.length ? 'bad' : 'good'} />
      {isOld ? `Last known: ${text.toLowerCase()}` : text}
    </span>
  );
}

const nameOfChannel = (channel: Channel | 'bell'): string =>
  channel === 'bell' ? 'bell' : CHANNEL_NAMES[channel].toLowerCase();

interface NotesProps {
  view: Dashboard;
  hasPush: boolean;
  isWithoutEmail: boolean;
}

// What the numbers mean, and what is not among them.
function Notes({ view, hasPush, isWithoutEmail }: NotesProps) {
  const skipped = (channel: Channel) => view.table.rows.reduce((sum, row) => sum + (row[channel]?.skipped ?? 0), 0);
  const [pushes, emails] = [skipped('push'), skipped('email')];
  const parts = [
    ...(pushes ? [counted(pushes, 'push', 'pushes')] : []),
    ...(emails ? [counted(emails, 'email', 'emails')] : []),
  ];
  const hasEmail = view.charts.some(({ channel }) => channel === 'email');
  return (
    <div className="notes small">
      {isWithoutEmail && <p>Emails are not in this table: a daily email can hold several types.</p>}
      {parts.length > 0 && (
        <p>
          {capital(inWords(parts))} {pushes + emails === 1 ? 'was' : 'were'} not sent, because nobody needed{' '}
          {pushes + emails === 1 ? 'it' : 'them'} any more or the channel was off by then.
        </p>
      )}
      <p>
        {hasPush && 'Accepted means that Google or Apple took the push. '}
        {hasEmail && 'Sent means that the mail server took the email. '}
        {hasPush && hasEmail ? 'Neither proves' : "It doesn't prove"} that it arrived.
      </p>
    </div>
  );
}
