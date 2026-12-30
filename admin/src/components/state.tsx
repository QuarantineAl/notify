import type { ChannelState } from '../../../service/src/admin/admin.contract.js';
import { STATE_NAMES, type Worker } from '../words.js';
import { Icon, type IconName } from './icon.js';

const LOOKS: Record<ChannelState, { icon: IconName; color: string }> = {
  off: { icon: 'off', color: 'mute' },
  untested: { icon: 'waiting', color: 'mute' },
  working: { icon: 'good', color: 'good' },
  failing: { icon: 'bad', color: 'bad' },
  unreadable: { icon: 'bad', color: 'bad' },
};

// Always an icon and a word, never only a color. Until a worker has reported,
// what the service says about a channel means nothing; once it is gone, it is
// only what was true then.
export function State({ state, worker }: { state: ChannelState; worker: Worker }) {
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
