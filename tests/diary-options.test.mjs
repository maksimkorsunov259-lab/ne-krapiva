import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/registry.js';
import {medicineGroups, factorGroups, indexDescriptions, units, amounts} from '../src/diary-options.js';
import {suggestionField} from '../src/suggestions.js';

test('All current scale cards have plain-language descriptions', ()=>{
  assert.deepEqual(Object.keys(indexDescriptions).sort(), NKInstrumentRegistry.instruments.map(t=>t.id).sort());
  assert.ok(Object.values(indexDescriptions).every(text=>text.trim().length>0));
});

test('Medication and trigger choices are distinct, with a labelled non-H1 group', ()=>{
  for(const groups of [medicineGroups,factorGroups]){
    const choices=groups.flatMap(g=>g.items.map(t=>t.trim().toLowerCase()));
    assert.equal(new Set(choices).size, choices.length);
    assert.ok(groups.every(g=>g.title && g.items.length));
  }
  const separate=medicineGroups.find(g=>g.separate);
  for(const drug of ['Дексаметазон','Метотрексат','Омализумаб','Преднизолон','Ремибрутиниб','Циклоспорин']){
    assert.ok(separate.items.includes(drug));
  }
  for(const unit of ['мг','мл','табл.'])assert.ok(units.some(item=>item.value===unit));
});

test('Suggestions do not prefill an amount or replace custom text from an older record', ()=>{
  const amount=suggestionField('Количество','amount',undefined,amounts);
  assert.match(amount,/name="amount" value=""/);
  const text=suggestionField('Препарат','drug','Свой вариант "А" <Б>',medicineGroups);
  assert.match(text,/value="Свой вариант &quot;А&quot; &lt;Б&gt;"/);
  assert.equal(text.match(/name="drug"/g).length,1);
});
