(() => {
  'use strict';

  const flow = document.querySelector('.hero-flow');
  if (!flow) return;
  const buttons = [...flow.querySelectorAll('button')];
  const panels = buttons.map(button => document.getElementById(button.getAttribute('aria-describedby')));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let active = 0;
  let timer;
  let hovering = false;

  function select(index) {
    active = index;
    buttons.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === index));
      panels[i].hidden = i !== index;
    });
  }

  function schedule() {
    clearTimeout(timer);
    if (reducedMotion.matches || document.hidden || hovering || flow.contains(document.activeElement)) return;
    timer = setTimeout(() => {
      select((active + 1) % buttons.length);
      schedule();
    }, 4000);
  }

  buttons.forEach((button, index) => {
    button.addEventListener('pointerenter', event => {
      if (event.pointerType === 'touch') return;
      hovering = true;
      select(index);
      schedule();
    });
    button.addEventListener('pointerleave', () => {
      hovering = false;
      schedule();
    });
    button.addEventListener('focus', () => { select(index); schedule(); });
    button.addEventListener('click', () => { select(index); schedule(); });
  });
  flow.addEventListener('focusout', () => setTimeout(schedule, 0));
  document.addEventListener('visibilitychange', schedule);
  reducedMotion.addEventListener('change', schedule);
  schedule();
})();
