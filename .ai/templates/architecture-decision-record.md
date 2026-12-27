# Architecture decision record (ADR) template

An ADR is a short, dated note that records one significant architectural decision: what was decided, why, and what was given up. It exists so that the next person, or the next agent, does not have to guess or re-argue it. The steps for reaching the decision are in [architectural-decision-workflow](../rules/12-agent-workflow/architectural-decision-workflow.md).

## When to write one

Write an ADR when the decision is expensive to reverse or shapes how the rest of the code is written:

- choosing a monolith, a modular monolith or microservices;
- selecting an architectural style (layered, Clean, Hexagonal) for the project or for one module;
- choosing a persistence strategy (which database, direct ORM or repositories, a read model);
- introducing CQRS;
- introducing event-driven architecture or a message broker;
- creating, merging or moving a major module boundary;
- adopting a framework or a dependency the whole codebase will lean on.

Do **not** write one for:

- ordinary implementation choices: a class name, a helper, which of two equivalent library calls to use;
- anything the rules already decide. Follow the rule;
- a one-off deviation from a rule. That is one row in the *Agreed deviations* table of `.ai/project/profile.md`;
- a decision that can be undone in an afternoon with no data migration.

A useful test: would a new developer, six months from now, ask "why is it built like this?" and be unable to tell from the code. If not, skip the ADR.

## File naming and status

- Location: `.ai/project/decisions/NNNN-short-title.md`. If the project already keeps ADRs elsewhere (for example `docs/adr/`), keep that location and its numbering, and name it in the *Decisions* line of `.ai/project/profile.md`.
- `NNNN` is a four-digit number, starting at `0001`, increasing by one, never reused.
- `short-title` is lower-case words joined by hyphens, naming the decision: `0001-modular-monolith.md`, `0002-postgresql-with-direct-orm.md`.

| Status | Meaning |
| --- | --- |
| `Proposed` | Written, waiting for the user or team to agree. Not yet binding. |
| `Accepted` | Agreed. It is now a project decision (level 2 under *Rule priority* in `.ai/instructions.md`). |
| `Rejected` | Considered and turned down. Kept so the idea is not proposed again without new facts. |
| `Superseded by NNNN` | Replaced by a later ADR. |
| `Deprecated` | No longer applies and nothing replaced it. |

An accepted ADR is not rewritten. To change a decision, write a new ADR and set the old one to `Superseded by NNNN`. An agent writes ADRs as `Proposed`; only the user makes one `Accepted`.

When an ADR is accepted, update the *Architecture* section of `.ai/project/profile.md` to match and add the ADR to its list.

## Template

Copy everything inside the block into the new file. Keep it to one page. Every field is filled in; write "None" where a field has nothing to say.

```markdown
# NNNN. Title: the decision in a few words

- **Status:** Proposed
- **Date:** YYYY-MM-DD
- **Deciders:** who agreed, or who needs to

## Context

The situation that forces a decision: what the project is, its size, the constraints (team, deadline, existing systems, compliance), and the facts that matter. No solution yet.

## Problem

The question being answered, in one or two sentences, ending in a question mark.

## Decision

What we will do, in active voice: "We will …". Specific enough that someone could tell whether the code follows it.

## Alternatives considered

- **Option name** — what it is, and why it was not chosen.
- **Option name** — …

## Advantages

- What the decision gives us.

## Disadvantages

- What it costs or makes harder. Every real decision has at least one.

## Consequences

What changes because of this: rules that now apply or stop applying (by rule ID where possible), work that follows, things to watch, and the signal that would make us revisit it.
```

## Example

```markdown
# 0001. Build the shop back end as a modular monolith

- **Status:** Accepted
- **Date:** 2026-12-09
- **Deciders:** Project lead, back-end team

## Context

The shop sells physical products online. It needs a catalogue, customers, orders, payments through one payment provider, invoices and shipments. One team of four builds and runs it. Orders have real business rules (stock reservation, payment before shipment, partial refunds); the catalogue is mostly CRUD. Traffic is modest and the whole system is deployed together. By the size words in the standards this is a medium project.

## Problem

How should the back end be split, so that order and payment rules stay understandable as the code grows, without taking on operational work a team of four cannot carry?

## Decision

We will build one deployable application, split into modules by business area: `catalog`, `customers`, `orders`, `payments`, `invoicing`, `shipping`. Each module owns its tables and exposes a small public interface; other modules call that interface and never reach into its internals or tables. `orders` and `payments` use services and repositories. `catalog` uses the framework's conventions and the ORM directly. One database, one schema per module.

## Alternatives considered

- **Layered monolith with no modules** — simplest to start, but order, payment and shipment code would share models and tables freely, and the rules would spread across the codebase within a year.
- **Microservices per business area** — independent deployment and scaling, which we do not need. It would add network calls, distributed transactions between orders and payments, and several pipelines for four people to run.
- **Clean Architecture in every module** — the catalogue has no business rules to protect; the extra layers there would be ceremony.

## Advantages

- Order and payment rules live in one place each, behind an interface.
- One deployment, one database, ordinary transactions inside a module.
- A module can later be extracted into a service along a boundary that already exists.

## Disadvantages

- Module boundaries are held by convention and checks, not by a network. They erode if nobody guards them.
- All modules scale together.
- Cross-module reads need a public query on the owning module instead of a join.

## Consequences

- The modular-monolith and architectural-boundaries rules apply. A cross-module import of anything but a module's public interface is a blocking review finding.
- An architecture check for module imports is added to CI.
- We revisit this if one module needs to scale or deploy on its own schedule, or if a second team takes ownership of a module.
```
