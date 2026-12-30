import type { Channel } from '../../../service/src/admin/admin.contract.js';
import type { Dashboard } from '../api.js';
import type { Filters } from '../filters.js';
import { Chart } from './chart.js';

// Google or Apple accept a push, a mail server only ever sends on.
const DONE: Record<Channel, string> = { push: 'accepted', email: 'sent' };

// One for each channel that the filters leave.
export function Charts({ view: { charts, totals }, filters }: { view: Dashboard; filters: Filters }) {
  return (
    <div className="stack tight">
      <div className="charts">
        {charts.map(({ channel, days }) => (
          <Chart
            // Another period starts with another day under the finger.
            key={`${channel} ${days.length}`}
            channel={channel}
            days={days}
            done={DONE[channel]}
            waiting={channel === 'push' ? totals.unanswered : 0}
          />
        ))}
      </div>
      {filters.type && !filters.channel && <p className="small">Emails can't be counted for one type</p>}
    </div>
  );
}
