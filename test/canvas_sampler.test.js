import test from "node:test";
import assert from "node:assert/strict";
import { sampleLayerColor } from "../js/canvas_sampler.js";

function canvas(pixel, calls) {
  return {
    width: 100,
    height: 100,
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 200, height: 200 }),
    getContext: () => ({ getImageData(x, y) {
      calls.push([x, y]);
      return { data: pixel };
    } }),
  };
}

test("samples paint first using on-screen canvas position", () => {
  const calls = [];
  const base = canvas([255, 0, 0, 255], calls);
  const paint = canvas([12, 34, 56, 255], calls);
  assert.equal(sampleLayerColor([base, paint], 110, 120), "#0C2238");
  assert.deepEqual(calls, [[50, 50]]);
});

test("transparent paint falls through to the base image", () => {
  const calls = [];
  const base = canvas([255, 0, 0, 255], calls);
  const paint = canvas([0, 0, 0, 0], calls);
  assert.equal(sampleLayerColor([base, paint], 110, 120), "#FF0000");
  assert.deepEqual(calls, [[50, 50], [50, 50]]);
});
