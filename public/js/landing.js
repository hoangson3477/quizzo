/* Landing page interactions — Quizzo */

(function () {
  'use strict';

  // FAQ accordion
  const questions = document.querySelectorAll('.faq-question');
  for (const btn of questions) {
    btn.addEventListener('click', function () {
      const expanded = this.getAttribute('aria-expanded') === 'true';
      const targetId = this.getAttribute('aria-controls');
      const target = document.getElementById(targetId);

      // Close all
      for (const other of questions) {
        other.setAttribute('aria-expanded', 'false');
        const id = other.getAttribute('aria-controls');
        if (id) {
          const el = document.getElementById(id);
          if (el) el.hidden = true;
        }
      }

      // Open clicked if it was closed
      if (!expanded && target) {
        this.setAttribute('aria-expanded', 'true');
        target.hidden = false;
      }
    });
  }

  // Mobile menu toggle
  const menuBtn = document.querySelector('.menu-btn');
  const siteNav = document.querySelector('.site-nav');

  if (menuBtn && siteNav) {
    menuBtn.addEventListener('click', function () {
      const open = siteNav.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    // Close menu when clicking a nav link
    const links = siteNav.querySelectorAll('a');
    for (const link of links) {
      link.addEventListener('click', function () {
        siteNav.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      });
    }
  }
})();
