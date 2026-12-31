// Run with Node 22+ using Web Crypto and a minimal browser storage fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let raw = null, full = false;
const element = () => ({
  style:{setProperty(){}}, setAttribute(k,v){this[k]=v},
  querySelectorAll(cls){return this.children[1].children.slice(1)},
  children: [], append(...kids){this.children.push(...kids)},
  replaceChildren(){this.children=[]}, showModal(){this.open=true},
  close(){this.open=false;this.onclose()}, focus(){}, reset(){}
});
const ctx = {
  busy:false, listening:false, navigator:{}, crypto, TextEncoder, TextDecoder,
  btoa, atob, setTimeout, clearTimeout, confirm:()=>true, addEventListener(){},
  localStorage:{getItem:()=>raw,setItem(k,v){if(full)throw Error();raw=v},removeItem(){raw=null}},
  say(el,msg){el.textContent=msg},btn:(title,action)=>({...element(),title,action}),
  node:(tag,cls,text)=>({...element(),className:cls,textContent:text}),
  document:{createElement:element,createElementNS:element}, entry:{text:'sample 🌸',r:{},date:'today'}
};
ctx.window=ctx;
for(const [,id] of fs.readFileSync('static/index.html','utf8').matchAll(/ id="(.*?)"/g))
  ctx[id]=element();
vm.runInNewContext(fs.readFileSync('static/mood.js','utf8') + '\nthis.moodApi = Mood;',ctx);
vm.runInNewContext(fs.readFileSync('static/vault.js','utf8'),ctx);
const unlock = async(password='sample phrase for tests')=>{
  ctx.phrase.value=ctx.repeatPhrase.value=password;
  await ctx.vaultForm.onsubmit({preventDefault(){}});
};
(async()=>{
  ctx.saveEntry();
  await unlock();
  assert(raw && !raw.includes(ctx.entry.text));
  const first=raw;
  ctx.historyView();
  await unlock('wrong');
  assert.equal(raw,first);
  assert.equal(ctx.items.children.length,0);
  await unlock();
  assert(ctx.items.children[0].children[0].title.includes(ctx.entry.text));
  ctx.hist.close();
  ctx.saveEntry();
  await unlock();
  assert.notEqual(JSON.parse(raw).iv,JSON.parse(first).iv);
  ctx.historyView();
  await unlock();
  assert.equal(ctx.items.children.length,2);
  await ctx.items.children[0].children[1].action();
  assert.equal(ctx.items.children.length,1);
  ctx.hist.close();
  const old=raw=JSON.stringify([ctx.entry]);
  full=true;
  ctx.historyView();
  await unlock();
  assert.equal(raw,old);
  full=false;
  await unlock();
  assert(!raw.includes(ctx.entry.text));
  ctx.hist.close();
  const box=JSON.parse(raw);
  box.data=(box.data.startsWith('A')?'B':'A')+box.data.slice(1);
  raw=JSON.stringify(box);
  ctx.historyView();
  await unlock();
  assert.equal(ctx.items.children.length,0);
  await ctx.eraseVault.onclick();
  assert.equal(raw,null);
  const {week,month,dayKey}=ctx.moodApi;
  assert.equal(month(new Date(2024,2,31),1).length,29);
  assert.equal(month(new Date(2025,2,31),1).length,28);
  assert.equal(dayKey(month(new Date(2027,0,1),1)[30]),"2026-12-31");
  const date = new Date();
  const prior = month(date,1);
  const toggle = i => group(0)[3].children[i].action();
  assert.equal(dayKey(week(new Date(2026,0,2),0)[0]),'2025-12-27');
  const group=i=>ctx.tracker.children[i].children;
  const rate=async n=>{
    group(4)[n-1].action();
    await group(5)[0].action();
  };
  ctx.moodView();
  assert.equal(group(1).length,month(date,0).length+1);
  assert.equal(group(1)[date.getDate()].disabled,false);
  if(date.getDate()<month(date,0).length) assert(group(1)[date.getDate()+1].disabled);
  await rate(4);
  assert.equal(raw,null);
  await unlock();
  assert(!raw.includes('score') && !raw.includes(dayKey(new Date())));
  assert(group(1)[date.getDate()].title.includes('Good'));
  group(0)[0].action();
  assert.equal(group(1).length,prior.length+1);
  group(1)[2].action();
  await rate(1);
  group(1)[4].action();
  await rate(5);
  assert(group(2)[0].textContent.includes('Very low to Great'));
  assert.equal(group(1)[2].children.length,1); // no line through skipped days
  group(1)[3].action();
  await rate(3);
  assert.equal(group(1)[2].children.length,2);
  group(0)[2].action();
  toggle(0);
  assert(group(1)[7].title.includes('Good'));
  await rate(5);
  assert(group(1)[7].title.includes('Great'));
  group(1)[6].action();
  await rate(3);
  assert.equal(group(1)[6].children.length,4);
  group(0)[0].action();
  assert.equal(group(1)[7].children.length,2);
  ctx.hist.close();
  assert.equal(ctx.tracker.children.length,0);
  ctx.saveEntry();
  await unlock();
  ctx.historyView();
  await unlock();
  assert.equal(ctx.items.children.length,1);
  ctx.hist.close();
  ctx.moodView();
  await unlock();
  group(0)[0].action();
  assert(group(1)[2].title.includes('Very low'));
  assert(group(1)[3].title.includes('Okay'));
  assert(group(1)[4].title.includes('Great'));
  assert(!raw.includes(dayKey(prior[1])));
  group(0)[2].action();
  toggle(0);
  assert(group(1)[7].title.includes('Great'));
  await group(5)[1].action();
  assert.equal(group(1)[7].children.length,2);
  ctx.hist.close();
  console.log('Vault and mood checks passed');
})().catch(e=>{console.error(e);process.exit(1)});
