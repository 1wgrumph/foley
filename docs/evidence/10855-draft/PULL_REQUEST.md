Fix: Bug - Tool flickering while holding H key

Fixes https://github.com/excalidraw/excalidraw/issues/10855

## Summary
Ignore key-repeat for tool shortcuts and make hand tool idempotent so holding H does not toggle back to previous tool

## Changes
- `packages/excalidraw/components/App.tsx`

## Regression test
Adds `regression.test.mjs`, which asserts `expect(window.h.state.activeTool.type).toBe("diamond");`, then `expect(window.h.state.activeTool.type).toBe("hand");`, then `expect(window.h.state.activeTool.type).toBe("hand");`. The last assertion shows the fix.

## How this was checked
- The test failed on the bug build (bug-build exit 1).
- It passed twice on the patched build (2 patched-build test runs passed).
- The nearby tests passed (3 files).
- The retake replayed the reporter's steps on the patched build and the page check read `"hand"`, the expected value.
- The retake rejected 1 earlier patch that passed the kept test and the nearby tests before accepting this one.

No fixed-build control: this issue is open and Foley had no fixed build to check the test against; the patch was checked by Foley's own runs only.

Written by Muse Ember 1.0 through Foley and checked by Foley's own runs; not reviewed by a person.
