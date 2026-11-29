import assert from 'node:assert/strict';
import test from 'node:test';
import { createAIGateway } from '../server/ai-gateway.mjs';
import { RagService } from '../server/rag.mjs';
import { LearningTools, toolConfig } from '../server/learning-tools.mjs';
import { modes } from '../server/learning-prompts.mjs';
import { GameError } from '../server/errors.mjs';
import { isCorrect } from '../server/question-types.mjs';

const actor=crypto.randomUUID(), book=crypto.randomUUID(), first=crypto.randomUUID(), second=crypto.randomUUID();
const vi='Vận tốc trung bình bằng độ dịch chuyển chia cho thời gian.', en='Average velocity is displacement divided by elapsed time.';
const row=(source_id,original_name,content,n)=>({source_id,original_name,content,processing_version:3,chunk_index:n,
  locator:{sectionTitle:'Motion',pageNumber:n+1}});
const rows=[row(first,'Bài đọc',vi,0),row(second,'Motion notes',en,2)];
const sourceIds=[first,second];
const ref={id:'E1',quote:vi}, ref2={id:'E2',quote:en};
const base={consent:true,sourceIds,notebookId:book};
const selection=(kind,mode)=>({...base,kind,mode,topic:'Vận tốc trung bình',count:1,
  ...(mode==='chapter'?{section:'Motion'}:{}),...(mode==='passage'?{passage:'Vận tốc trung bình'}:{})});
const quiz={text:'Vận tốc trung bình dùng đại lượng nào ở tử số?',correctAnswer:'Độ dịch chuyển',
  options:['Độ dịch chuyển','Thời gian'],topic:'Vận tốc',difficulty:'medium',explanation:vi,evidence:[ref]};

function itemFor(kind,mode) {
  if (kind==='quiz') {
    const item={...quiz};
    if (mode!=='single') delete item.options;
    if (mode==='true_false') Object.assign(item,{text:'Vận tốc trung bình bằng độ dịch chuyển chia cho thời gian.',correctAnswer:'Đúng'});
    if (mode==='short_answer') item.essentialPoints=['Độ dịch chuyển là tử số.'];
    return item;
  }
  if (kind==='flashcards') return {front:'How is average velocity calculated?',back:en,difficulty:'medium',topic:'Motion',evidence:[ref2]};
  if (kind==='comparison') return {heading:'Cùng định nghĩa',text:'Cả hai nguồn lấy độ dịch chuyển chia cho thời gian.',aspect:'definition',evidence:[ref,ref2]};
  return {heading:'Vận tốc trung bình',text:vi,evidence:[ref]};
}

function fixture(value,options={}) {
  const calls=[],requests=[];
  const client={ async request(path,{body,admin}) {
    assert.equal(admin,true);
    const name=path.split('/').at(-1);calls.push([name,body]);
    if (name==='quizzo_hit_limit') return true;
    if (name==='quizzo_rag_scope') {
      if (options.deny) throw new GameError('private',404);
      return sourceIds.map(id=>({id,version:3,chunks:40,dimensions:128,model:'gemini-fixture-embedding'}));
    }
    if (name==='quizzo_learning_sample'||name==='quizzo_rag_search') return (options.rows ?? rows).filter(r=>body.p_sources.includes(r.source_id));
    if (name==='quizzo_rag_recheck') return options.current ?? true;
    if (name==='quizzo_learning_artifact') return {...body.p_data,id:'synthetic-id',saved:false};
    throw Error(name);
  }};
  const ai=createAIGateway({GEMINI_API_KEY:'local-fixture',GEMINI_GENERATION_MODEL:'gemini-fixture-gen',GEMINI_EMBEDDING_MODEL:'gemini-fixture-embedding',GEMINI_EMBEDDING_DIMENSIONS:'128'},{
    logger(){},async fetcher(url,request) {
      if (url.endsWith(':embedContent')) return Response.json({embedding:{values:[1,...Array(127).fill(0)]}});
      const body=JSON.parse(request.body);
      const data=JSON.parse(body.contents[0].parts[0].text);
      requests.push(data);
      const response=data.evidence ? value : {accepted:data.items.map(()=>options.accepted ?? true)};
      const text=typeof response==='string'?response:JSON.stringify(response);
      return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text}]}}]});
    }
  });
  const rag=new RagService(client,{}, {enabled:true,makeAI:()=>ai});
  return {tools:new LearningTools(rag,null),calls,requests};
}

for (const [kind,variants] of Object.entries(modes)) for (const mode of Object.keys(variants)) {
  test('learning: verified '+kind+' / '+mode,async()=>{
    const f=fixture({outcome:'supported',items:[itemFor(kind,mode)]});
    const input=selection(kind,mode);
    if (kind==='flashcards') input.language='en';
    const art=await f.tools.generate(actor,input);
    const result=art.material.items[0];
    assert.equal(art.saved,false);assert.equal(art.config.model,'gemini-fixture-gen');
    assert.equal(f.requests.length,2);
    assert.equal(f.requests[1].items[0].citations[0].quote,result.citations[0].quote);
    assert.equal(art.material.coverage.total,80);
    assert.ok(result.citations.every(c=>rows.some(r=>r.source_id===c.sourceId&&r.content.includes(c.quote))));
    const sample=f.calls.find(([name])=>name==='quizzo_learning_sample')?.[1];
    if (mode==='chapter') assert.equal(sample.p_section,'Motion');
    if (mode==='passage') assert.equal(sample.p_passage,'Vận tốc trung bình');
    if (kind==='quiz') {
      assert.equal(result.question.type,mode);
      assert.ok(isCorrect(result.question,mode==='short_answer'?{textAnswer:'độ dịch chuyển'}:{choice:0}));
      if (mode==='short_answer') assert.deepEqual(result.essentialPoints,['Độ dịch chuyển là tử số.']);
    }
    if (kind==='comparison') assert.equal(new Set(result.citations.map(c=>c.sourceId)).size,2);
  });
}

const badCases=[
  ['malformed provider JSON','{'],
  ['duplicate questions',{outcome:'supported',items:[quiz,{...quiz,text:quiz.text.toUpperCase()}]}, {count:2}],
  ['missing answer',{outcome:'supported',items:[{...quiz,correctAnswer:'Gia tốc'}]}],
  ['duplicate options',{outcome:'supported',items:[{...quiz,options:['Độ dịch chuyển',' ĐỘ DỊCH CHUYỂN ']}]}],
  ['extra correct answer',{outcome:'supported',items:[{...quiz,correctAnswers:[0,1]}]}],
  ['missing evidence',{outcome:'supported',items:[{...quiz,evidence:[]}]}],
  ['unseen chunk',{outcome:'supported',items:[{...quiz,evidence:[{...ref,id:'E3'}]}]}],
  ['quote from another source',{outcome:'supported',items:[{...quiz,evidence:[{...ref,quote:en}]}]}],
  ['unverifiable or ambiguous question',{outcome:'supported',items:[{...quiz,text:'Điều nào tốt hơn?'}]}, {},{accepted:false}],
  ['abstention',{outcome:'insufficient',items:[]}],
  ['stale source',{outcome:'supported',items:[quiz]}, {},{current:false}],
  ['foreign source',null,{},{deny:true}]
];
for (const [label,value,extra,options] of badCases) test('learning rejects '+label+' before storing content',async()=>{
  const f=fixture(value,options);
  await assert.rejects(f.tools.generate(actor,{...selection('quiz','single'),...extra}),error=>[404,409,422].includes(error.status));
  assert.ok(!f.calls.some(([name])=>name==='quizzo_learning_artifact'));
  if (options?.deny) assert.equal(f.requests.length,0);
});

test('request scopes and comparison coverage are enforced',async()=>{
  for (const delta of [{sourceIds:[]},{sourceIds:[first,first]},{count:9},{mode:'anything'},{language:'anything'}])
    assert.throws(()=>toolConfig({...selection('quiz','single'),...delta}));
  assert.throws(()=>toolConfig({...selection('summary','chapter'),section:''}));
  const f=fixture({outcome:'supported',items:[{...itemFor('comparison','compare'),evidence:[ref]}]});
  await assert.rejects(f.tools.generate(actor,selection('comparison','compare')),{code:'LEARNING_REJECTED'});
  const no=fixture(null,{rows:[]});
  await assert.rejects(no.tools.generate(actor,selection('summary','short')),{code:'LEARNING_INSUFFICIENT'});
  assert.equal(no.requests.length,0);
});

test('two English flashcards attach verified evidence and preserve the requested difficulty',async()=>{
  const card=itemFor('flashcards','cards');
  const next={...card,front:'Which quantity is divided by elapsed time?',back:'Displacement.'};
  const f=fixture({outcome:'supported',items:[card,next]});
  const item=await f.tools.generate(actor,{...selection('flashcards','cards'),language:'en',count:2});
  assert.equal(item.material.items.length,2);assert.equal(item.config.difficulty,'medium');
});

test('mathematical distractors that differ by a minus sign remain distinct',async()=>{
  const fact='Sau hai bước về phía âm, tọa độ là -2.';
  const math={...quiz,text:'Tọa độ sau hai bước về phía âm là bao nhiêu?',options:['-2','2'],correctAnswer:'-2',
    explanation:fact,topic:'Tọa độ',evidence:[{id:'E1',quote:fact}]};
  const f=fixture({outcome:'supported',items:[math]},{rows:[row(first,'Toán',fact,0)]});
  const result=await f.tools.generate(actor,{...selection('quiz','single'),topic:'Tọa độ'});
  assert.equal(result.material.items[0].question.correct,0);
});
