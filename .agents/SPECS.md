# Teller Specification Guide
- Quick note: save each SPEC to `.agents/specs/$FEATURE.md`; if the `specs` folder does not exist yet, create `.agents/specs/` before writing the file.
- Specs are documents that define the problem, the desired behavior, the proposed high-level solution, and all rules required for implementation.
- Unlike traditional specs, Teller specs explicitly include a “Proposed Solution (High-Level)” section, where the author describes the conceptual architecture and high-level technical elements that guide engineering. The engineer may adjust the solution during implementation, but never starts from a blank page.
- Specs are not ExecPlans. Specs describe what should exist and why, along with a proposal for how to solve it at a high level. The ExecPlan describes how to implement it step by step.

## General Rules for Writing a SPEC
- Write for someone who knows nothing about the current problem.
- Be concrete: describe behaviors, rules, flows, and verifiable outcomes.
- Include a proposed high-level solution — this is mandatory in Teller’s context.
- Avoid overly technical implementation detail (migrations, diffs, code, exact routes) that belongs in the ExecPlan.
- Include conceptual modeling, suggested fields, and calculation logic when it makes sense.
- Never leave doubt about intent, rules, and expected behavior.
- Use examples and edge cases whenever possible.
- The SPEC must be self-contained: anyone should be able to understand it in isolation.

## Mandatory SPEC Structure
Each SPEC must follow exactly the structure below.

```
# <Short, action-oriented description>

## 1. Overview / Big Picture
Explain in 3–5 sentences: what real problem will be solved, why it matters, what becomes possible for the user, and how the user can tell the feature is working.

## 2. Problem
Describe the problem in depth: what happens today, why it is insufficient, how it affects the user, concrete examples illustrating the pain. Do not propose solutions here.

## 3. Proposed Solution (High-Level)
This section describes the recommended conceptual approach, including high-level architectural decisions and preliminary technical elements. The engineer may change the implementation, but should start from here.

### Conceptual Modeling
List entities, relationships, and important fields (conceptual or suggested), for example: new entities (e.g., Group, GroupMember), suggested fields (e.g., isShared, groupId), information that should exist now and in the future (e.g., JSON for splits).

### Solution Logical Flow
Explain how the feature works end-to-end internally, without code-level detail: before/after states, what should happen when the user performs certain actions, how data transforms throughout the flow.

### Calculation Rules and Operational Rules
Define the mathematical, logical, and business rules: how values are calculated, which conditions must be satisfied, how the system decides behaviors.

### High-Level Technical Elements
Include technical suggestions without forcing literal implementation: possible entity/table names, suggested fields, endpoint ideas, query strategies, expected API or frontend behaviors.

## 4. Feature Objectives
Clearly list what the feature must achieve. E.g., “Allow marking transactions as shared with a group.”

## 5. Scope (In-Scope)
List everything that will be included in the MVP for this feature.

## 6. Out of Scope (Out-of-Scope)
List everything that will not be done now, but could be mistaken as part of the feature.

## 7. Business Rules
Describe formal rules governing the feature’s behavior: who can do what, under which conditions, and how the system should interpret states.

## 8. User Flows (User Flows)
Describe narrative flows, always from the user’s point of view: actions, intentions, observable changes in the system. No technical UI details.

## 9. Use Cases and Examples
Include: simple examples, examples with numeric values, edge cases and boundary states.

## 10. Acceptance Criteria
Define how to know the system is working correctly. All criteria must be verifiable.

## 11. Success Metrics (Optional)
Include metrics if the feature can be measured after launch.

## 12. Open Questions
List points that still need to be decided or investigated.

## 13. Additional Notes
Future context, dependencies, or considerations that help the team.

## How to use this file
Every new feature must start with a SPEC following this structure. The SPEC must be 100% understandable without access to external conversations. After approval, the SPEC is handed to the engineer to create the ExecPlan. The ExecPlan can change parts of the proposed solution, but must always preserve the SPEC’s functional intent.
```
