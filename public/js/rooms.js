let livePoll = null, liveTimer = null, liveGeneration = 0;
let liveRenderKey = '', clockOffset = 0, liveBusy = false, pendingChoice = null, connectionLost = false;
let liveScreen = '';

async function api(path, body, session = room) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session?.token) headers.Authorization = 'Bearer ' + session.token;
  let response;
  try {
    response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST', headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(6000), cache: 'no-store'
    });
  } catch {
    const error = new Error('Mất kết nối máy chủ. Đang thử kết nối lại…');
    error.network = true;
    throw error;
  }
  let data;
  try { data = await response.json(); } catch { throw new Error('Máy chủ trả về dữ liệu không hợp lệ.'); }
  if (!response.ok) {
    const error = new Error(data.error || 'Chưa thực hiện được thao tác.');
    error.status = response.status;
    error.code = data.code;
    throw error;
  }
  return data;
}

function saveSession(value) {
  try {
    if (value) sessionStorage.setItem('quizzo-live-session', JSON.stringify(value));
    else sessionStorage.removeItem('quizzo-live-session');
  } catch { toast('Không lưu được phiên tham gia. Tránh tải lại trang khi đang chơi.'); }
}

function clearLive() {
  liveGeneration++;
  clearTimeout(livePoll); clearInterval(liveTimer);
  liveRenderKey = ''; liveBusy = false; pendingChoice = null; connectionLost = false;
  selectedRoomBase = ''; audioPhase = ''; lastCountdownTick = '';
  liveScreen = '';
}

function enterRoom(result) {
  clearLive(); clearInterval(timer); game = null;
  room = result.session; liveRoom = result.room;
  saveSession(room); closeModal();
  clockOffset = liveRoom.serverNow - Date.now();
  renderLive(true);
  liveTimer = setInterval(updateLiveClock, 100);
  scheduleLivePoll(350);
}

function scheduleLivePoll(delay = 700) {
  clearTimeout(livePoll);
  const generation = liveGeneration;
  livePoll = setTimeout(() => pollLive(generation), delay);
}

async function pollLive(generation) {
  if (!room || generation !== liveGeneration) return;
  const started = Date.now();
  try {
    const snapshot = await api('/api/rooms/' + room.pin);
    if (generation !== liveGeneration) return;
    // An action response with a newer revision must not be overwritten by an earlier poll.
    if (!liveRoom || snapshot.revision >= liveRoom.revision) {
      clockOffset = snapshot.serverNow - (started + Date.now()) / 2;
      liveRoom = snapshot;
      const recovered = connectionLost;
      connectionLost = false;
      renderLive(recovered);
    }
  } catch (error) {
    if (generation !== liveGeneration) return;
    if ([401, 404, 410].includes(error.status)) {
      clearLive(); room = null; liveRoom = null; saveSession(null); render(); toast(error.message); return;
    }
    connectionLost = true;
    const status = $('#connection-status');
    if (status) { status.textContent = quizzoVi.reconnecting; status.classList.add('offline'); }
    document.querySelectorAll('[data-action="live-answer"]').forEach(button => { button.disabled = true; });
    renderLive(true);
  }
  if (room && generation === liveGeneration && liveRoom?.status !== 'closed') scheduleLivePoll(connectionLost ? 1500 : 700);
}

async function host(id) {
  if (room) return toast('Hãy rời phòng hiện tại trước khi tạo phòng mới.');
  const quiz = getQuiz(id);
  if (!quiz) return toast('Không tìm thấy bộ quiz.');
  const button = modalRoot.querySelector('[data-action="create-room"]');
  if (button?.disabled) return;
  if (button) { button.disabled = true; button.textContent = 'Đang tạo phòng…'; }
  try {
    const body = custom.some(item => item.id === id) ? { quiz } : { quizId: id };
    if (quiz.serverStored) { delete body.quiz; body.libraryQuizId = id; }
    if(currentUser&&$('#teacher-room-class')?.value)body.classId=$('#teacher-room-class').value;
    body.settings = { mode:$('#hosting-mode')?.value||'classic',gameDuration:Number($('#game-duration')?.value||180),shuffleQuestions: !!$('#shuffle-questions')?.checked, shuffleAnswers: !!$('#shuffle-answers')?.checked, speedBonus: $('#speed-bonus')?.checked !== false };
    enterRoom(await api('/api/rooms', body, null));
  } finally { if (button?.isConnected) { button.disabled = false; button.textContent = 'Tạo phòng'; } }
}

function joinDialog(pin = '') {
  modal(`${modalHead('Nhập cuộc cùng đồng đội')}
    <p>Mở cùng địa chỉ Quizzo với người dẫn trò, rồi nhập mã phòng.</p>
    <form id="join-form">
      <label for="join-pin">Mã PIN 6 chữ số</label>
      <input class="field" id="join-pin" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required value="${esc(pin)}" placeholder="000000">
      <label for="join-name">Biệt danh của bạn</label>
      <input class="field" id="join-name" required maxlength="22" autocomplete="nickname" placeholder="Nhà thám hiểm">
      <label for="join-student-code">Mã học sinh (nếu phòng theo lớp)</label><input class="field" id="join-student-code" maxlength="20" autocomplete="off" placeholder="Giáo viên cung cấp riêng">
      <p class="mode-note">Máy tính, điện thoại, trình duyệt khác nhau đều có thể tham gia cùng một máy chủ.</p>
      <div id="join-error" class="error" role="alert"></div>
      <div class="modal-actions"><button type="submit" class="btn" id="join-submit">Vào phòng ${icon('arrow')}</button></div>
    </form>`);
  if (pin) $('#join-name').focus();
}

async function joinRoom() {
  const pin = $('#join-pin').value, name = $('#join-name').value.trim();
  if (!/^\d{6}$/.test(pin) || !name) return;
  const button = $('#join-submit');
  if (button.disabled) return;
  button.disabled = true; button.textContent = 'Đang tham gia…';
  try { enterRoom(await api(`/api/rooms/${pin}/join`, { name,studentCode:$('#join-student-code')?.value||'' }, null)); }
  catch (error) { if ($('#join-error')) $('#join-error').textContent = error.message; }
  finally { if (button.isConnected) { button.disabled = false; button.textContent = 'Vào phòng'; } }
}

async function liveAction(action, extra = {}) {
  if (!room || liveBusy) return;
  liveBusy = true;
  const generation = liveGeneration;
  const session = { ...room };
  const expectedIndex = liveRoom.questionIndex;
  if(activeArcade()&&action==='answer')action='arcade-answer';
  if (action === 'answer'||action==='arcade-answer') {
    pendingChoice = 'choice' in extra ? extra.choice : extra;
    renderLive(true);
  }
  document.querySelectorAll('[data-action="live-control"]').forEach(button => { button.disabled = true; });
  try {
    const snapshot = await api(`/api/rooms/${session.pin}/actions`, {
      action, questionIndex: expectedIndex, expectedStatus: liveRoom.status,...(activeArcade()?{turnNonce:liveRoom.arcade?.turnNonce}:{}), ...extra
    }, session);
    if (generation !== liveGeneration) return;
    if (!liveRoom || snapshot.revision >= liveRoom.revision) liveRoom = snapshot;
  } catch (error) {
    if (generation !== liveGeneration) return;
    toast(error.message);
    if (error.network) connectionLost = true;
  } finally {
    if (generation === liveGeneration) {
      liveBusy = false; pendingChoice = null;
      renderLive(true); scheduleLivePoll(100);
    }
  }
}

function liveHeader() {
  return `<header class="game-header">${brand()}<span class="game-label">${esc(liveRoom.title)}</span>
    <div class="live-header-actions"><span class="mini-pin">PIN ${room.pin}</span>
    <button class="sound-btn" id="live-sound-button" data-action="live-sound" aria-pressed="${sound}">${sound ? 'Âm thanh bật' : 'Âm thanh tắt'}</button>
    ${room.role === 'host' ? `<button class="sound-btn" id="fullscreen-button" data-action="fullscreen" aria-pressed="${!!document.fullscreenElement}">${document.fullscreenElement ? 'Thu nhỏ' : 'Toàn màn hình'}</button>` : ''}
    <button class="btn secondary" data-action="exit">${icon('close')}${room.role === 'host' ? 'Đóng phòng' : 'Rời phòng'}</button></div></header>
    <div class="connection-strip"><span id="connection-status" class="connection-status${connectionLost ? ' offline' : ''}">${connectionLost ? quizzoVi.reconnecting : quizzoVi.connected}</span><span class="connection-role">${room.role === 'host' ? quizzoVi.hostScreen : esc(liveRoom.me?.name || '')}</span></div>`;
}

function leaderboard(final = false) {
  const players = liveRoom.players;
  return `<div class="live-ranking"><div class="ranking-heading">${final ? 'KẾT QUẢ CHUNG CUỘC' : 'BẢNG XẾP HẠNG'}</div>
    ${players.map((player, index) => `<div class="ranking-row ${player.id === liveRoom.me?.id ? 'is-me' : ''}">
      <span class="rank-number">${['🥇', '🥈', '🥉'][index] || index + 1}</span>
      <div><strong>${esc(player.name)} ${player.id === liveRoom.me?.id ? '<small>(bạn)</small>' : ''}</strong>
      <small>${player.correct} câu đúng ${!player.online ? '· Tạm ngoại tuyến' : ''}</small></div>
      <strong class="rank-score">${player.score.toLocaleString('vi-VN')} <small>điểm</small></strong>
    </div>`).join('')}</div>`;
}

function liveControl(action, label) {
  return `<button class="btn" data-action="live-control" data-id="${action}" ${liveBusy ? 'disabled' : ''}>${label} ${icon('arrow')}</button>`;
}

function renderLive(force = false) {
  if (!room || !liveRoom) return;
  const snapshot = liveRoom;
  const draftKey='live:'+snapshot.pin+':'+snapshot.questionIndex+':'+snapshot.startsAt+':'+(snapshot.arcade?.turnNonce||'');
  const typing=document.activeElement?.id==='typed-answer'&&answerDraft.key===draftKey;
  const selection=typing?{start:document.activeElement.selectionStart,end:document.activeElement.selectionEnd}:null;
  if(typing)answerDraft.text=document.activeElement.value;
  prepareAnswerDraft(draftKey);
  const screen = snapshot.status + ':' + snapshot.questionIndex;
  const key = JSON.stringify([snapshot.status, snapshot.questionIndex, snapshot.players, snapshot.myAnswer, connectionLost, pendingChoice,snapshot.arcade]);
  if (!force && key === liveRenderKey) { updateLiveClock(); return; }
  const priorKey = liveRenderKey;
  liveRenderKey = key;
  const host = room.role === 'host';
  let body = '';
  if (activeArcade()&&['arcade','finished'].includes(snapshot.status)) {body=renderArcadeBody();
  } else if (snapshot.status === 'lobby') {
    const share = roomShareUrl();
    body = `<main class="live-lobby${host ? ' host-lobby' : ''}"><div class="lobby-invite"><div class="lobby-info"><div class="eyebrow">Phòng chờ</div>
      <h1>${host ? quizzoVi.invitePlayers : 'Bạn đã sẵn sàng!'}</h1><p>${esc(snapshot.title)} · ${snapshot.total} câu hỏi</p>
      <div class="room-pin">${room.pin}</div><p class="room-rules">${esc(roomRuleSummary(snapshot.settings))}</p></div>
      ${host ? `<div class="join-station"><div class="qr-panel">${roomQr(share)}<strong>${quizzoVi.scanToJoin}</strong><small>${quizzoVi.scanHelp}</small></div><div class="share-box"><label for="share-url">${quizzoVi.shareLink}</label><div class="share-link-row"><input id="share-url" readonly value="${esc(share)}"><button class="btn secondary" data-action="copy-link">${quizzoVi.copyLink}</button></div>
      ${networkAddresses.length ? '<small>Điện thoại và máy tính cần cùng Wi-Fi khi chạy local. Chọn địa chỉ mạng đang sử dụng; QR sẽ đổi cùng đường dẫn:</small><div class="network-links">' + networkAddresses.map(address => `<button class="text-link" data-action="select-address" data-id="${esc(address)}">${esc(address)}</button>`).join('') + '</div>' : '<small>Người chơi cần có quyền truy cập trang web này.</small>'}</div></div>` : '<p class="waiting-note">Người dẫn trò sẽ bắt đầu khi tất cả đã có mặt.</p>'}</div>
      <section class="lobby-roster"><h3>${snapshot.players.length}/50 người chơi <span class="online-count">· ${snapshot.players.filter(player => player.online).length} đang kết nối</span></h3>
      <div class="players">${snapshot.players.map(player => `<div class="player ${!player.online ? 'player-offline' : ''}"><span>${esc(player.name)}</span><i class="presence ${player.online ? 'online' : ''}"></i>
        ${host ? `<button class="remove-player" data-action="kick" data-id="${player.id}" aria-label="Bỏ người chơi ${esc(player.name)}">×</button>` : ''}</div>`).join('') || '<p class="waiting-note">Chưa có người chơi. Mở đường dẫn trên điện thoại để tham gia.</p>'}</div></section>
      ${host ? `<div class="lobby-start">${liveControl('start', quizzoVi.startGame)}</div>` : '<div class="waiting-dots">● ● ●</div>'}
    </main>`;
  } else if (snapshot.status === 'countdown') {
    body = `<main class="countdown-screen"><div class="eyebrow">Câu ${activeArcade()?hostingModes[snapshot.settings.mode].name:snapshot.questionIndex + 1+' / '+snapshot.total}</div>
      <h1>Sẵn sàng chưa?</h1><div class="countdown-number" id="countdown-number">3</div><p>Câu hỏi sẽ xuất hiện cùng lúc trên mọi màn hình.</p></main>`;
  } else if (['question', 'reveal'].includes(snapshot.status)) {
    const question = snapshot.question, revealed = snapshot.status === 'reveal';
    const selected = snapshot.myAnswer ?? pendingChoice;
    body = `<main class="game-main live-question"><div class="game-meta"><span>Câu hỏi ${snapshot.questionIndex + 1} / ${snapshot.total}</span>
      <div class="timer" id="live-seconds">${question.duration}</div>
      <strong>${snapshot.answeredCount}/${snapshot.playerCount} đã trả lời</strong></div>
      <div class="game-progress"><span id="live-time-bar" style="width:100%"></span></div>
      <h1 class="game-question">${esc(question.text)}</h1>
      ${question.image&&question.type!=='pin' ? `<img class="question-image" src="${esc(question.image)}" alt="Hình minh họa câu hỏi" referrerpolicy="no-referrer">` : `<div class="game-illustration">${esc(snapshot.emoji)}</div>`}
      <div class="question-kind">${QuizzoQuestions.labels[QuizzoQuestions.typeOf(question)]}</div>
      ${questionControls(question,{live:true,disabled:host||revealed||selected!==null||connectionLost,revealed,answer:typeof selected==='number'?{choice:selected}:selected,distribution:snapshot.distribution})}
      <div class="feedback" aria-live="polite">${revealed ? `
        ${activityResults(question,snapshot.activityResults)}
        <h3>${!QuizzoQuestions.isGraded(question)?'Đã ghi nhận hoạt động · Không chấm điểm':host ? 'Đáp án đã được công bố' : snapshot.myAnswer ? snapshot.myAnswer.correct ? quizzoVi.correct + ' +' + snapshot.myAnswer.points + ' điểm' : quizzoVi.incorrect : 'Bạn chưa gửi đáp án cho câu này'}</h3>
        <p>${esc(question.explanation || 'Đáp án đúng: ' + (question.correctLabel||QuizzoQuestions.answerLabel(question)))}</p>
        ${host ? liveControl('next', 'Xem bảng xếp hạng') : '<p>Chờ người dẫn trò chuyển bước tiếp theo…</p>'}
      ` : host ? `<p>Người chơi trả lời trên điện thoại. ${esc(roomRuleSummary(snapshot.settings))}.</p>${liveControl('reveal', 'Kết thúc câu hỏi')}` : selected !== null ? `<h3>${pendingChoice !== null && !snapshot.myAnswer ? 'Đang gửi đáp án…' : 'Máy chủ đã nhận đáp án'}</h3><p>Chờ mọi người trả lời hoặc đồng hồ kết thúc.</p>` : `<p>${questionInstruction(question)} · ${esc(roomRuleSummary(snapshot.settings))}.</p>`}</div>
    </main>`;
  } else if (snapshot.status === 'leaderboard') {
    body = `<main class="live-results"><div class="eyebrow">Sau câu hỏi ${snapshot.questionIndex + 1}</div><h1>Cuộc đua đang nóng lên</h1>${leaderboard()}
      <div class="live-bottom-actions">${host ? liveControl('next', snapshot.questionIndex === snapshot.total - 1 ? 'Trao giải' : 'Câu hỏi tiếp theo') : '<p>Chờ người dẫn trò bắt đầu câu tiếp theo…</p>'}</div></main>`;
  } else if (snapshot.status === 'finished') {
    recordLiveHistory();
    body = `<main class="live-results"><div class="finish-trophy">${icon('trophy')}</div><h1>Hết mình, hết ý!</h1><p>${esc(snapshot.title)}</p>
      ${snapshot.me ? `<div class="personal-result">Bạn đứng thứ <strong>#${snapshot.me.rank}</strong> · <strong>${snapshot.me.score.toLocaleString('vi-VN')}</strong> điểm · ${snapshot.me.correct}/${snapshot.scoredTotal??snapshot.total} câu đúng</div>` : ''}
      ${leaderboard(true)}<div class="live-bottom-actions">${host ? liveControl('rematch', 'Chơi một trận nữa') : '<p>Chờ người dẫn tạo trận mới, hoặc trở về thư viện.</p>'}
      <button class="btn secondary" data-action="exit">${host ? 'Đóng phòng' : 'Rời phòng'}</button></div>
      <div class="review"><h3>Mang kiến thức về nhà</h3>${snapshot.review.map((question, index) => `<div class="review-line">${question.graded===false?'<span class="review-mark neutral">Hoạt động</span>':host ? '<span class="review-mark neutral">Đáp án</span>' : question.correct ? '<span class="review-mark correct">Đúng</span>' : '<span class="review-mark review">Ôn</span>'} ${index + 1}. ${esc(question.text)}<br><small>Đáp án: ${esc(question.correctAnswer)}${question.explanation ? ' · ' + esc(question.explanation) : ''}</small></div>`).join('')}</div>
    </main>`;
  } else {
    body = `<main class="live-lobby"><div class="finish-trophy">${icon('check')}</div><h1>Hẹn gặp ở cuộc vui tiếp theo!</h1><p>${esc(snapshot.closeReason || 'Phòng đã đóng.')}</p><button class="btn" data-action="leave-closed">Về trang chủ</button></main>`;
    clearTimeout(livePoll); saveSession(null);
  }
  app.innerHTML = `<div class="game-shell live-shell ${host ? 'host-shell' : 'player-shell'}">${liveHeader()}${body}</div>`;
  if(typing&&$('#typed-answer')&&!$('#typed-answer').disabled){$('#typed-answer').focus();$('#typed-answer').setSelectionRange?.(selection.start,selection.end);}
  if (screen !== liveScreen) { window.scrollTo?.({ top: 0, behavior: 'instant' }); liveScreen = screen; }
  updateArcadeClock();
  updatePhaseAudio();
  updateLiveClock();
}

function updateLiveClock() {
  if(activeArcade()&&['arcade','finished'].includes(liveRoom.status)){updateArcadeClock();return;}
  if (!liveRoom || !room) return;
  const now = Date.now() + clockOffset;
  if (liveRoom.status === 'countdown') {
    const number = $('#countdown-number');
    const seconds = Math.max(0, Math.ceil((liveRoom.startsAt - now) / 1000));
    if (number) number.textContent = seconds || 'Bắt đầu!';
    countdownAudio(seconds);
  }
  const left = liveRoom.status === 'reveal' ? 0 : Math.max(0, liveRoom.deadline - now);
  const seconds = $('#live-seconds'), bar = $('#live-time-bar');
  if (seconds) { seconds.textContent = Math.ceil(left / 1000); seconds.classList.toggle('urgent', left < 5000); }
  if (bar && liveRoom.question) bar.style.width = left / (liveRoom.question.duration * 10) + '%';
  if (liveRoom.status === 'question' && left === 0) document.querySelectorAll('[data-action="live-answer"]').forEach(button => { button.disabled = true; });
}

function recordLiveHistory() {
  if (!liveRoom.me || history.some(item => item.gameId === liveRoom.gameId)) return;
  history.unshift({
    id: liveRoom.quizId, title: liveRoom.title, gameId: liveRoom.gameId, mode: 'multiplayer',
    score: liveRoom.me.score, correct: liveRoom.me.correct, total: liveRoom.scoredTotal??liveRoom.total, date: new Date().toISOString()
  });
  history = history.slice(0, 50); write('quizzo-history', history); confetti();
}

function askExit() {
  if (!room && !game) return leave();
  modal(`${modalHead(room?.role === 'host' ? 'Đóng phòng chơi?' : 'Rời cuộc vui?')}
    <p>${room?.role === 'host' ? 'Phòng sẽ đóng với tất cả người chơi. Bạn có thể giữ phòng và quay lại trận hiện tại.' : room ? 'Bạn sẽ ngừng tham gia. Các người chơi khác vẫn tiếp tục trận đấu.' : 'Lượt chơi solo đang diễn ra sẽ không được lưu.'}</p>
    <div class="modal-actions"><button class="btn secondary" data-action="close">Chơi tiếp</button><button class="btn danger" data-action="confirm-exit">${room?.role === 'host' ? 'Đóng phòng' : 'Rời trò chơi'}</button></div>`);
}

async function leave() {
  if(typeof homeworkState!=='undefined')homeworkState=null;
  const session = room;
  clearLive(); clearInterval(timer); room = null; liveRoom = null; game = null;
  saveSession(null); closeModal(); page = 'home'; render(); window.scrollTo(0, 0);
  if (session) {
    try { await api(`/api/rooms/${session.pin}/actions`, { action: 'leave' }, session); }
    catch { toast('Chưa báo được thao tác rời phòng tới máy chủ. Phòng sẽ hiển thị bạn ngoại tuyến.'); }
  }
}

async function restoreRoom() {
  let session;
  try { session = JSON.parse(sessionStorage.getItem('quizzo-live-session')); } catch { return false; }
  if (!session?.pin || !session.token) return false;
  try {
    const snapshot = await api(`/api/rooms/${session.pin}/actions`, { action: 'resume' }, session);
    if (snapshot.status === 'closed') { saveSession(null); return false; }
    enterRoom({ session, room: snapshot });
    toast('Đã trở lại phòng ' + session.pin);
    return true;
  } catch (error) {
    if (error.network) {
      room = session;
      app.innerHTML = '<div class="boot-message">Đang tìm lại phòng chơi…<br><button class="btn secondary" data-action="confirm-exit">Về trang chủ</button></div>';
      scheduleLivePoll(1500);
      liveTimer = setInterval(updateLiveClock, 100);
      return true;
    }
    saveSession(null);
    return false;
  }
}

async function copyRoomLink() {
  const input = $('#share-url');
  try { await navigator.clipboard.writeText(input.value); toast('Đã sao chép đường dẫn tham gia.'); }
  catch { input.focus(); input.select(); toast('Đường dẫn đã được chọn. Bạn có thể sao chép thủ công.'); }
}

