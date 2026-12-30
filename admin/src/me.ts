import { useEffect } from 'react';
import type { MeView } from '../../service/src/admin/admin.contract.js';
import { address } from './address.js';
import { access, api, doubtRights, rightsInDoubt } from './api.js';
import { agrees } from './rights.js';
import { type Answer, useAnswer } from './use-answer.js';
import { createValue } from './value.js';

const LOOK_EVERY_MS = 30_000;

// Who is signed in, and what they may use. Null: not known yet.
export const me = createValue<MeView | null>(null);

// The customers, for whoever is signed in.
export async function askForCustomers(signal: AbortSignal, inBackground: boolean) {
  const view = await api.customers(signal, inBackground);
  const mine = me.get();
  if (mine && !agrees(mine, view.customers)) doubtRights();
  return view;
}

// The customer whose list the reader took themselves off, to say so where it
// was open.
export const leftCustomer = createValue<{ id: string; name: string } | null>(null);

async function askWho(signal: AbortSignal, inBackground: boolean): Promise<MeView> {
  const mine = await api.me(signal, { inBackground });
  // Overtaken by a newer one at the last moment.
  signal.throwIfAborted();
  if (access.get() === 'role-needed') access.set('ok');
  me.set(mine);
  return mine;
}

// Often, only for someone on no list: they wait to be put on one.
const pauseAfter = (mine: MeView | null) => (mine && !mine.owner && !mine.customers.length ? LOOK_EVERY_MS : undefined);

// Keeps `me` up to date: asks at the start, on every other page, and when an
// answer puts it in doubt. For the app, once.
export function useMe(): Answer<MeView> {
  const answer = useAnswer(askWho, pauseAfter);
  const { reload } = answer;
  useEffect(() => {
    const again = () => void reload(true);
    const stops = [rightsInDoubt.subscribe(again), address.subscribe(again)];
    return () => {
      for (const stop of stops) stop();
    };
  }, [reload]);
  return answer;
}
