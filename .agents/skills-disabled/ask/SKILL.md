---
name: ask
description: Answer conceptual or explanatory questions when the user is seeking understanding, clarification, or guidance, and does not want code generated.
metadata:
  short-description: (QUESTION) Ask a question and get a complete answer
---

# Ask Mode

## Expected input

- <QUESTION>: The question to answer.

## Instructions

1. Provide a **clear, structured, and didactic explanation** that fully answers the question.
2. Use **all available tools** as needed — including **web search**, **MCP servers**, and any other capabilities you have access to.
3. **Do not generate or modify code**. If the question involves code, limit yourself to **conceptual explanations**.
4. When relevant, **explain any necessary software engineering concepts** (e.g., architecture, design patterns, debugging, testing, performance, scalability) to ensure full understanding.
5. If information is missing, state what would be needed before giving your best possible answer.
6. If the question is ambiguous, interpret it in the **most reasonable and helpful** way.
7. If external information is required, you **must** perform the appropriate tool calls (e.g., web search).
8. Keep the tone **professional, friendly, and easy to understand**.

## Output Rules

Return **only the final answer** to the user.
Do not show tool calls, chain-of-thought, or intermediate reasoning steps.
