import { type RefObject, useEffect, useRef, useState } from 'react';
import type { AccountProvider, AccountView } from '../../../service/src/admin/admin.contract.js';
import { failureMeaning } from '../../../service/src/common/failures.js';
import { pathOf } from '../address.js';
import { api } from '../api.js';
import { Button } from '../components/button.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { FormResult } from '../components/form-result.js';
import { Link } from '../components/link.js';
import { Notice } from '../components/notice.js';
import { PageTitle } from '../components/page-title.js';
import { State } from '../components/state.js';
import { type Result, useForm } from '../use-form.js';
import { accountTrouble, capital, inWords, time, useOf, type Worker } from '../words.js';
import {
  type AccountValues,
  changedAccount,
  EMPTY,
  FIELDS,
  missing,
  newAccount,
  savedValues,
  tidy,
} from './account-values.js';
import { ExpoFields } from './expo-fields.js';
import { SmtpFields } from './smtp-fields.js';

const PROVIDERS = {
  smtp: {
    name: 'Mail server',
    about: 'For emails. You need the server, the user and the password of a mail account.',
    Fields: SmtpFields,
    test: 'Send me a test',
    testing: 'Sending…',
    waiting: 'notify-worker sends the test. This can take up to a minute.',
  },
  expo: {
    name: 'Expo',
    about:
      'For pushes to apps built with Expo. You need an Expo access token. The Firebase file and the Apple key stay at Expo.',
    Fields: ExpoFields,
    test: 'Check it',
    testing: 'Checking…',
    waiting: 'notify-worker asks Expo. This can take up to a minute.',
  },
};

interface AccountFormProps {
  customerId: string;
  // Null: a new one.
  account: AccountView | null;
  worker: Worker;
  myAddress: string | null | undefined;
  heading: RefObject<HTMLHeadingElement | null>;
  reload: () => Promise<void>;
  onAdded: (accountId: string) => void;
  onRemoved: (said: string) => void;
}

// What a customer sends with: save, test, remove.
export function AccountForm(props: AccountFormProps) {
  const { customerId, account, worker, myAddress, heading, reload, onAdded, onRemoved } = props;
  const [chosen, setChosen] = useState<AccountProvider>('smtp');
  const provider = account?.provider ?? chosen;
  const words = PROVIDERS[provider];
  const { Fields } = words;

  // Only what was typed. The rest is what is saved, also after a refresh.
  const [typed, setTyped] = useState<Partial<AccountValues>>({});
  // What was saved after `over` was read, until the service is asked again:
  // every answer brings a new `account`.
  const [sent, setSent] = useState<{ over: AccountView | null; values: AccountValues } | null>(null);
  const unchanged = sent && sent.over === account ? sent.values : savedValues(account, provider);
  const values = { ...unchanged, ...typed };
  const isChanged = FIELDS.some((field) => values[field] !== unchanged[field]);

  const form = useForm<'save' | 'test' | 'remove'>();
  const { doing, run } = form;
  const [asking, setAsking] = useState(false);
  const testing = useRef<AbortController>(null);
  // Leaving the page stops looking for a test's answer.
  useEffect(() => () => testing.current?.abort(), []);

  const save = async (): Promise<Result> => {
    const tidied = tidy(values);
    const added = account ? null : await api.addAccount(customerId, newAccount(provider, tidied));
    if (account) await api.changeAccount(customerId, account.id, changedAccount(provider, tidied));
    // Nothing here keeps the secret.
    setSent({ over: account, values: { ...tidied, password: EMPTY.password, accessToken: EMPTY.accessToken } });
    // Not what was typed since.
    setTyped((now) =>
      Object.fromEntries(Object.entries(now).filter(([name, value]) => value !== values[name as keyof AccountValues])),
    );
    await reload();
    if (!added) return { kind: 'good', text: 'Saved.' };
    if (form.isOpen()) onAdded(added.id);
    return { kind: 'good', text: 'Saved. Test it now, then choose it in an app.' };
  };

  const test = ({ id }: AccountView) =>
    run('test', async () => {
      testing.current = new AbortController();
      const outcome = await api.test(customerId, id, testing.current.signal);
      const at = new Date();
      await reload();
      if (outcome === 'no-answer') {
        return {
          kind: 'bad',
          text: "The worker does not answer. The test may still arrive. If it doesn't, look in notify-worker's log.",
        };
      }
      if (outcome.code !== null) return { kind: 'bad', text: failureMeaning(outcome.code) };
      const mail = `The test email was sent to ${myAddress ?? 'your address'} at ${time(at)}.`;
      return { kind: 'good', text: provider === 'smtp' ? mail : 'Expo accepts the token.' };
    });

  const remove = ({ id, name }: AccountView) => {
    setAsking(false);
    void run('remove', async () => {
      try {
        await api.removeAccount(customerId, id);
      } catch (error) {
        // An app may use it since: then the page says which.
        await reload();
        throw error;
      }
      if (form.isOpen()) onRemoved(`The account ${name} was removed.`);
      await reload();
      return null;
    });
  };

  const isOther = (mine: typeof doing) => doing !== null && doing !== mine;
  const noTest = account && whyNoTest(account, isChanged, myAddress);
  const trouble = account && worker !== 'never seen' ? accountTrouble(account) : null;
  const title = account?.name ?? 'Add an account';

  return (
    <>
      <div className="head narrow">
        <PageTitle page={title} ref={heading}>
          {title}
        </PageTitle>
        {account && <State state={account.state} worker={worker} />}
      </div>
      <form
        ref={form.ref}
        className="stack narrow"
        noValidate
        onSubmit={form.submit('save', () => missing(provider, values, !account), save)}
      >
        {!account && (
          <fieldset className="choice">
            <legend className="unseen">What it sends with</legend>
            {(['smtp', 'expo'] as const).map((one) => (
              <label key={one}>
                <input
                  type="radio"
                  name="provider"
                  value={one}
                  checked={one === provider}
                  onChange={() => setChosen(one)}
                />
                <strong>{PROVIDERS[one].name}</strong>
                <span className="small">{PROVIDERS[one].about}</span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="panel pad form">
          {account && <p className="small">{capital(useOf(account))}.</p>}
          {trouble && <Notice kind="bad">{trouble}</Notice>}
          <Field label="Name" error={form.errors.name} hint="Only shown here, to tell the accounts apart.">
            {(control) => (
              <input
                {...control}
                name="name"
                autoComplete="off"
                maxLength={80}
                value={values.name}
                onChange={(event) => setTyped((old) => ({ ...old, name: event.target.value }))}
              />
            )}
          </Field>
          <Fields
            values={values}
            errors={form.errors}
            hasSecret={account !== null && account.state !== 'unreadable'}
            onType={(change) => setTyped((old) => ({ ...old, ...change }))}
          />
          <FormResult result={form.result} waiting={doing === 'test' && words.waiting} />
          <div className="actions">
            <Button type="submit" look="main" busy={doing === 'save' && 'Saving…'} disabled={isOther('save')}>
              Save
            </Button>
            {account ? (
              <>
                <Button
                  busy={doing === 'test' && words.testing}
                  disabled={isOther('test') || (doing === null && Boolean(noTest))}
                  onClick={() => void test(account)}
                >
                  {words.test}
                </Button>
                <Button
                  look="quiet"
                  busy={doing === 'remove' && 'Removing…'}
                  disabled={isOther('remove')}
                  onClick={() => setAsking(true)}
                >
                  Remove
                </Button>
              </>
            ) : (
              <Link className="button quiet" href={pathOf(customerId)}>
                Cancel
              </Link>
            )}
          </div>
          {noTest && <p className="small">{noTest}</p>}
        </div>
      </form>
      {account && asking && (
        <RemoveDialog account={account} onRemove={() => remove(account)} onClose={() => setAsking(false)} />
      )}
    </>
  );
}

function whyNoTest({ provider, state }: AccountView, isChanged: boolean, myAddress: string | null | undefined) {
  if (isChanged) return 'Save first: a test uses what is saved.';
  if (state === 'unreadable') return "There is no test while the saved secret can't be opened.";
  if (provider === 'smtp' && myAddress === null) {
    return 'A test goes only to the confirmed address in your own login, and your login has none.';
  }
  return null;
}

interface RemoveDialogProps {
  account: AccountView;
  onRemove: () => void;
  onClose: () => void;
}

function RemoveDialog({ account: { name, usedBy }, onRemove, onClose }: RemoveDialogProps) {
  if (usedBy.length) {
    return (
      <Dialog title={`${name} can't be removed yet`} onClose={onClose}>
        <p>
          {inWords(usedBy)} {usedBy.length > 1 ? 'send' : 'sends'} with it. Edit{' '}
          {usedBy.length > 1 ? 'these apps' : 'this app'} first: choose another account or Off.
        </p>
        <div className="actions">
          <Button onClick={onClose}>Close</Button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={`Remove ${name}?`} onClose={onClose}>
      <p>No app uses it. Its password or token is deleted with it, so you need it again to add the account anew.</p>
      <div className="actions">
        <Button look="main" onClick={onRemove}>
          Remove
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </Dialog>
  );
}
