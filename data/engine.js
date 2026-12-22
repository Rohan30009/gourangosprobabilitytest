(function(root){
'use strict';
function rational(value){
 const s=String(value??'').trim(); if(!s||s.length>100)return null;
 try{
  if(/^[+-]?\d+\s*\/\s*[+-]?\d+$/.test(s)){const [a,b]=s.split('/').map(x=>BigInt(x.trim()));return b!==0n?[a,b]:null;}
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s))return null;
  const sign=s.startsWith('-')?-1n:1n; const [a,b='']=s.replace(/^[+-]/,'').split('.');
  return [sign*BigInt((a||'0')+b),10n**BigInt(b.length)];
 }catch{return null}
}
const eq=(a,b)=>{const x=rational(a),y=rational(b);return !!x&&!!y&&x[0]*y[1]===y[0]*x[1]};
const blank=v=>v==null||String(v).trim()==='';
function valid(q,v){return blank(v)||(q.response_type==='numerical'?!!rational(v):q.options.some(o=>o.option_id===v))}
function correct(q,v){return !blank(v)&&(q.response_type==='numerical'?eq(v,q.correct_answer.value):v===q.correct_answer.option_id)}
function mapping(q,v){return q.diagnostic_mappings.find(m=>q.response_type==='numerical'?eq(v,m.response):m.option_id===v)}
function bkt(p,ok,g,s){return ok?p*(1-s)/(p*(1-s)+(1-p)*g):p*s/(p*s+(1-p)*(1-g))}
function create(data){
 const cfg=data.diagnostic_config, Q=Object.fromEntries(data.question_bank.questions.map(q=>[q.question_id,q])), exams=cfg.examinations, groups=cfg.competency_groups,
 T=Object.fromEntries(data.competency_taxonomy.competencies.map(t=>[t.microtopic_id,t])), C=Object.fromEntries(Object.values(T).map(t=>[t.competency_id,t.microtopic_id])),
 I=Object.fromEntries(data.intervention_map.interventions.map(i=>[i.intervention_id,i])), links=Object.fromEntries(data.intervention_map.misconception_links.map(m=>[m.misconception_id,m.intervention_id])),
 notes=Object.fromEntries(data.learning_library.concept_notes.map(n=>[n.note_id,n])), cards=Object.fromEntries(data.learning_library.recall_cards.map(c=>[c.card_id,c])),
 mBank=Object.fromEntries(data.misconception_bank.misconceptions.map(m=>[m.misconception_id,m])), groupOf=id=>cfg.question_group_by_id[id], prereq=Object.fromEntries(Object.keys(T).map(t=>[t,[]]));
 for(const e of data.prerequisite_map.edges)prereq[e.dependent].push(e.prerequisite);
 const ancestors=(t,seen=new Set())=>{for(const p of prereq[t]||[]){if(!seen.has(p)){seen.add(p);ancestors(p,seen)}}return seen};
 const depth=t=>prereq[t]?.length?1+Math.max(...prereq[t].map(depth)):0;
 const rank=q=>({easy:0,medium:1,hard:2})[q.difficulty];
 const ids=exams.flatMap(e=>e.question_ids);
 if(exams.length!==3||exams.some(e=>e.question_ids.length!==10)||ids.length!==30||new Set(ids).size!==30||Object.keys(Q).length!==30||ids.some(id=>!Q[id]||!groupOf(id))||new Set(ids.map(id=>Q[id].question_family_id)).size!==30) throw Error('Invalid diagnostic configuration');
 for(const q of Object.values(Q))for(const m of q.diagnostic_mappings)if(!mBank[m.misconception_id]||!I[links[m.misconception_id]])throw Error('Invalid intervention link');
 function score(a){const rows=a.ids.map(id=>{const q=Q[id],r=a.responses[id]||{},v=r.answer??'',attempted=!blank(v)&&valid(q,v),ok=attempted&&correct(q,v),m=attempted&&!ok?mapping(q,v):null,ms=r.ms||0,seconds=ms/1000,b=q.timing_benchmark;
  return {id,q,answer:v,attempted,correct:ok,mapping:m||null,ms,seconds,timeLabel:!r.visits?'unknown':seconds<b.min_seconds?'short':seconds>b.max_seconds?'extended':'within',visits:r.visits||0,changes:r.changes||0,idle:!!r.idle,firstMs:r.firstMs||0,revisitMs:r.revisitMs||0,assisted:!!r.assisted,examId:a.examId};});
  return {rows,marks:rows.filter(r=>r.correct).length,attempted:rows.filter(r=>r.attempted).length,active:rows.reduce((s,r)=>s+r.ms,0),wall:(a.submittedAt||Date.now())-a.startedAt};}
 function assess(history){
  const ordered=history.filter(a=>a.kind==='diagnostic'&&a.submittedAt).slice().sort((a,b)=>a.submittedAt-b.submittedAt);
  const first={},latest={},families=new Set(),eligible=[],exposed=new Set(),firstRows=[];
  const gs=Object.fromEntries(groups.map(g=>[g.group_id,{...g,n:0,correct:0,p:cfg.bkt.initial_mastery}]));
  for(const a of ordered){const sc=score(a);latest[a.examId]={...sc,attempt:a};for(const id of a.ids)exposed.add(id);if(first[a.examId])continue;first[a.examId]={...sc,attempt:a};
   for(const r of sc.rows){const family=r.q.question_family_id; if(families.has(family))continue;families.add(family);firstRows.push(r);if(!r.attempted||r.assisted)continue;
    eligible.push(r);const z=gs[groupOf(r.id)];z.n++;z.correct+=Number(r.correct);z.p=bkt(z.p,r.correct,r.q.response_type==='numerical'?cfg.bkt.guess_numerical:cfg.bkt.guess_mcq,cfg.bkt.slip);
   }
  }
  const d=cfg.diagnosis, wrong=eligible.filter(r=>!r.correct), mapped=wrong.filter(r=>r.mapping), key=r=>r.mapping.microtopic_id+'|'+r.mapping.category;
  const patterns={};for(const r of mapped)(patterns[key(r)]??=[]).push(r);
  const recurring=Object.entries(patterns).filter(([,r])=>r.length>=d.recurring_pattern_min_distinct_families);
  const weak=new Set(Object.entries(gs).filter(([,z])=>z.n>=d.weak_group_min_evidence&&z.correct/z.n<=d.weak_group_max_accuracy&&z.p<=d.weak_group_max_bkt).map(([g])=>g));
  const f=first.FOUNDATION,a=first.APPLICATION,j=first.JEE;
  let gap=false;for(const g of groups){const fw=mapped.filter(r=>r.examId==='FOUNDATION'&&groupOf(r.id)===g.group_id&&d.conceptual_categories.includes(r.mapping.category));const fe=eligible.filter(r=>r.examId==='FOUNDATION'&&groupOf(r.id)===g.group_id);
    if(fw.length>=2&&(fw.some(r=>fw.filter(x=>key(x)===key(r)).length>=2)||(fe.length>=3&&fe.filter(r=>r.correct).length/fe.length<=.5)||weak.has(g.group_id)))gap=true;}
  const coreReady=f&&a&&f.attempted>=d.minimum_attempted_per_core_exam&&a.attempted>=d.minimum_attempted_per_core_exam;
  const classification=!coreReady?'CONSOLIDATE AND PRACTICE MORE':f.marks<=d.foundation_conceptual_max_marks&&gap?'CONCEPTUAL RELEARNING NEEDED':f.marks>=d.foundation_advanced_min_marks&&a.marks>=d.application_advanced_min_marks&&!gap?'MOVE TO ADVANCED PROBLEMS':'CONSOLIDATE AND PRACTICE MORE';
  const jr=d.jee_readiness,jee=!j||j.attempted<d.minimum_attempted_jee?'INSUFFICIENT EVIDENCE':j.marks>=jr.ready_min_marks?jr.ready:j.marks>=jr.developing_min_marks?jr.developing:jr.below_developing;
  const target=new Set(mapped.map(r=>r.mapping.microtopic_id));for(const r of wrong)if(weak.has(groupOf(r.id)))target.add(r.q.primary_microtopic_id);
  const prereqWeak=new Set();for(const t of target)for(const p of ancestors(t)){const rs=eligible.filter(r=>r.q.primary_microtopic_id===p);if((rs.length>=2&&rs.filter(r=>r.correct).length/rs.length<=.5)||recurring.some(([,xs])=>xs[0].mapping.microtopic_id===p))prereqWeak.add(p);}
  const act={};for(const r of mapped){const iid=links[r.mapping.misconception_id];(act[iid]??=[]).push(r);}
  const tasks=Object.entries(act).map(([id,rs])=>({id,topic:I[id].microtopic_id,intervention:I[id],rows:rs,recurring:rs.some(r=>patterns[key(r)].length>=2),examRank:Math.min(...rs.map(r=>exams.findIndex(e=>e.exam_id===r.examId)))}));
  for(const t of prereqWeak)tasks.push({id:'pre:'+t,topic:t,rows:wrong.filter(r=>ancestors(r.q.primary_microtopic_id).has(t)),prerequisite:true,examRank:0});
  for(const r of wrong.filter(r=>!r.mapping))tasks.push({id:'review:'+r.id,topic:r.q.primary_microtopic_id,rows:[r],review:true,examRank:exams.findIndex(e=>e.exam_id===r.examId)});
  tasks.sort((x,y)=>depth(x.topic)-depth(y.topic)||Number(!!y.recurring)-Number(!!x.recurring)||x.examRank-y.examRank||x.topic.localeCompare(y.topic)||x.id.localeCompare(y.id));
  const candidates=[],w=cfg.practice_selection.base_weights, active=new Set(Object.keys(act)), wrongIds=new Set(wrong.map(r=>r.id)), targetDifficulty=wrong.some(r=>r.examId==='FOUNDATION')?'easy':wrong.some(r=>r.examId==='APPLICATION')?'medium':'hard';
  for(const id of exposed){const q=Q[id],p=target.has(q.primary_microtopic_id),secondary=q.secondary_competency_ids.some(c=>target.has(C[c])),shared=q.diagnostic_mappings.some(m=>active.has(links[m.misconception_id])),pre=prereqWeak.has(q.primary_microtopic_id);if(!p&&!secondary&&!shared&&!pre)continue;
   candidates.push({id,score:+p*w.exact_primary_weak_microtopic+ +secondary*w.secondary_weak_microtopic+ +shared*w.shared_intervention_id_with_observed_error+ +pre*w.evidenced_prerequisite_primary+ +wrongIds.has(id)*w.previous_incorrect+ +(q.difficulty===targetDifficulty)*w.difficulty_fit});}
  const practice=[],covered=new Set(),pf=new Set(),bonus=c=>{let t=Q[c.id].primary_microtopic_id;return (target.has(t)||prereqWeak.has(t))&&!covered.has(t)?cfg.practice_selection.coverage_bonus_new_primary_target:0};
  while(candidates.length&&practice.length<cfg.practice_selection.limit){candidates.sort((x,y)=>(y.score+bonus(y))-(x.score+bonus(x))||rank(Q[x.id])-rank(Q[y.id])||x.id.localeCompare(y.id));const c=candidates.shift(),q=Q[c.id];if(pf.has(q.question_family_id))continue;practice.push(c.id);pf.add(q.question_family_id);covered.add(q.primary_microtopic_id);}
  practice.sort((x,y)=>depth(Q[x].primary_microtopic_id)-depth(Q[y].primary_microtopic_id)||rank(Q[x])-rank(Q[y])||x.localeCompare(y));
  return {first,latest,gs,eligible,firstRows,wrong,mapped,patterns,recurring,weak,classification,provisional:!coreReady,jee,gap,prereqWeak,tasks,practice,exposed};
 }
 return {cfg,Q,exams,groups,T,I,notes,cards,score,assess,groupOf,depth};
}
const exported={create,valid,correct,mapping,bkt,blank,eq};if(typeof module!=='undefined')module.exports=exported;else root.ProbabilityEngine=exported;
})(globalThis);
