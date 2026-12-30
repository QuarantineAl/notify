import type { Dashboard } from '../api.js';
import type { Filters } from '../filters.js';
import { howLong, number } from '../words.js';
import { addDays, comparedCount, comparedShare, dayRange, share, waitingFor } from './number-words.js';

// What matters most, and what it is compared with.
export function Tiles({ view, filters }: { view: Dashboard; filters: Filters }) {
  const { sent, failed, unanswered, lines, read, compared, waiting } = view.totals;
  const all = sent + failed;
  const nothing = unanswered ? waitingFor(unanswered) : 'Nothing was sent';
  const comparison = comparisonOf(view);
  return (
    <div className="stack tight">
      <dl className="tiles">
        <Tile name="Sent" value={number(sent)}>
          {!all && (unanswered || !compared?.sent[1])
            ? nothing
            : compared
              ? comparedCount(compared.sent)
              : 'Nothing to compare with yet'}
        </Tile>
        <Tile name="Failed" value={number(failed)}>
          {all ? `${share(failed, all)} of all` : unanswered ? 'None known yet' : nothing}
        </Tile>
        {/* The bell is neither of the channels. */}
        {!filters.channel && (
          <Tile name="Read in the bell" value={lines ? `${Math.round((read / lines) * 100)}%` : 'None'}>
            {!lines
              ? 'Nothing was put in the bell'
              : compared
                ? comparedShare(compared.read, compared.lines)
                : 'Nothing to compare with yet'}
          </Tile>
        )}
        <Tile name="Waiting now" value={number(waiting.number)}>
          {waiting.oldestSince
            ? `The oldest for ${howLong(waiting.oldestSince, view.answeredAt)}`
            : 'Nothing is waiting'}
        </Tile>
      </dl>
      {comparison && <p className="small">{comparison}</p>}
    </div>
  );
}

function Tile({ name, value, children }: { name: string; value: string; children: string }) {
  return (
    <div className="panel tile">
      <dt className="small">{name}</dt>
      <dd className="value">{value}</dd>
      <dd className="small">{children}</dd>
    </div>
  );
}

// Which days are compared: the full ones with as many before them.
function comparisonOf({ totals, charts }: Dashboard): string | null {
  const days = charts[0]?.days ?? [];
  const [first, last] = [days[0]?.day, days.at(-2)?.day];
  if (!totals.compared || !first || !last) return null;
  return `${dayRange(first, last)} compared with ${dayRange(addDays(first, 1 - days.length), addDays(first, -1))}`;
}
