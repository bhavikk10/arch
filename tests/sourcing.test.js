import test from "node:test";
import assert from "node:assert/strict";
import { quoteCsv, quoteFor } from "../src/quote.js";
import { sellerOffer, comparableFootprint, priceBand, productQuery } from "../src/sourcing.js";
import { createProductSearch } from "../src/sourcing-server.js";

const target = { kind: "chair", width: 500, depth: 485 };
const checkedAt = "2026-11-27T08:00:00.000Z";
const seller = {
  product: "Example dining chair", url: "https://furniture.example/chair-white", price: "4299.95",
  width: 485, depth: 500, pin: "110001", delivery: "available", verified: true
};

test("seller offers require an HTTPS listing, valid price, footprint, PIN and review", () => {
  const offer = sellerOffer(seller, checkedAt);
  assert.equal(offer.amountPaise, 429995);
  assert.equal(offer.checkedAt, checkedAt);
  assert.equal(offer.seller, "furniture.example");
  assert.throws(() => sellerOffer({ ...seller, url: "javascript:alert(1)" }), /HTTPS/);
  assert.throws(() => sellerOffer({ ...seller, verified: false }), /verify/i);
  assert.throws(() => sellerOffer({ ...seller, pin: "560" }), /PIN/);
  assert.throws(() => sellerOffer({ ...seller, pin: "560001" }), /Delhi/);
  assert.throws(() => sellerOffer({ ...seller, price: "99.999" }), /positive/);
  assert.ok(comparableFootprint(target, offer));
  assert.ok(!comparableFootprint(target, { width: 500, depth: 604 }));
});

test("an outlier benchmark uses verified offers with comparable footprints and the same PIN", () => {
  const offers = [1000, 1100, 1500].map((price, index) =>
    sellerOffer({ ...seller, price, url: `https://furniture.example/chair-${index}` }, checkedAt));
  offers.push(sellerOffer({ ...seller, price: 250, pin: "110002" }, checkedAt));
  assert.deepEqual(priceBand(target, offers, "110001"), { count: 3, median: 110000, low: 82500, high: 137500 });
  assert.equal(priceBand(target, offers.slice(0, 2), "110001"), null);
});

test("quote and CSV retain a seller rate snapshot until the rate is edited", () => {
  const item = { id: "A04", name: "DINING_CHAIR", kind: "chair" };
  const source = sellerOffer(seller, checkedAt);
  const quote = quoteFor([item], { A04: { rate: seller.price, rateSource: source } });
  assert.equal(quote.pricedPaise, 429995);
  assert.equal(quote.rows[0].rateSource.url, seller.url);
  const csv = quoteCsv(quote, "room.dxf", "R01");
  assert.match(csv, /Rate checked on/);
  assert.ok(csv.includes(`${seller.url},${checkedAt},Delhi,110001,Available`));
  assert.equal(quoteFor([item], { A04: { rate: 3000, rateSource: source } }).rows[0].rateSource, null);
});

test("Tavily receives only the furniture query and returns deduplicated HTTPS discovery links", async () => {
  let request;
  const search = createProductSearch("placeholder", async (url, init) => {
    request = { url, body: JSON.parse(init.body) };
    return { ok: true, json: async () => ({ results: [
      { title: "Chair A", url: "https://furniture.example/white#details", content: "Unverified price claim" },
      { title: "Duplicate", url: "https://furniture.example/white" },
      { title: "Invalid", url: "http://furniture.example/insecure" }
    ] }) };
  });
  const results = await search({ ...target, pin: "110001", drawing: "PRIVATE.dxf" });
  assert.equal(request.body.query, productQuery(target));
  assert.match(request.body.query, /Delhi/);
  assert.doesNotMatch(JSON.stringify(request.body), /PRIVATE|110001/);
  assert.deepEqual(results, [{ title: "Chair A", url: "https://furniture.example/white" }]);
  await assert.rejects(createProductSearch("")(target), /not configured/i);
});
