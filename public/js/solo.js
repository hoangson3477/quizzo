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
    <div style="display:flex;gap:10px"><button class="sound-btn" data-action="sound">${sound ? 'Âm thanh bật' : 'Âm thanh tắt'}</button>
    <button class="btn secondary" data-action="exit">${icon('close')}Thoát</button></div></header>`;
}

async function startGame(id) {
  if(typeof homeworkState!=='undefined')homeworkState=null;
  let quiz = getQuiz(id);
  if (!quiz) return toast('Không tìm thấy bộ câu hỏi này.');
  if (quiz.serverStored) { quiz = await fullQuiz(id); if (quiz.status !== 'ready') return toast('Hoàn thiện quiz và lưu ở trạng thái sẵn sàng trước khi chơi.'); }
  if (!custom.some(item => item.id === id)) quiz = await api('/api/quizzes/' + encodeURIComponent(id) + '/practice', undefined, null);
  closeModal();
  game = { quiz, scoredTotal:quiz.questions.filter(QuizzoQuestions.isGraded).length, index: 0, score: 0, correct: 0, answers: [], selected: null, finished: false };
  showQuestion();
}

function showQuestion() {
  clearInterval(timer);
  game.selected = null;
  const question = game.quiz.questions[game.index];
  prepareAnswerDraft('solo:'+game.quiz.id+':'+game.index);
  game.duration = (question.duration || 20) * 1000;
  game.deadline = Date.now() + game.duration;
  app.innerHTML = `<div class="game-shell">${gameHeader(game.quiz.title)}<main class="game-main">
    <div class="game-meta"><span>Câu hỏi ${game.index + 1} / ${game.quiz.questions.length}</span>
      <div class="timer" id="timer">${question.duration || 20}</div><strong id="score">${game.score.toLocaleString('vi-VN')} điểm</strong></div>
    <div class="game-progress"><span id="time-bar" style="width:100%"></span></div>
    <h1 class="game-question">${esc(question.text)}</h1>
    ${question.image&&question.type!=='pin' ? `<img class="question-image" src="${esc(question.image)}" alt="Hình minh họa câu hỏi" referrerpolicy="no-referrer">` : `<div class="game-illustration">${esc(game.quiz.emoji)}</div>`}
    <div class="question-kind">${QuizzoQuestions.labels[QuizzoQuestions.typeOf(question)]}</div>${questionControls(question)}
    <div id="feedback" class="feedback" aria-live="polite"></div>
    <p class="game-hint">${questionInstruction(question)}${QuizzoQuestions.isGraded(question)?' · Trả lời càng nhanh, điểm càng cao':' · Không chấm điểm'}</p>
  </main></div>`;
  timer = setInterval(() => {
    if (!game) return;
    const left = Math.max(0, game.deadline - Date.now());
    $('#timer').textContent = Math.ceil(left / 1000);
    $('#time-bar').style.width = left / game.duration * 100 + '%';
    if (!left) answer(-1);
  }, 100);
  if (window.quizzoSmooth) window.quizzoSmooth.scrollTo(0, false); else if (window.scrollTo) window.scrollTo(0, 0);
}

function answer(index) {
  if(typeof homeworkState!=='undefined'&&homeworkState?.active)return homeworkAnswer(index);
  answerSoloSubmission({choice:index},index===-1);
}
function answerSoloSubmission(input,timeout=false) {
  if (!game || game.selected !== null || game.finished) return;
  // Practice mode follows the same deadline rule even when a background tab's timer is throttled.
  if (Date.now() >= game.deadline) timeout=true;
  const question = game.quiz.questions[game.index];
  if(!timeout)input=QuizzoQuestions.submission(question,input);
  clearInterval(timer);
  const index=timeout?-1:input.choice??null;
  game.selected=timeout?-1:input;
  const graded=QuizzoQuestions.isGraded(question),correct=graded?(!timeout&&QuizzoQuestions.isCorrect(question,input)):null;
  const points = correct ? Math.round(500 + 500 * Math.max(0, game.deadline - Date.now()) / game.duration) : 0;
  game.score += points;
  if (correct) game.correct++;
  game.answers.push({ index, correct, points,graded,answer:timeout?null:input }); beep(correct);
  document.querySelectorAll('.answer').forEach((button, option) => {
    button.disabled = true; if(graded)button.classList.add(QuizzoQuestions.correctIndices(question).includes(option) ? 'correct' : 'dim');
  });
  document.querySelectorAll('#answer-controls input,#answer-controls button').forEach(node=>node.disabled=true);
  if(['puzzle','slider','pin'].includes(question.type))$('#answer-controls').outerHTML=questionControls(question,{disabled:true,revealed:true,answer:timeout?null:input});
  $('#score').textContent = `${game.score.toLocaleString('vi-VN')} điểm`;
  $('#feedback').innerHTML = `<h3>${!graded?'Đã ghi nhận · Không chấm điểm':correct ? 'Chính xác! +' + points + ' điểm' : index === -1 ? 'Hết thời gian!' : 'Thêm một điều mới được học!'}</h3>
    <p>${esc(question.explanation || (graded?'Đáp án đúng: '+QuizzoQuestions.answerLabel(question):'Cảm ơn bạn đã tham gia hoạt động.'))}</p>
    <button class="btn" data-action="next">${game.index === game.quiz.questions.length - 1 ? 'Xem kết quả' : 'Câu tiếp theo'} ${icon('arrow')}</button>`;
}

function finish() {
  if (!game || game.finished) return;
  game.finished = true; clearInterval(timer);
  history.unshift({ id: game.quiz.id, title: game.quiz.title, score: game.score, correct: game.correct, total: game.scoredTotal, activities:game.quiz.questions.length-game.scoredTotal, date: new Date().toISOString() });
  history = history.slice(0, 50); write('quizzo-history', history);
  app.innerHTML = `<div class="game-shell">${gameHeader('Kết quả thử thách')}<main class="result">
    <div class="trophy">${game.scoredTotal>0&&game.correct / game.scoredTotal >= 0.6 ? icon('trophy') : icon('bolt')}</div>
    <h1>${game.scoredTotal>0&&game.correct === game.scoredTotal ? 'Bạn là bậc thầy tri thức!' : 'Một hành trình thật tuyệt!'}</h1>
    <p>Bạn đã hoàn thành “${esc(game.quiz.title)}”</p>
    <div class="stats"><div class="stat"><strong>${game.score.toLocaleString('vi-VN')}</strong><small>Tổng điểm</small></div>
      <div class="stat"><strong>${game.scoredTotal?game.correct+'/'+game.scoredTotal:game.quiz.questions.length}</strong><small>${game.scoredTotal?'Câu trả lời đúng':'Hoạt động đã hoàn thành'}</small></div>
      <div class="stat"><strong>${game.scoredTotal?Math.round(game.correct / game.scoredTotal * 100)+'%':'—'}</strong><small>Độ chính xác</small></div></div>
    <div class="modal-actions"><button class="btn secondary" data-action="home">Về trang chủ</button><button class="btn" data-action="play" data-id="${esc(game.quiz.id)}">Chơi lại lần nữa ${icon('arrow')}</button></div>
    <div class="review"><h3>Mang kiến thức về nhà</h3>${game.quiz.questions.map((question, index) => `<div class="review-line">${game.answers[index].graded===false?'<span class="review-mark neutral">Hoạt động</span>':game.answers[index].correct ? '<span class="review-mark correct">Đúng</span>' : '<span class="review-mark review">Ôn</span>'} ${index + 1}. ${esc(question.text)}<br><small>${QuizzoQuestions.isGraded(question)?'Đáp án đúng: ':''}${esc(QuizzoQuestions.answerLabel(question))}</small></div>`).join('')}</div>
  </main></div>`;
  confetti();
  if (window.quizzoSmooth) window.quizzoSmooth.scrollTo(0, false); else if (window.scrollTo) window.scrollTo(0, 0);
}

function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let index = 0; index < 32; index++) {
    const element = document.createElement('i'); element.className = 'confetti';
    element.style.cssText = `left:${Math.random() * 100}%;background:${['#9b77f0', '#ffcd67', '#6ccab0', '#ee86a3'][index % 4]};animation-delay:${Math.random()}s`;
    document.body.append(element); setTimeout(() => element.remove(), 5000);
  }
}
