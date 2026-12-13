import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import * as M from '../src/model.js';
for(const f of ['definitions','registry','scoring','age-policy'])vm.runInThisContext(fs.readFileSync(new URL('../src/'+f+'.js',import.meta.url),'utf8'));
const patient=(id='p')=>({id,name:id,dob:'1990-01-01',respondent:'self',diagnoses:['csu'],confirmed:true,wheals:'yes',itch:'yes',recurrentEdema:'yes'});
function state(){const s=M.empty();s.patients.push(patient());s.activePatient='p';return s;}
test('Age routing excludes deferred forms and unknown ages; 4-year project boundary',()=>{const p=patient();let x=NKAgePolicy.select(M.context({...p,dob:'2022-11-01'},'2026-10-31'));assert.equal(x.selected.length,0);x=NKAgePolicy.select(M.context({...p,dob:'2022-10-31'},'2026-10-31'));assert.deepEqual(x.selected.map(t=>t.id),['uas7','uct']);assert.equal(NKAgePolicy.select(M.context({...p,dob:''})).selected.length,0);for(const id of ['pedsql-proxy','cdlqi','uct7','cu-q2ol','colduas','choluas7','dlqi'])assert.ok(!NKInstrumentRegistry.instruments.some(x=>x.id===id));});
test('Missing responses never become zero; AAS presence and intervals',()=>{assert.equal(NKQuestionnaireScoring.score('uas24',{wheals:0,itch:null}).score,null);assert.equal(NKQuestionnaireScoring.score('aas24',{presence:'unknown'}).score,null);assert.equal(NKQuestionnaireScoring.score('aas24',{presence:'no'}).score,0);assert.equal(NKQuestionnaireScoring.score('aas24',{presence:'yes',intervals:['00-08','08-16','16-24'],severity:3,activity:3,appearance:3,overall:3}).score,15);assert.equal(NKQuestionnaireScoring.score('aas24',{presence:'no',severity:1}).score,null);});
test('A week needs seven complete consecutive days, one patient and one respondent',()=>{const rows=Array.from({length:7},(_,i)=>({date:M.shift('2026-10-31',-i),patientId:'p',instrumentId:'uas24',instrumentVersion:'v1',respondentRole:'self',timezone:'UTC',answers:{wheals:1,itch:2}}));assert.equal(NKQuestionnaireScoring.aggregate('uas7',rows,'2026-10-31','p').score,21);assert.equal(NKQuestionnaireScoring.aggregate('uas7',rows.slice(1),'2026-10-31','p').score,null);rows[0].respondentRole='parent';assert.equal(NKQuestionnaireScoring.aggregate('uas7',rows,'2026-10-31','p').status,'conflict');rows[0].patientId='other';assert.equal(NKQuestionnaireScoring.aggregate('uas7',rows,'2026-10-31','p').score,null);});
test('AE-QoL permits at most four missing; domains are separate',()=>{const a=Object.fromEntries(Array.from({length:13},(_,i)=>['q'+(i+1),2]));const score=NKQuestionnaireScoring.score('aeqol4w',a);assert.equal(score.score,50);assert.equal(score.domains.fearsShame.score,null);delete a.q1;assert.equal(NKQuestionnaireScoring.score('aeqol4w',a).score,null);});
test('UCT pediatric score 11 remains uncertain; no adult AECT threshold for children',()=>{assert.equal(NKAgePolicy.interpretation('uct',11,12,'self').status,'uncertain');assert.equal(NKAgePolicy.interpretation('aect3m',12,13,'self').rule,'aect-pediatric-no-cutoff');});
test('Plan changes preserve lineage and actual intake snapshot',()=>{const s=state();const a=M.savePlan(s,{patientId:'p',drug:'Назначенный препарат',dose:'по плану A',start:'2026-01-01'});s.intakes.push({id:'i',patientId:'p',date:'2026-01-02',drug:a.drug,status:'taken',amount:'2',planId:a.id,planSnapshot:M.clone(a)});M.savePlan(s,{patientId:'p',drug:a.drug,dose:'по плану B',start:'2026-02-01',lineage:a.lineage,supersedes:a.id});assert.equal(M.activePlans(s,'p','2026-01-15')[0].dose,'по плану A');assert.equal(M.activePlans(s,'p','2026-03-01')[0].dose,'по плану B');assert.equal(s.intakes[0].planSnapshot.dose,'по плану A');assert.equal(s.intakes[0].amount,'2');});
test('Factor counts require known outcomes; edits do not add events',()=>{const s=state();for(const [id,outcome] of [['a','yes'],['b','yes'],['c','unknown']])M.put(s,'factors',{id,patientId:'p',date:'2026-10-31',name:' Холод ',outcome});let d=M.period(s,'p','2026-10-01','2026-10-31');assert.equal(d.factorSummary[0].repeat,false);M.put(s,'factors',{id:'c',patientId:'p',date:'2026-10-31',name:'холод',outcome:'no'});d=M.period(s,'p','2026-10-01','2026-10-31');assert.equal(d.factorSummary[0].repeat,true);assert.equal(s.factors.length,3);});
test('Backup add remaps nested patient identities; erase keeps other patients',()=>{const s=state();s.days.push({id:'day',patientId:'p',date:'2026-10-31',answers:{},context:{patientId:'p'},uasRecord:{patientId:'p'}});const incoming=M.subset(s,['p'],false),result=M.mergeBackup(s,incoming,false),newId=result.map.get('p');assert.notEqual(newId,'p');assert.equal(s.days[1].context.patientId,newId);assert.equal(s.days[1].uasRecord.patientId,newId);M.erasePatient(s,'p');assert.equal(s.patients.length,1);assert.equal(s.days[0].patientId,newId);});
test('Reject corrupted or cross-patient backup references',()=>{const s=state();s.patients.push(patient('p2'));s.days.push({id:'day',patientId:'p',date:'2026-10-31',answers:{},context:{patientId:'p2'}});assert.throws(()=>M.validateState(s));s.days=[];s.photos.push({id:'x',patientId:'p2',date:'2026-10-31',mime:'image/png',kind:'emergency'});s.emergency.push({id:'e',patientId:'p',photoId:'x'});assert.throws(()=>M.validateState(s));});
test('Optimistic editing rejects a changed record',()=>{const s=state();M.put(s,'questions',{id:'q',patientId:'p',text:'first'});assert.throws(()=>M.put(s,'questions',{id:'q',patientId:'p',text:'stale'},'old-version'));assert.equal(s.questions[0].text,'first');});

test('backup identifiers must be strings', () => {
 for (const id of [7, ['p']]) {
  const s = state();
  s.patients[0].id = id;
  s.activePatient = id;
  assert.throws(() => M.validateState(s), /идентификаторы/);
 }
});

test('deleting a record clears only its own editing draft', () => {
 const s = state();
 s.factors.push({id:'f1', patientId:'p'});
 s.drafts = [
  {id:'own', patientId:'p', key:'factor-form:f1'},
  {id:'similar', patientId:'p', key:'factor-form:f11'},
  {id:'other', patientId:'p2', key:'factor-form:f1'}
 ];
 M.removeRecord(s, 'factors', 'p', 'f1');
 assert.equal(s.factors.length, 0);
 assert.deepEqual(s.drafts.map(x=>x.id), ['similar','other']);
});

test('Phenotype gates instruments without guessing what a legacy combined answer meant',()=>{
 const p=patient(), ids=p=>NKAgePolicy.select(M.context(p)).selected.map(t=>t.id);
 const ae=['aas7','aas28','aect4w','aect3m','ae-qol'];
 assert.deepEqual(ids(p),['uas7','uct',...ae]);
 assert.deepEqual(ids({...p,wheals:'no',itch:'yes'}),ae);
 assert.deepEqual(ids({...p,wheals:'yes',itch:'no',recurrentEdema:'no'}),['uas7','uct']);
 assert.deepEqual(ids({...p,diagnoses:['cold'],recurrentEdema:'no'}),['uct']);
 assert.deepEqual(ids({...p,confirmed:false,diagnoses:[],wheals:'yes'}),ae);
 const legacy={...p,urticaria:true,angio:true};delete legacy.wheals;delete legacy.itch;delete legacy.recurrentEdema;
 assert.deepEqual(M.profilePhenotype(legacy),{wheals:'',itch:'',recurrentEdema:'yes'});
 assert.deepEqual(ids(legacy),ae);
 assert.equal(M.profilePhenotype({...legacy,angio:false}).recurrentEdema,'');
});
test('UAS itch uses either affected activity or sleep; old answers retain their form',()=>{
 const p=patient(), def=NKDefinitions.instruments.find(t=>t.id==='uas24');
 assert.match(def.questions[1].options[3].label,/активности или сну/);
 assert.match(def.questions[1].options[2].label,/ни обычной дневной активности, ни сну/);
 const ctx=M.context(p), row=NKAgePolicy.record('uas7',{wheals:1,itch:3},ctx).record;
 assert.equal(row.instrumentVersion,def.version);assert.equal(row.result.score,4);
 assert.deepEqual(M.dayUAS(p,ctx.assessmentDate,{uasRecord:row}),{show:true,locked:false,definitionId:'uas24'});
 assert.equal(M.dayUAS({...p,wheals:'no'},ctx.assessmentDate,{uasRecord:row}).locked,true);
 assert.deepEqual(M.dayUAS(p,ctx.assessmentDate,{uasRecord:{...row,instrumentVersion:'ru-working-2026-10-31-v2'}}),{show:true,locked:true,definitionId:'uas24-legacy'});
 assert.equal(M.recordedUASDefinition({answers:{wheals:0,itch:0}}),'uas24-legacy');
 const week=Array.from({length:7},(_,i)=>({...row,date:M.shift(ctx.assessmentDate,-i)}));
 assert.equal(NKQuestionnaireScoring.aggregate('uas7',week,ctx.assessmentDate,p.id).score,28);
 week[0].instrumentVersion='ru-working-2026-10-31-v2';
 assert.equal(NKQuestionnaireScoring.aggregate('uas7',week,ctx.assessmentDate,p.id).status,'conflict');
});

test('Intake links must be date-effective; unrelated edits preserve old snapshots',()=>{
 const s=state(),a=M.savePlan(s,{patientId:'p',drug:'A',dose:'A1',start:'2026-01-01'});
 const b=M.savePlan(s,{patientId:'p',drug:'A',dose:'A2',start:'2026-02-01',lineage:a.lineage,supersedes:a.id});
 assert.deepEqual(M.planTimeline(s,'p',a),{used:true,end:'2026-01-31'});
 assert.equal(M.resolveIntakePlan(s,'p','2026-01-31',a.id).id,a.id);
 assert.deepEqual(M.intakePlanChoices(s,'p','2026-02-01').map(x=>x.plan.id),[b.id]);
 assert.throws(()=>M.resolveIntakePlan(s,'p','2026-02-01',a.id),/не действовало/);
 const old={patientId:'p',date:'2026-02-01',planId:a.id,planSnapshot:{...a,dose:'Сохранённый снимок'}};
 assert.equal(M.intakePlanChoices(s,'p',old.date,old).at(-1).historical,true);
 assert.equal(M.resolveIntakePlan(s,'p',old.date,a.id,old).dose,'Сохранённый снимок');
 assert.throws(()=>M.resolveIntakePlan(s,'p','2026-02-02',a.id,old),/не действовало/);
 assert.equal(M.resolveIntakePlan(s,'p',old.date,''),null);
});
test('Only definite discordant edema replies from the same patient and date are flagged',()=>{
 const d={patientId:'p',date:'2026-10-31',swelling:'no'},a={...d,instrumentId:'aas24',answers:{presence:'yes'}};
 assert.deepEqual(M.edemaMismatchDates([d],[a]),[d.date]);
 assert.equal(M.edemaMismatch({...d,swelling:'unknown'},a),false);
 assert.equal(M.edemaMismatch(d,{...a,patientId:'other'}),false);
 assert.equal(M.edemaMismatch(d,{...a,date:'2026-11-01'}),false);
 assert.equal(M.edemaMismatch(d,{...a,answers:{presence:'no'}}),false);
});
test('Incomplete activity reports retain exact 7 and 28-day windows',()=>{
 for(const [name,start,days] of [['uas7','2026-12-26',7],['aas7','2026-12-26',7],['aas28','2026-12-05',28]]){
  const result=NKQuestionnaireScoring.aggregate(name,[],'2027-01-01','p');
  assert.equal(result.score,null);
  assert.equal(result.completedDays,0);
  assert.equal(result.expectedDays,days);
  assert.equal(result.startDate,start);
  assert.equal(result.endDate,'2027-01-01');
 }
});
