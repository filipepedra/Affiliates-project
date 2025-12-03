---
description: Analyze PR review comments and suggest fixes
argument-hint: COMMENTS=<pull-request-review-comments>
---

Analyze each pull request review comment **in the exact order they appear**.

For each comment:

1. Determine whether the comment makes sense or not.
2. Explain **why** the comment is valid, partially valid, or invalid.
3. You **may suggest fixes or next steps**, but **must not generate or write code**.
4. Do not modify any files.
5. Output the analysis as an **enumerated list**, where each number corresponds to the order of the comments.
6. Use the following structure for each item:

### **Output Structure**
**N. Comment**

**Analysis**  
Explain your assessment.

  
**Suggested Fix**  
Provide high-level guidance only.  
If no changes are needed, explicitly state: **"No changes needed."**

---

\$COMMENTS
