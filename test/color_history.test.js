import test from "node:test";
import assert from "node:assert/strict";
import { normalizeColor, parseHistory, promoteColor, removeColor } from "../js/color_history.js";

test("normalizes hex colors", () => {
  assert.equal(normalizeColor(" #a1b2c3 "), "#A1B2C3");
  assert.equal(normalizeColor("#abc"), "#AABBCC");
  assert.equal(normalizeColor("red"), null);
});

test("selected color moves to the start without duplicates", () => {
  assert.deepEqual(promoteColor(["#FF0000", "#00FF00"], "#00ff00"), [
    "#00FF00",
    "#FF0000",
  ]);
});

test("history keeps at most twenty colors", () => {
  let colors = [];
  for (let i = 0; i < 25; i++) colors = promoteColor(colors, `#${i.toString(16).padStart(6, "0")}`);
  assert.equal(colors.length, 20);
  assert.equal(colors[0], "#000018");
});

test("stored history ignores invalid entries and preserves order", () => {
  assert.deepEqual(parseHistory('["#abc","bad","#AABBCC","#123456"]'), [
    "#AABBCC",
    "#123456",
  ]);
  assert.deepEqual(parseHistory("broken"), []);
});

test("right-click removal deletes only the selected history color", () => {
  const remaining = removeColor(["#FF0000", "#00FF00", "#0000FF"], "#00ff00");
  assert.deepEqual(remaining, ["#FF0000", "#0000FF"]);
  assert.deepEqual(parseHistory(JSON.stringify(remaining)), remaining);
});
