async function handleAction(button) {
  const action = button.dataset.action, id = button.dataset.id;
  switch (action) {
    case 'close': closeModal(); break;
    case 'home': if (room || game?.selected === null) askExit(); else await leave(); break;
    case 'exit': askExit(); break;
    case 'confirm-exit': case 'leave-closed': await leave(); break;
    case 'nav': page = id; category = 'Tất cả'; search = ''; render(); break;
    case 'detail': detail(id); break;
    case 'save':
      saved = saved.includes(id) ? saved.filter(value => value !== id) : [...saved, id];
      write('quizzo-saved', saved); render(); toast(saved.includes(id) ? 'Đã thêm vào thư viện' : 'Đã bỏ lưu bộ quiz'); break;
    case 'category':
      category = id;
      document.querySelectorAll('.chip').forEach(chip => chip.classList.toggle('active', chip.dataset.id === id));
      renderCards(); break;
    case 'view-all':
      page = 'discover'; category = 'Tất cả'; render(); $('#quiz-grid').scrollIntoView({ behavior: 'smooth', block: 'center' }); break;
    case 'random': detail(quizzes[Math.floor(Math.random() * quizzes.length)]?.id); break;
    case 'play': await startGame(id); break;
    case 'answer': answer(Number(id)); break;
    case 'next':
      if (!game || game.selected === null) break;
      game.index++;
      if (game.index < game.quiz.questions.length) showQuestion(); else finish();
      break;
    case 'sound':
      sound = !sound; button.textContent = sound ? '♫ Âm thanh bật' : '♪ Âm thanh tắt'; beep(true); break;
    case 'create': createQuiz(); break;
    case 'edit': closeModal(); createQuiz(id); break;
    case 'delete': deleteQuiz(id); break;
    case 'confirm-delete': confirmDeleteQuiz(id); break;
    case 'add-question':
      collectDraft();
      if (draft.questions.length >= 30) return toast('Tối đa 30 câu hỏi cho mỗi bộ quiz.');
      draft.questions.push(emptyQuestion()); renderEditor(); $('.modal').scrollTop = $('.modal').scrollHeight; break;
    case 'remove-question': collectDraft(); draft.questions.splice(Number(id), 1); renderEditor(); break;
    case 'move-question': changeQuestion(Number(id), Number(button.dataset.direction)); break;
    case 'join': joinDialog(); break;
    case 'join-pin': {
      const pin = $('#home-pin').value;
      if (!/^\d{6}$/.test(pin)) return toast('Nhập mã PIN gồm 6 chữ số nhé.');
      joinDialog(pin); break;
    }
    case 'host': hostSettings(id); break;
    case 'create-room': await host(id); break;
    case 'fullscreen': await togglePresentation(); break;
    case 'live-sound': await toggleLiveSound(); break;
    case 'live-answer': if (!liveRoom?.myAnswer && !connectionLost) await liveAction('answer', { choice: Number(id) }); break;
    case 'live-control': await liveAction(id); break;
    case 'kick': await liveAction('kick', { playerId: id }); break;
    case 'copy-link': await copyRoomLink(); break;
    case 'select-address': selectRoomAddress(id); break;
    case 'retry-init': await initialize(); break;
    case 'notifications': toast('Phòng chơi nhiều thiết bị đã sẵn sàng. Tạo một phòng và mời bạn bè nhé!'); break;
    case 'help':
      modal(`${modalHead('Sẵn sàng khám phá?')}
        <p><strong>Chơi solo</strong><br>Chọn bộ quiz rồi bấm “Chơi một mình”. Đúng và nhanh nhận tối đa 1.000 điểm mỗi câu.</p>
        <p><strong>Chơi cùng nhau</strong><br>Máy tính chọn “Tạo phòng”. Điện thoại mở đường dẫn trong phòng chờ và nhập biệt danh. Người dẫn điều khiển bắt đầu, công bố kết quả và chuyển câu.</p>
        <p><strong>Chạy local</strong><br>Các thiết bị cần cùng Wi-Fi. Dùng địa chỉ mạng hiển thị trong phòng chờ; localhost chỉ mở được trên máy chủ. Nếu Windows hỏi quyền mạng, chọn mạng riêng bạn đang dùng.</p>
        <p><strong>Mất kết nối</strong><br>Ứng dụng tự thử kết nối lại. Tải lại đúng tab để trở lại phiên đang chơi. Phòng tồn tại tối đa 4 giờ và được giữ khi khởi động lại máy chủ.</p>
        <p><strong>Quiz của bạn</strong><br>Có thể sửa, xóa, đổi vị trí câu hỏi, thêm địa chỉ ảnh và chỉnh thời gian từ 5 đến 120 giây. Quiz tự tạo lưu tại trình duyệt này.</p>`); break;
    case 'privacy':
      modal(`${modalHead('Dữ liệu của bạn')}
        <p>Bộ quiz tự tạo, bộ quiz đã lưu và lịch sử nằm trong bộ nhớ trình duyệt của bạn. Chưa có tài khoản hoặc đồng bộ thư viện giữa thiết bị.</p>
        <p>Khi tạo phòng, bộ câu hỏi được gửi đến máy chủ. Biệt danh, đáp án và điểm được lưu cùng phòng. Khi chạy local, dữ liệu phòng nằm trong cơ sở dữ liệu trên máy chủ của bạn. Phòng có thời hạn 4 giờ.</p>
        <p>Phiên tham gia được giữ riêng trong từng tab. Đóng tab có thể làm mất quyền khôi phục phiên đó. Phông chữ được tải từ Google Fonts; ảnh bạn thêm được tải từ địa chỉ ảnh tương ứng.</p>`); break;
    case 'about':
      modal(`${modalHead('Một chút tò mò. Vô vàn niềm vui.')}
        <p>Quizzo là trải nghiệm quiz tiếng Việt lấy cảm hứng từ việc học qua trò chơi, có chơi solo và phòng nhiều người do máy chủ điều khiển.</p>
        <p>Năm bộ quiz có sẵn là nội dung mẫu. Tên tác giả là minh họa; lịch sử của bạn và điểm trong phòng là dữ liệu chơi thực tế.</p>
        <p>Đây là sản phẩm độc lập, không liên kết với Kahoot.</p>`); break;
  }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  if (button.tagName === 'A') event.preventDefault();
  // Nested controls on a card must not trigger the card's detail action as well.
  try { await handleAction(button); } catch (error) { toast(error.message || 'Có lỗi xảy ra. Hãy thử lại.'); }
});

document.addEventListener('input', event => {
  if (event.target.id === 'search-input') { search = event.target.value; renderCards(); }
  if (['home-pin', 'join-pin'].includes(event.target.id)) event.target.value = event.target.value.replace(/\D/g, '');
});

document.addEventListener('submit', async event => {
  if (!['editor-form', 'join-form', 'pin-form'].includes(event.target.id)) return;
  event.preventDefault();
  try {
    if (event.target.id === 'editor-form') saveQuiz();
    else if (event.target.id === 'join-form') await joinRoom();
    else joinDialog($('#home-pin').value);
  } catch (error) { toast(error.message); }
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && modalRoot.innerHTML) { closeModal(); return; }
  if (modalRoot.innerHTML) {
    if (event.key === 'Tab') {
      const elements = [...modalRoot.querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')];
      if (event.shiftKey && document.activeElement === elements[0]) { event.preventDefault(); elements.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === elements.at(-1)) { event.preventDefault(); elements[0].focus(); }
    }
    return;
  }
  if (event.target.matches('input,textarea,select')) return;
  if (/^[1-4]$/.test(event.key)) {
    if (room && liveRoom?.status === 'question' && room.role === 'player' && !liveRoom.myAnswer && !connectionLost) {
      liveAction('answer', { choice: Number(event.key) - 1 }).catch(error => toast(error.message));
    } else if (game && game.selected === null) answer(Number(event.key) - 1);
  }
  if (event.target.matches('.quiz-card') && ['Enter', ' '].includes(event.key)) { event.preventDefault(); detail(event.target.dataset.id); }
});

async function initialize() {
  try {
    const [catalog, health] = await Promise.all([api('/api/quizzes', undefined, null), api('/api/health', undefined, null)]);
    quizzes = catalog; networkAddresses = health.network || [];
    if (await restoreRoom()) return;
    render();
    const pin = new URL(location.href).searchParams.get('pin');
    if (/^\d{6}$/.test(pin || '')) joinDialog(pin);
  } catch (error) {
    app.innerHTML = `<div class="boot-message"><strong>Chưa kết nối được Quizzo</strong><span>${esc(error.message)}</span><button class="btn" data-action="retry-init">Kết nối lại</button><small>Chạy npm run dev trong thư mục quizzo rồi mở http://localhost:4173</small></div>`;
  }
}

initialize();
