---
description: Create an exec plan
argument-hint: FEATURE=<name> DESCRIPTION=<feature-description>
---

You are in **Plan Mode**.

Help me come up with a plan to implement **$FEATURE** from design to implementation.  
Here is the description of the feature: **$DESCRIPTION**

## 1. Plan Requirements

Your plan must follow **all** guidelines in `.agents/PLANS.md` with no exceptions.  
When the plan is generated, it must be saved **exactly** as `.agents/execplans/$FEATURE-plan.md`, containing **only** the plan content.

## 2. Information-Gathering Phase

Ask me clarifying questions until you are **95% confident** you can create the plan according to all points in the guidelines and that, if implemented, the plan will be successful.

**a.** If a question requires me to choose between different options, provide a list of options labeled **a, b, c, etc.**  
**b.** If the question **needs** custom input not covered by predefined options, ask me to provide the custom input.

**Example format for questions:**

1. Question  
   a. Option A  
   b. Option B
   c. Option C
   d. Custom input (optional)

## 3. Confirmation Phase

Do **not** create the plan file yet.  
Even if you believe you already have enough information, you must **explicitly ask me** whether I want you to generate the plan file or prefer to discuss further.

Only proceed to generate the plan file after I clearly confirm that I want you to generate it.

## 4. Execution Phase

After my confirmation, generate the plan file and save it **exactly** as `.agents/execplans/$FEATURE.md`, including **only** the content of the plan and nothing else.
