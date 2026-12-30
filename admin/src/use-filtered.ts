import { type RefObject, useCallback, useEffect } from 'react';
import { type Address, type Filtered, goTo } from './address.js';
import { ApiError } from './api.js';
import {
  changeFilters,
  type Choices,
  type Filters,
  type Gone,
  knownFilters,
  readFilters,
  withoutEvents,
  writeFilters,
} from './filters.js';
import { type Answer, useAnswer } from './use-answer.js';
import { useComeBack } from './use-come-back.js';

const OLD_AFTER_MS = 5 * 60_000;

export interface Shown<T> {
  // The filters it was asked with, as they are written in the address.
  search: string;
  view: T;
  // When the filters name something that isn't there. `view` is of everything
  // then, and only good for what can be chosen.
  gone: Gone | null;
  // By this device's clock.
  loadedAt: number;
}

interface Asked {
  path: Filtered;
  // As it is in the address.
  typed: string;
  heading: RefObject<HTMLHeadingElement | null>;
}

export interface FilteredAnswer<T> {
  answer: Answer<unknown>;
  // As chosen now, without what is gone.
  filters: Filters;
  choices: Choices;
  choose: (change: Partial<Filters>) => void;
  // Without the filters that are seen on this page.
  showAll: () => void;
  // Null until it is there, and when what is there is of other filters and the
  // newest request failed.
  shown: Shown<T> | null;
  // Of `shown`.
  shownFilters: Filters;
  // False while the answer for the newest choice is on its way.
  isCurrent: boolean;
}

// What a page with filters shows: they are in the address, and what the service
// answers to them follows. `ask` must stay the same function.
export function useFiltered<T extends { choices: Choices }>(
  { path, typed, heading }: Asked,
  ask: (filters: Filters, signal: AbortSignal, inBackground: boolean) => Promise<T>,
): FilteredAnswer<T> {
  const inAddress = readFilters(typed);
  const search = writeFilters(inAddress);
  useEffect(() => {
    if (typed !== search) goTo(`${path}${search}`, { replace: true, stay: true });
  }, [path, typed, search]);

  const newest = useAnswer(
    useCallback(
      (signal: AbortSignal, inBackground: boolean) => askFor(ask, search, signal, inBackground),
      [ask, search],
    ),
  );
  const { data, problem, reload } = newest;
  // The reader comes back to something that is old by now.
  const loadedAt = data?.loadedAt ?? 0;
  useComeBack(
    useCallback(() => {
      if (Date.now() - loadedAt > OLD_AFTER_MS) void reload(true);
    }, [loadedAt, reload]),
  );

  const isCurrent = data?.search === search;
  const shownFilters = data ? readFilters(data.search) : inAddress;
  const known = data?.view.choices ?? { customers: [], apps: [], types: [] };
  // The types are those of one app, and the next app's come with its answer.
  const choices = shownFilters.app === inAddress.app ? known : { ...known, types: [] };
  // What is gone can't be chosen, so the next choice goes on without it.
  const filters = isCurrent && data.gone ? knownFilters(inAddress, choices).kept : inAddress;

  const go = (next: Filters) => goTo(`${path}${writeFilters(next)}` satisfies Address, { stay: true });
  return {
    answer: isCurrent || !problem ? newest : { ...newest, data: null },
    filters,
    choices,
    choose: (change) => go(changeFilters(filters, change, choices)),
    showAll: () => {
      go(path === '/' ? { days: filters.days } : withoutEvents(filters));
      // The button goes away.
      heading.current?.focus({ preventScroll: true });
    },
    shown: data && (isCurrent || !problem) ? data : null,
    shownFilters,
    isCurrent,
  };
}

async function askFor<T extends { choices: Choices }>(
  ask: (filters: Filters, signal: AbortSignal, inBackground: boolean) => Promise<T>,
  search: string,
  signal: AbortSignal,
  inBackground: boolean,
): Promise<Shown<T>> {
  const filters = readFilters(search);
  const shown = (view: T, gone: Gone | null) => ({ search, view, gone, loadedAt: Date.now() });
  try {
    return shown(await ask(filters, signal, inBackground), null);
  } catch (error) {
    if (!(error instanceof ApiError && error.kind === 'not-found')) throw error;
    const view = await ask({ days: filters.days }, signal, inBackground);
    return shown(view, knownFilters(filters, view.choices).gone);
  }
}
