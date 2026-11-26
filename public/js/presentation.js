// Presentation state stays on this device; room rules stay on the server.
let selectedRoomBase = '', cachedQrUrl = '', cachedQrMarkup = '';
let liveAudio = null, audioPhase = '', lastCountdownTick = '';

function roomShareUrl() {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const base = selectedRoomBase || (local && networkAddresses.length ? networkAddresses[0] : location.origin);
  return new URL('/?pin=' + room.pin, base).href;
}

function roomQr(url) {
  if (cachedQrUrl === url) return cachedQrMarkup;
  try {
    const code = qrcode(0, 'M');
    code.addData(url); code.make();
    cachedQrMarkup = `<div class="qr-image" role="img" aria-label="Mã QR tham gia phòng ${room.pin}">${code.createSvgTag({ cellSize: 4, margin: 16, scalable: true })}</div>`;
    cachedQrUrl = url;
    return cachedQrMarkup;
  } catch {
    return '<p class="qr-fallback">Chưa tạo được QR. Dùng đường dẫn hoặc mã PIN để tham gia nhé.</p>';
  }
}

function selectRoomAddress(address) {
  if (!networkAddresses.includes(address)) return;
  selectedRoomBase = address;
  renderLive(true);
}

async function hostSettings(id) {
  if(currentUser&&authProvider==='supabase')try{await loadTeacher();}catch{toast('Chưa tải được danh sách lớp. Bạn vẫn có thể tạo phòng tự do.');}
  const quiz = getQuiz(id);
  if (!quiz) return;
  modal(`${modalHead('Đặt nhịp cho cuộc vui')}
    <p>${esc(quiz.title)} · ${quiz.questions.length} câu hỏi</p>
    ${currentUser&&teacherOwner===currentUser.id&&teacherState?'<label for="teacher-room-class">Lớp học (không bắt buộc)</label><select class="field" id="teacher-room-class"><option value="">Phòng tự do — biệt danh</option>'+teacherState.workspace.classes.filter((_,i)=>teacherPro()||i===0).map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')+'</select><p>Mỗi học sinh nhập mã riêng để kết quả gắn đúng lớp. Bạn cần đăng nhập để lưu báo cáo.</p>':''}
    <div class="hosting-mode-grid">${Object.entries(hostingModes).map(([key,m])=>`<button type="button" class="mode-card ${key==='classic'?'active':''}" data-action="select-mode" data-id="${key}" aria-pressed="${key==='classic'}"><span>${m.icon}</span><strong>${m.name}</strong><small>${m.description}</small></button>`).join('')}</div><input type="hidden" id="hosting-mode" value="classic"><label for="game-duration">Thời lượng cho chế độ tự do</label><select class="field" id="game-duration"><option value="60">1 phút</option><option value="180" selected>3 phút</option><option value="300">5 phút</option><option value="600">10 phút</option></select><p class="sample-note">Chế độ tự do chỉ dùng câu hỏi có chấm điểm; bình chọn, đám mây từ và slide dùng trong Cổ điển.</p><div class="room-settings">
      <label class="setting-row" for="shuffle-questions"><span><strong>Xáo thứ tự câu hỏi</strong><small>Một thứ tự chung cho tất cả người chơi.</small></span><input type="checkbox" id="shuffle-questions"></label>
      <label class="setting-row" for="shuffle-answers"><span><strong>Xáo vị trí đáp án</strong><small>Giữ đúng đáp án khi đổi vị trí.</small></span><input type="checkbox" id="shuffle-answers"></label>
      <label class="setting-row" for="speed-bonus"><span><strong>Thưởng trả lời nhanh</strong><small>Bật: 500–1.000 điểm. Tắt: đúng được 1.000 điểm.</small></span><input type="checkbox" id="speed-bonus" checked></label>
    </div>
    <p class="mode-note">Cài đặt áp dụng cho phòng này. Bộ quiz gốc được giữ nguyên.</p>
    <div class="modal-actions"><button class="btn" data-action="create-room" data-id="${esc(id)}">Tạo phòng ${icon('arrow')}</button></div>`);
}

function roomRuleSummary(settings = {}) {
  if(settings.mode&&settings.mode!=='classic')return `${hostingModes[settings.mode].name} · ${settings.gameDuration/60} phút · Tự trả lời theo nhịp riêng`;
  return `${settings.speedBonus === false ? 'Đúng: 1.000 điểm' : 'Trả lời nhanh, điểm cao'}${settings.shuffleQuestions ? ' · Xáo câu' : ''}${settings.shuffleAnswers ? ' · Xáo đáp án' : ''}`;
}

async function togglePresentation() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (document.documentElement.requestFullscreen && document.fullscreenEnabled !== false) await document.documentElement.requestFullscreen();
    else return toast('Trình duyệt này chưa hỗ trợ toàn màn hình. Bạn vẫn có thể chơi bình thường.');
  } catch { toast('Chưa mở được toàn màn hình. Hãy thử nút toàn màn hình của trình duyệt.'); }
  updateFullscreenLabel();
}

function updateFullscreenLabel() {
  const button = $('#fullscreen-button');
  if (button) {
    button.textContent = document.fullscreenElement ? '↙ Thu nhỏ' : '⛶ Toàn màn hình';
    button.setAttribute('aria-pressed', String(!!document.fullscreenElement));
  }
}
document.addEventListener('fullscreenchange', updateFullscreenLabel);

async function toggleLiveSound() {
  if (sound) { sound = false; updateSoundLabel(); return; }
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) throw new Error();
    if (!liveAudio || liveAudio.state === 'closed') liveAudio = new Context();
    await liveAudio.resume();
    if (liveAudio.state !== 'running') throw new Error();
    sound = true; playLiveTone(660, .1);
  } catch { sound = false; toast('Chưa bật được âm thanh trên trình duyệt này.'); }
  updateSoundLabel();
}

function updateSoundLabel() {
  const button = $('#live-sound-button');
  if (button) {
    button.textContent = sound ? '♫ Âm thanh bật' : '♪ Âm thanh tắt';
    button.setAttribute('aria-pressed', String(sound));
  }
}

function playLiveTone(frequency, duration = .12, delay = 0) {
  if (!sound || liveAudio?.state !== 'running' || document.hidden) return;
  const oscillator = liveAudio.createOscillator(), gain = liveAudio.createGain();
  const at = liveAudio.currentTime + delay;
  oscillator.connect(gain); gain.connect(liveAudio.destination);
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(.045, at + .01);
  gain.gain.exponentialRampToValueAtTime(.001, at + duration);
  oscillator.start(at); oscillator.stop(at + duration + .01);
  oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
}

function updatePhaseAudio() {
  const key = [liveRoom.pin, liveRoom.startsAt, liveRoom.status].join(':');
  if (audioPhase === key) return;
  audioPhase = key;
  if (liveRoom.status === 'question') playLiveTone(880, .18);
  if (liveRoom.status === 'reveal') {
    const correct = room.role === 'host' || liveRoom.myAnswer?.correct;
    playLiveTone(correct ? 660 : 240, .16);
    if (correct) playLiveTone(880, .2, .17);
  }
  if (liveRoom.status === 'finished') [523, 659, 784, 1047].forEach((note, i) => playLiveTone(note, .22, i * .17));
}

function countdownAudio(seconds) {
  const key = liveRoom.startsAt + ':' + seconds;
  if (key !== lastCountdownTick && seconds > 0 && seconds <= 3) {
    lastCountdownTick = key;
    playLiveTone(440 + (3 - seconds) * 110, .09);
  }
}
