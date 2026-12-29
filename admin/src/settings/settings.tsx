import { useCallback } from 'react';
import { api } from '../api.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { PageTitle } from '../components/page-title.js';
import { useAnswer } from '../use-answer.js';
import { EmailForm } from './email-form.js';
import { History } from './history.js';
import { PushForm } from './push-form.js';

async function load(signal: AbortSignal) {
  const [settings, { workerSeenAt, channels }, me] = await Promise.all([
    api.settings(signal),
    api.channels(signal),
    api.me(signal),
  ]);
  const channel = (name: 'email' | 'push') => channels.find((one) => one.channel === name)!;
  return { settings, me, workerKnown: workerSeenAt !== null, email: channel('email'), push: channel('push') };
}

export function Settings() {
  const answer = useAnswer(load);
  const history = useAnswer(api.history);
  const { data } = answer;
  const { reload: reloadSettings } = answer;
  const { reload: reloadHistory } = history;
  // After a save, a test or a removal. Whether the settings are the new ones.
  const reload = useCallback(async () => {
    const [isNew] = await Promise.all([reloadSettings(), reloadHistory()]);
    return isNew;
  }, [reloadSettings, reloadHistory]);

  return (
    <>
      <PageTitle page="Settings">Settings</PageTitle>
      <div className="split">
        <div className="stack">
          <AnswerProblem answer={answer} />
          {data && (
            <>
              <EmailForm
                saved={data.settings.email.saved}
                channel={data.email}
                workerKnown={data.workerKnown}
                myAddress={data.me.email}
                reload={reload}
              />
              <PushForm
                saved={data.settings.push.saved !== null}
                channel={data.push}
                workerKnown={data.workerKnown}
                reload={reload}
              />
            </>
          )}
        </div>
        <History newest={history} />
      </div>
    </>
  );
}
