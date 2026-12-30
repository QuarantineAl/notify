import { type RefObject, useState } from 'react';
import type { CustomerView, MemberRole, MeView, PersonView } from '../../../service/src/admin/admin.contract.js';
import { pathOf } from '../address.js';
import { api, type FieldErrors } from '../api.js';
import { Button } from '../components/button.js';
import { Cancel } from '../components/cancel.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { FormResult } from '../components/form-result.js';
import { PageTitle } from '../components/page-title.js';
import { leftCustomer } from '../me.js';
import { isLastOne } from '../rights.js';
import { useForm } from '../use-form.js';
import { LAST_ONE, personName, ROLES } from '../words.js';

interface PersonFormProps {
  me: MeView;
  customer: CustomerView;
  // Null: a new one.
  person: PersonView | null;
  heading: RefObject<HTMLHeadingElement | null>;
  reload: () => Promise<void>;
  onDone: (said: string) => void;
}

// Someone who may open the page for a customer: add, change what they can do,
// remove.
export function PersonForm({ me, customer, person, heading, reload, onDone }: PersonFormProps) {
  const [id, setId] = useState('');
  // Undefined: as it is saved. A new one can do less until someone decides.
  const [chosen, setChosen] = useState<MemberRole>();
  const role = chosen ?? person?.role ?? 'viewer';
  const [asking, setAsking] = useState(false);
  const form = useForm<'save' | 'remove'>();
  const { doing } = form;
  const title = person ? personName(person) : 'Add a person';
  // The owner may be on a list too, and loses nothing with it.
  const isReader = !me.owner && person?.id === me.id;

  // `closeFirst`: the new answer may have nothing for this form any more, and
  // then it is gone before it can say anything.
  const finish = async (said: string, closeFirst: boolean) => {
    if (closeFirst && form.isOpen()) onDone(said);
    await reload();
    if (!closeFirst && form.isOpen()) onDone(said);
    return null;
  };
  // Somebody else may have changed the people since: then the page says so.
  const change = async (work: () => Promise<unknown>, said: string, closeFirst = isReader) => {
    try {
      await work();
    } catch (error) {
      if (person) await reload();
      throw error;
    }
    return finish(said, closeFirst);
  };

  const save = () =>
    person
      ? change(() => api.changePerson(customer.id, person.id, { role }), `${title} was saved.`)
      : change(() => api.addPerson(customer.id, { id: id.trim(), role }), `The person ${id.trim()} was added.`);
  const remove = ({ id: personId }: PersonView) => {
    setAsking(false);
    const work = async () => {
      await api.removePerson(customer.id, personId);
      if (isReader) leftCustomer.set({ id: customer.id, name: customer.name });
    };
    void form.run('remove', () => change(work, `${title} was removed.`, true));
  };
  const check = (): FieldErrors => (person || id.trim() ? {} : { id: 'Enter their id.' });

  if (person && isLastOne(me, customer, person)) {
    return (
      <>
        <PageTitle page={title} ref={heading}>
          {title}
        </PageTitle>
        <p>
          {ROLES.manager.name}. {LAST_ONE}
        </p>
      </>
    );
  }
  return (
    <>
      <PageTitle page={title} ref={heading}>
        {title}
      </PageTitle>
      <form ref={form.ref} className="stack narrow" noValidate onSubmit={form.submit('save', check, save)}>
        {!person && (
          <div className="panel pad form">
            <p>
              They sign in with their own login, which needs the role <code>notify:member</code>.
            </p>
            <Field
              label="Their Zitadel user id"
              error={form.errors.id}
              hint={
                <>
                  Once their login has this role, they open notify's page: it shows their id, with a Copy button. Or run{' '}
                  <code>quarantine user show &lt;email&gt; --json</code>.
                </>
              }
            >
              {(control) => (
                <input
                  {...control}
                  name="id"
                  autoComplete="off"
                  inputMode="numeric"
                  value={id}
                  onChange={(event) => setId(event.target.value)}
                />
              )}
            </Field>
          </div>
        )}
        <fieldset className="choice">
          <legend className="unseen">What they can do</legend>
          {(['manager', 'viewer'] as const).map((one) => (
            <label key={one}>
              <input type="radio" name="role" value={one} checked={one === role} onChange={() => setChosen(one)} />
              <strong>{ROLES[one].name}</strong>
              <span className="small">{ROLES[one].about}</span>
            </label>
          ))}
        </fieldset>
        {isReader && role === 'viewer' && (
          <p className="small">This is you: once it is saved, you can't change it back yourself.</p>
        )}
        <FormResult result={form.result} />
        <div className="actions">
          <Button
            type="submit"
            look="main"
            busy={doing === 'save' && 'Saving…'}
            disabled={doing !== null && doing !== 'save'}
          >
            {person ? 'Save' : 'Add'}
          </Button>
          {person ? (
            <Button
              look="quiet"
              busy={doing === 'remove' && 'Removing…'}
              disabled={doing !== null && doing !== 'remove'}
              onClick={() => setAsking(true)}
            >
              Remove
            </Button>
          ) : (
            <Cancel href={pathOf(customer.id)} disabled={doing !== null} />
          )}
        </div>
      </form>
      {person && asking && (
        <Dialog title={isReader ? 'Remove yourself?' : `Remove ${title}?`} onClose={() => setAsking(false)}>
          <p>
            {isReader ? 'You lose access' : 'They lose access'} to {customer.name} at once.{' '}
            {me.owner ? 'You can add them again.' : "Only notify's team can add someone again."}
          </p>
          <div className="actions">
            <Button look="main" onClick={() => remove(person)}>
              Remove
            </Button>
            <Button onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
