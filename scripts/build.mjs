import {cp,mkdir,rm} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});await mkdir('dist/academy',{recursive:true});
for(const name of ['index.html','style.css','app.js','_headers','assets'])await cp(name,'dist/'+name,{recursive:true});
for(const name of ['index.html','academy.css','academy.js','admin.html','admin.css','admin.js','policies.html'])await cp('academy/'+name,'dist/academy/'+name);
