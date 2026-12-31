const http=require('http'),fs=require('fs'),path=require('path');
const ROOT='/workspace/xm';
const MIME={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.woff2':'font/woff2','.svg':'image/svg+xml','.ico':'image/x-icon'};
function serve(port){return new Promise(res=>{const s=http.createServer((req,res2)=>{
  let p=decodeURIComponent(req.url.split('?')[0]); if(p==='/')p='/index.html';
  const f=path.join(ROOT,p);
  fs.readFile(f,(e,d)=>{ if(e){res2.writeHead(404);res2.end('nf');return;} res2.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream','Cache-Control':'no-store'}); res2.end(d); });
}); s.listen(port,()=>res(s));});}
module.exports={serve};
