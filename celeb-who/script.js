(() => {
  'use strict';

  const deckEl = document.getElementById('deck');
  const slidesEl = document.getElementById('slides');
  const prevBtn = document.getElementById('prev');
  const nextBtn = document.getElementById('next');
  const progressBar = document.getElementById('progress-bar');
  const statusEl = document.getElementById('status');

  const SLIDE_DURATION = 420;
  const SLIDE_EASE = 'cubic-bezier(0.26, 0.86, 0.44, 0.985)';
  const SPRING_DURATION = 260;
  const SPRING_EASE = 'cubic-bezier(0.22, 0.61, 0.36, 1)';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let deck = []; // Person cards in current shuffled order.
  let slideEls = []; // Person slides followed by the final "Play Again" slide.
  let current = 0;
  let animating = false;
  let drag = null;
  let suppressClick = false;

  /** Fisher-Yates shuffle (in place). */
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const parsePeople = (rows) =>
    rows.map((row) => {
      const sep = row.indexOf('|');
      if (sep === -1) return { name: row, img: '' };
      return { name: row.slice(0, sep), img: row.slice(sep + 1) };
    });

  /* Slide construction ---------------------------------------------- */

  function makePersonSlide(person) {
    const slide = document.createElement('article');
    slide.className = 'slide person';

    const wrap = document.createElement('div');
    wrap.className = 'photo-wrap';

    const fallback = document.createElement('span');
    fallback.className = 'photo-fallback';
    fallback.setAttribute('aria-hidden', 'true');
    fallback.textContent = '👤';

    const img = document.createElement('img');
    img.className = 'photo';
    img.alt = 'Mystery celebrity';
    img.draggable = false;
    img.decoding = 'async';
    img.dataset.src = person.img;
    img.addEventListener('load', () => {
      fitPhoto(img);
      img.classList.add('loaded');
    });
    img.addEventListener('error', () => wrap.classList.add('error'));

    wrap.append(fallback, img);

    const area = document.createElement('div');
    area.className = 'name-area';

    const nameBtn = document.createElement('button');
    nameBtn.type = 'button';
    nameBtn.className = 'name';
    nameBtn.setAttribute('aria-label', 'Reveal name');

    const nameText = document.createElement('span');
    nameText.className = 'name-text';
    nameText.textContent = person.name;
    nameBtn.append(nameText);
    nameBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      revealSlide(slide);
    });

    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Tap to reveal';

    area.append(nameBtn, hint);

    const card = document.createElement('div');
    card.className = 'card';
    card.append(wrap, area);
    card.addEventListener('click', () => revealSlide(slide));

    slide.append(card);
    return slide;
  }

  const nameMeasurer = document.createElement('span');
  nameMeasurer.className = 'name-measure';
  nameMeasurer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(nameMeasurer);

  /**
   * Size each image to its actual contain-fit box so rounded corners clip
   * the photo itself, even when its aspect ratio differs from the frame.
   */
  function fitPhoto(img) {
    const wrap = img.closest('.photo-wrap');
    if (!wrap || !img.naturalWidth || !img.naturalHeight) return;

    const width = wrap.clientWidth;
    const height = wrap.clientHeight;
    if (!width || !height) return;

    const scale = Math.min(width / img.naturalWidth, height / img.naturalHeight);
    img.style.width = `${img.naturalWidth * scale}px`;
    img.style.height = `${img.naturalHeight * scale}px`;
  }

  function fitPhotos() {
    slideEls.forEach((slide) => {
      const img = slide.querySelector('.photo');
      if (img && img.naturalWidth) fitPhoto(img);
    });
  }

  /** Scale each name so it fits on one line inside its card. */
  function fitNames() {
    const maxFont = Math.min(76, Math.max(36, window.innerWidth * 0.08));
    const shortLandscape =
      window.innerHeight < 480 && window.innerWidth > window.innerHeight;
    const limit = shortLandscape
      ? Math.min(maxFont, Math.max(24, window.innerHeight * 0.06))
      : maxFont;

    const firstWrap = slideEls.length
      ? slideEls[0].querySelector('.photo-wrap')
      : null;
    if (firstWrap) {
      const available = firstWrap.clientWidth - 1;
      nameMeasurer.textContent = 'Celebrity';
      const naturalMask = nameMeasurer.getBoundingClientRect().width;
      if (available > 0 && naturalMask > 0) {
        const baseWidth = (naturalMask * limit) / 100;
        const maskWidth = Math.min(baseWidth * 1.5, available);
        const maskSize = (maskWidth / naturalMask) * 100;
        slidesEl.style.setProperty(
          '--blur-size',
          `${Math.floor(maskSize * 10) / 10}px`
        );
      }
    }

    slideEls.forEach((slide) => {
      const wrap = slide.querySelector('.photo-wrap');
      const btn = slide.querySelector('.name');
      const text = slide.querySelector('.name-text');
      if (!wrap || !btn || !text) return;

      const available = wrap.clientWidth - 1;
      if (available <= 0) return;

      nameMeasurer.textContent = text.textContent;
      const natural = nameMeasurer.getBoundingClientRect().width;
      if (!natural) return;

      const size = Math.min(limit, (available / natural) * 100);
      btn.style.fontSize = `${Math.floor(size * 10) / 10}px`;
    });

    fitPhotos();
  }

  function makeEndSlide() {
    const slide = document.createElement('article');
    slide.className = 'slide end';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'play-again';
    btn.textContent = 'Play Again';
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      restart();
    });

    slide.append(btn);
    return slide;
  }

  function buildSlides() {
    slidesEl.textContent = '';
    slideEls = deck.map(makePersonSlide);
    slideEls.push(makeEndSlide());
    slideEls.forEach((slide) => slidesEl.appendChild(slide));

    current = 0;
    slideEls[0].classList.add('active');
    loadAround(0);
    fitNames();
    updateUI();
  }

  /** Only fetch images near the current card (Reveal-style view distance). */
  function loadAround(index) {
    const start = Math.max(0, index - 2);
    const end = Math.min(slideEls.length - 1, index + 2);
    for (let i = start; i <= end; i += 1) {
      const img = slideEls[i].querySelector('.photo');
      if (img && !img.getAttribute('src') && img.dataset.src) {
        img.src = img.dataset.src;
      }
    }
  }

  function updateUI() {
    const total = slideEls.length;
    prevBtn.disabled = current === 0;
    nextBtn.disabled = current === total - 1;
    progressBar.style.width = `${total ? ((current + 1) / total) * 100 : 0}%`;

    if (current < deck.length) {
      statusEl.textContent = `Card ${current + 1} of ${deck.length}`;
    } else {
      statusEl.textContent = `All ${deck.length} cards complete`;
    }
  }

  /* Card actions ---------------------------------------------------- */

  function revealSlide(slide) {
    if (slide.classList.contains('revealed')) return;

    slide.classList.add('revealed');
    const btn = slide.querySelector('.name');
    const img = slide.querySelector('.photo');

    if (btn) {
      btn.classList.add('revealed');
      btn.setAttribute('aria-label', btn.textContent);
      statusEl.textContent = `Name revealed: ${btn.textContent}`;
    }
    if (img) {
      img.alt = btn ? btn.textContent : 'Celebrity';
    }
  }

  function restart() {
    if (animating) return;

    deck = shuffle(deck.slice());
    buildSlides();
    statusEl.textContent = `Deck shuffled. Card 1 of ${deck.length}`;
  }

  /* Slide transitions ----------------------------------------------- */

  function clearTransient() {
    slideEls.forEach((slide) => {
      slide.classList.remove('active', 'peeking', 'animating', 'dragging');
      slide.style.transform = '';
      slide.style.opacity = '';
      slide.style.visibility = '';
    });
  }

  function navigate(dir) {
    if (animating) return;
    const target = current + dir;
    if (target < 0 || target >= slideEls.length) return;
    animateTo(target, dir, 0);
  }

  function animateTo(target, dir, fromOffset) {
    if (target === current) return;

    animating = true;
    const width = deckEl.clientWidth || window.innerWidth;
    const oldEl = slideEls[current];
    const newEl = slideEls[target];
    const offset = fromOffset || 0;

    newEl.classList.remove('peeking');
    newEl.classList.add('animating');
    oldEl.classList.add('animating');

    newEl.style.visibility = 'visible';
    newEl.style.opacity = '1';
    newEl.style.transform = `translate3d(${offset + dir * width}px, 0, 0)`;
    oldEl.style.visibility = 'visible';
    oldEl.style.opacity = '1';
    oldEl.style.transform = `translate3d(${offset}px, 0, 0)`;

    // Force a style flush so the browser starts both animations from these positions.
    void newEl.offsetWidth;

    const options = {
      duration: reduceMotion.matches ? 1 : SLIDE_DURATION,
      easing: SLIDE_EASE,
      fill: 'forwards',
    };

    const oldAnim = oldEl.animate(
      [
        { transform: `translate3d(${offset}px, 0, 0)` },
        { transform: `translate3d(${offset - dir * width}px, 0, 0)` },
      ],
      options
    );
    const newAnim = newEl.animate(
      [
        { transform: `translate3d(${offset + dir * width}px, 0, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      options
    );

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;

      oldAnim.cancel();
      newAnim.cancel();
      clearTransient();

      current = target;
      newEl.classList.add('active');
      animating = false;

      if (oldEl.contains(document.activeElement)) {
        document.activeElement.blur();
      }

      updateUI();
      loadAround(current);
    };

    Promise.all([oldAnim.finished, newAnim.finished]).then(finish, finish);
  }

  /* Swipe / drag navigation ----------------------------------------- */

  function clearPeek(d) {
    if (!d.peekEl) return;
    d.peekEl.classList.remove('peeking');
    d.peekEl.style.transform = '';
    d.peekEl.style.visibility = '';
    d.peekEl.style.opacity = '';
    d.peekEl = null;
  }

  function onPointerDown(event) {
    if (animating) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.isPrimary === false) return;

    drag = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastT: performance.now(),
      vx: 0,
      active: false,
      cancelled: false,
      offset: 0,
      visualOffset: 0,
      dir: 0,
      peekEl: null,
    };
    suppressClick = false;
  }

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const d = drag;
    if (d.cancelled) return;

    const dx = event.clientX - d.startX;
    const dy = event.clientY - d.startY;

    if (!d.active) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        d.cancelled = true;
        return;
      }
      d.active = true;
      suppressClick = true;
      deckEl.classList.add('is-swiping');
      slideEls[current].classList.add('dragging');
      try {
        deckEl.setPointerCapture(event.pointerId);
      } catch (err) {
        // Pointer capture is optional; window listeners still track the drag.
      }
      d.lastX = event.clientX;
      d.lastT = performance.now();
      d.vx = 0;
    }

    if (event.cancelable) event.preventDefault();

    const now = performance.now();
    const dt = now - d.lastT;
    if (dt > 0) {
      d.vx = (event.clientX - d.lastX) / dt;
      d.lastX = event.clientX;
      d.lastT = now;
    }

    const width = deckEl.clientWidth || window.innerWidth;
    const dir = dx < 0 ? 1 : -1;
    const target = current + dir;
    const allowed = target >= 0 && target < slideEls.length;
    const offset = allowed ? dx : dx * 0.22;

    d.offset = dx;
    d.visualOffset = offset;
    d.dir = dir;

    const curEl = slideEls[current];
    curEl.style.transform = `translate3d(${offset}px, 0, 0)`;

    if (allowed) {
      const adj = slideEls[target];
      if (d.peekEl && d.peekEl !== adj) clearPeek(d);
      if (!d.peekEl) {
        d.peekEl = adj;
        adj.classList.add('peeking');
        adj.style.visibility = 'visible';
        adj.style.opacity = '1';
      }
      adj.style.transform = `translate3d(${offset + dir * width}px, 0, 0)`;
    } else {
      clearPeek(d);
    }
  }

  function springBack(d) {
    animating = true;
    const width = deckEl.clientWidth || window.innerWidth;
    const curEl = slideEls[current];
    const { visualOffset: offset, dir, peekEl } = d;
    const options = {
      duration: reduceMotion.matches ? 1 : SPRING_DURATION,
      easing: SPRING_EASE,
    };

    const anims = [
      curEl.animate(
        [
          { transform: `translate3d(${offset}px, 0, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        options
      ),
    ];

    if (peekEl) {
      anims.push(
        peekEl.animate(
          [
            { transform: `translate3d(${offset + dir * width}px, 0, 0)` },
            { transform: `translate3d(${dir * width}px, 0, 0)` },
          ],
          options
        )
      );
    }

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;

      anims.forEach((anim) => anim.cancel());
      curEl.style.transform = '';
      if (peekEl) {
        peekEl.classList.remove('peeking');
        peekEl.style.transform = '';
        peekEl.style.visibility = '';
        peekEl.style.opacity = '';
      }
      animating = false;
    };

    Promise.all(anims.map((anim) => anim.finished)).then(finish, finish);
  }

  function onPointerUp(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.active) return;

    const curEl = slideEls[current];
    curEl.classList.remove('dragging');
    deckEl.classList.remove('is-swiping');

    const width = deckEl.clientWidth || window.innerWidth;
    const dx = d.offset;
    const dir = d.dir;
    const target = current + dir;
    const allowed = target >= 0 && target < slideEls.length;
    const threshold = Math.min(width * 0.2, 80);
    const recent = performance.now() - d.lastT < 120;
    const flick =
      recent &&
      Math.abs(d.vx) > 0.45 &&
      Math.sign(d.vx) === Math.sign(dx) &&
      Math.abs(dx) > 20;
    const commit = allowed && (Math.abs(dx) > threshold || flick);

    if (commit) {
      if (d.peekEl === slideEls[target]) {
        d.peekEl.classList.remove('peeking');
      } else {
        clearPeek(d);
      }
      animateTo(target, dir, d.visualOffset);
    } else {
      springBack(d);
    }

    setTimeout(() => {
      suppressClick = false;
    }, 0);
  }

  function onPointerCancel(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.active) return;

    slideEls[current].classList.remove('dragging');
    deckEl.classList.remove('is-swiping');
    springBack(d);

    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 0);
  }

  /* Events ---------------------------------------------------------- */

  deckEl.addEventListener(
    'click',
    (event) => {
      if (!suppressClick) return;
      suppressClick = false;
      event.preventDefault();
      event.stopPropagation();
    },
    true
  );

  deckEl.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);

  prevBtn.addEventListener('click', () => navigate(-1));
  nextBtn.addEventListener('click', () => navigate(1));

  let fitFrame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(fitFrame);
    fitFrame = requestAnimationFrame(fitNames);
  });

  if (document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(fitNames);
    if (document.fonts.addEventListener) {
      document.fonts.addEventListener('loadingdone', fitNames);
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const onButton = document.activeElement && document.activeElement.tagName === 'BUTTON';

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      navigate(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      navigate(-1);
    } else if (event.key === 'PageDown') {
      event.preventDefault();
      navigate(1);
    } else if (event.key === 'PageUp') {
      event.preventDefault();
      navigate(-1);
    } else if (event.key === ' ' && !onButton) {
      event.preventDefault();
      navigate(1);
    } else if (event.key === 'Enter' && !onButton) {
      event.preventDefault();
      navigate(1);
    }
  });

  /* Boot ------------------------------------------------------------ */

  fetch('data/people.json')
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((rows) => {
      if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error('Empty dataset');
      }
      deck = shuffle(parsePeople(rows));
      buildSlides();
    })
    .catch(() => {
      slidesEl.textContent = '';
      const card = document.createElement('article');
      card.className = 'slide active error-card';

      const title = document.createElement('strong');
      title.textContent = 'Celeb Who';
      const message = document.createElement('p');
      message.textContent = 'Could not load the deck. Make sure the game is served over HTTP and reload.';

      card.append(title, message);
      slidesEl.append(card);
      statusEl.textContent = 'Could not load the deck';
    });
})();
