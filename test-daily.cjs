// Run: node test-daily.cjs (no external dependencies)
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(require('node:path').join(__dirname,'index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
let clock = new Date(2026,9,1,12,34);
class Clock extends Date { constructor(...args) {super(...(args.length?args:[clock.getTime()]));} }
function harness(records=[]) {
 const storage=new Map([['expenses',JSON.stringify(records)]]), els={}, alerts=[], timers=new Map();
 let timerId=0, failSave=false;
 function el(){return {value:'',children:[],listeners:{},setAttribute(k,v){this[k]=v},
  get firstChild(){return {textContent:this.textContent}},
  append(...nodes){this.children.push(...nodes)},
  querySelector(selector){return this.children.find(child=>'.'+child.className===selector)},
  cloneNode(){return {...this, firstChild:this.firstChild, querySelector:()=>({remove(){}})}},
  replaceChildren(...nodes){this.children=nodes},appendChild(x){this.children.push(x)},addEventListener(n,f){this.listeners[n]=f},set innerHTML(v){this.children=[]}};}
 const ctx=vm.createContext({Date:Clock,document:{getElementById:id=>els[id]??=el(),createElement:el},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>{if(failSave)throw Error('quota');storage.set(k,v)}},alert:m=>alerts.push(m),confirm:()=>true,setTimeout:(fn,delay)=>{timers.set(++timerId,{fn,delay});return timerId},clearTimeout:id=>timers.delete(id)});
 vm.runInContext(source,ctx);
 return {ctx,els,alerts,timers,failSave:value=>failSave=value,read:()=>JSON.parse(storage.get('expenses')),groups:()=>els.list.children.map(g=>g.children[0])};
}
const h=harness();
const add=(amount,memo)=>{h.els.amount??=h.ctx.document.getElementById('amount');h.els.memo??=h.ctx.document.getElementById('memo');h.els.amount.value=amount;h.els.memo.value=memo;h.els['expense-classification'].children[3].children[2].onclick();h.ctx.addExpense();};
const choose=(date,time)=>{h.els['expense-date'].value=date;h.els['expense-time'].value=time;h.els['expense-date'].listeners.input();};
assert.equal(h.els['expense-date'].value,'2026-10-01');assert.equal(h.els['expense-time'].value,'12:34');
clock=new Date(2026,9,1,13,15);add(1200,'当日');
assert.equal(h.els['record-notice'].textContent,'記録しました');assert.equal(h.els['record-notice'].hidden,false);
assert.equal([...h.timers.values()][0].delay,2000);
assert.equal(h.read()[0].dateTime,'10/1 13:15');assert.equal(h.groups()[0].open,true);
choose('2025-09-29','08:35');add(500,'過去');choose('2025-09-29','09:40');add(700,'追加');
assert.equal(h.read()[1].date,'2025-09-29');assert.equal(h.read()[1].dateTime,'9/29 08:35');
assert.equal(h.els['expense-date'].value,'2026-10-01');assert.equal(h.groups().length,2);
assert.equal(h.timers.size,1); // Repeated saves restart the two-second notice.
const noticeTimer=[...h.timers.values()][0];h.timers.clear();noticeTimer.fn();
assert.equal(h.els['record-notice'].hidden,true);assert.equal(h.els['record-notice'].textContent,'');
assert.match(h.els['daily-totals'].children[0].textContent,/2026-10-01/);
assert.match(h.els['daily-totals'].children[1].children[0].children[1].children[0].textContent,/2025-09-29/);
const saved=h.read();h.failSave(true);add(100,'保存失敗');h.failSave(false);
assert.deepEqual(h.read(),saved);assert.equal(h.els['record-notice'].hidden,true);assert.equal(h.timers.size,0);
h.alerts.length=0;
let past=h.groups()[1];assert.equal(past.open,false);assert.equal(past.children[0].children[1].textContent,'合計 1,200円');
assert.match(past.children[0].children[0].textContent,/月/);
assert.match(past.children[1].children[0].textContent,/700円.*追加/);
assert.match(past.children[1].children[1].textContent,/500円.*過去/);
assert.deepEqual(h.read(),saved); // Display order must not reorder stored records.
past.open=true;past.listeners.toggle();past.children[1].children[1].children[0].children[0].onclick();
past=h.groups()[1];assert.equal(past.open,true);assert.equal(past.children[0].children[1].textContent,'合計 700円');assert.equal(h.els.total.textContent,'合計：1,900円');
assert.match(past.children[1].children[0].textContent,/9\/29 09:40.*交通 \/ 駐車場.*700円.*追加/);
const reloaded=harness(h.read());assert.equal(reloaded.groups()[0].open,true);assert.equal(reloaded.groups()[1].open,false);
const before=JSON.stringify(h.read());choose('','09:00');add(100,'invalid');assert.equal(JSON.stringify(h.read()),before);assert.equal(h.alerts.length,1);
choose('2025-02-30','09:00');add(100,'invalid');assert.equal(JSON.stringify(h.read()),before);
past.children[1].children[0].children[0].children[0].onclick();assert.equal(h.groups().length,1);
const old=[{category:'その他',amount:50,memo:'legacy',dateTime:'9/29 10:00'},{category:'その他',amount:20,memo:'unknown'}];
const legacy=harness(old);assert.deepEqual(legacy.read().map(({id,revision,...e})=>e),old);assert(legacy.groups().every(g=>!g.open));
const mixed=harness([...old,...saved]);assert.match(mixed.groups()[0].children[0].children[0].textContent,/2026/);
assert.match(mixed.els['daily-totals'].children[0].textContent,/2026-10-01/);
console.log('PASS: fresh current time; backdated date/time and grouping; weekday/totals; full cards; open-state retention; deletion; reload defaults; invalid dates; last-item deletion; legacy records unchanged.');
