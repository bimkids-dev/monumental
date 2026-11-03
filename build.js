const fs=require('node:fs'), path=require('node:path'),crypto=require('node:crypto');
const root=__dirname;
require('esbuild').buildSync({entryPoints:[path.join(root,'src/app.jsx')],bundle:true,minify:true,
  outfile:path.join(root,'public/app.js'),platform:'browser',target:['es2020'],
  define:{'process.env.NODE_ENV':'"production"'},legalComments:'eof'});
const app=fs.readFileSync(path.join(root,'public/app.js'));
const version=crypto.createHash('sha256').update(app).digest('hex').slice(0,16);
const htmlPath=path.join(root,'public/index.html');
const html=fs.readFileSync(htmlPath,'utf8').replace(/<script defer src="\/app\.js[^\"]*" data-bimkids-app><\/script>/,
  ()=>`<script defer src="/app.js?v=${version}" data-bimkids-app></script>`);
fs.writeFileSync(htmlPath,html);
console.log(`Built app.js (${app.length} bytes; ${version})`);
