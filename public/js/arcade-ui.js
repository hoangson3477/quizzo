const hostingModes={classic:{name:'Cổ điển',icon:'mic',unit:'điểm',description:'Cả phòng cùng trả lời, người dẫn chuyển câu.'},treasure:{name:'Săn kho báu',icon:'chest',unit:'vàng',description:'Trả lời đúng, chọn rương bí ẩn. Nhân vàng hoặc gặp bẫy!'},fishing:{name:'Câu cá',icon:'fish',unit:'kg',description:'Trả lời đúng để thả câu, nâng cần và săn cá hiếm.'},race:{name:'Đua về đích',icon:'flag',unit:'m',description:'Trả lời đúng để tiến lên. Người chạm mốc 100 m trước thắng.'},cipher:{name:'Giải mã',icon:'code',unit:'mã',description:'Đào năng lượng, đoán mã để mở kho ảo hoặc chuyển mã từ đối thủ.'}};
const activeArcade=()=>!!liveRoom?.settings?.mode&&liveRoom.settings.mode!=='classic';
function arcadeLeaderboard(){
  const players=liveRoom.players;
  return `<div class="arcade-ranking">${players.map((p,i)=>`<div class="arcade-rank ${p.id===liveRoom.me?.id?'is-me':''}"><span>${i+1}</span><div><strong>${esc(p.name)}</strong><small>${p.correct}/${p.attempts} câu đúng${!p.online?' · Ngoại tuyến':''}</small>${liveRoom.settings.mode==='race'?`<div class="race-track"><span style="width:${p.progress}%"></span></div>`:''}</div><b>${p.score.toLocaleString('vi-VN')} ${hostingModes[liveRoom.settings.mode].unit}</b></div>`).join('')}</div>`;
}
function renderArcadeBody(){
  const s=liveRoom,mode=hostingModes[s.settings.mode],host=room.role==='host',a=s.arcade;
  if(s.status==='finished'){
    if(!host)recordArcadeHistory();
    return `<main class="arcade-main arcade-${s.settings.mode}"><div class="arcade-title">${icon(mode.icon)}<div><small>${mode.name}</small><h1>Cuộc vui đã về đích!</h1></div></div>${s.me?`<p>Bạn đứng #${s.me.rank} · ${s.me.score.toLocaleString('vi-VN')} ${mode.unit} · ${s.me.correct}/${s.me.attempts} câu đúng</p>`:''}${arcadeLeaderboard()}<div class="modal-actions">${host?liveControl('rematch','Chơi một trận nữa'):''}<button class="btn secondary" data-action="exit">${host?'Đóng phòng':'Rời phòng'}</button></div></main>`;
  }
  const header=`<div class="arcade-title">${icon(mode.icon)}<div><small>${mode.name}</small><h1>${host?'Bảng đua trực tiếp':s.me.name}</h1></div><strong id="arcade-time"></strong></div>`;
  if(host)return `<main class="arcade-main arcade-${s.settings.mode}">${header}<p>Mỗi người trả lời theo nhịp riêng. ${esc(mode.description)} ${s.excludedActivities?`${s.excludedActivities} mục không chấm điểm được dành cho chế độ cổ điển.`:''}</p>${arcadeLeaderboard()}<div class="modal-actions">${liveControl('end-game','Kết thúc trận')}</div></main>`;
  const stats=`<div class="arcade-stats"><strong>${s.me.score.toLocaleString('vi-VN')} <small>${mode.unit}</small></strong><span>${s.me.correct}/${s.me.attempts} câu đúng</span><span>Chuỗi ${s.me.streak}</span>${s.settings.mode==='fishing'?`<span>Cấp ${s.me.level}</span>`:''}</div>`;
  let body='';
  if(a.phase==='question'){
    const q=s.question,submitted=pendingChoice!==null;
    body=`<div class="arcade-question"><div class="game-meta"><span>Lượt ${a.round}</span><span id="arcade-question-time"></span></div><h2 class="game-question">${esc(q.text)}</h2>${q.image&&q.type!=='pin'?`<img class="question-image" src="${esc(q.image)}" referrerpolicy="no-referrer" alt="Ảnh câu hỏi">`:''}<span class="question-kind">${QuizzoQuestions.labels[q.type]}</span>${questionControls(q,{live:true,disabled:submitted||connectionLost,answer:typeof pendingChoice==='number'?{choice:pendingChoice}:pendingChoice})}${submitted?'<p role="status">Đang gửi đáp án…</p>':''}</div>`;
  }else{
    const f=a.feedback||{};
    const verdict = f.timedOut ? quizzoVi.timedOut : f.correct === true ? quizzoVi.correct : quizzoVi.incorrect;
    // In reward modes a correct answer reaches feedback only after the reward is resolved.
    const resolvedReward = a.phase === 'feedback' && f.correct === true && s.settings.mode !== 'race';
    const rewardLabel = s.settings.mode === 'cipher' ? quizzoVi.cipherResult : quizzoVi.rewardResult;
    body=`<section class="arcade-feedback"><p class="arcade-result-label">${quizzoVi.answerResult}</p><h2>${verdict}</h2>
      ${!resolvedReward && f.text ? `<p>${esc(f.text)}</p>` : ''}
      <p>Đáp án: ${esc(s.question?.correctLabel||'')}</p>${s.question?.explanation?`<small>${esc(s.question.explanation)}</small>`:''}</section>
      ${resolvedReward && f.text ? `<section class="arcade-reward-result"><h3>${rewardLabel}</h3><p>${esc(f.text)}</p></section>` : ''}`;
    if(a.phase==='reward')body+=`<section class="reward-picker"><h3>${s.settings.mode==='treasure'?'Chọn một rương':s.settings.mode==='fishing'?'Chọn vùng thả câu':'Chọn mục tiêu và thử một mã'}</h3>${s.settings.mode==='cipher'?`<label for="hack-target">Mục tiêu ảo</label><select class="field" id="hack-target"><option value="">Kho mã ảo (+40 nếu mở được)</option>${s.players.filter(p=>p.id!==s.me.id&&!p.left).map(p=>`<option value="${p.id}" ${arcadeTarget===p.id?'selected':''}>${esc(p.name)} · ${p.score} mã</option>`).join('')}</select>`:''}<div class="reward-options">${a.rewardChoices.map((label,i)=>`<button data-action="arcade-reward" data-id="${i}" ${liveBusy||connectionLost?'disabled':''}><span>${s.settings.mode==='treasure'?icon('chest'):s.settings.mode==='fishing'?icon('fish'):icon('lock')}</span><strong>${esc(label)}</strong></button>`).join('')}</div></section>`;

  }
  return `<main class="arcade-main arcade-${s.settings.mode}">${header}${stats}${body}<details class="arcade-mini-ranking"><summary>Bảng đua · Hạng #${s.me.rank}</summary>${arcadeLeaderboard()}</details>${a.phase === 'feedback' ? `<div class="arcade-next">${liveControl('arcade-next', quizzoVi.nextQuestion)}</div>` : ''}</main>`;
}
let arcadeTarget='';
function updateArcadeClock(){
  if(!activeArcade())return;
  const now=Date.now()+clockOffset,remaining=Math.max(0,Math.ceil((liveRoom.deadline-now)/1000));
  const clock=$('#arcade-time');if(clock)clock.textContent=`${Math.floor(remaining/60)}:${String(remaining%60).padStart(2,'0')}`;
  const qclock=$('#arcade-question-time');if(qclock)qclock.textContent=Math.max(0,Math.ceil((liveRoom.arcade.questionDeadline-now)/1000))+' giây';
}
function recordArcadeHistory(){
  if(history.some(h=>h.gameId===liveRoom.gameId))return;
  history.unshift({id:liveRoom.quizId,title:liveRoom.title,gameId:liveRoom.gameId,mode:'arcade',gameMode:liveRoom.settings.mode,score:liveRoom.me.score,correct:liveRoom.me.correct,total:liveRoom.me.attempts,date:new Date().toISOString()});history=history.slice(0,50);write('quizzo-history',history);confetti();
}
