import { createReadStream } from "node:fs";
import { realpath,stat } from "node:fs/promises";
import { resolve,relative,isAbsolute,sep,basename } from "node:path";
import catalogue from "../references/curated-catalogue/catalogue.json" with {type:"json"};

const assets=new Map(catalogue.assets.map(asset=>[asset.id,asset]));
const schemes=new Map(catalogue.schemes.map(scheme=>[scheme.id,scheme]));
export function curatedCataloguePlugin(){
  const root=resolve("assets");
  const contained=(directory,file)=>{
    const segment=relative(directory,file);
    return segment.length>0 && !isAbsolute(segment) && segment!==".." && !segment.startsWith(".."+sep);
  };
  const attach=server=>server.middlewares.use(async(req,res,next)=>{
    const url=(req.url ?? "").split("?")[0];
    const local=/^\/(objects|materials)\/([a-zA-Z0-9_./-]+\.(glb|jpg|wasm|js))$/.exec(url);
    if(local){
      const directory=resolve("public",local[1]),file=resolve(directory,local[2]);
      if(!contained(directory,file)){res.statusCode=404;return res.end();}
      try{
        const actual=await realpath(file);
        if(!contained(await realpath(directory),actual)){res.statusCode=404;return res.end();}
        const info=await stat(actual);
        res.setHeader("Content-Type",local[3]==="jpg"?"image/jpeg":local[3]==="glb"?"model/gltf-binary":"application/octet-stream");
        res.setHeader("Content-Length",info.size);
        if(req.method==="HEAD")return res.end();
        const stream=createReadStream(actual);stream.on("error",()=>res.destroy());res.on("close",()=>stream.destroy());stream.pipe(res);
      }catch{res.statusCode=404;res.end();}
      return;
    }
    const match=/^\/api\/curated-catalogue\/(asset|preview)\/([a-z0-9-]+)$/.exec(url);
    if(!match)return next();
    if(req.method!=="GET" && req.method!=="HEAD"){res.statusCode=405;return res.end();}
    const asset=match[1]==="asset"?assets.get(match[2]):undefined;
    const scheme=match[1]==="preview"?schemes.get(match[2]):undefined;
    const preview=scheme?.reference ?? scheme?.previews?.[0];
    const file=asset?.file ?? (typeof preview==="string"?preview:preview?.file);
    if(!file){res.statusCode=404;return res.end();}
    const full=resolve(root,file.replace(/^assets[\\/]/,""));
    if(!contained(root,full)){res.statusCode=404;return res.end();}
    try{
      const actual=await realpath(full);
      if(!contained(await realpath(root),actual)){res.statusCode=404;return res.end();}
      let target=actual;
      if(asset?.id.startsWith("curated-living-v3-")){
        const optimized=resolve(root,"living-trial-optimized",basename(asset.sourceFile ?? actual));
        if(await stat(optimized).then(s=>s.isFile(),()=>false))target=optimized;
      }
      const info=await stat(target);
      if(!info.isFile()){res.statusCode=404;return res.end();}
      res.setHeader("Content-Type",asset?"model/gltf-binary":target.toLowerCase().endsWith(".png")?"image/png":"image/jpeg");
      res.setHeader("Content-Length",info.size);
      res.setHeader("Cache-Control","private, max-age=3600");
      if(req.method==="HEAD")return res.end();
      const stream=createReadStream(target);stream.on("error",()=>res.destroy());res.on("close",()=>stream.destroy());stream.pipe(res);
    }catch{res.statusCode=404;res.end();}
  });
  return {name:"curated-local-catalogue",configureServer(server){attach(server);},configurePreviewServer(server){attach(server);}};
}
