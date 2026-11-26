let answerDraft = { key:'', choices:[], text:'' };
function prepareAnswerDraft(key) {
  if(answerDraft.key!==key)answerDraft={key,choices:[],text:'',order:null,value:null,x:0.5,y:0.5,pinSet:false};
}
function questionControls(question, { live=false, disabled=false, revealed=false, answer=null, distribution=[], preview=false }={}) {
  const type=QuizzoQuestions.typeOf(question), shapes=['▲','◆','●','■','⬟','✦'];
  if(['puzzle','slider','pin','slide'].includes(type))return advancedQuestionControls(question,{live,disabled,revealed,answer,preview});
  if(type==='short_answer'||type==='word_cloud')return `<div id="${preview?'preview-answer-controls':'answer-controls'}" class="typed-answer"><${preview?'div':'form'} id="${preview?'preview-answer-form':'typed-answer-form'}"><label for="${preview?'preview-typed-answer':'typed-answer'}">Câu trả lời của bạn</label><input class="field" id="${preview?'preview-typed-answer':'typed-answer'}" maxlength="${type==='word_cloud'?40:120}" autocomplete="off" value="${esc(answer?.textAnswer??(preview?'':answerDraft.text))}" ${disabled?'disabled':''} placeholder="Nhập đáp án…"><button class="btn" type="submit" ${disabled?'disabled':''}>Gửi đáp án</button></${preview?'div':'form'}><small>${type==='word_cloud'?'Nhập một từ hoặc cụm từ ngắn (tối đa 40 ký tự).':'Không phân biệt chữ hoa/thường; giữ đúng dấu tiếng Việt.'}</small></div>`;
  const selected=answer?.choices??(answer?.choice!==undefined?[answer.choice]:answerDraft.choices);
  const correct=revealed?QuizzoQuestions.correctIndices(question):[];
  return `<div id="answer-controls"><div class="answers">${question.answers.map((value,i)=>`<button class="answer ${revealed?(type==='poll'?'':correct.includes(i)?'correct':'dim'):selected.includes(i)?'selected-answer':''}" data-action="${type==='multiple'?'toggle-answer':live?'live-answer':'answer'}" data-id="${i}" ${type==='multiple'?`aria-pressed="${selected.includes(i)}"`:''} ${disabled?'disabled':''}><span class="shape">${shapes[i]}</span><span>${esc(value)}</span>${revealed?`<span class="distribution">${distribution[i]??0} chọn</span>`:`<kbd>${i+1}</kbd>`}</button>`).join('')}</div>${type==='multiple'?`<div class="multi-submit"><p>Chọn đủ các đáp án đúng, không chọn thừa.</p><button class="btn" data-action="submit-answer" ${disabled||!selected.length?'disabled':''}>Gửi ${selected.length||''} đáp án</button></div>`:''}</div>`;
}
function toggleAnswerChoice(index) {
  const question=room?liveRoom?.question:game?.quiz.questions[game.index];
  if(!question||QuizzoQuestions.typeOf(question)!=='multiple'||!Number.isInteger(index)||index<0||index>=question.answers.length)return;
  if(room?(liveBusy||connectionLost||!(liveRoom.status==='question'||(activeArcade()&&liveRoom.status==='arcade'&&liveRoom.arcade.phase==='question'))||liveRoom.myAnswer):(!game||game.selected!==null))return;
  answerDraft.choices=answerDraft.choices.includes(index)?answerDraft.choices.filter(i=>i!==index):[...answerDraft.choices,index];
  const controls=$('#answer-controls');
  if(controls)controls.outerHTML=questionControls(question,{live:!!room});
}
async function submitTypedOrMultiple() {
  if(typeof homeworkState!=='undefined'&&homeworkState?.active)return homeworkAnswer();
  const question=room?liveRoom?.question:game?.quiz.questions[game.index];if(!question)return;
  if(room?(liveBusy||connectionLost||!(liveRoom.status==='question'||(activeArcade()&&liveRoom.status==='arcade'&&liveRoom.arcade.phase==='question'))||liveRoom.myAnswer):(!game||game.selected!==null))return;
  const type=QuizzoQuestions.typeOf(question);
  const input=type==='multiple'?{choices:answerDraft.choices}:type==='puzzle'?{order:answerDraft.order}:type==='slider'?{value:Number($('#numeric-answer')?.value??answerDraft.value)}:type==='pin'?{x:answerDraft.x,y:answerDraft.y}:type==='slide'?{ack:true}:{textAnswer:$('#typed-answer')?.value??answerDraft.text};
  const answer=QuizzoQuestions.submission(question,input);
  if(room)await liveAction('answer',answer);else answerSoloSubmission(answer);
}
