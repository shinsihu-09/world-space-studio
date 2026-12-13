import {B,K,fs,file,sha,cases,assert} from './base.mjs';
fs.mkdirSync('p04-data',{recursive:true});
for(const c of cases){
 const [n,s]=c.split('-'),w=B.createVillage(+n,s==='shortage'?s:'normal','normal','normal','infrastructure','adaptive',s==='shock'?s:'normal',1);
 const k=await K.restore(await B.save(w));
 for(let i=0;i<(s==='shock'?240:5);i++)k.run(12);
 const raw=await k.save();fs.writeFileSync(file(c),raw);console.log(c,k.summary().revision,sha(raw));
}
if(process.argv[2]){
 const dir=process.argv[2],summary=JSON.parse(fs.readFileSync(dir+'/summary.json'));
 for(const c of summary.checkpoints)for(const name of ['human','control']){
 const raw=fs.readFileSync(dir+'/'+name+'-'+c.day+'.json','utf8');assert.equal(sha(raw),c[name+'Hash']);console.log(name,c.day,sha(raw));
 if(name==='human'&&c.day===90){assert.equal(sha(raw),'acc5e8dc7da92d4f0f1c573ac573982db8846eae6dded3cb1b91830c55761c4f');fs.writeFileSync(file('90'),raw)}
 }
}
