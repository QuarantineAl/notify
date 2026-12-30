import { useState } from 'react';
import type { FieldErrors } from '../api.js';
import { Button } from '../components/button.js';
import { Dialog } from '../components/dialog.js';
import { Field } from '../components/field.js';
import { FormResult } from '../components/form-result.js';
import { useForm } from '../use-form.js';

interface NameFormProps {
  title: string;
  action: 'Add' | 'Save';
  initialName?: string;
  // What it returns is done once this is closed.
  save: (name: string) => Promise<(() => void) | null>;
  onClose: () => void;
}

// A customer's name, for a new one or another name.
export function NameForm({ title, action, initialName = '', save, onClose }: NameFormProps) {
  const [name, setName] = useState(initialName);
  const form = useForm<'save'>();

  const submit = form.submit(
    'save',
    (): FieldErrors => (name.trim() ? {} : { name: 'Enter a name.' }),
    async () => {
      const next = await save(name.trim());
      if (form.isOpen()) {
        onClose();
        next?.();
      }
      return null;
    },
  );

  return (
    <Dialog title={title} onClose={onClose} locked={form.doing !== null}>
      <form ref={form.ref} className="form" noValidate onSubmit={submit}>
        <Field label="Name" error={form.errors.name} hint="Of the organization, as everyone here knows it.">
          {(control) => (
            <input
              {...control}
              name="name"
              autoComplete="off"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <FormResult result={form.result} />
        <div className="actions">
          <Button type="submit" look="main" busy={form.doing && 'Saving…'}>
            {action}
          </Button>
          <Button onClick={onClose} disabled={form.doing !== null}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
