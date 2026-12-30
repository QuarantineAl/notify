import { type ReactNode, useId, useState } from 'react';
import type { Channel } from '../../../service/src/admin/admin.contract.js';
import { type Choices, type EventFilters, type Filters, PERIODS } from '../filters.js';
import { CHANNEL_NAMES, CHANNELS } from '../words.js';
import { Button } from './button.js';
import { Icon } from './icon.js';
import { Select } from './select.js';

interface FilterBarProps {
  // Without `days` it is about failed events, which are of no days and no
  // channel.
  filters: Filters | (EventFilters & { days?: undefined; channel?: undefined });
  choices: Choices;
  onChoose: (change: Partial<Filters>) => void;
  onClear: () => void;
}

// In words, without the days.
export function namesOf({ customer, app, channel, type }: Omit<Filters, 'days'>, { customers }: Choices): string[] {
  const customerName = customers.find(({ id }) => id === customer)?.name;
  return [customerName, app, channel && CHANNEL_NAMES[channel], type].filter((name) => name !== undefined);
}

// One bar for everything below it. On a phone all but the days are folded.
// Without anything to choose there is none.
export function FilterBar({ filters, choices, onChoose, onClear }: FilterBarProps) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const { days, customer, app, channel, type } = filters;
  const apps = choices.apps.filter(({ customerId }) => !customer || customerId === customer);
  const names = namesOf(filters, choices);
  const has = { customers: choices.customers.length > 1, apps: apps.length > 1 || app !== undefined };
  if (!days && !has.customers && !has.apps) return null;
  return (
    <div className="filters">
      {days && (
        <fieldset className="period">
          <legend className="unseen">Period</legend>
          {PERIODS.map((period) => (
            <label key={period}>
              <input type="radio" name={id} checked={period === days} onChange={() => onChoose({ days: period })} />
              {period} days
            </label>
          ))}
        </fieldset>
      )}
      <div className="fold">
        <Button aria-expanded={isOpen} aria-controls={`${id}-more`} onClick={() => setIsOpen(!isOpen)}>
          <Icon name="filter" />
          {names.length ? `Filters, ${names.length} set` : 'Filters'}
        </Button>
        {!isOpen && names.length > 0 && <p className="small">Only {names.join(', ')}</p>}
      </div>
      <div id={`${id}-more`} className={isOpen ? 'more open' : 'more'}>
        {has.customers && (
          <Choice
            label="Customer"
            all="All customers"
            value={customer}
            options={choices.customers.map((one) => [one.id, one.name])}
            onChoose={(value) => onChoose({ customer: value })}
          />
        )}
        {has.apps && (
          <Choice
            label="App"
            all="All apps"
            value={app}
            options={apps.map((one) => [one.app, one.app])}
            onChoose={(value) => onChoose({ app: value })}
          />
        )}
        {days && (
          <Choice
            label="Channel"
            all="All channels"
            value={channel}
            options={CHANNELS.map((one) => [one, CHANNEL_NAMES[one]])}
            onChoose={(value) => onChoose({ channel: value as Channel | undefined })}
          />
        )}
        {app && choices.types.length > 0 && (
          <Choice
            label="Type"
            all="All types"
            value={type}
            options={choices.types.map((one) => [one, one])}
            onChoose={(value) => onChoose({ type: value })}
          />
        )}
        {names.length > 0 && (
          <Button look="quiet" onClick={onClear}>
            Clear filters
          </Button>
        )}
      </div>
    </div>
  );
}

interface ChoiceProps {
  label: string;
  // What it says when nothing is chosen.
  all: string;
  value: string | undefined;
  options: [value: string, name: string][];
  onChoose: (value: string | undefined) => void;
}

function Choice({ label, all, value, options, onChoose }: ChoiceProps): ReactNode {
  return (
    <Select aria-label={label} value={value ?? ''} onChange={(event) => onChoose(event.target.value || undefined)}>
      <option value="">{all}</option>
      {options.map(([key, name]) => (
        <option key={key} value={key}>
          {name}
        </option>
      ))}
    </Select>
  );
}
