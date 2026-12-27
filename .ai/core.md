# Core rules

Read this on every coding task. It lists the rules agents most often break, in short, each with the ID of the full rule. It does not replace the rules: when a line here and a rule file seem to differ, the rule file wins. Rule priority and conflict handling are in [`instructions.md`](./instructions.md).

## How to work

- Read `.ai/project/profile.md` and the rule files [`instructions.md`](./instructions.md) lists for the task. Take the stack and versions from the project's manifests, not from assumptions (WFLOW-01, WFLOW-02).
- New code follows the project's existing architecture, structure and naming. Decisions recorded in the profile win over the general rules, never over security, correctness or data integrity (WFLOW-03, ADEC-02).
- Make the smallest change that does the task. No drive-by refactoring, reformatting, renaming or dependency upgrades (WFLOW-07, WFLOW-08, DEP-10).
- Never silently skip a MUST. Name the rule ID and the reason when you deviate (WFLOW-06).
- Stop and ask when the requirement is ambiguous in a way that changes the design or data, or when a material architectural decision is not settled (WFLOW-05, ADEC-03).

## Keep it simple

- No features, options, parameters or layers for requirements that are not in the task (DKY-04).
- Before adding a service, repository, interface, factory, event, module or other abstraction, run its decision tree in `01-architecture/architectural-decisions.md`. If the tree says no, do not add it, not even for symmetry (ADEC-01, ADEC-04, ADEC-05).
- One home for each business rule, calculation and constant. Extract shared code only when the copies change for the same reason (DKY-01, DKY-02, DKY-05).
- No new dependency for what the language, framework or an installed library already does, and no second library for the same job (DEP-07, DEP-08).
- No repository that only forwards to the ORM (DACC-06).

## Where code goes

- A controller validates input into a typed object, takes identity from the authenticated context, and holds no business rules, SQL, transactions or external calls (CTRL-01, CTRL-03, CTRL-04, CTRL-05, CTRL-06).
- Each business operation lives in one use case or service method. Services never see transport types or throw HTTP errors (SVC-01, SVC-05).
- Never return ORM models or rows as API responses. Map to an explicit response shape (DACC-08, DPROT-10).
- Dependencies point inward and have no cycles (DEP-01, DEP-02).

## Security: never traded away

- Validate all external input on the server against an explicit schema, and copy only allowlisted fields (INSEC-01, INSEC-08, VALID-05).
- Values reach SQL and other query languages only as bound parameters. Never pass input to a shell, `eval`, or a raw-HTML sink (DACC-04, INSEC-02, INSEC-10, INSEC-12, INSEC-13).
- Deny by default. Authorize every non-public request on the server, for the specific object, and apply the same rule inside list and search queries (AUTHZ-01, AUTHZ-02, AUTHZ-03, AUTHZ-05).
- No secrets in code, committed config, logs, URLs or client bundles, and no fallback default for a secret. If you find a real-looking secret, tell the user (SECRET-09, SECRET-10, SECRET-11, SECRET-12, SECRET-13, SECRET-14).
- No personal data in logs, traces, error reports or URLs (DPROT-13).

## Data

- All writes of one business operation run in one transaction, set in the use case. A check followed by a write based on it is atomic (TXN-01, TXN-02, TXN-03).
- Never keep a transaction open across a call to an external system (TXN-09, SVC-07).
- Schema changes go through a new, backward-compatible migration. Never edit a migration that has been applied to a shared environment (MIGR-01, MIGR-02, MIGR-03).
- Retried endpoints and every message, event and webhook handler must be safe to run twice (IDEM-01, IDEM-05).

## Errors, calls and logs

- Never swallow an error. Catch only to recover, translate, add context or clean up (ERR-06, ERR-09).
- One central error handler per entry point. Unknown errors become a generic 500 with no internal detail (ERR-02, ERR-04, ERR-10).
- Adapters turn provider errors into project errors and keep the original as the cause (ERR-05, ERR-13).
- Every outbound call has an explicit timeout. Retry only idempotent operations on transient failures, a bounded number of times, with backoff and jitter (RESIL-01, RESIL-02, RESIL-03, RESIL-04).
- Structured logs carry the correlation ID. Log an error once, where it is handled. Never log secrets or sensitive personal data (LOG-01, LOG-02, LOG-04, LOG-10, LOG-12).

## Tests and done

- A behaviour change comes with tests. A bug fix comes with a test that fails without the fix (TSTRAT-01, TSTRAT-02).
- Never make a check pass by skipping, deleting or loosening it, or by adding a suppression. A test that fails for a reason outside your change may be skipped only with a reason and an issue link, named in your summary (TSTRAT-06, TORG-07, DONE-11).
- Before you say done: run the tests, the linter and the type check, and read your whole diff (DONE-01, DONE-02, DONE-03, DONE-05).
- Report what ran and what did not, truthfully (DONE-08, DONE-10). Do not commit, push, open a pull request or deploy unless asked (DONE-13).

## Going deeper

For each file the task table in [`instructions.md`](./instructions.md) lists, read the top of the file down to `## 1. Purpose`: the header and the *At a glance* list, which names every MUST rule in that file. Read the whole file for the one or two files at the centre of the change, for any security file the task touches, and for any file whose glance line you cannot apply with confidence.
