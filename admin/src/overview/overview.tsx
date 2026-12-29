import type { ChannelView } from '../../../service/src/admin/admin.contract.js';
import { api } from '../api.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { Icon } from '../components/icon.js';
import { Link } from '../components/link.js';
import { List } from '../components/list.js';
import { PageTitle } from '../components/page-title.js';
import { Section } from '../components/section.js';
import { State } from '../components/state.js';
import { useAnswer } from '../use-answer.js';
import { ago, CHANNEL_NAMES, headline, when } from '../words.js';

const REFRESH_MS = 30_000;

export function Overview() {
  const answer = useAnswer(api.channels, REFRESH_MS);
  const { data } = answer;
  const { title, bad, text, problems } = data
    ? headline(data)
    : { title: 'Overview', bad: false, text: null, problems: [] };

  return (
    <>
      {/* Always the same elements, so that the title keeps the focus. */}
      <div className={bad ? 'headline alert' : 'headline'} role="status">
        <PageTitle page="Overview">
          {bad && <Icon name="bad" />}
          {title}
        </PageTitle>
        {text && <p>{text}</p>}
        {problems.map((problem) => (
          <div key={problem.channel} className="cause">
            <p>
              {problems.length > 1 && <strong>{CHANNEL_NAMES[problem.channel]}: </strong>}
              {problem.text}
            </p>
            {problem.action && (
              <Link className="button main" href="/settings">
                {problem.action}
              </Link>
            )}
          </div>
        ))}
      </div>
      <AnswerProblem answer={answer} />
      {data && (
        <Section
          title="Channels"
          aside={
            data.workerSeenAt && <span className="small">Worker seen {ago(data.workerSeenAt, data.answeredAt)}</span>
          }
        >
          <List columns>
            {data.channels.map((channel) => (
              <ChannelRow key={channel.channel} channel={channel} known={data.workerSeenAt !== null} />
            ))}
          </List>
        </Section>
      )}
    </>
  );
}

function ChannelRow({ channel, known }: { channel: ChannelView; known: boolean }) {
  const name = CHANNEL_NAMES[channel.channel];
  return (
    <li>
      <span className="name">
        <Icon name={channel.channel} />
        {name}
      </span>
      <State state={channel.state} known={known} />
      {known && (
        <span className="detail small">
          <Detail channel={channel} />
        </span>
      )}
      {/* A missing variable can't be set on this page. */}
      {known && channel.state === 'off' && !channel.missing && (
        <Link className="button action" href="/settings">
          Set up <span className="unseen">{name}</span>
        </Link>
      )}
    </li>
  );
}

const LAST_SUCCESS = { bell: 'Last line written', push: 'Last accepted', email: 'Last sent' };

function Detail({ channel: { channel, state, missing, failure, lastSuccessAt } }: { channel: ChannelView }) {
  switch (state) {
    case 'off':
      if (missing) return `The variable ${missing} is not set`;
      return channel === 'email' ? 'No mail account yet' : 'No Expo token yet';
    case 'untested':
      return 'Nothing sent or tested since it was set up';
    case 'unreadable':
      return "The saved secret can't be opened";
    case 'failing':
      return (
        failure && (
          <>
            Code <code>{failure.code}</code>
          </>
        )
      );
    case 'working':
      return lastSuccessAt ? `${LAST_SUCCESS[channel]} ${when(lastSuccessAt)}` : 'Nothing written yet';
  }
}
