import { useState } from 'react';
import type { ChannelView } from '../../../service/src/admin/admin.contract.js';
import { api, type FieldErrors } from '../api.js';
import { Field } from '../components/field.js';
import type { Worker } from '../words.js';
import { ChannelForm } from './channel-form.js';

interface PushFormProps {
  saved: boolean;
  channel: ChannelView;
  worker: Worker;
  reload: () => Promise<boolean>;
}

export function PushForm({ saved, channel, worker, reload }: PushFormProps) {
  const [accessToken, setAccessToken] = useState('');

  const check = (): FieldErrors => (accessToken.trim() ? {} : { accessToken: 'Enter the token.' });

  const save = async () => {
    await api.savePush({ accessToken });
    // Saved, so nothing here keeps it.
    setAccessToken((now) => (now === accessToken ? '' : now));
    await reload();
  };

  return (
    <ChannelForm
      channel={{ ...channel, channel: 'push' }}
      worker={worker}
      isSaved={saved}
      isChanged={accessToken !== ''}
      worked={() => 'Expo accepts the token.'}
      check={check}
      save={save}
      reload={reload}
    >
      {(errors) => (
        <Field label="Expo access token" error={errors.accessToken}>
          {(control) => (
            <input
              {...control}
              name="accessToken"
              type="password"
              autoComplete="new-password"
              placeholder={saved ? 'Saved. Enter a new one to replace it' : undefined}
              value={accessToken}
              onChange={(event) => setAccessToken(event.target.value)}
            />
          )}
        </Field>
      )}
    </ChannelForm>
  );
}
