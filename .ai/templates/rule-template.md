# Rule Name

> Scope: one sentence on what this file covers and what it leaves to other files.
> Rule ID prefix: `XXXX`
> Related: [related-rule](../rules/00-foundation/engineering-principles.md)

Use this template for every file under `.ai/rules/`. Start with *At a glance*, then keep the ten sections in this order. A section may be short, and two may be merged when one would be filler, but **3. Mandatory Rules** and **10. Verification Checklist** are always present. Delete this paragraph in a real rule file.

## At a glance

- **XXXX-01, XXXX-02** One short line that an agent can act on, covering the rules named. Every MUST and MUST NOT ID in the file appears here exactly once.
- **Default:** Optional, at most one: the most important default of the file, when that default is its main point.

## 1. Purpose

What this rule covers, what problem it prevents, and which projects it applies to. Two to five sentences.

## 2. Core Principles

The few ideas the rules below follow from. Each principle gets a sentence on why it holds, so an agent can reason about cases the rules do not list.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **XXXX-01** The subject MUST do something specific, because of this consequence.

**MUST NOT**

- **XXXX-02** The subject MUST NOT do something specific, because of this consequence.

**SHOULD**

- The subject SHOULD do something, unless a stated condition holds.

**SHOULD NOT**

- The subject SHOULD NOT do something, unless a stated condition holds.

**MAY**

- The subject MAY do something when a stated condition holds.

## 4. Responsibilities

What this component, layer or practice is responsible for, what it is not responsible for, and what it is allowed to depend on. A table works well here.

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| … | … |

## 5. Implementation Guidelines

How to apply the rules in practice: steps, folder location, naming, and how this piece talks to its neighbours.

## 6. Decision Criteria

When to use this and when not to. Prefer a short decision list or tree that ends in a concrete answer.

```text
Is condition A true?
├─ no  → do the simple thing. Stop.
└─ yes → Is condition B true?
         ├─ no  → …
         └─ yes → introduce the pattern.
```

## 7. Recommended Examples

Compliant code, with one or two sentences on what makes it right.

```ts
// Correct
```

## 8. Anti-Patterns

Non-compliant code or structure, each with the reason it is wrong and what to do instead.

```ts
// Incorrect
```

## 9. Exceptions

Legitimate reasons to deviate, and what the agent must do when it deviates: name the rule ID, give the reason, and record it in `.ai/project/profile.md` if the deviation is lasting.

## 10. Verification Checklist

Checks the agent can actually perform before it says the task is done.

- [ ] A concrete, checkable statement.
- [ ] Another one.
