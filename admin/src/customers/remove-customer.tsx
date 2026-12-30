import { type RefObject, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CustomerView } from '../../../service/src/admin/admin.contract.js';
import { api } from '../api.js';
import { Button } from '../components/button.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { FormResult } from '../components/form-result.js';
import { Section } from '../components/section.js';
import { useForm } from '../use-form.js';
import { inWords } from '../words.js';

interface RemoveCustomerProps {
  customer: CustomerView;
  heading: RefObject<HTMLHeadingElement | null>;
  reload: () => Promise<void>;
}

// For the owner, below everything that is used every day.
export function RemoveCustomer(props: RemoveCustomerProps) {
  const [asking, setAsking] = useState(false);
  return (
    <Section title="Remove">
      <p>Deletes this customer with everything it has here. That can't be undone.</p>
      <Button onClick={() => setAsking(true)}>Remove this customer</Button>
      {asking && <RemoveDialog {...props} onClose={() => setAsking(false)} />}
    </Section>
  );
}

function RemoveDialog({ customer, heading, reload, onClose }: RemoveCustomerProps & { onClose: () => void }) {
  const { id, name, apps } = customer;
  const [typed, setTyped] = useState('');
  const form = useForm<'remove'>();
  // A phone's keyboard likes to add a space.
  const isRight = typed.trim() === name;

  const remove = async () => {
    try {
      await api.removeCustomer(id, name);
    } catch (error) {
      // It may have another name since: then the hint says which.
      await reload();
      throw error;
    }
    // It closes first: the page behind it can't have the focus before.
    flushSync(onClose);
    await reload();
    // The button that opened this is gone.
    heading.current?.focus();
    return null;
  };

  const hint = (
    <>
      To go on, enter it exactly: <strong className="exact">{name}</strong>
    </>
  );

  return (
    <Dialog title={`Remove ${name}?`} onClose={onClose} locked={form.doing !== null}>
      <form ref={form.ref} className="form" noValidate onSubmit={form.submit('remove', () => ({}), remove)}>
        <p>
          {apps.length
            ? `What ${inWords(apps.map(({ app }) => app))} ${apps.length > 1 ? 'send' : 'sends'} is refused at once, and`
            : 'At once,'}{' '}
          the people of {name} no longer see it here.
        </p>
        <p>
          Then all it has is deleted: accounts with their passwords, people, notifications, numbers and history. This
          can't be undone.
        </p>
        <p>
          One line stays in the history{apps.length > 0 && ", and the names of its apps can't be used again"}. Backups
          keep the data until they expire.
        </p>
        <Field
          label="Name of the customer"
          // It may have been renamed: then the name is needed most.
          error={
            form.errors.name && (
              <>
                {form.errors.name}. {hint}
              </>
            )
          }
          hint={hint}
        >
          {(control) => (
            <input
              {...control}
              name="name"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
        </Field>
        <FormResult result={form.result} />
        <div className="actions">
          {/* Disabled, it also keeps the Enter key from sending the form. */}
          <Button type="submit" look="main" busy={form.doing && 'Removing…'} disabled={!isRight}>
            Remove for good
          </Button>
          <Button onClick={onClose} disabled={form.doing !== null}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
