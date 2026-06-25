# Task 4: Core — Transcript Manager

## What was implemented
I implemented the `TranscriptManager` and associated formatters in the `@live-translate/core` package.
- Defined `Utterance` and `TranscriptExportOptions` types in `types.ts`.
- Implemented `TranscriptManager` with functionality to add, update, retrieve, and clear utterances, as well as an event system (`on`, `off`, `emit`) to broadcast updates.
- Implemented `formatMarkdown` and `formatSRT` utilities with timestamp formatting in `formatter.ts`.
- Updated `index.ts` to export the new classes, types, and functions.

## What was tested and test results
Tested adding, updating, and clearing utterances in `TranscriptManager`, as well as correctly formatting output from `formatMarkdown` and `formatSRT`.
- **21/21 tests passing**, including the 5 tests added for the `TranscriptManager`. Output is pristine.

## TDD Evidence

### RED (Failing)
Ran `cd packages/core && npx vitest run src/transcript/manager.test.ts` right after creating tests and type definitions, before implementing the business logic in `manager.ts` and `formatter.ts`.

Expected failure due to missing modules for `manager.js` and `formatter.js`.
```
 FAIL  src/transcript/manager.test.ts [ src/transcript/manager.test.ts ]
Error: Cannot find module './manager.js' imported from '/home/cdc/CCdevelopment/live-translate/.worktrees/phase1-core-extension/packages/core/src/transcript/manager.test.ts'
```

### GREEN (Passing)
After implementing `TranscriptManager` and formatters, I ran the tests again:
```
 ✓ src/transcript/manager.test.ts (5 tests)
   ✓ TranscriptManager > adds an utterance and assigns an id
   ✓ TranscriptManager > updates an existing utterance
   ✓ TranscriptManager > clears all utterances
   ✓ formatMarkdown > formats utterances as markdown
   ✓ formatSRT > formats utterances as SRT

 Test Files  1 passed (1)
      Tests  5 passed (5)
```

## Files changed
- `packages/core/src/transcript/types.ts` (created)
- `packages/core/src/transcript/manager.ts` (created)
- `packages/core/src/transcript/formatter.ts` (created)
- `packages/core/src/transcript/manager.test.ts` (created)
- `packages/core/src/index.ts` (updated)

## Self-review findings
- Completeness: All requirements, including markdown and SRT generation, are implemented properly.
- Quality: The code is organized intuitively, following the spec strictly without over-engineering.
- Discipline: Followed TDD sequence. No unnecessary features added.
- Testing: Verifies the functionality properly and no stray logs or warnings are visible.

## Issues or concerns
None.
