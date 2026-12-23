import {solverPlugin} from './solver/server.mjs';
import { unifiedCataloguePlugin } from './src/unified-catalogue-server.js';
import { defineConfig, loadEnv } from "vite";
import { furnitureSearchPlugin } from "./src/sourcing-server.js";
import { dwgImportPlugin } from "./src/dwg-server.js";
import { roomRenderPlugin } from "./src/render-server.js";
import { curatedCataloguePlugin } from "./src/curated-catalogue-server.js";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return { server:{proxy:{'/api/semantic':{target:'http://127.0.0.1:5198',rewrite:path=>path.replace(/^\/api\/semantic/,'')}}}, preview:{proxy:{'/api/semantic':{target:'http://127.0.0.1:5198',rewrite:path=>path.replace(/^\/api\/semantic/,'')}}}, plugins: [solverPlugin,
    curatedCataloguePlugin(), unifiedCataloguePlugin(),
    furnitureSearchPlugin((process.env.TAVILY_API_KEY ?? env.TAVILY_API_KEY ?? "").trim()),
    dwgImportPlugin((process.env.LIBREDWG_DWGREAD ?? env.LIBREDWG_DWGREAD ?? "").trim()),
    roomRenderPlugin((process.env.BLENDER_EXECUTABLE ?? env.BLENDER_EXECUTABLE ?? "").trim())
  ] };
});
