/* Quizzo — GSAP ScrollSmoother + ScrollTrigger
   Cấu trúc: <div id="smooth-wrapper"><div id="smooth-content"><div id="app"> … </div></div></div>
   Các phần tử position:fixed (#sidebar-root, #modal-root, #toast, #scroll-progress) nằm NGOÀI wrapper,
   vì transform của #smooth-content sẽ biến mọi phần tử fixed bên trong thành "absolute".

   Nguyên tắc:
   - Chỉ có tối đa MỘT instance ScrollSmoother. Nó chỉ chạy khi màn hình hiện tại là dashboard (.app-shell),
     và tự hủy (kill → trả lại cuộn native) ở màn chơi / editor / phòng (.game-shell hoặc không có .app-shell).
   - Cảm ứng (pointer: coarse) và prefers-reduced-motion: giữ cuộn native, không tạo ScrollSmoother.
   - Thiếu GSAP / ScrollSmoother: file này thoát sớm, trang cuộn native như bình thường.
   - Mỗi lần render() gọi quizzoScroll.sync(): hiệu ứng cũ được revert, hiệu ứng mới được dựng lại, rồi refresh. */
(function () {
  'use strict';
  const { gsap, ScrollTrigger, ScrollSmoother } = window;
  if (!gsap || !ScrollTrigger || !ScrollSmoother) return;
  gsap.registerPlugin(ScrollTrigger, ScrollSmoother);
  ScrollTrigger.config({ ignoreMobileResize: true });

  const root = document.documentElement;
  const wrapper = document.querySelector('#smooth-wrapper');
  const content = document.querySelector('#smooth-content');
  const appEl = document.querySelector('#app');
  if (!wrapper || !content || !appEl) return;

  const mqReduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mqTouch = matchMedia('(pointer: coarse)');

  let smoother = null;   // instance duy nhất
  let ctx = null;        // gsap.context chứa hiệu ứng của lần render hiện tại
  let raf = 0, wantReveal = false, lastPage = null, revealedOnce = false;

  /* ---- Bảo đảm các phần tử fixed nằm ngoài wrapper, và không bị trùng #sidebar-root ---- */
  function keepFixedOutside() {
    ['#sidebar-root', '#modal-root', '#toast', '#scroll-progress'].forEach(sel => {
      const all = [...document.querySelectorAll(sel)];
      all.forEach(el => { if (wrapper.contains(el)) wrapper.before(el); });
    });
    const sidebars = document.querySelectorAll('#sidebar-root');
    if (sidebars.length > 1) [...sidebars].slice(1).forEach(el => { if (!el.children.length) el.remove(); });
  }

  /* ---- Có nên dùng smooth scroll ở màn hình hiện tại? ---- */
  const canSmooth = () =>
    !mqReduce.matches && !mqTouch.matches &&
    !!appEl.querySelector('.app-shell') && !appEl.querySelector('.game-shell');

  function start() {
    if (smoother) return;
    smoother = ScrollSmoother.create({
      wrapper, content,
      smooth: 1.2,
      effects: true,        // đọc data-speed / data-lag
      smoothTouch: false,   // cảm ứng giữ cuộn tự nhiên
      ignoreMobileResize: true
    });
    root.classList.add('is-smooth');
    window.quizzoSmooth = smoother;
    modalWatch();
  }

  function stop() {
    if (!smoother) return;
    smoother.kill();        // trả wrapper/content về trạng thái native
    smoother = null;
    window.quizzoSmooth = null;
    root.classList.remove('is-smooth');
  }

  /* ---- Modal nằm ngoài wrapper: khi mở thì tạm dừng cuộn trang ---- */
  const modalRoot = document.querySelector('#modal-root');
  function modalWatch() { if (smoother && modalRoot) smoother.paused(!!modalRoot.firstElementChild); }
  if (modalRoot) new MutationObserver(modalWatch).observe(modalRoot, { childList: true });

  /* ---- Thanh tiến trình cuộn (fixed, ngoài wrapper), đồng bộ bằng ScrollTrigger ---- */
  const bar = document.querySelector('#scroll-progress');
  if (bar) {
    ScrollTrigger.create({
      start: 0, end: 'max',
      onUpdate: self => {
        gsap.set(bar, { scaleX: self.progress });
        bar.classList.toggle('on', self.scroll() > 12 && !!appEl.querySelector('.app-shell'));
      }
    });
  }

  /* ---- Hiệu ứng theo từng lần render (revert được, không rò rỉ) ---- */
  function build(reveal) {
    ctx?.revert();
    ctx = null;
    if (smoother) {
      // data-speed / data-lag của DOM mới; hiệu ứng của phần tử đã bị gỡ khỏi DOM thì hủy
      smoother.effects().forEach(st => { if (!st.trigger?.isConnected) st.kill(); });
      smoother.effects('#app [data-speed], #app [data-lag]');
    }
    if (mqReduce.matches) return;

    ctx = gsap.context(() => {
      // 1) Thẻ quiz và thẻ Teacher hiện ra theo lô khi cuộn tới (chỉ khi vừa chuyển trang)
      if (reveal) {
        const batch = (selector) => {
          const items = gsap.utils.toArray(selector);
          if (!items.length) return;
          gsap.set(items, { autoAlpha: 0, y: 28 });
          ScrollTrigger.batch(items, {
            start: 'top 94%', once: true,
            onEnter: els => gsap.to(els, {
              autoAlpha: 1, y: 0, duration: 0.85, ease: 'power3.out', stagger: 0.08, overwrite: true,
              onComplete: () => gsap.set(els, { clearProps: 'opacity,visibility,transform' })
            })
          });
          // Phòng hờ: nếu vì lý do nào đó phần tử vẫn ẩn sau 2s, hiện lại để không mất nội dung
          gsap.delayedCall(2, () => items.forEach(el => {
            if (el.isConnected && getComputedStyle(el).visibility === 'hidden') gsap.set(el, { clearProps: 'opacity,visibility,transform' });
          }));
        };
        batch('#app .quiz-card');
        batch('#app .teacher-card');
        batch('#app .stat');
      }

      // 2) Thanh hạn mức Teacher chạy đầy khi vào khung nhìn
      gsap.utils.toArray('#app .teacher-meter > i').forEach(fill => {
        const to = parseFloat(getComputedStyle(fill).getPropertyValue('--fill')) || 0;
        gsap.fromTo(fill, { scaleX: 0 }, {
          scaleX: to, duration: 1.1, ease: 'power3.out', delay: 0.1,
          scrollTrigger: { trigger: fill, start: 'top 92%', once: true },
          onComplete: () => gsap.set(fill, { clearProps: 'transform' })
        });
      });

      // 3a) Hero: chữ trôi lên chậm hơn, thẻ câu hỏi nghiêng nhẹ và nhấc lên khi cuộn qua (scrub theo tiến trình cuộn)
      const hero = document.querySelector('#app .hero');
      if (hero) {
        const scrub = { trigger: hero, start: 'top 15%', end: 'bottom top', scrub: 0.6 };
        gsap.to('#app .hero-copy', { y: -48, ease: 'none', scrollTrigger: scrub });
        gsap.to('#app .table-card:not(.back)', { y: -34, rotate: -3, ease: 'none', scrollTrigger: { ...scrub } });
        gsap.to('#app .score-strip', { y: 18, ease: 'none', scrollTrigger: { ...scrub } });
      }

      // 3b) Khi không có ScrollSmoother (cảm ứng) vẫn tạo parallax bằng scrub để giữ cùng cảm giác.
      //    Khi không có ScrollSmoother (cảm ứng) vẫn dùng scrub để giữ cùng cảm giác.
      if (!smoother) {
        gsap.utils.toArray('#app [data-speed]').forEach(el => {
          const k = (parseFloat(String(el.dataset.speed).replace(/[^0-9.\-]/g, '')) || 1) - 1;
          if (Math.abs(k) < 0.01) return;
          gsap.fromTo(el, { yPercent: -k * 18 }, {
            yPercent: k * 18, ease: 'none',
            scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true }
          });
        });
      }
    }, appEl);
  }

  /* ---- Điểm vào duy nhất cho mọi lần render ---- */
  function run() {
    raf = 0;
    keepFixedOutside();
    canSmooth() ? start() : stop();

    const current = typeof page !== 'undefined' ? page : null;
    if (lastPage !== null && current !== lastPage) {
      smoother ? smoother.scrollTo(0, false) : window.scrollTo({ top: 0, behavior: 'instant' });
    }
    lastPage = current;
    if (!revealedOnce && appEl.querySelector('.quiz-card, .teacher-card, .stat')) { wantReveal = true; revealedOnce = true; }

    build(wantReveal);
    wantReveal = false;
    ScrollTrigger.refresh();
  }

  function sync(opts = {}) {
    wantReveal = wantReveal || !!opts.reveal;
    if (!raf) raf = requestAnimationFrame(() => requestAnimationFrame(run)); // sau khi DOM mới đã layout
  }

  // Nội dung động (tìm kiếm, lọc) không cần dựng lại hiệu ứng, chỉ cần cập nhật số đo
  let refreshTimer = 0;
  function refresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => ScrollTrigger.refresh(), 80);
  }

  window.quizzoScroll = { sync, refresh, get smoother() { return smoother; } };

  /* ---- Tự theo dõi mọi thay đổi màn hình do app.js/solo.js/editor.js (không cần sửa các file đó) ---- */
  new MutationObserver(() => sync()).observe(appEl, { childList: true });
  [mqReduce, mqTouch].forEach(mq => mq.addEventListener?.('change', () => sync()));
  document.fonts?.ready.then(refresh);
  window.addEventListener('load', refresh);
  sync();
})();
