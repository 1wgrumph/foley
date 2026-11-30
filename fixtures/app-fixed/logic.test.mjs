// The fixture app's own test, beside its source: a touched item archives.
import assert from "node:assert/strict";
import { test } from "node:test";
import { archiveItem } from "./logic.mjs";

test("a touched item archives", () => {
	assert.equal(archiveItem(true), "Archived");
});
