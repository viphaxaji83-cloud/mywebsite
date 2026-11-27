{
  const field = document.querySelector('#ascii-background');
  const eyeStage = document.querySelector('.eye-stage');
  const projectInfo = document.querySelector('#project-info');
  const sideBySide = matchMedia('(width > 42rem)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const characters = '...::++';
  const wideClusters = [
    [0.075, 0.155, 7, 4], [0.205, 0.101, 5, 3], [0.389, 0.129, 4, 3],
    [0.905, 0.175, 8, 4], [0.966, 0.362, 4, 6], [0.949, 0.722, 5, 5],
    [0.059, 0.757, 5, 5], [0.199, 0.861, 8, 4], [0.328, 0.913, 4, 3],
    [0.806, 0.851, 7, 4],
  ];
  const narrowClusters = [
    [0.12, 0.15, 4, 3], [0.82, 0.17, 5, 3], [0.022, 0.38, 2, 5],
    [0.978, 0.65, 2, 5], [0.103, 0.886, 3, 3], [0.88, 0.93, 4, 3],
  ];
  let marks = [];
  let waitTimer;
  let fadeTimer;
  let activeMark;
  let movementFrame = 0;

  function pick(items) {
    return items[Math.floor(Math.random() * items.length)];
  }

  function scheduleFlicker() {
    clearTimeout(waitTimer);
    clearTimeout(fadeTimer);
    activeMark?.classList.remove('is-flickering');
    activeMark = undefined;
    if (document.hidden || reducedMotion.matches || !marks.length) return;

    waitTimer = setTimeout(() => {
      activeMark = pick(marks).element;
      activeMark.textContent = pick(characters.replaceAll(activeMark.textContent, ''));
      activeMark.classList.add('is-flickering');
      fadeTimer = setTimeout(scheduleFlicker, 450 + Math.random() * 450);
    }, 800 + Math.random() * 1400);
  }

  function spaceMarksAroundEye() {
    const width = field.clientWidth;
    const height = field.clientHeight;
    const eye = eyeStage.getBoundingClientRect();
    const eyeX = eye.left + eye.width / 2;
    const eyeY = eye.top + eye.height / 2;
    const leftShift = Math.max(0, width / 2 - eyeX - 1);
    const strength = sideBySide.matches ? Math.min(1, leftShift / (eye.width * 0.65)) : 0;
    const reach = eye.width * 0.99;

    for (const mark of marks) {
      const dx = mark.x - eyeX;
      const dy = mark.y - eyeY;
      const distance = Math.hypot(dx, dy);
      const push = 0.68 * strength * Math.max(0, reach - distance);
      if (!push && !mark.offsetX && !mark.offsetY) continue;

      const scale = push / Math.max(1, distance);
      const nextX = mark.x + dx * scale;
      const x = Math.max(5, Math.min(width - 5, nextX));
      // Redirect sideways movement along the edge when a mark runs out of room.
      const nextY = mark.y + dy * scale + Math.sign(dy || 1) * Math.abs(nextX - x);
      const y = Math.max(5, Math.min(height - 5, nextY));
      mark.offsetX = Math.round((x - mark.x) * 10) / 10;
      mark.offsetY = Math.round((y - mark.y) * 10) / 10;
      mark.element.style.setProperty('--push-x', `${mark.offsetX}px`);
      mark.element.style.setProperty('--push-y', `${mark.offsetY}px`);
    }
  }

  function followEyeSlide() {
    cancelAnimationFrame(movementFrame);
    function update() {
      movementFrame = 0;
      spaceMarksAroundEye();
      const slide = eyeStage.getAnimations().find(animation => animation.id === 'eye-slide');
      if (slide && (slide.pending || slide.playState === 'running')) {
        movementFrame = requestAnimationFrame(update);
      }
    }
    movementFrame = requestAnimationFrame(update);
  }

  function placeMarks() {
    const width = field.clientWidth;
    const height = field.clientHeight;
    const narrow = width < 760;
    const spacing = parseFloat(getComputedStyle(document.documentElement).backgroundSize);
    const clusters = narrow ? narrowClusters : wideClusters;
    const fragment = document.createDocumentFragment();
    const occupied = new Set();
    marks = [];

    // Put each mark on a dot of the existing grid, with a soft falloff at cluster edges.
    for (const [anchorX, anchorY, radiusX, radiusY] of clusters) {
      const centerColumn = Math.round((anchorX - 0.5) * width / spacing);
      const centerRow = Math.round((anchorY - 0.5) * height / spacing);
      for (let row = -radiusY; row <= radiusY; row++) {
        for (let column = -radiusX; column <= radiusX; column++) {
          const distanceSquared = (column / radiusX) ** 2 + (row / radiusY) ** 2;
          if (Math.random() >= 0.68 * (1 - distanceSquared)) continue;

          const x = width / 2 + (centerColumn + column) * spacing;
          const y = height / 2 + (centerRow + row) * spacing;
          if (x < 5 || x > width - 5 || y < 5 || y > height - 5) continue;
          if (narrow && x > 16 && x < width - 16 && y > height * 0.245 && y < height * 0.94) continue;

          const cell = `${centerColumn + column},${centerRow + row}`;
          if (occupied.has(cell)) continue;
          occupied.add(cell);

          const mark = document.createElement('span');
          mark.textContent = pick(characters);
          mark.style.left = `${x}px`;
          mark.style.top = `${y}px`;
          mark.style.setProperty('--mark-opacity', (0.34 + Math.random() * 0.19).toFixed(2));
          if (Math.random() < 0.34) {
            const direction = Math.random() * Math.PI * 2;
            const distance = 2.2 + Math.random();
            const duration = Math.round(2600 + Math.random() * 2600);
            mark.classList.add('is-drifting');
            mark.style.setProperty('--drift-x', `${(Math.cos(direction) * distance).toFixed(2)}px`);
            mark.style.setProperty('--drift-y', `${(Math.sin(direction) * distance).toFixed(2)}px`);
            mark.style.setProperty('--drift-duration', `${duration}ms`);
            mark.style.setProperty('--drift-delay', `${-Math.round(Math.random() * duration * 2)}ms`);
          }
          fragment.appendChild(mark);
          marks.push({ element: mark, x, y, offsetX: 0, offsetY: 0 });
        }
      }
    }

    field.replaceChildren(fragment);
    spaceMarksAroundEye();
    scheduleFlicker();
  }

  new ResizeObserver(placeMarks).observe(field);
  new MutationObserver(followEyeSlide).observe(projectInfo, { attributeFilter: ['hidden'] });
  reducedMotion.addEventListener('change', scheduleFlicker);
  document.addEventListener('visibilitychange', scheduleFlicker);
}
