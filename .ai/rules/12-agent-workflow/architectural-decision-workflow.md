# Architectural Decision Workflow

> Scope: what the agent does when it reaches an architectural decision point: recognise it, consult existing decisions and the decision rules, pick the simplest option, know when to ask the human, write an ADR, and record deviations; the decision trees themselves are owned by architectural-decisions in section 01.
> Rule ID prefix: `ADWF`
> Related: [architectural-decisions](../01-architecture/architectural-decisions.md), [pattern-selection](../04-design-patterns/pattern-selection.md), [ADR template](../../templates/architecture-decision-record.md), [project profile template](../../templates/project-profile.md), [instructions](../../instructions.md), [implementation-workflow](./implementation-workflow.md), [dependency-management](../01-architecture/dependency-management.md), [complexity-management](../00-foundation/complexity-management.md)

## At a glance

- **ADWF-01** Pause and decide deliberately when adding a new kind of component, module, deployable, database, dependency or infrastructure piece, or changing a boundary, public contract or persistence strategy.
- **ADWF-02** First check `.ai/project/profile.md`, the ADRs in `.ai/project/decisions/` and how the code already solves it. Follow an existing decision.
- **ADWF-03** With no prior decision, run the trees in architectural-decisions and pick the simplest option that meets current needs. More complexity needs a named, present need.
- **ADWF-04** Stop and ask the human, with options and a recommendation, when the decision is hard to reverse, contradicts a recorded decision, adds infrastructure or a paid service, changes security or data ownership, is a material close call, or is ADR-worthy.
- **ADWF-05, ADWF-07, ADWF-08** Record significant decisions (architectural style, persistence, CQRS, events, broker, module boundaries) as an ADR in `.ai/project/decisions/`, status `Proposed` until a human accepts. No ADR for minor decisions.
- **ADWF-06** Record a lasting deviation from a MUST rule in the profile: rule ID, what is done instead, reason, scope, date, who decided.
- **ADWF-09** Never edit or delete an accepted ADR to change its decision (supersede it with a new one), and never edit installed rule files under `.ai/rules/` to hide a deviation.
- **ADWF-10** Never record a deviation from a security, correctness or data-integrity rule on your own judgement. If a human insists, record it under *Differences not adopted*, not *Agreed deviations*.

## 1. Purpose

Most architecture is not decided in a design meeting. It is decided in the middle of a task, when the agent adds "just one" interface, queue or module. This file is the procedure for those moments. It makes sure a decision is noticed as a decision, is checked against what the project already decided, lands on the simplest option that works, goes to a human when it should, and leaves a record in proportion to its weight. It applies to every project; small projects will pass through it quickly and usually end at "do the simple thing".

## 2. Core Principles

- **A pattern is a tool, not a requirement.** The question is never "which pattern applies?" but "what is the simplest design that meets today's actual need?"
- **Existing decisions are followed, not re-litigated.** If the project already chose, the agent's job is to apply the choice or raise a reasoned objection, not to choose again quietly.
- **Reversibility sets the price of being wrong.** A decision that is cheap to undo can be made quickly and locally. One that is expensive to undo deserves a human and a record.
- **Complexity needs a present, named reason.** "We might need it" is not a reason. "Refunds must survive a payment gateway outage" is.
- **Records are for significant choices only.** An ADR for every helper function buries the ones that matter.

## 3. Mandatory Rules

**MUST**

- **ADWF-01** The agent MUST treat the following as decision points and pause implementation to decide deliberately: adding a new kind of component the project does not yet have (service layer, repository, interface, factory, domain service, event, job queue, cache); adding a module, a deployable or a database; adding a third-party dependency or an infrastructure piece; choosing between structurally different designs; changing a module boundary, a public contract or a persistence strategy. Decisions made without noticing are made by default, and the default is usually "more".
- **ADWF-02** Before deciding, the agent MUST check for an existing decision: `.ai/project/profile.md`, the ADRs in `.ai/project/decisions/` (or the location the profile names, if the project keeps ADRs elsewhere), and how the codebase already solves the same question. Where one exists, the agent follows it. Deciding the same question twice in different ways is how codebases end up with three data-access styles.
- **ADWF-03** Where no decision exists, the agent MUST apply the decision trees in [architectural-decisions](../01-architecture/architectural-decisions.md) (and [pattern-selection](../04-design-patterns/pattern-selection.md) for patterns) and choose the simplest option that satisfies the current requirements. Choosing a more complex option requires naming the concrete, present need that the simpler one fails, because unneeded structure is paid for on every later change.
- **ADWF-04** The agent MUST stop and ask the human before proceeding when any of these holds:
  - the decision is expensive to reverse (data model shape, public API shape, persistence technology, splitting or merging deployables, authentication approach);
  - it contradicts or would change a recorded project decision;
  - it adds infrastructure, a paid service, a new deployable, or a dependency with a restrictive licence or large footprint;
  - it changes the security model or who owns which data;
  - two or more options are reasonable, they differ materially in cost or risk, and the requirements do not settle it;
  - it is one of the ADR-worthy decisions in ADWF-05.
  The human owns the long-term cost of these, so the human makes the call. The agent presents the options and a recommendation (section 5).
- **ADWF-05** Once made, a significant architectural decision MUST be recorded as an ADR in `.ai/project/decisions/` using [the ADR template](../../templates/architecture-decision-record.md). If the project already keeps ADRs elsewhere, use that location and make sure the profile names it. Significant means: choosing monolith, modular monolith or microservices; selecting an architectural style; choosing a persistence strategy or data-access approach; introducing CQRS; introducing event-driven communication or a message broker; changing major module boundaries; and other decisions of the same weight (authentication approach, multi-tenancy model, a core framework). Without the record, the reasoning is lost and the next person either undoes the decision or cannot safely change it.
- **ADWF-06** A lasting deviation from a MUST or MUST NOT rule MUST be recorded in `.ai/project/profile.md` with the rule ID, what is done instead, the reason, the scope it applies to, the date and who decided. An unrecorded deviation is indistinguishable from a mistake, will be flagged in every review, and will eventually be "fixed".

**MUST NOT**

- **ADWF-07** The agent MUST NOT write an ADR for a minor implementation decision (naming, which existing helper to use, extracting a function, adding a field, choosing between two equivalent library calls), because noise in the decision log hides the decisions that matter.
- **ADWF-08** The agent MUST NOT mark an ADR as accepted on its own authority. An ADR the agent writes has status `Proposed` until a human accepts it, because acceptance commits the team, not the agent.
- **ADWF-09** The agent MUST NOT edit or delete an accepted ADR to change its decision, and MUST NOT edit the installed rule files under `.ai/rules/` to make a deviation disappear. A changed decision is a new ADR that supersedes the old one; a deviation goes in the profile. History that is rewritten cannot explain the code that was built on it.
- **ADWF-10** A deviation MUST NOT be recorded against a security, correctness or data-integrity rule on the agent's own judgement. Those are level 1 in [instructions](../../instructions.md); a project decision does not outrank them. If a human insists after the agent has stated the risk plainly, the agent records it under *Differences not adopted* in the profile with who decided and why, never in the *Agreed deviations* table.

**SHOULD**

- The agent SHOULD prefer the option that keeps the next decision open (a function now, extractable to a service later) over one that commits early.
- For decisions below the ADR threshold that still shape the code (first use of a job queue in a small project, a new shared utility), the agent SHOULD mention the choice and its reason in the task summary.
- The recommendation SHOULD state what would make the agent choose differently ("if a second payment provider is planned this quarter, option B").
- The agent SHOULD keep ADRs short: one page is normal.

**SHOULD NOT**

- The agent SHOULD NOT present more than three options; if there are more, eliminate the weak ones first.
- The agent SHOULD NOT ask the human about decisions that are cheap to reverse and already answered by the decision trees.

**MAY**

- The agent MAY proceed without asking on a decision listed in ADWF-04 when the user's instructions for the task already make that decision explicitly. The ADR is still written.

## 4. Responsibilities

| This file | Elsewhere |
| --- | --- |
| Noticing a decision point | The decision trees ("should I create a service / repository / interface / …?") → [architectural-decisions](../01-architecture/architectural-decisions.md) |
| Looking up existing decisions | Choosing between patterns → [pattern-selection](../04-design-patterns/pattern-selection.md) |
| When to decide alone, when to ask | Whether to add a dependency → [dependency-management](../01-architecture/dependency-management.md) |
| Writing and filing ADRs | The ADR's fields → [ADR template](../../templates/architecture-decision-record.md) |
| Recording deviations | The profile's layout → [project profile template](../../templates/project-profile.md); priority and conflicts → [instructions](../../instructions.md) |

## 5. Implementation Guidelines

**Step 1. Recognise it.** Signals that you are at a decision point: you are about to create a folder or file of a kind the project has none of; you are about to add a line to the dependency manifest; you are writing "Manager", "Factory", "Provider", "Handler", "Bus" for the first time in this codebase; you can think of two quite different ways to build the thing; the change needs a new process, queue, table family or service.

**Step 2. Look for an existing answer.**

```bash
cat .ai/project/profile.md                         # architecture, conventions, deviations
ls .ai/project/decisions/                          # ADRs, by number and title
git grep -n -i "superseded\|status:" .ai/project/decisions/ | head
git grep -l "Repository" -- 'src/**'               # how does the code already do this?
```

Found a decision → follow it. If you believe it is wrong for the case at hand, do the task its way (or pause if that is impossible) and raise the objection with reasons; do not work around it.

**Step 3. Size the project.** Use the profile, or judge from the code, with the size words of this rule set: **small** (one team, one deployable, mostly CRUD), **medium** (real business rules, several feature areas), **large / complex domain**. The decision trees give different answers by size.

**Step 4. Run the decision tree.** Open [architectural-decisions](../01-architecture/architectural-decisions.md) at the matching question. Write down the answer and the condition that produced it.

**Step 5. Pick the simplest option that works.** List the options from simplest to most complex. Take the first one that meets every *current* requirement. For each more complex option you are tempted by, name the present need it serves. If you cannot, it is out (ADWF-03).

**Step 6. Decide alone, or ask?** Apply ADWF-04 (tree in section 6). When asking, give the human something they can answer in one reply:

```text
Decision needed: how refunds are triggered when an order is cancelled.

Context: cancelling a paid order must refund it. The payment gateway times out
several times a week (see incident notes in the profile). The project has no job queue yet.

Options
A. Refund inline in the cancel request.
   + no new infrastructure   − cancellation fails or hangs when the gateway is down
B. Database-backed job queue (the framework's built-in), refund as a job.   ← recommended
   + cancellation always succeeds, refund retries   − first background worker to deploy and monitor
C. Message broker and a payments worker service.
   + scales independently   − new infrastructure and a second deployable; nothing needs it today

Recommendation: B. It meets the requirement with the least new moving parts.
I would choose A if occasional failed cancellations are acceptable, and C only if a
broker is already planned for other reasons.
Reversibility: B → A is easy; B → C is a queue driver change.
This would be recorded as an ADR ("Introduce background jobs for payment side effects").
```

Then wait. Do not build the recommended option "in the meantime".

**Step 7. Record in proportion.**

| The decision is | Record |
| --- | --- |
| Answered by an existing decision | Nothing new |
| Minor and reversible (ADWF-07) | Nothing, or a line in the task summary |
| Shapes the code but is below ADR weight | A line in the task summary; a row under *Local conventions kept* in the profile, once the user agrees, if it sets a precedent others should follow |
| Significant (ADWF-05) | An ADR, status `Proposed`, linked from the profile once accepted |
| A lasting deviation from a MUST rule | A deviation entry in the profile (ADWF-06); plus an ADR if it is also significant |

**Writing the ADR.** File name: next free four-digit number, zero-padded, and a short title in kebab case: `.ai/project/decisions/0007-background-jobs-for-payment-side-effects.md`. Fill every field of the template: title, status, date, deciders, context, problem, decision, alternatives considered, advantages, disadvantages, consequences. Write the context so someone with no memory of this task understands the forces. State disadvantages honestly; an ADR with none was not thought through. To change a decision later, write a new ADR and set the old one's status to `Superseded by NNNN`; that status line is the only edit an accepted ADR receives.

**Recording a deviation in the profile.** Use the *Agreed deviations* table of [the profile template](../../templates/project-profile.md). An entry carries:

```markdown
| Rule ID | What is done instead | Reason | Scope | Date | Decided by |
| --- | --- | --- | --- | --- | --- |
| `CNTR-03` | PHP-FPM and nginx run in one container under a signal-forwarding supervisor | The hosting platform has no sidecar support | `shop-web` image only | 2026-12-09 | Lead developer |
```

A one-off deviation inside a single change (not lasting) is not written to the profile; it is named, with rule ID and reason, in the task summary and in a code comment where a reader would otherwise be surprised.

## 6. Decision Criteria

```text
Am I at a decision point (ADWF-01)?
├─ no  → carry on implementing.
└─ yes → Is there a recorded or established decision for this?
         ├─ yes → follow it. (Disagree? Raise it; do not route around it.) Stop.
         └─ no  → run the decision tree; pick the simplest option that works.
                  Does any ADWF-04 condition hold?
                  ├─ yes → present options + recommendation. Wait for the answer.
                  └─ no  → decide, implement, mention it in the summary.
                  Is the decision significant (ADWF-05)?
                  ├─ yes → write an ADR (Proposed → Accepted by a human).
                  └─ no  → no ADR.
                  Does the outcome break a MUST rule on a lasting basis?
                  ├─ yes, level-1 rule → not on the agent's judgement (ADWF-10).
                  ├─ yes, other rule → deviation entry in the profile.
                  └─ no  → done.
```

Quick calibration:

| Situation | Outcome |
| --- | --- |
| Extract a private function | Not a decision point |
| Add a `CancelOrder` use case in a project that has use cases | Follows precedent; no record |
| First service class in a small CRUD project with real logic to hold | Decision tree; decide alone; line in summary |
| Add a date library when the standard library suffices | Decision tree says no; do not add |
| Add a PDF library for invoices | Dependency rules; decide alone if the licence and size are ordinary; mention in summary |
| Put an interface in front of the payment provider (second provider planned) | Decision tree; decide alone; line in summary |
| Introduce a message broker | Ask; ADR |
| Split billing into its own service | Ask; ADR; the bar in [microservices](../01-architecture/microservices.md) |
| Switch from direct ORM use to repositories across the project | Ask; ADR; then [refactoring-workflow](./refactoring-workflow.md) |

## 7. Recommended Examples

A decision made alone, recorded in proportion (task summary):

```text
Decision: tax calculation went into a plain `TaxCalculator` class in invoices/domain,
not behind an interface. There is one tax regime and no second implementation planned;
the class has no I/O, so tests use it directly. (Decision tree: "Should I introduce an
interface?" → no.)
```

A short ADR:

```markdown
# 0007. Background jobs for payment side effects

- **Status:** Proposed
- **Date:** 2026-12-09
- **Deciders:** Project lead (to accept)

## Context
Cancelling a paid order must refund the payment. The payment gateway is unavailable or
slow several times a week. The shop API is a single deployable with no background workers.

## Problem
A refund made inside the cancel request fails or hangs when the gateway does, so customers
cannot cancel, or the order is cancelled without a refund.

## Decision
Use the framework's database-backed job queue. Payment side effects (refund now; capture
retries later) run as idempotent jobs with bounded retries and a failed-jobs table.
One worker process runs from the same image.

## Alternatives considered
- Refund inline: no new parts, but cancellation depends on gateway availability.
- Message broker with a payments service: independent scaling we do not need; new
  infrastructure and a second deployable.

## Advantages
Cancellation always completes; refunds retry on their own; no new infrastructure.

## Disadvantages
A worker process to deploy and monitor; refunds become eventually consistent
(customers see "refund pending"); jobs must be kept idempotent.

## Consequences
Rules in background-processing.md now apply to this project. The profile lists the queue
and the worker. A failed-job alert is needed before go-live.
```

## 8. Anti-Patterns

- **The unnoticed decision.** A feature arrives with an event bus, three handlers and a mediator in a project that had none. Nobody chose it; it was just written (ADWF-01).
- **Re-deciding.** The profile says "direct ORM access, no repositories"; the agent adds a repository layer for its feature because the universal rules mention repositories (ADWF-02). Project decisions outrank universal rules.
- **The speculative option.** "Interface plus factory so we can swap payment providers later", with one provider and no plan for another (ADWF-03).
- **Asking about everything.** "Should I extract this function?" The decision tree answers it and it is trivially reversible.
- **Asking with no recommendation.** "How do you want me to handle refunds?" pushes the analysis onto the human.
- **Building while waiting.** The question is asked, and the recommended option is implemented before the answer.
- **ADR spam.** `0012-use-map-instead-of-loop.md` (ADWF-07).
- **The self-accepted ADR.** Status `Accepted` on a decision no human has seen (ADWF-08).
- **Rewriting history.** Editing ADR 0003 to say the opposite, or changing a rule file under `.ai/rules/` so the code no longer violates it (ADWF-09).
- **The silent deviation.** Skipping a MUST rule "because it does not fit here" with no record (ADWF-06).
- **An ADR with no disadvantages and no alternatives**, written to justify what was already built.

## 9. Exceptions

- **No `.ai/project/` folder** (the rules are used without installation, or the profile was never written): put ADRs where the project already keeps them (for example `docs/adr/`), or propose creating `.ai/project/decisions/`; do not create the profile unasked in the middle of a task. Report deviations in the task summary.
- **Projects with their own ADR format or location** keep it, and the profile's *Decisions* line names the location; the content requirements of ADWF-05 still apply.
- **Prototypes labelled throwaway** need no ADRs; note in the summary that the decisions in it were not reviewed.
- **Emergencies**: a production incident may force a decision first; write the ADR or deviation the same day.

## 10. Verification Checklist

- [ ] Every new kind of component, module, dependency or infrastructure piece in the change was treated as a decision point.
- [ ] The profile, existing ADRs and existing code were checked for a prior decision, and it was followed.
- [ ] The chosen option is the simplest that meets current requirements; any extra complexity has a named present need.
- [ ] Decisions meeting ADWF-04 went to the human with options and a recommendation, and work waited for the answer.
- [ ] Significant decisions have an ADR in `.ai/project/decisions/` (or the project's recorded ADR location) with every template field filled, status `Proposed` unless a human accepted it.
- [ ] No ADR was written for a minor decision.
- [ ] Lasting deviations from MUST rules are in the profile with rule ID, what is done instead, reason, scope, date and who decided.
- [ ] No accepted ADR and no installed rule file was edited to change a decision.
- [ ] Smaller decisions are mentioned, with their reason, in the task summary.
