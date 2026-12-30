import { type RefObject, useState } from 'react';
import type { AccountChannel, AppView, CustomerView } from '../../../service/src/admin/admin.contract.js';
import { pathOf } from '../address.js';
import { api, type FieldErrors } from '../api.js';
import { Button } from '../components/button.js';
import { Select } from '../components/select.js';
import { Cancel } from '../components/cancel.js';
import { Field } from '../components/field.js';
import { FormResult } from '../components/form-result.js';
import { PageTitle } from '../components/page-title.js';
import { useForm } from '../use-form.js';
import { CHANNEL_NAMES, CHANNELS } from '../words.js';

interface AppFormProps {
  customer: CustomerView;
  // Null: a new one.
  app: AppView | null;
  // Only the owner says who sends as this app.
  ownsAll: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  reload: () => Promise<void>;
  onDone: (said: string) => void;
}

export function AppForm({ customer, app, ownsAll, heading, reload, onDone }: AppFormProps) {
  // Only what was typed or chosen here, and only that is sent.
  const [name, setName] = useState('');
  const [publisherId, setPublisherId] = useState<string>();
  const [picked, setPicked] = useState<Partial<Record<AccountChannel, string | null>>>({});
  // Without an account that was removed since: the list shows what is saved then.
  const chosen: typeof picked = Object.fromEntries(
    Object.entries(picked).filter(([, id]) => id === null || customer.accounts.some((account) => account.id === id)),
  );
  const form = useForm<'save'>();
  const machineUser = publisherId ?? app?.publisherId ?? '';

  const check = (): FieldErrors => ({
    ...(!app && !name.trim() && { app: "Enter the app's name." }),
    ...(ownsAll && !machineUser.trim() && { publisherId: "Enter the machine user's id." }),
  });

  const save = async () => {
    if (app) await api.changeApp(customer.id, app.app, { publisherId: publisherId?.trim(), accounts: chosen });
    else await api.addApp(customer.id, { app: name.trim(), publisherId: machineUser.trim() });
    await reload();
    if (form.isOpen()) {
      onDone(
        app
          ? `The app ${app.app} was saved.`
          : `The app ${name.trim()} was added. ${
              customer.accounts.length
                ? 'Edit it to choose the accounts it sends with.'
                : 'Next, add an account for it to send with.'
            }`,
      );
    }
    return null;
  };

  return (
    <>
      <PageTitle page={app?.app ?? 'Add an app'} ref={heading}>
        {app?.app ?? 'Add an app'}
      </PageTitle>
      <form ref={form.ref} className="panel pad form narrow" noValidate onSubmit={form.submit('save', check, save)}>
        {!app && (
          <>
            <p>Check the name before you add it: an app can't be renamed or removed later.</p>
            <Field
              label="App"
              error={form.errors.app}
              hint="Small letters, digits and dashes, like menu-app. The app itself must use the same name."
            >
              {(control) => (
                <input
                  {...control}
                  name="app"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={63}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              )}
            </Field>
          </>
        )}
        {ownsAll && (
          <Field
            label="Machine user"
            error={form.errors.publisherId}
            hint={
              <>
                The id of the login that the app sends with. <code>quarantine machine list --json</code> shows it.
              </>
            }
          >
            {(control) => (
              <input
                {...control}
                name="publisherId"
                autoComplete="off"
                inputMode="numeric"
                value={machineUser}
                onChange={(event) => setPublisherId(event.target.value)}
              />
            )}
          </Field>
        )}
        {app && (
          <div className="pair">
            {CHANNELS.map((channel) => {
              const accounts = customer.accounts.filter((account) => account.channel === channel);
              return (
                <Field
                  key={channel}
                  label={CHANNEL_NAMES[channel]}
                  error={form.errors[`accounts.${channel}`]}
                  hint={
                    accounts.length
                      ? 'The account it sends with. Off: nothing is sent.'
                      : `${customer.name} has no account for this yet. Add one first.`
                  }
                >
                  {(control) => (
                    <Select
                      {...control}
                      name={`accounts.${channel}`}
                      value={(channel in chosen ? chosen[channel] : app.accounts[channel]) ?? ''}
                      onChange={(event) => setPicked((old) => ({ ...old, [channel]: event.target.value || null }))}
                    >
                      <option value="">Off</option>
                      {accounts.map(({ id, name: account }) => (
                        <option key={id} value={id}>
                          {account}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              );
            })}
          </div>
        )}
        <FormResult result={form.result} />
        <div className="actions">
          <Button type="submit" look="main" busy={form.doing && 'Saving…'}>
            {app ? 'Save' : 'Add'}
          </Button>
          <Cancel href={pathOf(customer.id)} disabled={form.doing !== null} />
        </div>
      </form>
    </>
  );
}
