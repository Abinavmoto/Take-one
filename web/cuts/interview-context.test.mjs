import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewContext,searchInterview} from '../../docs/studio/interview-rank.js'

const line=(start,text,len=150)=>({start,len,text})
const motor=[
  line(450,'How did you solve the motor problem?'),
  line(600,'The motor design reduced power and cost.'),
  line(750,'But it required new control software.'),
  line(900,'The result was a faster machine.')
]

test('Phrase matches remain exact. One action includes the question and qualification',()=>{
  const snapshot=structuredClone(motor)
  const [hit]=searchInterview(motor,'motor design')
  assert.deepEqual([hit.start,hit.end],[600,750])
  assert.equal(hit.text,motor[1].text)
  const check=reviewContext(motor,600,750)
  assert.match(check.flags.join(' '),/preceding question/)
  assert.match(check.flags.join(' '),/qualification/)
  assert.deepEqual(check.include,[450,900])
  assert.deepEqual(reviewContext(motor,...check.include).flags,[])
  assert.deepEqual(motor,snapshot)
  assert.deepEqual(reviewContext(motor,450,600).include,[450,900])
  assert.deepEqual(reviewContext(motor,750,900).include,[450,900])
  assert.deepEqual(reviewContext(motor,599,751).include,[450,900])
})

test('Recompute context at edited boundaries and after corrected words',()=>{
  const lines=structuredClone(motor)
  assert.deepEqual(reviewContext(lines,450,750).include,[450,900])
  lines[2].text='The prototype was blue.'
  assert.deepEqual(reviewContext(lines,450,750).flags,[])
  assert.deepEqual(reviewContext(lines,600,750).include,[450,750])
  lines[0].text='The earlier constraint was power.'
  lines[1].text='That mattered because of cost.'
  assert.match(reviewContext(lines,600,750).flags.join(' '),/opening/)
  lines[1].text='The motor was redesigned.'
  lines[2].text='This only applies for a single test.'
  assert.match(reviewContext(lines,600,750).flags.join(' '),/qualification/)
})

test('Include split clauses, negation and unit cues without rewriting them',()=>{
  const lines=[line(0,'The engine measured 40'),line(150,'kilowatts.'),
    line(300,'However, this did not'),line(450,'include cooling.')]
  assert.deepEqual(reviewContext(lines,0,150).include,[0,600])
  assert.deepEqual(reviewContext(lines,150,300).include,[0,600])
  const ta=[line(0,'எப்படி முடியும்?'),line(150,'முயற்சி வெற்றி.'),line(300,'ஆனால் சிக்கல் உள்ளது.')]
  assert.deepEqual(reviewContext(ta,150,300).include,[0,450])
})

test('Missing and uncertain joins are distinct. Never extend across missing coverage',()=>{
  const rows=[{...line(0,'Why?'),section:0},{...line(150,'Design.'),section:1}]
  const detached=reviewContext(rows,150,300)
  assert.match(detached.flags.join(' '),/gap/)
  assert.equal(detached.include,undefined)
  assert.ok(reviewContext(rows,0,300).blocked)
  const missing=[{start:150,end:3600}]
  assert.ok(reviewContext(rows,0,151,{missing}).blocked)
  assert.equal(reviewContext(rows,0,150,{missing}).include,undefined)
  const uncertain=[line(0,'The design worked.'),{...line(150,'Power was low.'),seam:true}]
  const near=reviewContext(uncertain,0,150)
  assert.match(near.flags.join(' '),/join/)
  assert.deepEqual(near.include,[0,300])
  assert.match(reviewContext(uncertain,0,300).flags.join(' '),/join/)
  const longSilence=[line(0,'Why?'),line(450,'The motor failed.')]
  assert.equal(reviewContext(longSilence,450,600).include,undefined)
  assert.match(reviewContext(longSilence,450,600).flags.join(' '),/gap/)
})

test('A 296-second excerpt cannot be expanded past the limit or source duration',()=>{
  const limit=296*30
  const lines=[line(0,'We reduced cost.',limit),line(limit,'But quality dropped.')]
  const limited=reviewContext(lines,0,limit)
  assert.equal(limited.include,undefined)
  assert.match(limited.flags.join(' '),/available range/)
  assert.ok(reviewContext(lines,0,limit+1).blocked)
  assert.ok(reviewContext(lines,0,100,{length:90}).blocked)
  assert.ok(reviewContext(lines,-1,90).blocked)
})
