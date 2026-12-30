import type { AccountState } from '../../../service/src/admin/admin.contract.js';
import { STATE_NAMES, type Worker } from '../words.js';
import { Icon, type IconName } from './icon.js';

const LOOKS: Record<AccountState, { icon: IconName; color: string }> = {
  untested: { icon: 'waiting', color: 'mute' },
  working: { icon: 'good', color: 'good' },
  failing: { icon: 'bad', color: 'bad' },
  unreadable: { icon: 'bad', color: 'bad' },
};

// Always an icon and a word, never only a color. Until a worker has reported,
// what the service says about an account means nothing; once it is gone, it is
// only what was true then.
export function State({ state, worker }: { state: AccountState; worker: Worker }) {
  if (worker === 'never seen') {
    return (
      <span className="state mute">
        <Icon name="waiting" />
        Waiting for the worker
      </span>
    );
  }
  const { icon, color } = LOOKS[state];
  const isOld = worker === 'gone';
  return (
    <span className={`state ${isOld ? 'mute' : color}`}>
      <Icon name={icon} />
      {isOld ? `Last known: ${STATE_NAMES[state].toLowerCase()}` : STATE_NAMES[state]}
    </span>
  );
}
