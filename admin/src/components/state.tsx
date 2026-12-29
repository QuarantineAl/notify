import type { ChannelState } from '../../../service/src/admin/admin.contract.js';
import { STATE_NAMES } from '../words.js';
import { Icon, type IconName } from './icon.js';

const LOOKS: Record<ChannelState, { icon: IconName; color: string }> = {
  off: { icon: 'off', color: 'mute' },
  untested: { icon: 'waiting', color: 'mute' },
  working: { icon: 'good', color: 'good' },
  failing: { icon: 'bad', color: 'bad' },
  unreadable: { icon: 'bad', color: 'bad' },
};

// Always an icon and a word, never only a color. Until a worker has reported
// (`known`), what the service says about a channel means nothing.
export function State({ state, known }: { state: ChannelState; known: boolean }) {
  const { icon, color } = known ? LOOKS[state] : { icon: 'waiting' as const, color: 'mute' };
  return (
    <span className={`state ${color}`}>
      <Icon name={icon} />
      {known ? STATE_NAMES[state] : 'Waiting for the worker'}
    </span>
  );
}
