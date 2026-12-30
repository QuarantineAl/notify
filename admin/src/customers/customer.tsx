import { type RefObject, useCallback, useRef, useState } from 'react';
import type { CustomerView } from '../../../service/src/admin/admin.contract.js';
import { address, formOf, goTo, pathOf, type Place } from '../address.js';
import { api, type Customers as View } from '../api.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { Button } from '../components/button.js';
import { Dialog } from '../components/dialog.js';
import { FormResult } from '../components/form-result.js';
import { Icon } from '../components/icon.js';
import { Link } from '../components/link.js';
import { List } from '../components/list.js';
import { Notice } from '../components/notice.js';
import { PageTitle } from '../components/page-title.js';
import { Section } from '../components/section.js';
import { State } from '../components/state.js';
import { Table } from '../components/table.js';
import { CustomerHistory } from '../history/history.js';
import { type Answer, useAnswer } from '../use-answer.js';
import { useForm } from '../use-form.js';
import { accountDetail, CHANNEL_NAMES, CHANNELS, failureText, inWords, when, type Worker, workerOf } from '../words.js';
import { AccountForm } from './account-form.js';
import { AppForm } from './app-form.js';
import { NameForm } from './name-form.js';
import { WorkerNotice } from './worker-notice.js';

type Heading = RefObject<HTMLHeadingElement | null>;

interface CustomerProps {
  customer: CustomerView;
  view: View;
  // Where both come from.
  answer: Answer<View>;
  place: Place;
  myAddress: string | null | undefined;
}

// One customer, or the form of it that the address names.
export function Customer({ customer, view, answer, place, myAddress }: CustomerProps) {
  const { id } = customer;
  const heading = useRef<HTMLHeadingElement>(null);
  const history = useAnswer(useCallback((signal: AbortSignal) => api.history({ customer: id }, signal), [id]));
  const { reload: reloadView } = answer;
  const { reload: reloadHistory } = history;
  // After every change.
  const reload = useCallback(async () => {
    await Promise.all([reloadView(), reloadHistory()]);
  }, [reloadView, reloadHistory]);

  // What a form did before it closed. Said until the reader goes on.
  const [done, setDone] = useState<{ text: string; at: Place } | null>(null);
  const close = (text: string) => {
    goTo(pathOf(id), { replace: true });
    setDone({ text, at: address.get() });
  };

  // The one that was just added keeps its form, with the focus and what it says.
  const [added, setAdded] = useState<string | null>(null);
  const showAdded = (accountId: string) => {
    setAdded(accountId);
    goTo(formOf(id, `account/${accountId}`), { replace: true });
  };

  const [kind, name] = place.form.split('/') as [string, string | undefined];
  const account = customer.accounts.find((one) => kind === 'account' && one.id === name);
  const app = customer.apps.find((one) => kind === 'app' && one.app === name);
  const worker = workerOf(view);

  const open = () => {
    if (account || kind === 'new-account') {
      return (
        <AccountForm
          key={!account || account.id === added ? 'new' : account.id}
          customerId={id}
          account={account ?? null}
          worker={worker}
          myAddress={myAddress}
          heading={heading}
          reload={reload}
          onAdded={showAdded}
          onRemoved={close}
        />
      );
    }
    if (app || kind === 'new-app') {
      return (
        <AppForm
          // What was typed belongs to one app.
          key={app?.app ?? 'new'}
          customer={customer}
          app={app ?? null}
          heading={heading}
          reload={reload}
          onDone={close}
        />
      );
    }
    if (kind === 'account' || kind === 'app') {
      // With an old answer nobody knows: it may just have been added.
      return (
        <PageTitle page={customer.name} ref={heading}>
          {answer.problem ? customer.name : `There is no such ${kind}`}
        </PageTitle>
      );
    }
    return (
      <>
        <Overview customer={customer} view={view} heading={heading} reload={reload} />
        <div className="split">
          <div className="stack">
            <Accounts customer={customer} worker={worker} />
            <Apps customer={customer} />
          </div>
          <CustomerHistory customerId={id} newest={history} />
        </div>
      </>
    );
  };

  return (
    <>
      <Link className="crumb" href={place.form ? pathOf(id) : '/'}>
        {place.form ? customer.name : 'All customers'}
      </Link>
      {/* Always there, so that a screen reader hears what is put into it. */}
      <div role="status">{done?.at === place && <Notice kind="good">{done.text}</Notice>}</div>
      <AnswerProblem answer={answer} title={heading} />
      {open()}
    </>
  );
}

interface OverviewProps {
  customer: CustomerView;
  view: View;
  heading: Heading;
  reload: () => Promise<void>;
}

// Its name, and whether anything is sent for it.
function Overview({ customer: { id, name, pausedAt, apps }, view, heading, reload }: OverviewProps) {
  const [asking, setAsking] = useState<'name' | 'pause' | null>(null);
  const { doing, result, run } = useForm<'pause'>();

  const pause = (paused: boolean) => {
    setAsking(null);
    void run('pause', async () => {
      await api.changeCustomer(id, { paused });
      await reload();
      return null;
    });
  };
  const rename = async (newName: string) => {
    await api.changeCustomer(id, { name: newName });
    await reload();
    return null;
  };

  return (
    <>
      <div className="head">
        <PageTitle page={name} ref={heading}>
          {name}
        </PageTitle>
        <div className="actions">
          <Button onClick={() => setAsking('name')}>Rename</Button>
          <Button
            busy={doing && (pausedAt ? 'Resuming…' : 'Pausing…')}
            onClick={() => (pausedAt ? pause(false) : setAsking('pause'))}
          >
            {pausedAt ? 'Resume sending' : 'Pause sending'}
          </Button>
        </div>
      </div>
      <FormResult
        result={result}
        waiting={
          pausedAt !== null &&
          `Paused since ${when(pausedAt)}. No push or email goes out. New events are still shown in the bell.`
        }
      />
      <WorkerNotice view={view} />
      {asking === 'name' && (
        <NameForm
          title={`Rename ${name}`}
          action="Save"
          initialName={name}
          save={rename}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === 'pause' && (
        <Dialog title={`Pause sending for ${name}?`} onClose={() => setAsking(null)}>
          <p>
            {apps.length
              ? `Pushes and emails of ${inWords(apps.map(({ app }) => app))} stop.`
              : 'It has no apps yet. Those you add later send nothing.'}{' '}
            New events are still accepted and shown in the bell.
          </p>
          <p>
            Pushes that are missed are not sent later. What is still unread when you resume comes with the next daily
            email, except news older than a week.
          </p>
          <div className="actions">
            <Button look="main" onClick={() => pause(true)}>
              Pause sending
            </Button>
            <Button onClick={() => setAsking(null)}>Cancel</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Accounts({ customer: { id, accounts }, worker }: { customer: CustomerView; worker: Worker }) {
  return (
    <Section
      title="Accounts that send"
      aside={
        <Link className="button" href={formOf(id, 'new-account')}>
          Add an account
        </Link>
      }
    >
      {accounts.length ? (
        <List columns>
          {accounts.map((account) => (
            <li key={account.id}>
              <span className="name">
                <Icon name={account.channel} />
                <span>{account.name}</span>
              </span>
              <State state={account.state} worker={worker} />
              <span className="detail small">{accountDetail(account, worker)}</span>
              <Link className="button action" href={formOf(id, `account/${account.id}`)}>
                Edit <span className="unseen">{account.name}</span>
              </Link>
            </li>
          ))}
        </List>
      ) : (
        <div className="panel pad">
          <p>
            <strong>No accounts yet.</strong> Without one, messages are only shown in the bell. Emails need a mail
            server, pushes an Expo account.
          </p>
        </div>
      )}
    </Section>
  );
}

function Apps({ customer: { id, apps, accounts } }: { customer: CustomerView }) {
  const nameOf = (accountId: string | null) => accounts.find((account) => account.id === accountId)?.name;
  const hasOff = apps.some((app) => CHANNELS.some((channel) => !app.accounts[channel]));
  return (
    <Section
      title="Apps"
      aside={
        <Link className="button" href={formOf(id, 'new-app')}>
          Add an app
        </Link>
      }
    >
      {apps.length ? (
        <Table
          heads={['App', ...CHANNELS.map((channel) => CHANNEL_NAMES[channel]), '']}
          rows={apps.map(({ app, registered, bell, accounts: chosen }) => ({
            key: app,
            cells: [
              <>
                {app}
                {!registered && <span className="small block">Not connected yet. It connects when it starts.</span>}
                {bell.failure && (
                  <>
                    <span className="state bad block">
                      <Icon name="bad" />
                      The bell is failing
                    </span>
                    <span className="small block">{failureText(bell.failure)}</span>
                  </>
                )}
              </>,
              ...CHANNELS.map((channel) => nameOf(chosen[channel]) ?? <span className="mute">Off</span>),
              <Link className="button" href={formOf(id, `app/${app}`)}>
                Edit <span className="unseen">{app}</span>
              </Link>,
            ],
          }))}
        />
      ) : (
        <div className="panel pad">
          <p>
            <strong>No apps yet.</strong> Add an app before its first start: until then notify refuses what it sends.
          </p>
        </div>
      )}
      {hasOff && <p className="small">Off: nothing is sent there until you choose an account for the app.</p>}
    </Section>
  );
}
