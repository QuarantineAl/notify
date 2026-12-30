import type { Channel } from '../../../service/src/admin/admin.contract.js';
import type { Dashboard } from '../api.js';
import type { Filters } from '../filters.js';
import { Chart } from './chart.js';
import { counted } from './number-words.js';

// Google or Apple accept a push, a mail server only ever sends on.
const DONE: Record<Channel, string> = { push: 'accepted', email: 'sent' };

// One for each channel that the filters leave.
export function Charts({ view: { charts, totals }, filters }: { view: Dashboard; filters: Filters }) {
  const isWithoutEmail = filters.type !== undefined && !filters.channel;
  return (
    <div className="charts">
      {charts.map(({ channel, days }) => (
        // Another period starts with another day under the finger.
        <Chart key={`${channel} ${days.length}`} channel={channel} days={days} done={DONE[channel]}>
          {channel === 'push' &&
            totals.unanswered > 0 &&
            `${counted(totals.unanswered, 'more push', 'more pushes')} went to Expo, which has not said yet what became of ${totals.unanswered === 1 ? 'it' : 'them'}.`}
        </Chart>
      ))}
      {isWithoutEmail && (
        <section className="panel pad chart" aria-labelledby="no-email">
          <h2 id="no-email">Email</h2>
          <p className="mute">
            Emails can't be counted for one type: a daily email can hold several. Choose all types to see them.
          </p>
        </section>
      )}
    </div>
  );
}
