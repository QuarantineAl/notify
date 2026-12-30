import { type ReactNode, useRef, useState } from 'react';
import type { AccountChannel, CustomerView, MeView } from '../../../service/src/admin/admin.contract.js';
import { formOf, goTo, listFor, pathOf, type Place } from '../address.js';
import { api, type Customers as View } from '../api.js';
import { Alert } from '../components/alert.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { Button } from '../components/button.js';
import { Link } from '../components/link.js';
import { PageTitle } from '../components/page-title.js';
import { State } from '../components/state.js';
import { Table } from '../components/table.js';
import { askForCustomers, leftCustomer } from '../me.js';
import { rightsOf } from '../rights.js';
import { type Answer, useAnswer } from '../use-answer.js';
import { useValue } from '../value.js';
import { CHANNEL_NAMES, CHANNELS, channelState, listName, troublesOf, when, type Worker, workerOf } from '../words.js';
import { Customer } from './customer.js';
import { NameForm } from './name-form.js';
import { WorkerNotice } from './worker-notice.js';

const REFRESH_MS = 30_000;
// A removal is mostly done in seconds, and whoever asked for it is waiting.
const REMOVING_MS = 5_000;
const pauseAfter = (view: View | null) => (view?.customers.some(({ removing }) => removing) ? REMOVING_MS : REFRESH_MS);

interface CustomersProps {
  me: MeView;
  place: Place;
}

// The list, or one customer: the one in the address, or the only one of a
// customer's own people.
export function Customers({ me, place }: CustomersProps) {
  const answer = useAnswer(askForCustomers, pauseAfter);
  const { data } = answer;
  const only = me.customers.length === 1 ? me.customers[0]! : null;
  const customerId = place.customerId ?? only?.id;
  const customer = data?.customers.find(({ id }) => id === customerId);
  // As it was last seen, to say what became of it.
  const [last, setLast] = useState(customer);
  if (customer && customer !== last) setLast(customer);

  if (!customerId) return <CustomerList me={me} answer={answer} />;
  if (!data || !customer) {
    return <NoCustomer me={me} id={customerId} answer={answer} last={last?.id === customerId ? last : undefined} />;
  }
  return <Customer key={customer.id} me={me} customer={customer} view={data} answer={answer} place={place} />;
}

function CustomerList({ me, answer }: { me: MeView; answer: Answer<View> }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [adding, setAdding] = useState(false);
  const { data, reload } = answer;
  const title = me.owner ? 'Customers' : 'Your customers';
  const troubles = data ? troublesOf(data, me) : [];
  const mayRepair = (id: string) => data!.customers.some((one) => one.id === id && rightsOf(me, one).manage);

  const add = async (name: string) => {
    const { id } = await api.addCustomer({ name });
    await reload();
    return () => goTo(pathOf(id));
  };

  return (
    <>
      <div className="head">
        <PageTitle page={title} ref={heading}>
          {title}
        </PageTitle>
        {data && me.owner && (
          <Button look="main" onClick={() => setAdding(true)}>
            Add a customer
          </Button>
        )}
      </div>
      <AnswerProblem answer={answer} title={heading} />
      {/* Read out when something breaks or works again, not the minutes. */}
      <p role="status" className="unseen">
        {troubles.map(({ title }) => title).join('. ')}
      </p>
      {data && workerOf(data) !== 'seen' ? (
        <WorkerNotice view={data} forTeam={me.owner} />
      ) : (
        troubles.map(({ title, text, repair }) => (
          <Alert key={repair?.accountId ?? title} title={title}>
            <p>{text}</p>
            {repair && mayRepair(repair.customerId) && (
              <Link className="button main" href={formOf(repair.customerId, `account/${repair.accountId}`)}>
                <span>
                  {repair.action} <span className="unseen">for {repair.whose}</span>
                </span>
              </Link>
            )}
          </Alert>
        ))
      )}
      {data && (data.customers.length ? <CustomerTable view={data} /> : <NoCustomersYet />)}
      {adding && <NameForm title="Add a customer" action="Add" save={add} onClose={() => setAdding(false)} />}
    </>
  );
}

function NoCustomersYet() {
  return (
    <div className="panel pad">
      <p>
        <strong>No customers yet.</strong> A customer is an organization whose apps send with notify. Add the first one,
        then its apps and the accounts they send with.
      </p>
    </div>
  );
}

function CustomerTable({ view }: { view: View }) {
  const worker = workerOf(view);
  return (
    <Table
      heads={['Customer', 'Apps', ...CHANNELS.map((channel) => CHANNEL_NAMES[channel])]}
      rows={view.customers.map((customer) => ({
        key: customer.id,
        cells: [
          <>
            <Link className="crumb" href={pathOf(customer.id)}>
              {customer.name}
            </Link>
            {customer.removing && <span className="small block">Being removed</span>}
            {!customer.removing && customer.pausedAt && (
              <span className="small block">Paused since {when(customer.pausedAt)}</span>
            )}
          </>,
          customer.apps.length ? (
            customer.apps.map(({ app }) => app).join(', ')
          ) : (
            <span className="mute">None yet</span>
          ),
          ...CHANNELS.map((channel) => channelCell(customer, channel, worker)),
        ],
      }))}
    />
  );
}

function channelCell(customer: CustomerView, channel: AccountChannel, worker: Worker): ReactNode {
  if (customer.removing) return <span className="mute">Off</span>;
  const state = channelState(customer, channel);
  return state ? <State state={state} worker={worker} /> : <span className="mute">Not set up</span>;
}

interface NoCustomerProps {
  me: MeView;
  id: string;
  answer: Answer<View>;
  // What was shown until now.
  last: CustomerView | undefined;
}

// Until the answer is there, or when the address names nobody.
function NoCustomer({ me, id, answer, last }: NoCustomerProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Theirs, as far as is known. If the answer doesn't have it, `me` is being
  // asked again.
  const theirs = me.customers.find((one) => one.id === id)?.name;
  const isGone = answer.data !== null && !answer.problem && !theirs;
  const wasRemoved = isGone && last?.removing;
  const left = useValue(leftCustomer);
  const hasLeft = isGone && left?.id === id;
  const title = wasRemoved
    ? `${last!.name} was removed`
    : hasLeft
      ? `You were taken off the list of ${left.name}`
      : isGone
        ? me.owner
          ? 'There is no such customer'
          : "You can't open this customer"
        : (theirs ?? 'Customer');
  return (
    <>
      <Link className="crumb" href={listFor(me)}>
        {me.customers.length === 1 ? me.customers[0]!.name : listName(me)}
      </Link>
      {/* Another heading once it is known, so that it gets the focus. */}
      <PageTitle key={title} page={theirs ?? 'Customer'} ref={heading}>
        {title}
      </PageTitle>
      {wasRemoved && <p>Everything it had here is deleted.</p>}
      {hasLeft && <p>You can't open it any more. Only notify's team can add you again.</p>}
      {isGone && !wasRemoved && !hasLeft && (
        <p>
          The address may be incomplete, or{' '}
          {me.owner ? 'the customer was removed.' : "you are no longer on this customer's list."}
        </p>
      )}
      {!isGone && <AnswerProblem answer={answer.problem ? answer : { ...answer, data: null }} title={heading} />}
    </>
  );
}
