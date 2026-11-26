// One ruleset for the browser, Node and Supabase Edge.
(() => {
  const labels = { single:'Trắc nghiệm', true_false:'Đúng / Sai', multiple:'Chọn nhiều', short_answer:'Gõ đáp án', puzzle:'Sắp xếp thứ tự', slider:'Ước lượng số', pin:'Chọn vị trí trên ảnh', poll:'Bình chọn', word_cloud:'Đám mây từ', slide:'Slide nội dung' };
  const validPdfPage=value=>typeof value==='string'&&/^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\/quizzo-slides\/[a-f0-9-]{36}\.pdf#page=(?:[1-9]|[12]\d|30)$/.test(value);
  const typeOf = q => q.type ?? 'single';
  const isGraded = q => !['poll','word_cloud','slide'].includes(typeOf(q));
  const normalizeText = v => v.normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('vi-VN');
  function normalizeQuestion(q, ready=true) {
    const fail = m => { throw new Error(m); };
    if (!q || typeof q !== 'object' || Array.isArray(q)) fail('Câu hỏi không hợp lệ.');
    const type=typeOf(q);
    if (typeof type!=='string'||!Object.hasOwn(labels,type)) fail('Loại câu hỏi không hợp lệ.');
    const string=(v,max,label)=>{if(v===undefined)return '';if(typeof v!=='string'||v.trim().length>max)fail(`${label} vượt giới hạn ${max} ký tự.`);return v.trim();};
    const text=string(q.text,240,'Câu hỏi'),explanation=string(q.explanation,300,'Giải thích'),image=string(q.image,1200,'Địa chỉ ảnh');
    if(ready&&!text)fail('Hãy nhập nội dung câu hỏi.');
    const duration=q.duration??20;
    if(!Number.isInteger(duration)||duration<5||duration>120)fail('Thời gian phải từ 5 đến 120 giây.');
    if(image){try{const url=new URL(image);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();}catch{fail('Địa chỉ ảnh phải là http hoặc https hợp lệ.');}}
    const result={type,text,duration,image,explanation};
    if(type==='slide'){
      const slide={...result,answers:[],body:string(q.body,2000,'Nội dung slide')};
      if(q.pdfPage){
        if(!validPdfPage(q.pdfPage))fail('Trang PDF không hợp lệ.');
        slide.pdfPage=q.pdfPage;
      }
      return slide;
    }
    if(type==='word_cloud')return {...result,answers:[]};
    if(type==='slider'){
      const min=q.min??0,max=q.max??100,step=q.step??1,target=q.target??50,tolerance=q.tolerance??0;
      if([min,max,step,target,tolerance].some(v=>typeof v!=='number'||!Number.isFinite(v))||Math.abs(min)>1e9||Math.abs(max)>1e9||min>=max||step<=0||step>max-min||(max-min)/step>10000||target<min||target>max||tolerance<0||tolerance>max-min)fail('Kiểm tra khoảng số, bước nhảy, đáp án và sai số.');
      if(Math.abs((max-min)/step-Math.round((max-min)/step))>1e-6||Math.abs((target-min)/step-Math.round((target-min)/step))>1e-6)fail('Đáp án và giới hạn phải nằm trên bước nhảy.');
      return {...result,answers:[],min,max,step,target,tolerance,unit:string(q.unit,20,'Đơn vị')};
    }
    if(type==='pin'){
      const target=q.target??{x:0.5,y:0.5,radius:0.1};
      if(!target||typeof target!=='object'||Array.isArray(target)||['x','y','radius'].some(k=>typeof target[k]!=='number'||!Number.isFinite(target[k]))||target.x<0||target.x>1||target.y<0||target.y>1||target.radius<0.01||target.radius>0.5)fail('Vùng đúng trên ảnh chưa hợp lệ.');
      if(ready&&!image)fail('Câu chọn vị trí cần ảnh minh họa.');
      return {...result,answers:[],target:{x:target.x,y:target.y,radius:target.radius}};
    }
    if(type==='puzzle'){
      const answers=Array.isArray(q.answers)?q.answers.map(a=>string(a,120,'Mục sắp xếp')):[];
      if(answers.length<2||answers.length>8||(ready&&answers.some(a=>!a))||(ready&&new Set(answers.map(normalizeText)).size!==answers.length))fail('Cần 2–8 mục khác nhau theo thứ tự đúng.');
      const correctOrder=q.correctOrder??answers.map((_,i)=>i);
      if(!Array.isArray(correctOrder)||correctOrder.length!==answers.length||new Set(correctOrder).size!==answers.length||correctOrder.some(i=>!Number.isInteger(i)||i<0||i>=answers.length))fail('Thứ tự đúng không hợp lệ.');
      return {...result,answers,correctOrder:[...correctOrder]};
    }
    if(type==='short_answer'){
      if(!Array.isArray(q.acceptedAnswers)||q.acceptedAnswers.length<1||q.acceptedAnswers.length>8)fail('Cần từ 1 đến 8 đáp án được chấp nhận.');
      const acceptedAnswers=q.acceptedAnswers.map(a=>string(a,120,'Đáp án'));
      if(ready&&acceptedAnswers.some(a=>!a))fail('Hãy nhập các đáp án được chấp nhận.');
      if(new Set(acceptedAnswers.filter(Boolean).map(normalizeText)).size!==acceptedAnswers.filter(Boolean).length)fail('Các đáp án được chấp nhận không được trùng nhau.');
      return {...result,answers:[],acceptedAnswers};
    }
    const answers=type==='true_false'?['Đúng','Sai']:Array.isArray(q.answers)?q.answers.map(a=>string(a,120,'Đáp án')):[];
    if(answers.length<2||answers.length>6)fail('Cần từ 2 đến 6 lựa chọn.');
    if(ready&&answers.some(a=>!a))fail('Hãy nhập đủ các lựa chọn.');
    if(type==='poll')return {...result,answers};
    if(type==='multiple'){
      const correctAnswers=q.correctAnswers??[];
      if(!Array.isArray(correctAnswers)||correctAnswers.some(i=>!Number.isInteger(i)||i<0||i>=answers.length)||new Set(correctAnswers).size!==correctAnswers.length||(ready&&correctAnswers.length<2))fail('Chọn ít nhất hai đáp án đúng, không trùng và trong phạm vi lựa chọn.');
      return {...result,answers,correctAnswers:[...correctAnswers].sort((a,b)=>a-b)};
    }
    const correct=q.correct??0;if(!Number.isInteger(correct)||correct<0||correct>=answers.length)fail('Đáp án đúng không hợp lệ.');
    return {...result,answers,correct};
  }
  const correctIndices=q=>typeOf(q)==='multiple'?q.correctAnswers:['single','true_false'].includes(typeOf(q))?[q.correct]:[];
  function submission(q,input){
    const type=typeOf(q),fail=()=>{throw new Error('Đáp án không hợp lệ.');};
    if(type==='slide'){if(input.ack!==true)fail();return {ack:true};}
    if(type==='word_cloud'){if(typeof input.textAnswer!=='string'||!input.textAnswer.trim()||input.textAnswer.length>40)fail();return {textAnswer:input.textAnswer.trim()};}
    if(type==='slider'){if(typeof input.value!=='number'||!Number.isFinite(input.value)||input.value<q.min||input.value>q.max)fail();const steps=(input.value-q.min)/q.step;if(Math.abs(steps-Math.round(steps))>1e-6)fail();return {value:input.value};}
    if(type==='pin'){if(['x','y'].some(k=>typeof input[k]!=='number'||!Number.isFinite(input[k])||input[k]<0||input[k]>1))fail();return {x:input.x,y:input.y};}
    if(type==='puzzle'){if(!Array.isArray(input.order)||input.order.length!==q.answers.length||new Set(input.order).size!==q.answers.length||input.order.some(i=>!Number.isInteger(i)||i<0||i>=q.answers.length))fail();return {order:[...input.order]};}
    if(type==='short_answer'){if(typeof input.textAnswer!=='string'||!input.textAnswer.trim()||input.textAnswer.length>120)fail();return {textAnswer:input.textAnswer.trim()};}
    if(type==='multiple'){const v=input.choices;if(!Array.isArray(v)||!v.length||v.length>q.answers.length||v.some(i=>!Number.isInteger(i)||i<0||i>=q.answers.length)||new Set(v).size!==v.length)fail();return {choices:[...v].sort((a,b)=>a-b)};}
    if(!Number.isInteger(input.choice)||input.choice<0||input.choice>=q.answers.length)fail();return {choice:input.choice};
  }
  function isCorrect(q,a){
    if(!a)return false;
    if(!isGraded(q))return false;
    if(typeOf(q)==='slider')return typeof a.value==='number'&&Math.abs(a.value-q.target)<=q.tolerance+1e-8;
    if(typeOf(q)==='pin')return typeof a.x==='number'&&typeof a.y==='number'&&Math.hypot(a.x-q.target.x,a.y-q.target.y)<=q.target.radius+1e-8;
    if(typeOf(q)==='puzzle')return Array.isArray(a.order)&&a.order.length===q.correctOrder.length&&q.correctOrder.every((v,i)=>a.order[i]===v);
    if(typeOf(q)==='short_answer')return typeof a.textAnswer==='string'&&q.acceptedAnswers.some(v=>normalizeText(v)===normalizeText(a.textAnswer));
    if(typeOf(q)==='multiple')return Array.isArray(a.choices)&&a.choices.length===q.correctAnswers.length&&new Set(a.choices).size===a.choices.length&&q.correctAnswers.every(i=>a.choices.includes(i));
    return a.choice===q.correct;
  }
  function answerLabel(q){
    const type=typeOf(q);
    if(!isGraded(q))return 'Không chấm điểm';
    if(type==='slider')return `${q.target}${q.unit?' '+q.unit:''}${q.tolerance?' (±'+q.tolerance+')':''}`;
    if(type==='pin')return 'Vùng được đánh dấu trên ảnh';
    if(type==='puzzle')return q.correctOrder.map(i=>q.answers[i]).join(' → ');
    return type==='short_answer'?q.acceptedAnswers.join(' / '):correctIndices(q).map(i=>q.answers[i]).join(' · ');
  }
  function publicQuestion(q,revealed=false){
    const base={type:typeOf(q),text:q.text,answers:q.answers,image:q.image,duration:q.duration};
    for(const key of ['min','max','step','unit','body','pdfPage'])if(q[key]!==undefined)base[key]=q[key];
    if(revealed){for(const key of ['correct','correctAnswers','acceptedAnswers','correctOrder','target','tolerance','explanation'])if(q[key]!==undefined)base[key]=q[key];base.correctLabel=answerLabel(q);}
    return base;
  }
  globalThis.QuizzoQuestions=Object.freeze({labels,validPdfPage,typeOf,isGraded,normalizeText,normalizeQuestion,submission,isCorrect,correctIndices,answerLabel,publicQuestion});
})();
