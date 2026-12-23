import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { maxDrawingBytes } from "./drawing.js";
import { auditDwgConversion, recoverDwgDoors } from "./dwg-audit.js";

const run = promisify(execFile);
const maxAuditBytes = 48 * 1024 * 1024;

function send(response, status, text, type = "text/plain; charset=utf-8", headers = {}) {
  response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...headers });
  response.end(text);
}

export function dwgImportPlugin(configuredPath) {
  const executable = resolve(configuredPath || ".local-tools/libredwg-0.14/dwgread.exe");
  let converting = false;

  function attach(server) {
    server.middlewares.use(async (request, response, next) => {
      if (request.url?.split("?", 1)[0] !== "/api/cad/dwg-to-dxf") return next();
      if (request.method !== "POST") return send(response, 405, "Use POST to open a DWG.");
      if (request.headers["sec-fetch-site"] && request.headers["sec-fetch-site"] !== "same-origin") {
        return send(response, 403, "Open a DWG from the local CAD app.");
      }
      if (request.headers["content-type"] !== "application/octet-stream") return send(response, 415, "Expected a binary DWG.");
      if (Number(request.headers["content-length"]) > maxDrawingBytes) return send(response, 413, "Choose a DWG up to 12 MB.");
      if (!existsSync(executable)) return send(response, 503, "The local DWG converter is unavailable. Configure LibreDWG or export a text DXF from your CAD app.");

      const chunks = [];
      let bytes = 0;
      let directory;
      let input;
      let output;
      let inventory;
      try {
        for await (const chunk of request.iterator({ destroyOnReturn: false })) {
          bytes += chunk.length;
          if (bytes > maxDrawingBytes) {
            request.resume();
            return send(response, 413, "Choose a DWG up to 12 MB.");
          }
          chunks.push(chunk);
        }
        const data = Buffer.concat(chunks, bytes);
        if (!/^AC10\d{2}$/.test(data.toString("ascii", 0, 6))) return send(response, 400, "The file does not have a supported DWG header.");
        if (converting) return send(response, 429, "Another DWG is being converted. Try again when it has opened.");

        converting = true;
        let converted;
        try {
          directory = await mkdtemp(join(tmpdir(), "cad-pilot-"));
          input = join(directory, "drawing.dwg");
          output = join(directory, "drawing.dxf");
          inventory = join(directory, "native.json");
          await writeFile(input, data);
          await run(executable, ["-O", "DXF", "-o", output, input], {
            cwd: directory, timeout: 15_000, maxBuffer: 128 * 1024, windowsHide: true
          });
          if ((await stat(output)).size > maxDrawingBytes) return send(response, 413, "The converted DXF exceeds 12 MB. Export the relevant room as a smaller text DXF.");
          const sourceDxf = (await readFile(output, "utf8")).replace(/\r+\n/g, "\n");
          let dxf = sourceDxf;
          if (!/\n *0 *\nEOF\s*$/i.test(dxf)) throw new Error("Incomplete conversion");
          let audit;
          try {
            await run(executable, ["-O", "minJSON", "-o", inventory, input], {
              cwd: directory, timeout: 10_000, maxBuffer: 128 * 1024, windowsHide: true
            });
            if ((await stat(inventory)).size > maxAuditBytes) throw new Error("Native inventory exceeds audit limit");
            const native = JSON.parse(await readFile(inventory, "utf8"));
            audit = auditDwgConversion(native, sourceDxf);
            const restored = recoverDwgDoors(native, sourceDxf);
            if (restored.recovered.size && Buffer.byteLength(restored.dxf) <= maxDrawingBytes) {
              audit = auditDwgConversion(native, sourceDxf, restored.recovered);
              dxf = restored.dxf;
            }
          } catch {
            audit ??= { status: "unavailable" };
          }
          converted = { dxf, audit };
        } finally {
          await Promise.allSettled([input, output, inventory].filter(Boolean).map(file => unlink(file)));
          if (directory) await rmdir(directory).catch(() => {});
          converting = false;
        }
        send(response, 200, converted.dxf, "application/dxf; charset=utf-8", { "X-CAD-DWG-Audit": JSON.stringify(converted.audit) });
      } catch {
        if (!response.destroyed && !response.headersSent) {
          send(response, 422, "This DWG could not be converted. Export its model space as a text DXF and try again.");
        }
      }
    });
  }

  return { name: "local-dwg-import", configureServer: attach, configurePreviewServer: attach };
}
