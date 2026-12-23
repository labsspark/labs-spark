(() => {
  const headline = document.getElementById('kinetic-headline');
  if (!headline) return;

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let prefersReducedMotion = reducedMotionQuery.matches;
  reducedMotionQuery.addEventListener('change', (event) => {
    prefersReducedMotion = event.matches;
  });

  // Curated vibrant palette for bold readability on pure #000000
  const PALETTE = [
    '#22c55e',
    '#60a5fa',
    '#facc15',
    '#ff5c5c',
    '#a78bfa',
    '#fb923c',
    '#f472b6',
  ];

  // Optically balanced display fonts so uppercase letters morph without overlapping neighbors
  const MORPH_FONTS = [
    {
      id: 'geometric-sans',
      fontFamily: '"Syne", "Plus Jakarta Sans", sans-serif',
      fontWeight: '800',
      fontStyle: 'normal',
      fontSize: '0.86em',
    },
    {
      id: 'high-contrast-serif',
      fontFamily: '"Playfair Display", Georgia, serif',
      fontWeight: '800',
      fontStyle: 'normal',
      fontSize: '0.98em',
    },
    {
      id: 'high-contrast-serif-italic',
      fontFamily: '"Playfair Display", Georgia, serif',
      fontWeight: '800',
      fontStyle: 'italic',
      fontSize: '0.96em',
    },
    {
      id: 'rounded-display',
      fontFamily: '"Fredoka", ui-rounded, sans-serif',
      fontWeight: '700',
      fontStyle: 'normal',
      fontSize: '1.0em',
    },
    {
      id: 'monospace',
      fontFamily: '"Space Mono", ui-monospace, monospace',
      fontWeight: '700',
      fontStyle: 'normal',
      fontSize: '0.92em',
    },
  ];

  // Deterministic high-rate spring physics constants
  const FIXED_STEP = 1 / 240;
  const DRAG_STIFFNESS = 2200;
  const DRAG_DAMPING = 94;
  const RELEASE_STIFFNESS = 240;
  const RELEASE_DAMPING = 17;
  const HOVER_SCALE_STIFFNESS = 340;
  const HOVER_SCALE_DAMPING = 20;
  const RESET_SCALE_STIFFNESS = 240;
  const RESET_SCALE_DAMPING = 22;
  const HOVER_SCALE = 1.09;
  const DRAG_SCALE = 1.18;
  const FONT_LINGER_MS = 280;
  const MAX_RELEASE_VELOCITY = 1400;

  const charStates = [];
  let activeDragState = null;
  let rafId = null;
  let lastFrameTime = 0;
  let lastPointerX = null;
  let lastPointerY = null;

  function pickDifferent(list, exclude) {
    if (list.length <= 1) return list[0];
    const candidates = list.filter((item) => item !== exclude);
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function randomTilt() {
    const sign = Math.random() < 0.5 ? -1 : 1;
    return sign * (1.2 + Math.random() * 2.8);
  }

  function clamp(val, min, max) {
    return Math.min(Math.max(val, min), max);
  }

  function splitHeadline(targetEl) {
    const text = targetEl.textContent.replace(/\s+/g, ' ').trim();

    const srOnly = document.createElement('span');
    srOnly.className = 'visually-hidden';
    srOnly.textContent = text;

    const visualWrapper = document.createElement('span');
    visualWrapper.className = 'kinetic-text';
    visualWrapper.setAttribute('aria-hidden', 'true');

    const words = text.split(' ');
    for (const word of words) {
      const wordEl = document.createElement('span');
      wordEl.className = 'word';

      for (const ch of word) {
        const slotEl = document.createElement('span');
        slotEl.className = 'char-slot';

        const charEl = document.createElement('span');
        charEl.className = 'char';
        charEl.textContent = ch;

        slotEl.appendChild(charEl);
        wordEl.appendChild(slotEl);

        const state = {
          slotEl,
          charEl,
          baseRect: null,
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          scale: 1,
          vScale: 0,
          rot: 0,
          vRot: 0,
          targetX: 0,
          targetY: 0,
          targetScale: 1,
          targetRot: 0,
          baseTilt: 0,
          isHovered: false,
          isDragging: false,
          pointerId: null,
          dragStartPointerX: 0,
          dragStartPointerY: 0,
          dragStartOffsetX: 0,
          dragStartOffsetY: 0,
          lastMoveTime: 0,
          lastMoveX: 0,
          lastMoveY: 0,
          dragVelX: 0,
          dragVelY: 0,
          currentFont: null,
          currentColor: null,
          fontResetTimer: null,
          lastRenderedTransform: '',
        };

        attachCharListeners(state);
        charStates.push(state);
      }

      visualWrapper.appendChild(wordEl);
    }

    targetEl.replaceChildren(srOnly, visualWrapper);
  }

  /**
   * Batches layout measurements once (after fonts load or on resize) and pre-locks
   * every slot width so hovering/morphing causes ZERO layout reflow or overlap.
   */
  function lockAllSlotWidths() {
    // Release any previous locks first so natural widths are measured accurately
    for (const state of charStates) {
      if (!state.isHovered && !state.isDragging && state.fontResetTimer === null) {
        state.slotEl.style.width = '';
      }
    }

    // Batch all DOM reads in one pass
    const measurements = charStates.map((state) => ({
      state,
      width: state.slotEl.getBoundingClientRect().width,
      rect: state.charEl.getBoundingClientRect(),
    }));

    // Batch all DOM writes in one pass
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    for (const { state, width, rect } of measurements) {
      if (width > 0) {
        state.slotEl.style.width = `${width.toFixed(2)}px`;
      }
      state.baseRect = {
        left: rect.left + scrollX,
        top: rect.top + scrollY,
        right: rect.right + scrollX,
        bottom: rect.bottom + scrollY,
      };
    }
  }

  function preloadFontsAndLock() {
    if (!document.fonts || !document.fonts.load) {
      lockAllSlotWidths();
      return;
    }

    const loads = [
      document.fonts.load('800 48px "Plus Jakarta Sans"'),
      document.fonts.load('800 48px "Syne"'),
      document.fonts.load('800 48px "Playfair Display"'),
      document.fonts.load('italic 800 48px "Playfair Display"'),
      document.fonts.load('700 48px "Fredoka"'),
      document.fonts.load('700 48px "Space Mono"'),
    ];

    Promise.allSettled(loads).then(() => {
      lockAllSlotWidths();
    });
  }

  let resizeTimer = null;
  window.addEventListener(
    'resize',
    () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        lockAllSlotWidths();
      }, 120);
    },
    { passive: true }
  );

  function cancelPendingFontReset(state) {
    if (state.fontResetTimer !== null) {
      window.clearTimeout(state.fontResetTimer);
      state.fontResetTimer = null;
    }
  }

  function resetFontStyles(state) {
    state.currentFont = null;
    state.charEl.style.fontFamily = '';
    state.charEl.style.fontWeight = '';
    state.charEl.style.fontStyle = '';
    state.charEl.style.fontSize = '';
  }

  function applyMorph(state, scaleTarget) {
    cancelPendingFontReset(state);
    state.slotEl.classList.add('is-elevated');

    const nextFont = pickDifferent(MORPH_FONTS, state.currentFont);
    const nextColor = pickDifferent(PALETTE, state.currentColor);
    state.currentFont = nextFont;
    state.currentColor = nextColor;

    state.charEl.style.fontFamily = nextFont.fontFamily;
    state.charEl.style.fontWeight = nextFont.fontWeight;
    state.charEl.style.fontStyle = nextFont.fontStyle;
    state.charEl.style.fontSize = nextFont.fontSize;
    state.charEl.style.color = nextColor;

    if (!prefersReducedMotion) {
      state.baseTilt = randomTilt();
      state.targetScale = scaleTarget;
      state.targetRot = state.baseTilt;
    } else {
      state.baseTilt = 0;
      state.targetScale = 1;
      state.targetRot = 0;
    }

    ensureLoop();
  }

  function clearMorph(state, immediate = false) {
    state.currentColor = null;
    state.charEl.style.color = '';
    state.baseTilt = 0;
    state.targetScale = 1;
    state.targetRot = 0;

    cancelPendingFontReset(state);
    if (prefersReducedMotion || immediate) {
      resetFontStyles(state);
      state.slotEl.classList.remove('is-elevated', 'is-dragging-slot');
    } else {
      state.fontResetTimer = window.setTimeout(() => {
        state.fontResetTimer = null;
        if (!state.isHovered && !state.isDragging) {
          resetFontStyles(state);
          if (isStateSettled(state)) {
            state.slotEl.classList.remove('is-elevated', 'is-dragging-slot');
          }
        }
      }, FONT_LINGER_MS);
    }

    if (prefersReducedMotion) {
      state.scale = 1;
      state.rot = 0;
      state.vScale = 0;
      state.vRot = 0;
      applyTransform(state);
    }

    ensureLoop();
  }

  function isPointInsideState(state, clientX, clientY) {
    if (!state.baseRect) return false;
    const pad = 4;
    const docX = clientX + window.scrollX;
    const docY = clientY + window.scrollY;
    return (
      docX >= state.baseRect.left + state.x - pad &&
      docX <= state.baseRect.right + state.x + pad &&
      docY >= state.baseRect.top + state.y - pad &&
      docY <= state.baseRect.bottom + state.y + pad
    );
  }

  function startHover(state) {
    if (state.isHovered) return;
    state.isHovered = true;
    applyMorph(state, HOVER_SCALE);
  }

  function endHover(state) {
    if (!state.isHovered) return;
    state.isHovered = false;
    clearMorph(state);
  }

  function finishDrag(state, cancelled = false) {
    if (!state.isDragging) return;
    state.isDragging = false;
    state.slotEl.classList.remove('is-dragging-slot');
    document.body.classList.remove('is-dragging-char');

    if (activeDragState === state) {
      activeDragState = null;
    }

    if (state.pointerId !== null && state.charEl.hasPointerCapture(state.pointerId)) {
      try {
        state.charEl.releasePointerCapture(state.pointerId);
      } catch {
        // Ignore already released capture
      }
    }
    state.pointerId = null;

    if (!prefersReducedMotion) {
      state.vx = state.dragVelX;
      state.vy = state.dragVelY;
    } else {
      state.x = 0;
      state.y = 0;
      state.vx = 0;
      state.vy = 0;
      applyTransform(state);
    }

    state.dragVelX = 0;
    state.dragVelY = 0;
    state.targetX = 0;
    state.targetY = 0;

    if (cancelled || lastPointerX === null || lastPointerY === null || !isPointInsideState(state, lastPointerX, lastPointerY)) {
      endHover(state);
    } else {
      state.targetScale = prefersReducedMotion ? 1 : HOVER_SCALE;
      state.targetRot = state.baseTilt;
    }

    ensureLoop();
  }

  function attachCharListeners(state) {
    const el = state.charEl;

    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      if (activeDragState && activeDragState !== state) return;
      startHover(state);
    });

    el.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      if (state.isDragging) return;
      endHover(state);
    });

    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (activeDragState && activeDragState !== state) return;

      e.preventDefault();
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      state.isDragging = true;
      state.pointerId = e.pointerId;
      activeDragState = state;
      document.body.classList.add('is-dragging-char');
      state.slotEl.classList.add('is-elevated', 'is-dragging-slot');

      if (!state.isHovered) {
        state.isHovered = true;
        applyMorph(state, DRAG_SCALE);
      } else {
        cancelPendingFontReset(state);
        state.targetScale = prefersReducedMotion ? 1 : DRAG_SCALE;
      }

      state.dragStartPointerX = e.clientX;
      state.dragStartPointerY = e.clientY;
      state.dragStartOffsetX = state.x;
      state.dragStartOffsetY = state.y;
      state.lastMoveTime = performance.now();
      state.lastMoveX = e.clientX;
      state.lastMoveY = e.clientY;
      state.dragVelX = 0;
      state.dragVelY = 0;

      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }

      ensureLoop();
    });

    el.addEventListener('pointermove', (e) => {
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      if (!state.isDragging || state.pointerId !== e.pointerId) return;

      const now = performance.now();
      const dt = Math.max((now - state.lastMoveTime) / 1000, 0.004);
      const dx = e.clientX - state.lastMoveX;
      const dy = e.clientY - state.lastMoveY;

      const instantVx = clamp(dx / dt, -MAX_RELEASE_VELOCITY, MAX_RELEASE_VELOCITY);
      const instantVy = clamp(dy / dt, -MAX_RELEASE_VELOCITY, MAX_RELEASE_VELOCITY);
      state.dragVelX = state.dragVelX * 0.45 + instantVx * 0.55;
      state.dragVelY = state.dragVelY * 0.45 + instantVy * 0.55;

      state.lastMoveTime = now;
      state.lastMoveX = e.clientX;
      state.lastMoveY = e.clientY;

      state.targetX = state.dragStartOffsetX + (e.clientX - state.dragStartPointerX);
      state.targetY = state.dragStartOffsetY + (e.clientY - state.dragStartPointerY);

      if (!prefersReducedMotion) {
        state.targetRot = state.baseTilt + clamp(state.dragVelX * 0.012, -12, 12);
      }

      ensureLoop();
    });

    el.addEventListener('pointerup', (e) => {
      if (state.pointerId !== e.pointerId) return;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      finishDrag(state, false);
    });

    el.addEventListener('pointercancel', (e) => {
      if (state.pointerId !== e.pointerId) return;
      finishDrag(state, true);
    });
  }

  function stepSpring(val, vel, target, stiffness, damping, dt) {
    const accel = -stiffness * (val - target) - damping * vel;
    const nextVel = vel + accel * dt;
    const nextVal = val + nextVel * dt;
    return [nextVal, nextVel];
  }

  function isStateSettled(state) {
    return (
      Math.abs(state.x - state.targetX) < 0.01 &&
      Math.abs(state.vx) < 0.1 &&
      Math.abs(state.y - state.targetY) < 0.01 &&
      Math.abs(state.vy) < 0.1 &&
      Math.abs(state.scale - state.targetScale) < 0.0005 &&
      Math.abs(state.vScale) < 0.002 &&
      Math.abs(state.rot - state.targetRot) < 0.01 &&
      Math.abs(state.vRot) < 0.1
    );
  }

  function applyTransform(state) {
    let nextTransform = '';

    if (
      Math.abs(state.x) >= 0.01 ||
      Math.abs(state.y) >= 0.01 ||
      Math.abs(state.rot) >= 0.01 ||
      Math.abs(state.scale - 1) >= 0.0004
    ) {
      nextTransform = `translate3d(${state.x.toFixed(2)}px, ${state.y.toFixed(2)}px, 0) rotate(${state.rot.toFixed(2)}deg) scale(${state.scale.toFixed(4)})`;
    }

    if (nextTransform !== state.lastRenderedTransform) {
      state.lastRenderedTransform = nextTransform;
      state.charEl.style.transform = nextTransform;
    }
  }

  function ensureLoop() {
    if (rafId !== null) return;
    lastFrameTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function tick(now) {
    const rawDt = (now - lastFrameTime) / 1000;
    lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.032);
    const substeps = Math.max(1, Math.ceil(dt / FIXED_STEP));
    const subDt = dt / substeps;

    let anyActive = false;

    for (const state of charStates) {
      if (state.isDragging) {
        if (!prefersReducedMotion) {
          if (now - state.lastMoveTime > 36) {
            state.dragVelX *= 0.85;
            state.dragVelY *= 0.85;
            state.targetRot = state.baseTilt;
          }

          for (let i = 0; i < substeps; i++) {
            [state.x, state.vx] = stepSpring(state.x, state.vx, state.targetX, DRAG_STIFFNESS, DRAG_DAMPING, subDt);
            [state.y, state.vy] = stepSpring(state.y, state.vy, state.targetY, DRAG_STIFFNESS, DRAG_DAMPING, subDt);
            [state.scale, state.vScale] = stepSpring(state.scale, state.vScale, state.targetScale, HOVER_SCALE_STIFFNESS, HOVER_SCALE_DAMPING, subDt);
            [state.rot, state.vRot] = stepSpring(state.rot, state.vRot, state.targetRot, HOVER_SCALE_STIFFNESS, HOVER_SCALE_DAMPING, subDt);
          }
          applyTransform(state);
        }
        anyActive = true;
        continue;
      }

      if (isStateSettled(state)) {
        state.x = state.targetX;
        state.y = state.targetY;
        state.scale = state.targetScale;
        state.rot = state.targetRot;
        state.vx = 0;
        state.vy = 0;
        state.vScale = 0;
        state.vRot = 0;
        applyTransform(state);
        if (!state.isHovered && state.fontResetTimer === null) {
          state.slotEl.classList.remove('is-elevated', 'is-dragging-slot');
        }
        continue;
      }

      const scaleK = state.isHovered ? HOVER_SCALE_STIFFNESS : RESET_SCALE_STIFFNESS;
      const scaleD = state.isHovered ? HOVER_SCALE_DAMPING : RESET_SCALE_DAMPING;

      for (let i = 0; i < substeps; i++) {
        [state.x, state.vx] = stepSpring(state.x, state.vx, state.targetX, RELEASE_STIFFNESS, RELEASE_DAMPING, subDt);
        [state.y, state.vy] = stepSpring(state.y, state.vy, state.targetY, RELEASE_STIFFNESS, RELEASE_DAMPING, subDt);
        [state.scale, state.vScale] = stepSpring(state.scale, state.vScale, state.targetScale, scaleK, scaleD, subDt);
        [state.rot, state.vRot] = stepSpring(state.rot, state.vRot, state.targetRot, scaleK, scaleD, subDt);
      }

      applyTransform(state);
      anyActive = true;
    }

    if (anyActive) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  let entranceStarted = false;

  function revealHeadline() {
    if (entranceStarted) return;
    entranceStarted = true;

    lockAllSlotWidths();

    const heroActions = document.getElementById('hero-actions');

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        headline.classList.add('is-visible');
        if (heroActions) heroActions.classList.add('is-visible');
      });
    });

    // After the pills pop as bubbles, expand them to reveal their words
    if (heroActions && !prefersReducedMotion) {
      window.setTimeout(() => {
        heroActions.classList.add('is-expanded');
      }, 950);
    } else if (heroActions) {
      heroActions.classList.add('is-expanded');
    }

    window.setTimeout(() => {
      headline.classList.add('is-entered');
      lockAllSlotWidths();
    }, 1250);
  }

  splitHeadline(headline);

  const windowLoaded =
    document.readyState === 'complete'
      ? Promise.resolve()
      : new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));

  const fontsReady =
    document.fonts && document.fonts.load
      ? Promise.allSettled([
          document.fonts.load('800 48px "Plus Jakarta Sans"'),
          document.fonts.load('800 48px "Syne"'),
          document.fonts.load('800 48px "Playfair Display"'),
          document.fonts.load('italic 800 48px "Playfair Display"'),
          document.fonts.load('700 48px "Fredoka"'),
          document.fonts.load('700 48px "Space Mono"'),
        ])
      : Promise.resolve();

  Promise.all([windowLoaded, fontsReady]).then(() => {
    window.setTimeout(revealHeadline, 120);
  });

  // Safety fallback in case a font network request stalls
  window.setTimeout(revealHeadline, 2000);
})();
