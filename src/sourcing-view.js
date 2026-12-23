import { comparableFootprint, listingUrl, priceBand, productQuery, sellerOffer, sourcingCity, studioRate } from "./sourcing.js";

const studioKey = "architectural-cad:studio-rates";
const formatMoney = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const formatDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const formatDimension = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
const money = paise => formatMoney.format(paise / 100);
const footprint = data => `${formatDimension.format(data.width)} × ${formatDimension.format(data.depth)} mm`;
const api = `${import.meta.env.BASE_URL}api/furniture/search`;

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}

function button(text, action) {
  const control = element("button", text, "button plain");
  control.type = "button";
  control.addEventListener("click", action);
  return control;
}

function link(label, url) {
  const anchor = element("a", label);
  anchor.href = url;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  return anchor;
}

function loadStudioRates() {
  try {
    const saved = JSON.parse(localStorage.getItem(studioKey));
    if (!Array.isArray(saved)) return [];
    return saved.flatMap(rate => {
      try {
        if (!Number.isFinite(Date.parse(rate.checkedAt))) return [];
        return [studioRate(rate.kind, rate.product, (rate.amountPaise / 100).toFixed(2), rate.checkedAt)];
      } catch { return []; }
    });
  } catch { return []; }
}

export function createSourcingView(root, applyRate) {
  const get = id => root.querySelector(`#${id}`);
  const sellerForm = get("seller-offer-form");
  const studioForm = get("studio-rate-form");
  const search = get("sourcing-search");
  const searchStatus = get("sourcing-search-status");
  const results = get("sourcing-results");
  const notice = get("sourcing-notice");
  const offersBySource = new WeakMap();
  let rates = loadStudioRates();
  let context;
  let offers;
  let searchRequest;

  function apply(offer) {
    if (context && applyRate(context, offer)) root.close();
    else notice.textContent = "This quote line changed. Reopen sourcing from the current quote.";
  }

  function renderOffers() {
    get("seller-offers-section").hidden = !offers.size;
    const pin = sellerForm.elements.pin.value.trim();
    const band = priceBand(context, offers.values(), pin);
    get("sourcing-benchmark").textContent = band
      ? `Comparable median ${money(band.median)} from ${band.count} offers for PIN ${pin}.`
      : "Record three comparable offers with confirmed delivery to the same PIN to flag price outliers.";
    const list = get("seller-offers");
    list.replaceChildren();
    for (const offer of offers.values()) {
      const card = element("article", "", "source-card");
      const similar = comparableFootprint(context, offer);
      const fit = similar ? "Comparable footprint" : "Check fit";
      const delivery = { available: "Delivery confirmed", unavailable: "Delivery unavailable", unchecked: "Delivery unchecked" }[offer.delivery];
      const info = element("div");
      const name = link(offer.product, offer.url);
      name.className = "source-name";
      info.append(name, element("p", `${offer.seller} · ${footprint(offer)} · ${fit}`),
        element("p", `${delivery} · PIN ${offer.pin} · Checked ${formatDate.format(new Date(offer.checkedAt))}`));
      if (band && offer.pin === pin && similar && offer.delivery === "available"
          && (offer.amountPaise < band.low || offer.amountPaise > band.high)) {
        info.append(element("p", offer.amountPaise > band.high ? "Above comparable price range" : "Below comparable price range", "source-alert"));
      }
      const actions = element("div", "", "source-card-actions");
      const use = button("Use seller rate", () => apply(offer));
      use.disabled = offer.delivery !== "available" || offer.pin !== pin;
      actions.append(element("strong", money(offer.amountPaise)), use);
      card.append(info, actions);
      list.append(card);
    }
  }

  function renderStudioRates() {
    const list = get("studio-rate-list");
    const matching = rates.filter(rate => rate.kind === context.kind);
    list.replaceChildren();
    if (!matching.length) list.append(element("p", "No studio rates saved for this category.", "sourcing-status"));
    for (const rate of matching) {
      const card = element("article", "", "source-card");
      const note = element("div");
      note.append(element("strong", rate.product), element("p", `${money(rate.amountPaise)} · Saved ${formatDate.format(new Date(rate.checkedAt))}`));
      card.append(note, button("Use studio rate", () => apply(rate)));
      list.append(card);
    }
  }

  function renderCandidates(candidates) {
    results.replaceChildren();
    for (const candidate of candidates) {
      const url = listingUrl(candidate.url);
      if (!url) continue;
      const card = element("article", "", "source-card");
      const info = element("div");
      const headline = link(candidate.title, url.href);
      headline.className = "source-name";
      info.append(headline, element("p", url.hostname));
      card.append(info, button("Use link", () => {
        sellerForm.elements.url.value = url.href;
        sellerForm.elements.product.value = candidate.title;
        sellerForm.elements.price.value = "";
        sellerForm.elements.width.value = "";
        sellerForm.elements.depth.value = "";
        sellerForm.elements.delivery.value = "unchecked";
        sellerForm.elements.verified.checked = false;
        sellerForm.elements.price.focus();
      }));
      results.append(card);
    }
  }

  search.addEventListener("click", async () => {
    if (!context) return;
    const selected = context;
    const request = new AbortController();
    searchRequest = request;
    search.disabled = true;
    searchStatus.textContent = "Searching for products…";
    results.replaceChildren();
    try {
      const response = await fetch(api, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: selected.kind, width: selected.width, depth: selected.depth }),
        signal: request.signal
      });
      const data = await response.json();
      if (context !== selected) return;
      if (!response.ok) throw new Error(data.error);
      renderCandidates(data.results);
      searchStatus.textContent = results.childElementCount
        ? "Search leads. Check the details on the seller’s page."
        : "No product links found. Try live web search.";
    } catch {
      if (context === selected) searchStatus.textContent = "Search is unavailable. Try live web search.";
    } finally {
      if (context === selected) search.disabled = false;
    }
  });

  sellerForm.addEventListener("submit", event => {
    event.preventDefault();
    notice.textContent = "";
    try {
      const values = Object.fromEntries(new FormData(sellerForm));
      const offer = sellerOffer({ ...values, verified: sellerForm.elements.verified.checked });
      const key = listingUrl(offer.url, true).href;
      offers.set(`${offer.pin}:${key}`, offer);
      sellerForm.reset();
      sellerForm.elements.pin.value = offer.pin;
      renderOffers();
      notice.textContent = offer.delivery === "available" ? "Offer recorded. You can now apply the rate."
        : "Offer recorded. Confirm delivery on the seller page before applying the rate.";
    } catch (error) { notice.textContent = error.message; }
  });

  sellerForm.elements.pin.addEventListener("input", () => { if (context && offers.size) renderOffers(); });

  studioForm.addEventListener("submit", event => {
    event.preventDefault();
    try {
      const { reference, rate } = Object.fromEntries(new FormData(studioForm));
      const entry = studioRate(context.kind, reference, rate);
      rates = [entry, ...rates.filter(old => old.kind !== entry.kind || old.product !== entry.product)].slice(0, 60);
      try {
        localStorage.setItem(studioKey, JSON.stringify(rates));
        notice.textContent = "Studio rate saved.";
      } catch {
        notice.textContent = "Browser storage is unavailable. This rate is available for this session.";
      }
      studioForm.reset();
      renderStudioRates();
    } catch (error) { notice.textContent = error.message; }
  });

  root.addEventListener("close", () => {
    context = undefined;
    searchRequest?.abort();
  });

  function open(source, drawing, item, kind, appliedRate) {
    const target = { drawing, id: item.id, kind, ...item.size };
    const query = productQuery(target);
    context = target;
    let byItem = offersBySource.get(source);
    if (!byItem) {
      byItem = new Map();
      offersBySource.set(source, byItem);
    }
    const key = JSON.stringify([item.id, kind, target.width, target.depth]);
    if (!byItem.has(key)) byItem.set(key, new Map());
    offers = byItem.get(key);
    if (appliedRate?.type === "seller") {
      const url = listingUrl(appliedRate.url, true);
      if (url) {
        const key = `${appliedRate.pin}:${url.href}`;
        if (!offers.has(key)) offers.set(key, appliedRate);
      }
    }
    get("sourcing-title").textContent = `Find products for ${item.id}`;
    get("sourcing-target").textContent = `${item.name.replaceAll("_", " ")} · ${footprint(target)} · ${sourcingCity}`;
    get("sourcing-web").href = `https://www.google.com/search?tbm=shop&gl=in&q=${encodeURIComponent(query)}`;
    sellerForm.reset();
    sellerForm.elements.pin.value = [...offers.values()].at(-1)?.pin ?? "";
    studioForm.reset();
    notice.textContent = "";
    results.replaceChildren();
    search.disabled = true;
    searchStatus.textContent = "Checking in-app search…";
    renderOffers();
    renderStudioRates();
    if (!root.open) root.showModal();
    fetch(api).then(response => response.json()).then(({ enabled }) => {
      if (context !== target) return;
      search.disabled = !enabled;
      searchStatus.textContent = enabled ? "" : "Live web search is available. In-app search needs a Tavily key.";
    }).catch(() => {
      if (context === target) searchStatus.textContent = "Use live web search to find product links.";
    });
  }
  return { open, close() { if (root.open) root.close(); } };
}
