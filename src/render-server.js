import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { kitchenLights } from "./kitchen-design.js";

const render = promisify(execFile);
const limit = 64 * 1024 * 1024;
const sizes = { draft: [960, 540, 16], presentation: [1920, 1080, 32], "4k": [3840, 2160, 48] };

const workspaceNumbers = {
  daylight: [0, 3, 1], artificial: [0, 3, 1], kelvin: [1800, 10000, 3000],
  azimuth: [0, 360, 135], elevation: [-90, 90, 35], sun: [0, 3, 0], fill: [0, 3, 1],
  exposure: [-4, 4, 0], whiteBalance: [2500, 10000, 6500]
};

export function parseLightingWorkspace(raw) {
  if (raw === null) return undefined;
  if (typeof raw !== "string" || raw.length > 2048) return null;
  let values;
  try { values = JSON.parse(raw); } catch { return null; }
  if (!values || typeof values !== "object" || Array.isArray(values)) return null;
  const sanitized = {};
  for (const [key, [min, max, fallback]] of Object.entries(workspaceNumbers)) {
    const value = Object.hasOwn(values, key) ? values[key] : fallback;
    if (!Number.isFinite(value) || value < min || value > max) return null;
    sanitized[key] = value;
  }
  const sky = values.sky ?? "clear";
  const backdrop = values.backdrop ?? "neutral";
  if (!["clear", "hazy", "overcast"].includes(sky) || !["neutral", "sky"].includes(backdrop)) return null;
  const backdropLevel=values.backdropLevel;
  if (backdropLevel!==undefined && (!Number.isFinite(backdropLevel) || backdropLevel<0 || backdropLevel>2)) return null;
  return { ...sanitized, sky, backdrop,...(backdropLevel!==undefined && {backdropLevel}) };
}

function options(url) {
  const source = new URL(url, "http://localhost").searchParams;
  const vector = name => {
    const values = source.get(name)?.split(",").map(Number);
    return values?.length === 3 && values.every(value => Number.isFinite(value) && Math.abs(value) <= 50) ? values : null;
  };
  const position = vector("position");
  const target = vector("target");
  const ceiling = Number(source.get("ceiling"));
  const brightness = Number(source.get("brightness"));
  const preset = source.get("preset");
  const size = source.get("size");
  const recipe = source.get("recipe");
  const lightingWorkspace = parseLightingWorkspace(source.get("lightingWorkspace"));
  const zone = source.has("zone") ? source.get("zone").split(",").map(Number) : null;
  if (zone && (zone.length !== 4 || !zone.every(value => Number.isFinite(value) && Math.abs(value) <= 50) ||
      zone[2] - zone[0] < .7 || zone[3] - zone[1] < .7)) return null;
  if (lightingWorkspace === null || !position || !target || Math.hypot(...position.map((value, i) => value - target[i])) < .15
      || !Number.isFinite(ceiling) || ceiling < .15 || ceiling > 12
      || !Number.isFinite(brightness) || brightness < .4 || brightness > 1.7
      || !Object.hasOwn(kitchenLights, preset) || !Object.hasOwn(sizes, size)
      || (recipe && (recipe !== "living-presentation" || !zone))) return null;
  return { position, target, ceiling, brightness, preset, size: sizes[size], lighting: kitchenLights[preset], zone,
    floorOverview: source.get("floorOverview") === "1", recipe, lightingWorkspace };
}

function embeddedModel(bytes) {
  if (bytes.length < 24 || bytes.toString("ascii", 0, 4) !== "glTF" || bytes.readUInt32LE(4) !== 2
      || bytes.readUInt32LE(8) !== bytes.length || bytes.toString("ascii", 16, 20) !== "JSON") return false;
  const end = 20 + bytes.readUInt32LE(12);
  if (end > bytes.length - 8 || end > 2 * 1024 * 1024) return false;
  const parsed = JSON.parse(bytes.toString("utf8", 20, end));
  if (!Array.isArray(parsed.buffers) || parsed.buffers.length !== 1 || !Array.isArray(parsed.nodes) || parsed.nodes.length > 4000) return false;
  const images = parsed.images ?? [];
  return parsed.buffers.every(buffer => buffer.uri == null) && Array.isArray(images)
    && images.every(image => image.uri == null && Number.isInteger(image.bufferView));
}

export function roomRenderPlugin(configuredPath) {
  const blender = resolve(configuredPath || ".local-tools/blender-4.5.17-windows-x64/blender.exe");
  const script = resolve("src/render-room.py");
  let busy = false;
  function attach(server) {
    server.middlewares.use(async (request, response, next) => {
      if (request.url?.split("?", 1)[0] !== "/api/cad/render-room") return next();
      function reply(status, data, type = "text/plain; charset=utf-8") {
        if (!response.destroyed) {
          response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
          response.end(data);
        }
      }
      const host = request.headers.host;
      const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host ?? "");
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress)
          || !loopbackHost || (request.headers.origin && request.headers.origin !== `http://${host}`)
          || (request.headers["sec-fetch-site"] && request.headers["sec-fetch-site"] !== "same-origin")) {
        return reply(403, "Open rendering from the local CAD app.");
      }
      if (request.method === "GET") return reply(200, JSON.stringify({ enabled: existsSync(blender) }), "application/json");
      if (request.method !== "POST") return reply(405, "Use POST to render a room.");
      if (!existsSync(blender)) return reply(503, "Local Blender is unavailable. Set BLENDER_EXECUTABLE and restart the app.");
      if (busy) return reply(409, "A render is already running on this machine.");
      const setup = options(request.url);
      if (!setup || request.headers["content-type"] !== "application/octet-stream") return reply(400, "Invalid room render settings.");
      if (Number(request.headers["content-length"]) > limit) return reply(413, "The room model exceeds 64 MB.");
      let folder;
      let files = [];
      let acquired = false;
      const deadline = setTimeout(() => request.destroy(), 15_000);
      try {
        let size = 0;
        const chunks = [];
        for await (const chunk of request.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > limit) { request.resume(); return reply(413, "The room model exceeds 64 MB."); }
          chunks.push(chunk);
        }
        clearTimeout(deadline);
        const model = Buffer.concat(chunks, size);
        if (!embeddedModel(model)) return reply(400, "Expected a self-contained room GLB.");
        if (busy) return reply(409, "A render is already running on this machine.");
        busy = acquired = true;
        const cache = resolve(".local-tools", "render-cache");
        await mkdir(cache, { recursive:true });
        folder = await mkdtemp(join(cache, "cad-render-"));
        files = ["room.glb", "setup.json", "room.png"].map(name => join(folder, name));
        const [glb, settings, output] = files;
        await Promise.all([writeFile(glb, model), writeFile(settings, JSON.stringify(setup))]);
        await render(blender, ["--background", "--factory-startup", "--disable-autoexec", "--python-exit-code", "9",
          "--python", script, "--", glb, settings, output],
        { cwd: folder, env:{...process.env,TEMP:folder,TMP:folder}, timeout: 600_000, maxBuffer: 1024 * 1024, windowsHide: true });
        reply(200, await readFile(output), "image/png");
      } catch (error) {
        const detail = error.stderr?.split(/\r?\n/).findLast(line => /^[A-Za-z]+Error:/.test(line));
        if (acquired) server.config.logger.warn(`Local room render failed (${error.code ?? error.name}).${detail ? ` ${detail.slice(0, 220)}` : ""}`);
        reply(422, setup.size === sizes.draft ? "Blender could not finish the draft render. Free up memory or retry."
          : "Blender could not finish this render. Try the smaller Draft preset.");
      } finally {
        clearTimeout(deadline);
        await Promise.allSettled(files.map(file => unlink(file)));
        if (folder) await rmdir(folder).catch(() => {});
        if (acquired) busy = false;
      }
    });
  }
  return { name: "local-room-render", configureServer: attach, configurePreviewServer: attach };
}

