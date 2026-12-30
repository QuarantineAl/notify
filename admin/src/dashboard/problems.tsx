import { useId } from 'react';
import type { MeView, Problem } from '../../../service/src/admin/admin.contract.js';
import { formOf } from '../address.js';
import type { Dashboard } from '../api.js';
import { Alert } from '../components/alert.js';
import { Icon } from '../components/icon.js';
import { Link } from '../components/link.js';
import { List } from '../components/list.js';
import { Notice } from '../components/notice.js';
import { problemTrouble, type Trouble, workerNeverSeen } from '../words.js';

// Before the first worker ran nothing is broken, it only hasn't started.
const isNotStarted = (problem: Problem) => problem.kind === 'worker' && !problem.seenAt;

export const problemTitles = ({ problems, answeredAt }: Dashboard, me: MeView): string[] =>
  problems.filter((problem) => !isNotStarted(problem)).map((problem) => problemTrouble(problem, me, answeredAt).title);

// What is broken, above everything else, each with the way to where it is
// repaired. Several share one panel, so that the numbers stay in sight.
export function Problems({ view: { problems, answeredAt }, me }: { view: Dashboard; me: MeView }) {
  const id = useId();
  const broken = problems.filter((problem) => !isNotStarted(problem));
  const troubles = broken.map((problem) => ({ key: keyOf(problem), ...problemTrouble(problem, me, answeredAt) }));
  if (!problems.length) return null;
  return (
    <div className="stack problems">
      {broken.length < problems.length && <Notice kind="waiting">{workerNeverSeen(me.owner)}</Notice>}
      {troubles.length === 1 &&
        troubles.map(({ key, title, text, repair }) => (
          <Alert key={key} title={title}>
            <p>{text}</p>
            <Repair repair={repair} look="main" />
          </Alert>
        ))}
      {troubles.length > 1 && (
        <section aria-labelledby={id}>
          <h2 id={id}>{troubles.length} problems</h2>
          <List>
            {troubles.map(({ key, title, brief, repair }) => (
              <li key={key}>
                <Icon name="bad" />
                <div>
                  <h3>{title}</h3>
                  <p className="small">{brief}</p>
                </div>
                <Repair repair={repair} />
              </li>
            ))}
          </List>
        </section>
      )}
    </div>
  );
}

// `events` gets its button here with the page Activity.
function Repair({ repair, look = '' }: { repair: Trouble['repair']; look?: 'main' | '' }) {
  if (!repair) return null;
  return (
    <Link className={`button ${look}`} href={formOf(repair.customerId, `account/${repair.accountId}`)}>
      <span>
        {repair.action} <span className="unseen">for {repair.whose}</span>
      </span>
    </Link>
  );
}

function keyOf(problem: Problem): string {
  switch (problem.kind) {
    case 'worker':
      return 'worker';
    case 'account':
      return problem.accountId;
    case 'events':
      return problem.customerId;
  }
}
