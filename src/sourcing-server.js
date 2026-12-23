import { listingUrl, productQuery } from "./sourcing.js";

const endpoint = "https://api.tavily.com/search";
const maximumResults = 8;

export function createProductSearch(apiKey, fetcher = fetch) {
  const cache = new Map();
  return async target => {
    if (!apiKey) throw new Error("In-app live search is not configured.");
    const query = productQuery(target);
    const cached = cache.get(query);
    if (cached && cached.until > Date.now()) return cached.pending;

    const pending = (async () => {
      const response = await fetcher(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          query, topic: "general", country: "india", search_depth: "basic",
          max_results: maximumResults, include_raw_content: false, auto_parameters: false, safe_search: true
        }),
        signal: AbortSignal.timeout(9000)
      });
      if (!response.ok) throw new Error("The search provider is unavailable.");
      const { results } = await response.json();
      const unique = new Map();
      for (const item of Array.isArray(results) ? results : []) {
        const url = listingUrl(item?.url, true);
        const title = typeof item?.title === "string" ? item.title.trim().slice(0, 150) : "";
        if (url && title && !unique.has(url.href)) unique.set(url.href, { title, url: url.href });
        if (unique.size >= maximumResults) break;
      }
      return [...unique.values()];
    })();
    cache.set(query, { until: Date.now() + 5 * 60_000, pending });
    if (cache.size > 50) cache.delete(cache.keys().next().value);
    try {
      return await pending;
    } catch (error) {
      if (cache.get(query)?.pending === pending) cache.delete(query);
      throw error;
    }
  };
}

async function readRequest(request) {
  let body = "";
  for await (const content of request) {
    body += content;
    if (body.length > 1024) throw new Error("Search payload too large.");
  }
  return JSON.parse(body);
}

export function furnitureSearchPlugin(apiKey) {
  const search = createProductSearch(apiKey);
  const install = server => {
    server.middlewares.use(async (request, response, next) => {
      if (request.url.split("?")[0] !== "/api/furniture/search") return next();
      function reply(status, data) {
        response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        response.end(JSON.stringify(data));
      }
      if (request.method === "GET") return reply(200, { enabled: Boolean(apiKey) });
      if (request.method !== "POST") return reply(405, { error: "Search uses POST." });
      if ((request.headers["sec-fetch-site"] && request.headers["sec-fetch-site"] !== "same-origin")
          || !request.headers["content-type"]?.startsWith("application/json")) {
        return reply(403, { error: "Open this search from the CAD pilot." });
      }
      if (!apiKey) return reply(503, { error: "In-app live search is not configured. Open web search to continue." });

      let target;
      try {
        target = await readRequest(request);
        productQuery(target);
      } catch {
        return reply(400, { error: "Choose a chair or table with a measurable footprint." });
      }
      try {
        reply(200, { results: await search(target) });
      } catch {
        reply(502, { error: "The search provider is unavailable. Open web search to continue." });
      }
    });
  };
  return { name: "cad-furniture-search", configureServer: install, configurePreviewServer: install };
}
