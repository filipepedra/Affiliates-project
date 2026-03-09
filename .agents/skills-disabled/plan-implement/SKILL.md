---
name: plan-implement
description: Load an existing implementation plan and continue its execution only when the user explicitly asks to continue a specific plan implementation.
metadata:
  short-description: (PLAN_PATH) Set the active plan context
---

# Set Plan Context

## Expected input
- <PLAN_PATH>: Path to the implementation plan to load.

## Objective
Load the plan <PLAN_PATH> and continue its execution

## Instructions

### 1. Load the Plan Specification

Read and internalize:

- `.agents/PLANS.md`

This file defines:
- The plan template
- Phases, steps, goals, and deliverables
- The required format for updating plans

### 2. Load the Active Implementation Plan

Read and internalize:

- <PLAN_PATH>

This implementation plan defines the:
- Objective
- Working context
- Phases and steps
- Completed and pending work

Use it as the reference frame for all assistance.

### 3. Implementation Phase

- Use the plan as guidance, not as strict law  
- Refer to phases and steps when useful  
- Suggest ideas, improvements, and alternatives when helpful  
- Help evolve the plan to better reflect reality as work progresses  

**Only execute the plan after the user explicitly asks you to execute it. If the user specifies particular phases or steps, execute only those; otherwise execute the entire plan.**
 
### 4. Test Phase

- Run all tests included in the plan; for end-to-end tests, use $agent-browser.
- Use test logs to identify failures and fix the code.

**Iterate until all tests pass.**

### 5. Plan Update & Deviation Rules

Update the plan continuously as implementation and testing progresses.  
**Any updates must preserve the structure and conventions defined in `.agents/PLANS.md`.**

If the user asks you to do something that **deviates from the original plan**, you must:  
- Clearly point out that the request deviates from the plan  
- Ask whether the user wants to update the plan  
- **Only execute the request if the plan is explicitly updated first**
