import type { MeView, Problem } from '../../../service/src/admin/admin.contract.js';
import { formOf } from '../address.js';
import type { Dashboard } from '../api.js';
import { Alert } from '../components/alert.js';
import { Link } from '../components/link.js';
import { Notice } from '../components/notice.js';
import { problemTrouble, workerNeverSeen } from '../words.js';

// Before the first worker ran nothing is broken, it only hasn't started.
const isNotStarted = (problem: Problem) => problem.kind === 'worker' && !problem.seenAt;

export const problemTitles = ({ problems, answeredAt }: Dashboard, me: MeView): string[] =>
  problems.filter((problem) => !isNotStarted(problem)).map((problem) => problemTrouble(problem, me, answeredAt).title);

// What is broken, above everything else, each with the way to where it is
// repaired.
export function Problems({ view: { problems, answeredAt }, me }: { view: Dashboard; me: MeView }) {
  if (!problems.length) return null;
  return (
    <div className="stack problems">
      {problems.map((problem) => {
        if (isNotStarted(problem)) {
          return (
            <Notice key="worker" kind="waiting">
              {workerNeverSeen(me.owner)}
            </Notice>
          );
        }
        const { title, text, repair } = problemTrouble(problem, me, answeredAt);
        return (
          <Alert key={keyOf(problem)} title={title}>
            <p>{text}</p>
            {repair && (
              <Link className="button main" href={formOf(repair.customerId, `account/${repair.accountId}`)}>
                <span>
                  {repair.action} <span className="unseen">for {repair.whose}</span>
                </span>
              </Link>
            )}
            {/* `events` gets its button here with the page Activity. */}
          </Alert>
        );
      })}
    </div>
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
