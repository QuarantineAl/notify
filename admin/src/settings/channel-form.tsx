import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { ChannelView } from '../../../service/src/admin/admin.contract.js';
import { failureMeaning } from '../../../service/src/common/failures.js';
import { part } from '../address.js';
import { api, ApiError, type FieldErrors } from '../api.js';
import { Button } from '../components/button.js';
import { Dialog } from '../components/dialog.js';
import { Notice } from '../components/notice.js';
import { Section } from '../components/section.js';
import { State } from '../components/state.js';
import { messageOf } from '../use-answer.js';
import { useValue } from '../value.js';
import { CHANNEL_NAMES, failureText, missingText, type Worker } from '../words.js';

const WORDS = {
  email: {
    secret: 'mail account',
    variables: 'the variables NOTIFY_SMTP_*',
    test: 'Send me a test',
    testing: 'Sending…',
  },
  push: {
    secret: 'Expo token',
    variables: 'the variable NOTIFY_EXPO_ACCESS_TOKEN',
    test: 'Check it',
    testing: 'Checking…',
  },
};

interface Result {
  good: boolean;
  text: string;
  // Only for a screen reader: everyone else sees it at the fields.
  unseen?: true;
}

// When the focus is already in the wrong field, going there says nothing.
const NOT_SAVED: Result = { good: false, text: 'Not saved. See the marked field.', unseen: true };

interface ChannelFormProps {
  channel: ChannelView & { channel: 'email' | 'push' };
  // Before the first one reported, only what is saved here is known.
  worker: Worker;
  isSaved: boolean;
  // Something was typed and not saved yet.
  isChanged: boolean;
  // Why there can't be a test, or null.
  noTest?: string | null;
  // What it says when a test worked.
  worked: (at: Date) => string;
  // What is wrong before anything is sent.
  check: () => FieldErrors;
  // Also shows what is saved then.
  save: () => Promise<void>;
  // Shows what is saved now.
  reload: () => Promise<boolean>;
  children: (errors: FieldErrors) => ReactNode;
}

// What the mail account and the Expo token have in common: save, test, remove.
export function ChannelForm(props: ChannelFormProps) {
  const { channel: view, worker, isSaved, isChanged, worked, check, save, reload, children } = props;
  const channel = view.channel;
  const words = WORDS[channel];
  const workerKnown = worker !== 'never seen';
  const [doing, setDoing] = useState<'save' | 'test' | 'remove' | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [asking, setAsking] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const testing = useRef<AbortController>(null);
  // Leaving the page stops looking for a test's answer.
  useEffect(() => () => testing.current?.abort(), []);

  // The address leads here, like the Overview's buttons.
  const isAsked = useValue(part) === `#${channel}`;
  useEffect(() => {
    if (!isAsked) return;
    title.current?.scrollIntoView();
    title.current?.focus({ preventScroll: true });
  }, [isAsked]);

  const showErrors = (wrong: FieldErrors) => {
    // The messages have to be there when the focus arrives.
    flushSync(() => setErrors(wrong));
    const first = [...(form.current?.elements ?? [])].find((field) => (field as HTMLInputElement).name in wrong);
    (first as HTMLElement | undefined)?.focus();
  };

  // One thing at a time, and it always ends with a result or a message.
  const run = async (what: NonNullable<typeof doing>, work: () => Promise<Result>) => {
    if (doing) return;
    setDoing(what);
    setResult(null);
    setErrors({});
    try {
      setResult(await work());
    } catch (error) {
      if (testing.current?.signal.aborted) return;
      const wrong = error instanceof ApiError ? error.fields : {};
      const names = Object.keys(wrong);
      // Shown at the fields. Only what has none is shown below.
      const hasNoField = !names.length || names.some((name) => !form.current?.elements.namedItem(name));
      setResult(hasNoField ? { good: false, text: messageOf(error) } : NOT_SAVED);
      showErrors(wrong);
    } finally {
      setDoing(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (doing) return;
    const wrong = check();
    if (Object.keys(wrong).length) {
      // Taken out first: the same words again are read out only when new.
      flushSync(() => setResult(null));
      setResult(NOT_SAVED);
      showErrors(wrong);
      return;
    }
    void run('save', async () => {
      await save();
      return { good: true, text: 'Saved.' };
    });
  };

  const test = () =>
    run('test', async () => {
      testing.current = new AbortController();
      const outcome = await api.test(channel, testing.current.signal);
      const at = new Date();
      await reload();
      if (outcome === 'no-answer') {
        return { good: false, text: 'The worker does not answer. The test may still arrive.' };
      }
      return outcome.code === null
        ? { good: true, text: worked(at) }
        : { good: false, text: failureMeaning(outcome.code) };
    });

  const remove = () => {
    setAsking(false);
    void run('remove', async () => {
      await api.remove(channel);
      await reload();
      // The button that had the focus is gone.
      title.current?.focus();
      return { good: true, text: 'Removed.' };
    });
  };

  const noTest = isChanged ? 'Save first: a test uses what is saved.' : props.noTest;
  const trouble = troubleWith(view, workerKnown);

  return (
    <Section
      title={CHANNEL_NAMES[channel]}
      titleRef={title}
      aside={<State state={view.state} worker={!workerKnown && isSaved ? 'seen' : worker} />}
    >
      <form ref={form} className="panel pad form" noValidate onSubmit={submit}>
        <p className="small">{inUse(view, workerKnown)}</p>
        {trouble && <Notice kind="bad">{trouble}</Notice>}
        {children(errors)}
        {/* Always there, so that a reader hears what is put into it. */}
        <div role="status">
          {result?.unseen && <p className="unseen">{result.text}</p>}
          {result && !result.unseen && <Notice kind={result.good ? 'good' : 'bad'}>{result.text}</Notice>}
        </div>
        <div className="actions">
          <Button type="submit" look="main" busy={doing === 'save' && 'Saving…'} disabled={isOther(doing, 'save')}>
            Save
          </Button>
          <Button
            busy={doing === 'test' && words.testing}
            disabled={isOther(doing, 'test') || Boolean(noTest)}
            onClick={() => void test()}
          >
            {words.test}
          </Button>
          {isSaved && (
            <Button
              look="quiet"
              busy={doing === 'remove' && 'Removing…'}
              disabled={isOther(doing, 'remove')}
              onClick={() => setAsking(true)}
            >
              Remove
            </Button>
          )}
        </div>
        {noTest && <p className="small">{noTest}</p>}
      </form>
      {asking && (
        <Dialog title={`Remove the ${words.secret}?`} onClose={() => setAsking(false)}>
          <p>{afterRemoval(view, workerKnown)}</p>
          <div className="actions">
            <Button look="main" onClick={remove}>
              Remove
            </Button>
            <Button onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        </Dialog>
      )}
    </Section>
  );
}

const isOther = (doing: string | null, mine: string) => doing !== null && doing !== mine;

function inUse({ channel, source }: ChannelFormProps['channel'], workerKnown: boolean): string {
  const { secret, variables } = WORDS[channel];
  if (source === 'page') return `In use: the ${secret} saved here.`;
  if (source === 'variables') return `In use: ${variables}. What you save here is used instead.`;
  if (!workerKnown) return 'Nothing is saved here. Once the worker runs, this says whether it has variables.';
  return `Nothing is set up yet, neither here nor in ${variables}.`;
}

// What is wrong with the channel now, and what to do.
function troubleWith({ channel, state, missing, failure }: ChannelFormProps['channel'], workerKnown: boolean) {
  if (!workerKnown) return null;
  if (missing) return missingText(channel, missing);
  if (state === 'unreadable') return failureMeaning('unreadable');
  return state === 'failing' ? failureText(failure) : null;
}

function afterRemoval({ channel, hasVariables }: ChannelFormProps['channel'], workerKnown: boolean): string {
  const { secret, variables } = WORDS[channel];
  const name = CHANNEL_NAMES[channel];
  if (hasVariables) return `${name} goes on with ${variables}.`;
  if (!workerKnown) return `${name} goes on with ${variables}, if notify-worker has any. Otherwise it stops.`;
  return `${name} stops until you save a new ${secret}.`;
}
