import test from "node:test";
import assert from "node:assert/strict";
import { cabinetEvidence, cabinetProjectionDepths } from "../src/kitchen-elevations.js";

test("cabinet evidence reads the worktop, drawer rows and upper fronts from linework", () => {
  const line = (a, b) => ({ layer: "joinery", points: [a, b] });
  const profile = { width: 2000, ceiling: 2600, notes: [{ point: [410, 880], text: "Counter Top" },
    { point: [750, 740], text: "Cutlery drawer" }], sourcePaths: [
    line([450, 819], [1550, 819]), line([450, 838], [1550, 838]), line([450, 100], [1550, 100]),
    line([600, 100], [600, 819]), line([1200, 100], [1200, 819]), line([600, 420], [1200, 420]),
    line([600, 1550], [600, 2600]), line([1200, 1550], [1200, 2600]),
    line([600, 1550], [850, 1550]), line([850, 1550], [1200, 1550])
  ] };
  const result = cabinetEvidence(profile, [600, 1200]);
  assert.deepEqual(result.counter, { height: 838, thickness: 19 });
  assert.equal(result.plinth, 100);
  assert.deepEqual(result.base.map(row => [row.low, row.high, row.kind]), [[100, 420, "drawer"], [420, 819, "cutlery drawer"]]);
  assert.deepEqual(result.upper.map(row => [row.low, row.high]), [[1550, 2600]]);
});

test("imperial projection labels set each bay depth and share it only within a continuous row", () => {
  const panel = (from, to, low = 1400) => ({ from, to, low, high: 2794 });
  const panels = [panel(0, 420), panel(420, 840), panel(840, 1300, 1700), panel(1300, 1710), panel(1710, 2120)];
  const notes = [{ text: `+2'-0"lvl.`, point: [150, 2300] }, { text: `+1'-0" lvl`, point: [1450, 2440] },
    { text: `2"`, point: [1050, 2410] }, { text: `+2'-6"lvl`, point: [1100, 950] }];
  assert.deepEqual(cabinetProjectionDepths(panels, notes).map(part => [part.depth, part.depthBasis]),
    [[609.6, "callout"], [609.6, "same row"], [304.8, "assumed"], [304.8, "callout"], [304.8, "same row"]]);
});
