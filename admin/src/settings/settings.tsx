import { useCallback, useRef } from 'react';
import { api } from '../api.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { PageTitle } from '../components/page-title.js';
import { useAnswer } from '../use-answer.js';
import { workerOf } from '../words.js';
import { EmailForm } from './email-form.js';
import { History } from './history.js';
import { PushForm } from './push-form.js';

async function load(signal: AbortSignal) {
  const [settings, view, me] = await Promise.all([api.settings(signal), api.channels(signal), api.me(signal)]);
  const channel = (name: 'email' | 'push') => view.channels.find((one) => one.channel === name)!;
  return { settings, me, worker: workerOf(view), email: channel('email'), push: channel('push') };
}

export function Settings() {
  const heading = useRef<HTMLHeadingElement>(null);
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
      <PageTitle page="Settings" ref={heading}>
        Settings
      </PageTitle>
      <div className="split">
        <div className="stack">
          <AnswerProblem answer={answer} title={heading} />
          {data && (
            <>
              <EmailForm
                saved={data.settings.email.saved}
                channel={data.email}
                worker={data.worker}
                myAddress={data.me.email}
                reload={reload}
              />
              <PushForm
                saved={data.settings.push.saved !== null}
                channel={data.push}
                worker={data.worker}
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
