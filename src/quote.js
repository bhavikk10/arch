const maximumRatePaise = 100_000_000_000;

export function rateInPaise(rate) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(rate ?? "").trim());
  if (!match) return null;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return paise > 0 && paise <= maximumRatePaise ? paise : null;
}

export function quoteFor(items, edits = {}) {
  let pricedPaise = 0;
  let missing = 0;
  let unidentified = 0;
  let unreviewed = 0;
  const rows = items.map(item => {
    const edit = Object.hasOwn(edits, item.id) ? edits[item.id] : {};
    const kind = edit.kind ?? item.kind;
    const supply = edit.supply ?? (item.optional ? "optional" : "priced");
    const confirmed = edit.confirmed === true;
    let amountPaise = null;
    let status;
    if (item.includedIn) status = "Included in assembly";
    else if (item.hold) status = "Needs layout review";
    else if (supply === "optional") status = "Optional";
    else if (supply === "supplied") status = "Client supplied";
    else if (supply === "excluded") status = "Excluded";
    else if (kind === "unknown") {
      status = "Identify item";
      unidentified++;
    }
    else {
      const ratePaise = rateInPaise(edit.rate);
      const scaledQuantity = Math.round((item.quantity ?? 1) * 1e8);
      amountPaise = ratePaise === null ? null : Number((BigInt(ratePaise) * BigInt(scaledQuantity) + 50_000_000n) / 100_000_000n);
      status = amountPaise === null ? "Needs rate" : "Priced";
    }
    if (amountPaise !== null) pricedPaise += amountPaise;
    else if (status === "Needs rate") missing++;
    if (!confirmed) unreviewed++;
    const ratePaise = amountPaise === null ? null : rateInPaise(edit.rate);
    const rateSource = ratePaise !== null && edit.rateSource?.amountPaise === ratePaise ? edit.rateSource : null;
    return { id: item.id, name: item.name, kind, supply, confirmed, amountPaise, ratePaise, status, rateSource,
      quantity: item.quantity ?? 1, unit: item.unit, evidence: item.evidence, includedIn:item.includedIn, hold:item.hold };
  });
  return { rows, pricedPaise, missing, unidentified, unreviewed };
}

function csvCell(value) {
  let text = String(value ?? "");
  if (/^[\s\uFEFF]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function inRupees(paise) {
  return paise === null ? "" : (paise / 100).toFixed(2);
}

export function quoteCsv(quote, drawingName = "", revision = "") {
  const records = [
    ["Object ID", "Source block", "Category", "Quantity", "Status", "Review", "Rate (INR)", "Amount (INR)", "Drawing"],
    ...quote.rows.map(row => [
      row.id, row.name, row.kind, row.quantity, row.status, row.confirmed ? "Confirmed" : "Pending",
      inRupees(row.ratePaise), inRupees(row.amountPaise), drawingName
    ]),
    ["", "", "", "", "Priced subtotal", "", "", inRupees(quote.pricedPaise), drawingName]
  ];
  if (revision) records.forEach((row, index) => row.push(index ? revision : "Revision"));
  if (quote.rows.some(row => row.unit)) {
    records[0].push("Quantity unit", "Drawing evidence");
    quote.rows.forEach((row, index) => records[index + 1].push(row.unit ?? "each", row.evidence ?? ""));
    records.at(-1).push("", "");
  }
  if (quote.rows.some(row => row.rateSource)) {
    records[0].push("Rate source", "Product or studio reference", "Seller URL", "Rate checked on",
      "Search market", "Delivery PIN", "Delivery", "Product width (mm)", "Product depth (mm)");
    for (const [index, row] of quote.rows.entries()) {
      const source = row.rateSource;
      records[index + 1].push(source?.type === "seller" ? source.seller : source?.type === "studio" ? "Studio rate" : "",
        source?.product, source?.url, source?.checkedAt, source?.market, source?.pin,
        source?.delivery === "available" ? "Available" : "", source?.width, source?.depth);
    }
    records.at(-1).push(...Array(9).fill(""));
  }
  return records.map(record => record.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
