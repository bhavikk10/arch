import { rateInPaise } from "./quote.js";

export const sourcingCity = "Delhi";
export const sourcingCategories = new Map([
  ["chair", "dining chair"],
  ["coffee table", "coffee table"],
  ["dining table", "dining table"],
  ["table", "table"],
  ["sofa", "sofa"],
  ["bed", "bed frame"]
]);

function validDimension(value) {
  return Number.isFinite(value) && value > 0 && value <= 20_000;
}

export function listingUrl(value, clean = false) {
  if (typeof value !== "string" || value.length > 1000) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (clean) {
      url.hash = "";
      for (const key of [...url.searchParams.keys()]) {
        if (key.toLowerCase().startsWith("utm_")) url.searchParams.delete(key);
      }
    }
    return url;
  } catch {
    return null;
  }
}

export function productQuery({ kind, width, depth }) {
  const category = sourcingCategories.get(kind);
  if (!category || !validDimension(width) || !validDimension(depth)) {
    throw new Error("Choose a supported furniture item with a measurable footprint.");
  }
  const inCm = value => Math.round(value / 10);
  return `buy ${category}, approximately ${inCm(width)} × ${inCm(depth)} cm, ${sourcingCity} India, INR, product dimensions`;
}

export function sellerOffer(input, checkedAt = new Date().toISOString()) {
  const product = String(input.product ?? "").trim();
  const url = listingUrl(input.url);
  const amountPaise = rateInPaise(input.price);
  const width = Number(input.width);
  const depth = Number(input.depth);
  const pin = String(input.pin ?? "").trim();
  const delivery = input.delivery;
  if (!product || product.length > 150) throw new Error("Enter the exact product name or variant.");
  if (!url) throw new Error("Enter an HTTPS link to the seller’s product page.");
  if (amountPaise === null) throw new Error("Enter a positive product price in INR with up to two decimal places.");
  if (!validDimension(width) || !validDimension(depth)) throw new Error("Enter the product’s two overall footprint dimensions in mm.");
  if (!/^110(?!000)\d{3}$/.test(pin)) throw new Error("Enter a Delhi pilot PIN starting with 110.");
  if (!["available", "unavailable", "unchecked"].includes(delivery)) throw new Error("Choose the delivery status.");
  if (input.verified !== true) throw new Error("Verify the exact price and dimensions on the seller page.");
  return { type: "seller", product, url: url.href, seller: url.hostname, amountPaise, width, depth,
    pin, market: sourcingCity, delivery, checkedAt };
}

export function studioRate(kind, label, rate, checkedAt = new Date().toISOString()) {
  const reference = String(label ?? "").trim();
  const amountPaise = rateInPaise(rate);
  if (!sourcingCategories.has(kind) || !reference || reference.length > 90 || amountPaise === null) {
    throw new Error("Enter a studio reference and a positive INR rate with up to two decimal places.");
  }
  return { type: "studio", kind, product: reference, amountPaise, checkedAt };
}

export function comparableFootprint(target, offer) {
  const dimensions = source => [source.width, source.depth].sort((a, b) => a - b);
  const product = dimensions(offer);
  return dimensions(target).every((value, i) => validDimension(value)
    && Math.abs(product[i] - value) <= value * .15);
}

export function priceBand(target, offers, pin) {
  const distinct = new Map();
  for (const offer of offers) {
    if (offer.delivery === "available" && offer.pin === pin && comparableFootprint(target, offer)) {
      const url = listingUrl(offer.url, true);
      if (url) distinct.set(url.href, offer.amountPaise);
    }
  }
  const values = [...distinct.values()].sort((a, b) => a - b);
  const count = values.length;
  if (count < 3) return null;
  const midpoint = Math.floor(count / 2);
  const median = count % 2 ? values[midpoint] : (values[midpoint] + values[midpoint - 1]) / 2;
  return { count, median, low: median * .75, high: median * 1.25 };
}
