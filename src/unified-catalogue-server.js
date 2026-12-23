import {createReadStream} from 'node:fs';
import {realpath,stat} from 'node:fs/promises';
import {resolve,relative,isAbsolute,sep} from 'node:path';
import catalogue from '../references/unified-catalogue/catalogue.json' with {type:'json'};
export function unifiedCataloguePlugin(){
 const assets=new Map(catalogue.assets.map(a=>[a.id,a]));
 const inside=(root,file)=>{const r=relative(root,file);return r && !isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep);};
 const attach=server=>server.middlewares.use(async(req,res,next)=>{
  const match=/^\/api\/library-model\/([a-zA-Z0-9_-]+)(?:\?.*)?$/.exec(req.url??'');if(!match)return next();
  if(!['GET','HEAD'].includes(req.method)){res.statusCode=405;return res.end();}
  const asset=assets.get(match[1]);if(!asset){res.statusCode=404;return res.end();}
  try{
   const root=await realpath(resolve('.')),file=await realpath(resolve(asset.file));
   if(!inside(root,file)||!['assets','public'].some(dir=>inside(resolve(root,dir),file)))throw Error('Outside library');
   const info=await stat(file);res.setHeader('Content-Type','model/gltf-binary');res.setHeader('Content-Length',info.size);res.setHeader('ETag','"'+asset.validation.hash+'"');
   if(req.method==='HEAD')return res.end();const stream=createReadStream(file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
  }catch{res.statusCode=404;res.end();}
 });
 return {name:'unified-local-library',configureServer(server){attach(server);},configurePreviewServer(server){attach(server);}};
}
