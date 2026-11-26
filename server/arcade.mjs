import { GameError } from './errors.mjs';
import { isGraded, submission, isCorrect, publicQuestion } from './question-types.mjs';
const fail=(m,status=409,code='ARCADE_STATE_CHANGED')=>{throw new GameError(m,status,code);};
const random=n=>{const limit=Math.floor(0x100000000/n)*n;let x;do{x=crypto.getRandomValues(new Uint32Array(1))[0];}while(x>=limit);return x%n;};
const nonce=()=>crypto.randomUUID();
export const isArcade=room=>!!room.settings?.mode&&room.settings.mode!=='classic';
const bank=room=>room.quiz.questions.filter(isGraded);
export function initializeArcadePlayer(room,p){p.run={phase:'idle',cursor:-1,round:0,turnNonce:nonce(),streak:0,attempts:0,knowledgePoints:0,feedback:null};}
function nextQuestion(room,p,now){
  const r=p.run;r.cursor=(r.cursor+1)%bank(room).length;r.round++;r.turnNonce=nonce();r.phase='question';r.answer=null;r.feedback=null;r.reward=null;
  r.questionDeadline=Math.min(room.gameDeadline,now+bank(room)[r.cursor].duration*1000);
}
function settle(room,p,correct,now,timedOut=false){
  const r=p.run;const learned=(r.learning??={})[r.cursor]??={attempts:0,correct:0};learned.attempts++;learned.correct+=correct?1:0;r.attempts++;r.streak=correct?r.streak+1:0;r.knowledgePoints+=correct?1000:0;p.correct+=correct?1:0;
  r.feedback={correct,timedOut,text:timedOut?'Hết giờ cho câu này.':correct?'Trả lời chính xác!':'Chưa đúng. Xem lại đáp án rồi thử câu tiếp theo.',delta:0};
  if(!correct){r.phase='feedback';return;}
  if(room.settings.mode==='race'){
    const delta=10+Math.min(5,r.streak-1);p.score=Math.min(100,p.score+delta);r.feedback.delta=delta;r.feedback.text=`Tiến thêm ${delta} mét!`;r.phase='feedback';
    if(p.score>=100){room.status='finished';room.winnerId=p.id;room.finishedAt=now;}
    return;
  }
  if(room.settings.mode==='cipher'){p.score+=20;r.feedback.delta=20;r.feedback.text='Đào được 20 mã năng lượng. Chọn một mã để giải khóa.';}
  r.phase='reward';r.reward={winning:random(3),seed:random(10000)};
}
export function arcadeClock(room,now){
  let changed=false;
  if(room.status==='countdown'&&now>=room.startsAt){room.status='arcade';for(const p of Object.values(room.players))if(!p.left)nextQuestion(room,p,room.startsAt);changed=true;}
  if(room.status==='arcade'&&now>=room.gameDeadline){room.status='finished';room.finishedAt=now;return true;}
  if(room.status==='arcade')for(const p of Object.values(room.players))if(!p.left&&p.run?.phase==='question'&&now>=p.run.questionDeadline){settle(room,p,false,now,true);changed=true;}
  return changed;
}
export function arcadeView(room,auth,now){
  const host=auth===room.hostToken,player=host?null:Object.values(room.players).find(p=>p.token===auth);
  if(!host&&!player)fail('Phiên tham gia không hợp lệ.',401,'INVALID_SESSION');
  const players=Object.values(room.players).sort((a,b)=>b.score-a.score||b.correct-a.correct||a.joinedAt-b.joinedAt||a.id.localeCompare(b.id)).map((p,i)=>({id:p.id,name:p.name,score:p.score,correct:p.correct,rank:i+1,left:!!p.left,online:!p.left&&now-p.lastSeen<12000,attempts:p.run?.attempts||0,streak:p.run?.streak||0,level:Math.min(5,1+Math.floor(p.correct/3)),progress:room.settings.mode==='race'?p.score:0}));
  const r=player?.run,q=r&&r.cursor>=0?bank(room)[r.cursor]:null;
  return {pin:room.pin,role:host?'host':'player',status:room.status,title:room.quiz.title,emoji:room.quiz.emoji,total:bank(room).length,scoredTotal:bank(room).length,excludedActivities:room.quiz.questions.length-bank(room).length,
    questionIndex:r?.round??-1,startsAt:room.startsAt,deadline:room.gameDeadline,serverNow:now,players,playerCount:players.filter(p=>!p.left).length,answeredCount:0,revision:room.version,
    settings:room.settings,me:player?players.find(p=>p.id===player.id):null,closeReason:room.closeReason||'',gameId:room.gameId,quizId:room.quiz.id,winnerId:room.winnerId||null,
    question:q?publicQuestion(q,r.phase!=='question'||room.status==='finished'):null,myAnswer:r?.answer??null,
    arcade:host?null:{phase:r?.phase||'idle',round:r?.round||0,turnNonce:r?.turnNonce,questionDeadline:r?.questionDeadline,feedback:r?.feedback||null,knowledgePoints:r?.knowledgePoints||0,
      rewardChoices:r?.phase==='reward'?(room.settings.mode==='treasure'?['Rương 1','Rương 2','Rương 3']:room.settings.mode==='fishing'?['Ven bờ','Giữa hồ','Vùng nước sâu']:['ORBIT','NOVA','PIXEL']):[]}};
}
export function arcadeAction(room,player,host,input,now){
  if(input.action==='kick'){
    if(!host)fail('Chỉ người dẫn được quản lý phòng.',403);if(room.status!=='lobby')fail('Chỉ bỏ người chơi trong phòng chờ.');delete room.players[input.playerId];return {changed:true};
  }
  if(input.action==='start'){
    if(!host)fail('Chỉ người dẫn được bắt đầu.',403);if(room.status!=='lobby')return {changed:false};
    if(!Object.values(room.players).some(p=>!p.left&&now-p.lastSeen<12000))fail('Cần ít nhất một người chơi đang kết nối.');
    room.status='countdown';room.startsAt=now+3000;room.gameDeadline=room.startsAt+room.settings.gameDuration*1000;return {changed:true};
  }
  if(input.action==='end-game'){
    if(!host)fail('Chỉ người dẫn được kết thúc trận.',403);if(!['arcade','countdown'].includes(room.status))return {changed:false};room.status='finished';room.finishedAt=now;return {changed:true};
  }
  if(input.action==='rematch'){
    if(!host)fail('Chỉ người dẫn được tạo trận mới.',403);if(room.status!=='finished')fail('Hoàn thành trận trước khi chơi lại.');
    room.status='lobby';room.gameId=nonce();room.startsAt=null;room.gameDeadline=null;room.winnerId=null;room.finishedAt=null;
    for(const p of Object.values(room.players)){if(p.left)delete room.players[p.id];else{p.score=0;p.correct=0;initializeArcadePlayer(room,p);}}return {changed:true};
  }
  if(!player||player.left)fail('Chỉ người chơi đang tham gia được thao tác.',403);
  if(room.status!=='arcade'||now>=room.gameDeadline)fail('Trận này đã kết thúc.');
  const r=player.run;if(input.turnNonce!==r.turnNonce)fail('Lượt chơi vừa thay đổi. Hãy dùng màn hình hiện tại.');
  if(input.action==='arcade-answer'){
    if(r.phase!=='question')return {changed:false};
    if(now>=r.questionDeadline)fail('Câu hỏi đã hết giờ.');
    const q=bank(room)[r.cursor];let answer;try{answer=submission(q,input);}catch(e){fail(e.message,400,'INVALID_ANSWER');}
    r.answer=answer;settle(room,player,isCorrect(q,answer),now);player.lastSeen=now;return {changed:true};
  }
  if(input.action==='arcade-next'){
    if(r.phase==='question')return {changed:false};if(r.phase==='reward')fail('Chọn phần thưởng trước khi sang câu tiếp theo.');nextQuestion(room,player,now);player.lastSeen=now;return {changed:true};
  }
  if(input.action==='arcade-reward'){
    if(r.phase!=='reward')return {changed:false};
    if(!Number.isInteger(input.choice)||input.choice<0||input.choice>2)fail('Lựa chọn không hợp lệ.',400);
    const mode=room.settings.mode,won=input.choice===r.reward.winning,seed=r.reward.seed;let delta=0,text='';
    if(mode==='treasure'){
      const kind=(seed+input.choice*7)%10;
      if(kind===0&&player.score>0){delta=Math.min(player.score,1000);text=`Rương nhân đôi! +${delta} vàng`;}
      else if(kind===1){delta=-Math.floor(player.score*0.15);text=`Gặp bẫy: mất ${-delta} vàng`;}
      else{delta=50+(seed%5)*50+(won?150:0);text=`Tìm được ${delta} vàng!`;}
    }else if(mode==='fishing'){
      const level=Math.min(5,1+Math.floor(player.correct/3)),rare=(seed+input.choice*13)%10;
      delta=(rare>=8?120:rare>=5?50:15)+level*5+(won?35:0);text=`${rare>=8?'🐋 Cá huyền thoại':rare>=5?'🐟 Cá hiếm':'🐠 Cá nhỏ'} · ${delta} kg · Cần cấp ${level}`;
    }else{
      let target=null;
      if(input.targetId!==undefined&&input.targetId!==''){if(typeof input.targetId!=='string'||!Object.hasOwn(room.players,input.targetId))fail('Người chơi không hợp lệ.',400);target=room.players[input.targetId];if(!target||target.id===player.id||target.left)fail('Chọn một người chơi khác đang tham gia.',400);}
      if(won){const taken=target?Math.min(200,Math.floor(target.score*0.2)):0;if(target)target.score-=taken;delta=40+taken;text=target?`🔓 Giải mã thành công: nhận 40 mã và chuyển ${taken} mã từ ${target.name}.`:'🔓 Mở kho ảo thành công: +40 mã!';}
      else{text='🔒 Mã chưa đúng. Bạn vẫn giữ phần đã đào từ câu trả lời.';}
    }
    player.score=Math.max(0,Math.min(10000000,player.score+delta));r.feedback={...r.feedback,text,delta:r.feedback.delta+delta};r.phase='feedback';delete r.reward;return {changed:true};
  }
  fail('Thao tác không phù hợp với chế độ này.',400);
}
