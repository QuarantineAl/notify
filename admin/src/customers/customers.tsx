import { type ReactNode, useRef, useState } from 'react';
import type { AccountChannel, CustomerView } from '../../../service/src/admin/admin.contract.js';
import { type Place, formOf, goTo, pathOf } from '../address.js';
import { api, type Customers as View } from '../api.js';
import { Alert } from '../components/alert.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { Button } from '../components/button.js';
import { Link } from '../components/link.js';
import { PageTitle } from '../components/page-title.js';
import { State } from '../components/state.js';
import { Table } from '../components/table.js';
import { type Answer, useAnswer } from '../use-answer.js';
import { CHANNEL_NAMES, CHANNELS, channelState, troublesOf, when, type Worker, workerOf } from '../words.js';
import { Customer } from './customer.js';
import { NameForm } from './name-form.js';
import { WorkerNotice } from './worker-notice.js';

const REFRESH_MS = 30_000;

interface CustomersProps {
  place: Place;
  // The confirmed one in the login, where a test goes. Null: it has none.
  // Undefined: not known yet.
  myAddress: string | null | undefined;
}

// The list, or the customer that the address names.
export function Customers({ place, myAddress }: CustomersProps) {
  const answer = useAnswer(api.customers, REFRESH_MS);
  const { data } = answer;
  if (!place.customerId) return <CustomerList answer={answer} />;
  const customer = data?.customers.find(({ id }) => id === place.customerId);
  if (!data || !customer) return <NoCustomer answer={answer} />;
  return (
    <Customer key={customer.id} customer={customer} view={data} answer={answer} place={place} myAddress={myAddress} />
  );
}

function CustomerList({ answer }: { answer: Answer<View> }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [adding, setAdding] = useState(false);
  const { data, reload } = answer;
  const troubles = data ? troublesOf(data) : [];

  const add = async (name: string) => {
    const { id } = await api.addCustomer({ name });
    await reload();
    return () => goTo(pathOf(id));
  };

  return (
    <>
      <div className="head">
        <PageTitle page="Customers" ref={heading}>
          Customers
        </PageTitle>
        {data && (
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
        <WorkerNotice view={data} />
      ) : (
        troubles.map(({ title, text, repair }) => (
          <Alert key={repair?.accountId ?? title} title={title}>
            <p>{text}</p>
            {repair && (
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
            {customer.pausedAt && <span className="small block">Paused since {when(customer.pausedAt)}</span>}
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
  const state = channelState(customer, channel);
  return state ? <State state={state} worker={worker} /> : <span className="mute">Not set up</span>;
}

// Until the answer is there, or when the address names nobody.
function NoCustomer({ answer }: { answer: Answer<View> }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const isKnown = answer.data !== null && !answer.problem;
  return (
    <>
      <Link className="crumb" href="/">
        All customers
      </Link>
      <PageTitle page="Customer" ref={heading}>
        {isKnown ? 'There is no such customer' : 'Customer'}
      </PageTitle>
      {isKnown ? <p>The address may be incomplete.</p> : <AnswerProblem answer={answer} title={heading} />}
    </>
  );
}
