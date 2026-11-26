function advancedEditorFields(q,index){
  const type=QuizzoQuestions.typeOf(q),number=(key,label,value,extra='')=>`<label for="edit-${key}">${label}</label><input class="field" id="edit-${key}" type="number" step="any" data-q="${index}" data-field="${key}" value="${esc(q[key]??value)}" ${extra}>`;
  if(type==='slide')return `${pdfPageView(q)}<label for="slide-body">Nội dung slide</label><textarea class="field" id="slide-body" data-q="${index}" data-field="body" rows="7" maxlength="2000">${esc(q.body||'')}</textarea><p class="sample-note">Hiển thị nội dung cho cả phòng, không chấm điểm.</p>`;
  if(type==='word_cloud')return '<p class="sample-note">Mỗi người gửi một từ hoặc cụm từ tối đa 40 ký tự. Từ giống nhau được gom lại; kết quả chỉ xuất hiện khi công bố. Không chấm điểm.</p>';
  if(type==='slider')return `<div class="numeric-editor">${number('min','Giá trị nhỏ nhất',0)}${number('max','Giá trị lớn nhất',100)}${number('step','Bước nhảy',1,'min="0.000001"')}${number('target','Đáp án đúng',50)}${number('tolerance','Sai số cho phép (±)',0,'min="0"')}<label for="edit-unit">Đơn vị (không bắt buộc)</label><input class="field" id="edit-unit" data-q="${index}" data-field="unit" maxlength="20" value="${esc(q.unit||'')}"></div><p class="sample-note">Giá trị nằm trong khoảng sai số được tính đúng. Điểm theo luật phòng, không chấm điểm một phần.</p>`;
  if(type==='pin')return `<p>Thêm ảnh ở bên dưới, rồi chạm vị trí đúng trên ảnh. Bán kính tính theo tỷ lệ ảnh.</p>${pinSurface(q,q.target||{x:0.5,y:0.5,radius:0.1},true,true)}<div class="numeric-editor">${['x','y','radius'].map((k,i)=>`<label for="pin-edit-${k}">${['Vị trí ngang (%)','Vị trí dọc (%)','Bán kính vùng đúng (%)'][i]}</label><input class="field" id="pin-edit-${k}" type="number" min="${k==='radius'?1:0}" max="${k==='radius'?50:100}" step="1" data-q="${index}" data-pin-field="${k}" value="${Math.round((q.target?.[k]??(k==='radius'?0.1:0.5))*100)}">`).join('')}</div>`;
  if(type==='puzzle')return `<p>Nhập các mục theo thứ tự đúng từ trên xuống. Khi chơi, thứ tự ban đầu được xáo.</p>${q.answers.map((a,i)=>`<div class="puzzle-edit-row"><label for="answer-${i}">${i+1}</label><input class="field" id="answer-${i}" data-q="${index}" data-answer="${i}" maxlength="120" value="${esc(a)}"><button type="button" data-action="move-puzzle-item" data-id="${i}" data-direction="-1" ${i===0?'disabled':''} aria-label="Đưa mục ${i+1} lên">↑</button><button type="button" data-action="move-puzzle-item" data-id="${i}" data-direction="1" ${i===q.answers.length-1?'disabled':''} aria-label="Đưa mục ${i+1} xuống">↓</button><button type="button" data-action="remove-answer" data-id="${i}" ${q.answers.length<=2?'disabled':''}>Bỏ</button></div>`).join('')}<button type="button" class="btn secondary" data-action="add-answer" ${q.answers.length>=8?'disabled':''}>Thêm mục (${q.answers.length}/8)</button>`;
  return '';
}
function pinSurface(q,point,revealed=false,editor=false){
  if(!q.image)return '<p class="sample-note">Thêm địa chỉ ảnh để chọn vị trí.</p>';
  const target=revealed?q.target:null;
  return `<div class="pin-surface" ${editor?'data-pin-editor':'data-pin-surface'} role="img" aria-label="Ảnh chọn vị trí; cũng có thể điều chỉnh bằng ô tọa độ bên dưới"><img src="${esc(q.image)}" alt="Ảnh câu hỏi" referrerpolicy="no-referrer">${target?`<span class="pin-target" style="left:${target.x*100}%;top:${target.y*100}%;width:${target.radius*200}%;height:${target.radius*200}%"></span>`:''}${point?`<span class="pin-marker" style="left:${point.x*100}%;top:${point.y*100}%">📍</span>`:''}</div>`;
}
function advancedQuestionControls(q,{disabled=false,revealed=false,answer=null,preview=false}={}){
  const type=QuizzoQuestions.typeOf(q),id=preview?'preview-answer-controls':'answer-controls';
  if(type==='slide')return `<div id="${id}" class="slide-content">${pdfPageView(q)}<div>${esc(q.body||'').replace(/\n/g,'<br>')}</div><button type="button" class="btn" data-action="submit-answer" ${disabled?'disabled':''}>Đã xem · Tiếp tục</button></div>`;
  if(type==='puzzle'){
    if(!answerDraft.order||answerDraft.order.length!==q.answers.length){answerDraft.order=q.answers.map((_,i)=>i);for(let i=answerDraft.order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[answerDraft.order[i],answerDraft.order[j]]=[answerDraft.order[j],answerDraft.order[i]];}}
    const order=answer?.order??(preview?q.correctOrder:answerDraft.order);
    return `<div id="${id}" class="puzzle-controls"><p>Đưa các mục về đúng thứ tự bằng nút lên / xuống.</p>${order.map((value,i)=>`<div class="puzzle-row"><span>${i+1}</span><strong>${esc(q.answers[value])}</strong><button type="button" data-action="reorder-answer" data-id="${i}" data-direction="-1" ${disabled||i===0?'disabled':''} aria-label="Đưa ${esc(q.answers[value])} lên">↑</button><button type="button" data-action="reorder-answer" data-id="${i}" data-direction="1" ${disabled||i===order.length-1?'disabled':''} aria-label="Đưa ${esc(q.answers[value])} xuống">↓</button></div>`).join('')}<button type="button" class="btn" data-action="submit-answer" ${disabled?'disabled':''}>Gửi thứ tự</button>${revealed?`<p class="correct-order">Thứ tự đúng: ${esc(QuizzoQuestions.answerLabel(q))}</p>`:''}</div>`;
  }
  if(type==='slider'){
    const fallback=q.min+Math.round((q.max-q.min)/2/q.step)*q.step,value=answer?.value??answerDraft.value??fallback;
    return `<div id="${id}" class="slider-controls"><label for="numeric-answer">Ước lượng của bạn${q.unit?' ('+esc(q.unit)+')':''}</label><input id="range-answer" type="range" min="${q.min}" max="${q.max}" step="${q.step}" value="${value}" ${disabled?'disabled':''} aria-label="Thanh ước lượng"><div class="range-labels"><span>${q.min}</span><span>${q.max}</span></div><input class="field" id="numeric-answer" type="number" min="${q.min}" max="${q.max}" step="${q.step}" value="${value}" ${disabled?'disabled':''}><button type="button" class="btn" data-action="submit-answer" ${disabled?'disabled':''}>Gửi giá trị</button></div>`;
  }
  const point=answer??(answerDraft.pinSet?{x:answerDraft.x,y:answerDraft.y}:null);
  return `<div id="${id}" class="pin-controls ${disabled?'is-locked':''}">${pinSurface(q,point,revealed)}<div class="pin-coordinate-inputs">${['x','y'].map((k,i)=>`<label>${i===0?'Ngang':'Dọc'} (%)<input class="field" type="number" id="pin-answer-${k}" min="0" max="100" step="1" value="${Math.round((point?.[k]??0.5)*100)}" ${disabled?'disabled':''}></label>`).join('')}</div><p>Chạm ảnh hoặc nhập tọa độ, rồi gửi vị trí.</p><button type="button" class="btn" data-action="submit-answer" ${disabled||!answerDraft.pinSet?'disabled':''}>Gửi vị trí</button></div>`;
}
function reorderPuzzleAnswer(index,direction){
  const q=room?liveRoom?.question:game?.quiz.questions[game.index];
  if(!q||q.type!=='puzzle'||(room?(liveBusy||connectionLost||liveRoom.myAnswer||!(liveRoom.status==='question'||(activeArcade()&&liveRoom.status==='arcade'&&liveRoom.arcade.phase==='question'))):game.selected!==null))return;
  const next=index+direction;if(next<0||next>=answerDraft.order.length)return;
  [answerDraft.order[index],answerDraft.order[next]]=[answerDraft.order[next],answerDraft.order[index]];
  $('#answer-controls').outerHTML=questionControls(q,{live:!!room});
}
function movePuzzleEditor(index,direction){
  collectDraft();const q=draft.questions[draftIndex],next=index+direction;if(next<0||next>=q.answers.length)return;
  [q.answers[index],q.answers[next]]=[q.answers[next],q.answers[index]];q.correctOrder=q.answers.map((_,i)=>i);backupDraft();renderEditor();
}
function activityResults(q,results){
  if(!results)return '';
  if(q.type==='word_cloud')return `<div class="word-cloud" aria-label="Kết quả từ khóa">${results.words.map(w=>`<span style="font-size:${Math.min(42,17+w.count*3)}px">${esc(w.text)} <small>${w.count}</small></span>`).join('')||'<p>Chưa có từ khóa.</p>'}</div>`;
  return '';
}
function questionInstruction(q){
  return {multiple:'Chọn các đáp án rồi bấm gửi',short_answer:'Gõ câu trả lời rồi bấm gửi hoặc nhấn Enter',word_cloud:'Gõ một từ hoặc cụm từ rồi gửi',puzzle:'Xếp các mục bằng nút lên / xuống rồi gửi',slider:'Kéo thanh số hoặc nhập giá trị rồi gửi',pin:'Chạm vào ảnh hoặc nhập tọa độ rồi gửi',slide:'Đọc nội dung rồi bấm Đã xem'}[QuizzoQuestions.typeOf(q)]||'Chạm một lựa chọn để trả lời';
}

function pdfPageView(question){
 if(!QuizzoQuestions.validPdfPage(question.pdfPage))return '';
 const url=esc(question.pdfPage);
 return `<iframe title="Trang bài giảng" src="${url}" referrerpolicy="no-referrer" class="lecture-page"></iframe><a href="${url}" target="_blank" rel="noopener noreferrer">Mở trang PDF</a>`;
}
