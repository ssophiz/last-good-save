'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
process.chdir(__dirname);
const read=file=>fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
const config=JSON.parse(read('amplify.jsonc').replace(/^\s*\/\/.*$/gm,''));
if(config.deploy.output_directory!=='dist')throw Error('Amplify must serve dist');
const sample=JSON.parse(read('sample.json'));
require('./src/planner.js').plan(sample);
const app=read('src/app.js').replace('__SAMPLE__',()=>JSON.stringify(sample).replaceAll('<','\\u003c'));
const files={'index.html':read('src/index.html'),'style.css':read('src/style.css'),'planner.js':read('src/planner.js'),'app.js':app};
fs.mkdirSync('dist',{recursive:true});
for(const child of fs.readdirSync('dist',{withFileTypes:true})){
 if(!Object.hasOwn(files,child.name)||!child.isFile())throw Error('Unexpected item in dist: '+child.name);
}
for(const [name,body] of Object.entries(files))fs.writeFileSync(path.join('dist',name),body);
const hashes=[];
let page=files['index.html'].replace('<link rel="stylesheet" href="./style.css">',()=>'<style>'+files['style.css']+'</style>');
for(const key of ['planner.js','app.js']){
 const body=files[key];
 if(/<\/script/i.test(body))throw Error('Unsafe embedded script');
 hashes.push("'sha256-"+crypto.createHash('sha256').update(body).digest('base64')+"'");
 page=page.replace('<script src="./'+key+'"></script>',()=>'<script>'+body+'</script>');
}
fs.writeFileSync('Last-Good-Save.html',page.replace("script-src 'self'",'script-src '+hashes.join(' ')));
console.log('Built dist and standalone Last-Good-Save.html');
