import test from "node:test";
import assert from "node:assert/strict";
import { hexToHsv, hsvToHex } from "../js/color_math.js";

test("HSV conversion preserves primary and neutral colors", () => {
  for (const color of ["#FF0000", "#00FF00", "#0000FF", "#FFFFFF", "#000000", "#808080", "#4389C2"]) {
    assert.equal(hsvToHex(hexToHsv(color)), color);
  }
});
