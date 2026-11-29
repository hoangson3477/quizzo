import { GameError } from './errors.mjs';
import { documentId } from './document-service.mjs';
import { normalizeText, labels, isGraded, submission, isCorrect, publicQuestion } from './question-types.mjs';

const levels = ['easy','medium','hard'];
const invalid = () => new GameError('Yêu cầu ôn tập chưa hợp lệ.',400,'INVALID_STUDY_REQUEST');
const keyOf = value => typeof value === 'string' ? normalizeText(value) : '';
const percent = (right,total) => total ? Math.round(100*right/total) : null;
const sum = (list,key) => list.reduce((n,item)=>n+item[key],0);
const tally = list => ({correct:sum(list,'correct'),total:sum(list,'total')});

function describeTopic(topic, attempts) {
  const recent=attempts.slice(0,3), counts=tally(recent);
  const ratios=recent.map(a=>a.correct/a.total);
  const enough=recent.length===3 && counts.total>=6;
  let pattern='limited';
  if (enough) {
    pattern='mixed';
    if (ratios.every(r=>r<.6)) pattern='review';
    if (ratios.every(r=>r>=.8)) pattern='extend';
  }
  let trend=null;
  if (attempts.length>=4) {
    const before=tally(attempts.slice(2,4)), after=tally(attempts.slice(0,2));
    if (before.total>=4 && after.total>=4) {
      const difference=percent(after.correct,after.total)-percent(before.correct,before.total);
      trend={before,after,difference,direction:difference>=15?'up':difference<=-15?'down':'steady'};
    }
  }
  const all=tally(attempts);
  return {topic,...all,accuracy:percent(all.correct,all.total),exercises:attempts.length,pattern,trend,
    recent:{...counts,exercises:recent.length,scores:recent.map(({correct,total})=>({correct,total}))},
    difficulty:pattern==='review'?'easy':pattern==='extend'?'hard':'medium',lastAt:attempts[0].at};
}

// Rows have already been scoped and ordered by the database. Only observed,
// server-marked boolean outcomes enter denominators. A game score never enters here.
export function studyDashboard({activity,resources}) {
  const topics=new Map(), types=new Map(), history=[];
  for (const entry of activity.slice(0,100)) {
    const grouped=new Map();
    let correct=0,total=0;
    for (const mark of entry.marks ?? []) {
      if (typeof mark.correct!=='boolean' || !Object.hasOwn(labels,mark.type) || !isGraded({type:mark.type})) continue;
      const topic=keyOf(mark.topic);
      if (topic) {
        if (!grouped.has(topic)) grouped.set(topic,{at:entry.at,correct:0,total:0});
        const bucket=grouped.get(topic);bucket.correct+=Number(mark.correct);bucket.total++;
      }
      const type=mark.type || 'single';
      if (!types.has(type)) types.set(type,{type,correct:0,total:0});
      types.get(type).correct+=Number(mark.correct);types.get(type).total++;
      correct+=Number(mark.correct);total++;
    }
    for (const [name,score] of grouped) {
      if (!topics.has(name)) topics.set(name,[]);
      topics.get(name).push(score);
    }
    history.push({id:entry.id,title:entry.title,kind:entry.kind,at:entry.at,correct,total,
      completedFocus:entry.kind==='practice' && entry.focus ? entry.focus : null});
  }
  const rank={review:0,mixed:1,limited:2,extend:3};
  const recommendations=[...topics].map(([topic,rows])=>{
    const metrics=describeTopic(topic,rows);
    const linked=resources.filter(r=>r.topics.some(label=>keyOf(label)===topic)).slice(0,4);
    return {...metrics,resources:linked.map(({notebookId,id,title,kind})=>({notebookId,id,title,kind}))};
  }).sort((a,b)=>rank[a.pattern]-rank[b.pattern] || Date.parse(b.lastAt)-Date.parse(a.lastAt) || a.topic.localeCompare(b.topic));
  return {days:90,limited:activity.length>100,history,types:[...types.values()],topics:recommendations};
}

export class PersonalStudy {
  constructor(client,learning) { this.client=client;this.learning=learning; }
  rpc(name,body) { return this.client.request('/rest/v1/rpc/quizzo_study_'+name,{method:'POST',admin:true,body}); }
  async dashboard(actor) { return studyDashboard(await this.rpc('history',{p_actor:actor})); }
  async classroom(actor,id) {
    if (!documentId(id)) throw invalid();
    return {topics:await this.rpc('class',{p_actor:actor,p_class:id})};
  }
  async generate(actor,input) {
    const topic=keyOf(input.topic);
    if (!topic || topic.length>200 || input.consent!==true ||
      (input.preference!==undefined && input.preference!=='auto' && !levels.includes(input.preference))) throw invalid();
    const evidence=(await this.dashboard(actor)).topics.find(item=>item.topic===topic);
    if (!evidence) throw new GameError('Chủ đề này chưa có kết quả học tập trong phạm vi của bạn.',409,'STUDY_TOPIC_UNAVAILABLE');
    const difficulty=levels.includes(input.preference)?input.preference:evidence.difficulty;
    return this.learning.generate(actor,{kind:'quiz',mode:input.mode??'single',topic,notebookId:input.notebookId,
      sourceIds:input.sourceIds,count:input.count??3,language:input.language??'vi',difficulty,consent:true},{studyFocus:topic});
  }
  async practice(actor,book,id,input) {
    if (!documentId(book)||!documentId(id)) throw invalid();
    const artifact=await this.learning.manage(actor,book,'read',id);
    if (artifact.kind!=='quiz') throw invalid();
    const questions=artifact.material.items.map(item=>item.question);
    if (input===undefined) return {title:artifact.title,revision:artifact.revision,questions:questions.map(q=>publicQuestion(q))};
    if (input.revision!==artifact.revision) throw new GameError('Bản quiz đã đổi. Hãy mở lại.',409);
    if (!Array.isArray(input.answers)||input.answers.length!==questions.length) throw invalid();
    let marks;
    try { marks=questions.map((q,i)=>isCorrect(q,submission(q,input.answers[i]))); }
    catch { throw invalid(); }
    return this.rpc('practice_save',{p_actor:actor,p_book:book,p_id:id,p_revision:artifact.revision,p_correct:marks});
  }
}
