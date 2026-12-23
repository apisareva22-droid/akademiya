'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(script); // Full JavaScript syntax check; DOM not executed.
const setup=script.slice(0,script.indexOf('const KEY='));
const ctx=vm.createContext({});vm.runInContext(setup+'\nglobalThis.testAPI={lessons,score,available};',ctx);
const {lessons,score,available}=ctx.testAPI;
assert.equal(lessons.length,6);
assert.equal(lessons.reduce((s,l)=>s+l.questions.length,0),13);
assert.equal(new Set(lessons.map(l=>l.id)).size,lessons.length);
for(const l of lessons){
 assert.ok(l.source&&l.questions.length);
 for(const q of l.questions){
  assert.ok(q.why&&q.correct.length);
  assert.equal(new Set(q.correct).size,q.correct.length);
  assert.ok(q.correct.every(i=>Number.isInteger(i)&&i>=0&&i<q.options.length));
 }
 const all=l.questions.map(q=>q.correct);
 assert.equal(score(l.questions,all).passed,true);
 assert.equal(score(l.questions,all).percent,100);
 assert.equal(score(l.questions,[]).passed,false);
 const partial=all.map((a,i)=>i===0?[]:a);
 assert.equal(score(l.questions,partial).passed,false);
}
assert.equal(available(0,[]),true);
assert.equal(available(1,[]),false);
assert.equal(available(2,['purpose']),false);
assert.equal(available(2,['purpose','process']),true);
assert.ok(!/<script[^>]+src\s*=/.test(html));
assert.ok(!/\b(?:fetch|XMLHttpRequest|getFirestore|setDoc|writeBatch)\s*\(/.test(html));
console.log('PASS: syntax, content schema, scoring, unlock order, isolated storage/network boundary. Browser DOM not tested.');
