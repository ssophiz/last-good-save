'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const files={'/':'index.html','/index.html':'index.html','/style.css':'style.css','/app.js':'app.js','/planner.js':'planner.js'};
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html'};
const server=http.createServer((req,res)=>{
 const url=req.url.split('?')[0];
 if(!['GET','HEAD'].includes(req.method)||!Object.hasOwn(files,url)){res.writeHead(404).end();return}
 const file=files[url];
 fs.readFile(path.join(__dirname,'dist',file),(err,bytes)=>{
  if(err){res.writeHead(404).end();return}
  res.writeHead(200,{'Content-Type':types[path.extname(file)]+'; charset=utf-8','Cache-Control':'no-store'});
  res.end(req.method==='HEAD'?undefined:bytes);
 });
});
server.listen(Number(process.env.PORT||4173),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/'));
