// Run: node test-backup.cjs (no external dependencies)
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = readFileSync(join(__dirname, 'index.html'), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
const fixtures = [
  {category:'食事',amount:1200,memo:'昼食,"定食"\nお茶',date:'2026-10-01',dateTime:'10/1 12:00'},
  {category:'交通',amount:800,memo:'=1+1',date:'2026-10-01'},
  {category:'その他',amount:50,memo:'旧記録',dateTime:'9/30 09:00'},
  {category:'食事',amount:100,memo:'日付なし'}
];
function harness(records=fixtures, storage=new Map()) {
  if (records && !storage.has('expenses')) storage.set('expenses',JSON.stringify(records));
  const els = {}, downloads=[], shared=[], alerts=[];
  function el(){return {value:'',maxLength:60,hidden:false,children:[],setAttribute(k,v){this[k]=v},
  get firstChild(){return {textContent:this.textContent}},
  append(...nodes){this.children.push(...nodes)},
  querySelector(selector){return this.children.find(child=>'.'+child.className===selector)},
  cloneNode(){return {...this, firstChild:this.firstChild, querySelector:()=>({remove(){}})}},
  replaceChildren(...nodes){this.children=nodes},appendChild(x){this.children.push(x)},listeners:{},addEventListener(name,listener){this.listeners[name]=listener},set innerHTML(v){this.children=[]},click(){downloads.push(this.download)},remove(){},
  showModal(){this.open=true},close(){this.open=false},focus(){}}}
  const document={getElementById(id){return els[id]??=el()},createElement:el,body:el()};
  const env={document,File:globalThis.File,Date,console,confirm:()=>true,alert:m=>alerts.push(m),
    navigator:{canShare:()=>true,share:async x=>shared.push(x)},URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},setTimeout:f=>f(),clearTimeout(){},
    localStorage:{getItem:k=>storage.get(k)??null,setItem(k,v){if(env.failKey===k)throw Error('quota');storage.set(k,v)},
    removeItem(k){if(env.failRemoveKey===k)throw Error('storage');storage.delete(k)}}};
  const ctx=vm.createContext(env); vm.runInContext(source,ctx);
  return {ctx,els,storage,env,downloads,shared,alerts};
}
function cards(h) {
 return h.els.list.children.flatMap(group => group.children[0].children[1].children);
}

(async()=>{
 const old=[{category:'その他',amount:1200,memo:'店,"昼食"\nお茶',date:'2026-12-14'}, {category:'その他',amount:50,memo:'古い日付',dateTime:'12/14 12:00'}];
 const h=harness(old), c=h.ctx, read=()=>JSON.parse(h.storage.get('expenses'));
 const migrated=read(); assert(migrated.every(e=>e.id)); assert.equal(migrated[0].payment,undefined);
 assert.deepEqual(migrated.map(({id,revision,...e})=>e),old);
 assert.equal(new Set(c.withLedgerIds([old[0],old[0]]).map(e=>e.id)).size,2);
 assert.equal(c.withLedgerIds(old)[0].id,migrated[0].id);
 await c.exportRecords('ledger'); assert.equal(h.shared.length,0);
 const cash={...migrated[0],payment:'現金',tripName:'北海道'};
 const records=[cash,...['クレジットカード','電子マネー',''].map((payment,i)=>({...cash,id:'other-'+i,payment}))];
 c.saveExpenses(records); await c.exportRecords('ledger'); assert.equal(h.shared.length,1);
 let file=h.shared[0].files[0], bytes=new Uint8Array(await file.arrayBuffer());
 assert.deepEqual([...bytes.slice(0,3)],[239,187,191]);
 let csv=await file.text(); assert(csv.includes('店,""昼食""\nお茶')); assert(csv.includes(cash.id)); assert(csv.includes('"未判定"')); assert(csv.includes('内容・旅行分類・小分類からChatGPT')); assert(!source.includes('id="ledger-category"')); assert(!source.includes('id="edit-ledger-category"')); assert(!csv.includes('other-'));
 assert.equal(read()[0].ledgerConfirmed,undefined); assert.equal(read()[0].ledgerExported,undefined);
 // Previously chosen classifications remain in backups without controlling CSV output.
 const prior={...read()[0],ledgerCategory:'外食'};
 assert.equal(c.parseBackup(c.makeBackup([prior])).records[0].ledgerCategory,'外食');
 assert(c.makeLedgerCsv([prior]).includes('"未判定"'));
 // Repeat exports preserve identity and do not acknowledge ledger registration.
 await c.exportRecords('ledger'); assert.equal(h.shared.length,2); assert.equal(read()[0].id,cash.id);
 const historical={...read()[0],ledgerConfirmed:c.ledgerFingerprint(read()[0]),ledgerConfirmedAt:"2026-12-14",ledgerExported:"old"};
 c.saveExpenses([historical,...read().slice(1)]);
 const beforeExport=JSON.stringify(read());
 await c.exportRecords('ledger'); assert.equal(h.shared.length,3);
 assert((await h.shared[2].files[0].text()).includes(cash.id));
 assert.equal(JSON.stringify(read()),beforeExport);
 assert(!source.includes('ledger-include-confirmed'));
 const html=readFileSync(join(__dirname,'index.html'),'utf8');
 assert(html.indexOf('id="trip-name"') < html.indexOf('id="payment"'));
 assert(html.indexOf('id="payment"') < html.indexOf('id="expense-classification"'));
 assert(!html.includes('反映済みの現金支出も再出力する'));
 assert(!html.includes('<p>家計簿の分類はCSVを渡した際'));
 c.startEditExpense(vm.runInContext('expenses[0]',c));
 h.els['edit-amount'].value='1300'; c.updateExpense();
 assert.equal(read()[0].id,cash.id); assert.equal(read()[0].revision,2);
 assert.equal(read()[0].ledgerConfirmed,historical.ledgerConfirmed);
 await c.exportRecords('ledger'); assert.equal(h.shared.length,4);
 assert.deepEqual(JSON.parse(JSON.stringify(c.parseBackup(c.makeBackup(read())).records)),read());
 const duplicate=read(); duplicate[1].id=duplicate[0].id;
 assert.throws(()=>c.parseBackup(c.makeBackup(duplicate)),/重複/);
 c.saveExpenses([{...read()[0],amount:1.5}]); await c.exportRecords('ledger'); assert.equal(h.shared.length,4);
 c.saveExpenses([{...cash,date:undefined}]); await c.exportRecords('ledger'); assert.equal(h.shared.length,4);
 c.saveExpenses([cash]); h.env.navigator.share=async()=>{throw {name:'AbortError'}};
 await c.exportRecords('ledger'); assert.equal(read()[0].ledgerExported,undefined);
 assert.equal(typeof c.confirmLedger,'undefined');
 assert(!csv.includes('台帳反映状況'));
 assert(csv.includes('"明細版"'));
 for(const label of ['台帳登録完了', '反映済みを取り消す', '台帳反映済み', '未反映', 'ID: ']) assert(!html.includes(label), label);
 assert.equal(c.parseBackup(c.makeBackup([historical])).records[0].ledgerConfirmed,historical.ledgerConfirmed);
 h.env.failKey='expenses';
 await c.exportRecords('ledger'); // Already persisted IDs need no storage writes.
 assert.equal(read()[0].id,cash.id);
 const unpersisted=harness(old,new Map()); unpersisted.env.failKey='expenses';
 vm.runInContext('expenses = expenses.map(({id, revision, ...e}) => ({...e, payment:"現金"}))',unpersisted.ctx);
 await unpersisted.ctx.exportRecords('ledger'); assert.equal(unpersisted.shared.length,0);
 console.log('PASS: legacy migration, stable IDs, duplicate rejection, cash filtering, BOM/escaping, re-export, hidden identity, no acknowledgement or export mutations, corrections, backup round trip, invalid amounts/dates, cancelled export and storage failure.');
})().catch(e=>{console.error(e);process.exitCode=1});
