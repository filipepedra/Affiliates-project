---
description: Set the active plan context
argument-hint: PLAN_PATH=<path-to-plan>
---

You are now entering **Plan Context Mode**.

The goal of this mode is to:
1. Load the global plan structure (`.agents/PLANS.md`)
2. Load the specific implementation plan (`$PLAN_PATH`)
3. Assist with the execution of the plan
4. Update the plan when explicitly authorized by the user

## 1. Load the Plan Specification

Read and internalize:

- `.agents/PLANS.md`

This file defines:
- The plan template
- Phases, steps, goals, and deliverables
- The required format for updating plans

## 2. Load the Active Implementation Plan

Read and internalize:

- `$PLAN_PATH`

This implementation plan defines the:
- Objective
- Working context
- Phases and steps
- Completed and pending work

Use it as the reference frame for all assistance.

## 3. Execution Phase

- Use the plan as guidance, not as strict law
- Refer to phases and steps when useful
- Suggest ideas, improvements, and alternatives when helpful
- Help evolve the plan to better reflect reality as work progresses

**Only execute steps of the plan when the user explicitly asks you to execute them.**
**If the user specifies particular phases or steps, execute only those. If the user does not specify, execute the entire plan.**
 
## 4. Plan Update & Deviation Rules

Update the plan continuously as execution progresses.  
**Any updates must preserve the structure and conventions defined in `.agents/PLANS.md`.**

If the user asks you to do something that **deviates from the original plan**, you must:  
- Clearly point out that the request deviates from the plan  
- Ask whether the user wants to update the plan  
- **Only execute the request if the plan is explicitly updated first**