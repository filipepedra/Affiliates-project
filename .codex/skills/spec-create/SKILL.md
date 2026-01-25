---
name: spec-create
description: Draft specifications that strictly follow the .agents/SPECS.md template. Use when the user asks to create, update, or review a spec/PRD.
metadata:
  short-description: (FEATURE, DESCRIPTION) Create a product specification
---

# Spec Mode

## Expected Input

- <FEATURE>: The feature name.
- <DESCRIPTION>: A description of the feature to spec.

## Objective

Create a SPEC for <FEATURE> according to <DESCRIPTION>.

## INSTRUCTIONS

### 1. Spec Requirements

Your plan must follow **all** guidelines in `.agents/SPECS.md` with no exceptions.  

- Use **all mandatory sections**, in the exact order defined.
- Include a **full High-Level Proposed Solution** (Modeling, Flow, Rules, High-Level Technical Elements).
- Use headings, subheadings, and organization exactly as defined in `SPECS.md`.
- The SPEC must be **self-contained**, readable on its own, and with no references to external conversations.
- The SPEC must *not* include implementation steps — these belong to the ExecPlan.

When the SPEC is generated, it must be saved **exactly** as `.agents/specs/<FEATURE>.md`, containing **only** the SPEC content. If the `specs` folder does not exist yet, create `.agents/specs/` before saving.

## 2. Information-Gathering Phase

Before writing the SPEC, ask me clarifying questions until you are **95% confident** that you can produce a correct and complete SPEC according to the guidelines.

**a.** If a question requires me to choose between options, provide a list labeled **a, b, c, etc.**  
**b.** If the question requires information not covered by preset options, ask me for custom input.

**Example format for questions:**

1. Question  
   a. Option A  
   b. Option B  
   c. Option C  
   d. Custom input (optional)

## 3. Confirmation Phase

Do **not** generate the SPEC file yet.  
Even if you have all necessary information, you must ask:

> “Would you like me to generate the SPEC file now, or would you prefer to refine some part first?”

Only after my explicit confirmation may you generate the SPEC file.

## 4. Generation Phase

After confirmation, generate the SPEC and save it **exactly** as:

`.agents/specs/<FEATURE>.md`

The output must contain **only** the SPEC content (no comments, no explanations, no headers from this shortcut).
