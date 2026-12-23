import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
export function solve(input){
  const timeout = Array.isArray(input.batch) && Number.isFinite(input.deadlineMs)
    ? Math.max(1, Math.min(30000, Math.trunc(input.deadlineMs)))
    : 30000;
  return new Promise((resolve,reject)=>{
    const child=execFile(process.env.CAD_PYTHON||'python',['-B',fileURLToPath(new URL('./discrete.py',import.meta.url))],{windowsHide:true,timeout},(err,out)=>{
      if(err)return reject(err);
      try{resolve(JSON.parse(out))}catch(e){reject(e)}
    });
    child.stdin.on('error',error=>{
      if (error.code !== 'EPIPE') reject(error);
    });
    child.stdin.end(JSON.stringify(input));
  });
}
function install(server){
  server.middlewares.use('/api/layout-solve',async(req,res)=>{
    if(req.method!=='POST'||req.headers['content-type']!=='application/json'||(req.headers.origin&&!['http://','https://'].some(protocol=>req.headers.origin===protocol+req.headers.host))){res.statusCode=403;return res.end()}
    try{
      let body='';
      for await(const chunk of req){body+=chunk;if(body.length>4000000)throw Error('Too large')}
      const result=await solve(JSON.parse(body));
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
    }catch{res.statusCode=503;res.end('Layout solver unavailable')}
  });
}
export const solverPlugin={name:'cad-layout-solver',configureServer:install,configurePreviewServer:install};
