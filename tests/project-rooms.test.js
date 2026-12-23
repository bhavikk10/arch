import assert from "node:assert/strict";
import test from "node:test";
import * as project from "../src/room-detail-links.js";

test("project status requires linked and individually reviewed elevation evidence", () => {
  const room = { detailCandidates: [{ id: "kitchen" }], status: "candidate" };
  const detail = { id: "kitchen", label: "K-01" };
  assert.equal(project.roomReviewProgress(room).status, "Detail available");
  assert.equal(project.roomReviewProgress({ detailCandidates: [] }).status, "Plan only");
  const aa = { viewId: "AA", flipped: false };
  const bb = { viewId: "BB", flipped: true };
  const cc = { viewId: "CC", flipped: false };
  const linked = ["AA", "BB", "CC"];
  assert.equal(project.roomReviewProgress(room, detail, linked, { left: aa, right: aa, back: cc }).confirmed, 2);
  const complete = project.roomReviewProgress(room, detail, linked, { left: aa, right: bb, back: cc });
  assert.equal(complete.status, "Elevations reviewed");
  assert.ok(complete.evidence);
  assert.equal(project.roomReviewProgress(room, detail, linked, { left: aa, right: bb, back: cc }, complete.evidence).status, "Finalized");
  assert.equal(project.roomReviewProgress(room, detail, linked, { left: aa, right: { ...bb, flipped: false }, back: cc }, complete.evidence).status, "Elevations reviewed");
  assert.equal(project.roomReviewProgress(room, detail, [], {}, complete.evidence).status, "Detail linked");
});
