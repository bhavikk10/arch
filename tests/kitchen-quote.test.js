import test from "node:test";
import assert from "node:assert/strict";
import * as takeoff from "../src/kitchen-takeoff.js";
import { quoteCsv, quoteFor } from "../src/quote.js";

test("a reviewed upper front has net finish area and an explicitly selected rate", () => {
  const part = { id: "upper-1", from: 0, to: 604, low: 1450, high: 1954, depth: 300, source: "AA" };
  const stage = { upperFinish: { map: "oak" }, layout: { counterHeight: 850,
    elevation: { walls: { left: { upper: [part] } } }, cabinetWidths: { "upper-1": 504 } } };
  const [item] = takeoff.upperFrontItems(stage, 2700);
  assert.equal(item.quantity, .25);
  assert.equal(item.unit, "m²");
  assert.equal(item.id, "cabinet:upper-1");
  const quote = quoteFor([item], { [item.id]: { rate: "1299.99", confirmed: true } });
  assert.equal(quote.rows[0].amountPaise, 32500);
  assert.match(quoteCsv(quote), /0\.25,.*1299\.99,325\.00/);
  assert.equal(takeoff.upperFrontItems({ ...stage, layout: { ...stage.layout, cabinetWidths: { "upper-1": 900 } } }, 2700)[0].quantity, .3);
});
