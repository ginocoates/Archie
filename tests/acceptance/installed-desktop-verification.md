# Installed desktop verification

Use this checklist with a freshly installed candidate and disposable model files. Record the outcome separately for each platform and candidate. See the [desktop verification guide](../../verifications/verify-archie-desktop/SKILL.md) for automated checks.

## Operator checklist

Use the candidate installer for the operating system under test. Record the installer and executable hashes, plus the exact source revision. Record operator, date, OS and architecture, filesystem, signing status, fresh profile, absence of cached models and credentials, and how offline operation was established.

1. Launch offline and exercise both **Create model** and **Open local file…**. Cancel a dialog and record the actual focus after return. Create Model A and check its selected empty System context.
2. Add Person A, System A and System B with distinct responsibilities. Put Person A to the left and System B to the right of System A. Add “Uses the system” from Person A to System A and “Requests a service” from System A to System B. Record a distinctive coordinate.
3. Cancel first Save, then try an occupied destination containing a known sentinel. Inspect the sentinel and the drawing. Save to a fresh writable filename containing spaces and Unicode, and record its identity and digest.
4. Quit fully, verify process exit and use the OS Open With action on that exact file. Record the model, drawing, IDs, positions, responsibilities and directed labels. Make an edit to demonstrate the file remains editable. Repeat via normal launch and **Open local file…**. Repeat opening a blank or unfinished drawing.
5. Exercise keyboard Place, Locate, Escape and the narrow Properties sheet. Record focus, actual screen-reader announcements, 200% zoom, high contrast and dialog return in desktop and web. QA and Reviewer record observed outcomes and any defects against this candidate.
