function beep(correct) {
  if (!sound) return;
  try {
    const context = new AudioContext(), oscillator = context.createOscillator(), gain = context.createGain();
    oscillator.connect(gain); gain.connect(context.destination);
    oscillator.frequency.value = correct ? 660 : 200; gain.gain.value = 0.04;
    oscillator.start(); oscillator.stop(context.currentTime + 0.15);
    oscillator.onended = () => context.close();
  } catch { /* Sound is optional if the browser blocks audio. */ }
}

function gameHeader(label) {
  return `<header class="game-header">${brand()}<span class="game-label">${esc(label)}</span>
    <div style="display:flex;gap:10px"><button class="sound-btn" data-action="sound">${sound ? '♫ Âm thanh bật' : '♪ Âm thanh tắt'}</button>
    <button class="btn secondary" data-action="exit">${icon('close')}Thoát</button></div></header>`;
}

async function startGame(id) {
  let quiz = getQuiz(id);
  if (!quiz) return toast('Không tìm thấy bộ câu hỏi này.');
  if (quiz.serverStored) { quiz = await fullQuiz(id); if (quiz.status !== 'ready') return toast('Hoàn thiện quiz và lưu ở trạng thái sẵn sàng trước khi chơi.'); }
  if (!custom.some(item => item.id === id)) quiz = await api('/api/quizzes/' + encodeURIComponent(id) + '/practice', undefined, null);
  closeModal();
  game = { quiz, index: 0, score: 0, correct: 0, answers: [], selected: null, finished: false };
  showQuestion();
}

function showQuestion() {
  clearInterval(timer);
  game.selected = null;
  const question = game.quiz.questions[game.index];
  game.duration = (question.duration || 20) * 1000;
  game.deadline = Date.now() + game.duration;
  app.innerHTML = `<div class="game-shell">${gameHeader(game.quiz.title)}<main class="game-main">
    <div class="game-meta"><span>CÂU HỎI ${game.index + 1} / ${game.quiz.questions.length}</span>
      <div class="timer" id="timer">${question.duration || 20}</div><strong id="score">⚡ ${game.score.toLocaleString('vi-VN')} điểm</strong></div>
    <div class="game-progress"><span id="time-bar" style="width:100%"></span></div>
    <h1 class="game-question">${esc(question.text)}</h1>
    ${question.image ? `<img class="question-image" src="${esc(question.image)}" alt="Hình minh họa câu hỏi" referrerpolicy="no-referrer">` : `<div class="game-illustration">${esc(game.quiz.emoji)}</div>`}
    <div class="answers">${question.answers.map((answer, index) => `<button class="answer" data-action="answer" data-id="${index}">
      <span class="shape">${['▲', '◆', '●', '■'][index]}</span>${esc(answer)}<kbd>${index + 1}</kbd></button>`).join('')}</div>
    <div id="feedback" class="feedback" aria-live="polite"></div>
    <p class="game-hint">Chọn đáp án hoặc nhấn phím 1–4 · Trả lời càng nhanh, điểm càng cao</p>
  </main></div>`;
  timer = setInterval(() => {
    if (!game) return;
    const left = Math.max(0, game.deadline - Date.now());
    $('#timer').textContent = Math.ceil(left / 1000);
    $('#time-bar').style.width = left / game.duration * 100 + '%';
    if (!left) answer(-1);
  }, 100);
}

function answer(index) {
  if (!game || game.selected !== null || game.finished) return;
  clearInterval(timer);
  // Practice mode follows the same deadline rule even when a background tab's timer is throttled.
  if (Date.now() >= game.deadline) index = -1;
  game.selected = index;
  const question = game.quiz.questions[game.index], correct = index === question.correct;
  const points = correct ? Math.round(500 + 500 * Math.max(0, game.deadline - Date.now()) / game.duration) : 0;
  game.score += points;
  if (correct) game.correct++;
  game.answers.push({ index, correct, points }); beep(correct);
  document.querySelectorAll('.answer').forEach((button, option) => {
    button.disabled = true; button.classList.add(option === question.correct ? 'correct' : 'dim');
  });
  $('#score').textContent = `⚡ ${game.score.toLocaleString('vi-VN')} điểm`;
  $('#feedback').innerHTML = `<h3>${correct ? '🎉 Chính xác! +' + points + ' điểm' : index === -1 ? '⏰ Hết thời gian!' : '🌱 Thêm một điều mới được học!'}</h3>
    <p>${esc(question.explanation || 'Đáp án đúng: ' + question.answers[question.correct])}</p>
    <button class="btn" data-action="next">${game.index === game.quiz.questions.length - 1 ? 'Xem kết quả' : 'Câu tiếp theo'} ${icon('arrow')}</button>`;
}

function finish() {
  if (!game || game.finished) return;
  game.finished = true; clearInterval(timer);
  history.unshift({ id: game.quiz.id, title: game.quiz.title, score: game.score, correct: game.correct, total: game.quiz.questions.length, date: new Date().toISOString() });
  history = history.slice(0, 50); write('quizzo-history', history);
  app.innerHTML = `<div class="game-shell">${gameHeader('KẾT QUẢ THỬ THÁCH')}<main class="result">
    <div class="trophy">${game.correct / game.quiz.questions.length >= 0.6 ? '🏆' : '🌟'}</div>
    <h1>${game.correct === game.quiz.questions.length ? 'Bạn là bậc thầy tri thức!' : 'Một hành trình thật tuyệt!'}</h1>
    <p>Bạn đã hoàn thành “${esc(game.quiz.title)}”</p>
    <div class="stats"><div class="stat"><strong>${game.score.toLocaleString('vi-VN')}</strong><small>Tổng điểm</small></div>
      <div class="stat"><strong>${game.correct}/${game.quiz.questions.length}</strong><small>Câu trả lời đúng</small></div>
      <div class="stat"><strong>${Math.round(game.correct / game.quiz.questions.length * 100)}%</strong><small>Độ chính xác</small></div></div>
    <div class="modal-actions"><button class="btn secondary" data-action="home">Về trang chủ</button><button class="btn" data-action="play" data-id="${esc(game.quiz.id)}">Chơi lại lần nữa ${icon('arrow')}</button></div>
    <div class="review"><h3>Mang kiến thức về nhà 📚</h3>${game.quiz.questions.map((question, index) => `<div class="review-line">${game.answers[index].correct ? '✅' : '🌱'} ${index + 1}. ${esc(question.text)}<br><small>Đáp án đúng: ${esc(question.answers[question.correct])}</small></div>`).join('')}</div>
  </main></div>`;
  confetti();
}

function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let index = 0; index < 32; index++) {
    const element = document.createElement('i'); element.className = 'confetti';
    element.style.cssText = `left:${Math.random() * 100}%;background:${['#9b77f0', '#ffcd67', '#6ccab0', '#ee86a3'][index % 4]};animation-delay:${Math.random()}s`;
    document.body.append(element); setTimeout(() => element.remove(), 5000);
  }
}
