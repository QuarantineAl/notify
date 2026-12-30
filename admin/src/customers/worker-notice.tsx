import type { Customers } from '../api.js';
import { Alert } from '../components/alert.js';
import { Notice } from '../components/notice.js';
import { workerGone, workerOf } from '../words.js';

// The worker sends everything. Without one, no state on the page is current.
export function WorkerNotice({ view, forTeam }: { view: Customers; forTeam: boolean }) {
  switch (workerOf(view)) {
    case 'seen':
      return null;
    case 'never seen':
      return (
        <Notice kind="waiting">
          notify-worker has not reported yet. It sends everything, and reports as soon as it runs.
        </Notice>
      );
    case 'gone': {
      const { title, text } = workerGone(view, forTeam);
      return (
        <Alert title={title}>
          <p>{text}</p>
        </Alert>
      );
    }
  }
}
