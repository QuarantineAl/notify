import type { Dashboard } from '../api.js';
import { howLong } from '../words.js';
import { addDays, comparedCount, comparedShare, dayRange, isCounted, number, share } from './number-words.js';

// The four numbers, and what they are compared with.
export function Tiles({ view }: { view: Dashboard }) {
  const { sent, failed, lines, read, compared, waiting } = view.totals;
  const known = isCounted(view);
  const all = sent + failed;
  return (
    <div className="stack tight">
      <dl className="tiles">
        {known ? (
          <>
            <Tile name="Sent" value={number(sent)}>
              {!all && !compared?.sent[1]
                ? 'Nothing was sent'
                : compared
                  ? comparedCount(compared.sent)
                  : 'Nothing to compare with yet'}
            </Tile>
            <Tile name="Failed" value={number(failed)}>
              {all ? `${share(failed, all)} of all` : 'Nothing was sent'}
            </Tile>
            <Tile name="Read in the bell" value={lines ? `${Math.round((read / lines) * 100)}%` : 'None'}>
              {!lines
                ? 'Nothing was put in the bell'
                : compared
                  ? comparedShare(compared.read, compared.lines)
                  : 'Nothing to compare with yet'}
            </Tile>
          </>
        ) : (
          ['Sent', 'Failed', 'Read in the bell'].map((name) => (
            <Tile key={name} name={name} value="Not yet">
              Nothing was counted yet
            </Tile>
          ))
        )}
        <Tile name="Waiting now" value={number(waiting.number)}>
          {waiting.oldestSince
            ? `The oldest for ${howLong(waiting.oldestSince, view.answeredAt)}`
            : 'Nothing is waiting'}
        </Tile>
      </dl>
      {known && <p className="small">{comparisonOf(view)}</p>}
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
function comparisonOf({ totals, charts }: Dashboard): string {
  const days = charts[0]?.days ?? [];
  const [first, last] = [days[0]?.day, days.at(-2)?.day];
  if (!totals.compared || !first || !last) return 'Days are days in UTC.';
  const before = dayRange(addDays(first, 1 - days.length), addDays(first, -1));
  return `Compared without today, which isn't over: ${dayRange(first, last)} with ${before}. Days are days in UTC.`;
}
