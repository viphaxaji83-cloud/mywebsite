const canvas = document.querySelector('#eye');
const eyeTrigger = document.querySelector('#eye-trigger');
const projectLabel = document.querySelector('.project-label');
const context = canvas.getContext('2d');
const rippleCanvas = document.querySelector('#blink-ripple');
const rippleContext = rippleCanvas?.getContext('2d');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const columns = 61;
const rows = 35;
const characters = ' .,:;i+ox%#@';
const shades = ['#888', '#aaa', '#ccc', '#e5e5e5', '#fff'];
const maxTurn = 65 * Math.PI / 180;
const tremorDuration = 250;
const relaxedPupilRadius = 0.30;
const constrictedPupilRadius = 0.215;
const fullBlink = { closeDuration: 85, holdUntil: 125, duration: 300, upper: 1, lower: 1 };
const partialBlink = { closeDuration: 165, holdUntil: 325, duration: 550, upper: 0.65, lower: 0.12 };
const reflexBlink = { closeDuration: 58, holdUntil: 95, duration: 225, upper: 1, lower: 1 };

// Each character samples the front surface of the same sphere.
const surface = [];
for (let row = 0; row < rows; row++) {
  for (let column = 0; column < columns; column++) {
    const x = (2 * (column + 0.5) / columns - 1) / 0.97;
    const y = (2 * (row + 0.5) / rows - 1) / 0.97;
    const depthSquared = 1 - x * x - y * y;
    if (depthSquared < 0) continue;

    const z = Math.sqrt(depthSquared);
    const diffuse = Math.max(0, 0.33 * x - 0.55 * y + 0.77 * z);
    surface.push({ column, row, x, y, z, diffuse });
  }
}

// Branches are drawn in the eye's local coordinates and turn with it.
const veinPaths = [
  [[-0.99, -0.20], [-0.87, -0.19], [-0.81, -0.29], [-0.69, -0.27], [-0.62, -0.36]],
  [[-0.81, -0.29], [-0.83, -0.43], [-0.73, -0.52]],
  [[-0.83, 0.56], [-0.72, 0.44], [-0.81, 0.31], [-0.72, 0.21], [-0.60, 0.20]],
  [[-0.72, 0.44], [-0.64, 0.51], [-0.52, 0.48]],
  [[-0.51, -0.84], [-0.50, -0.75], [-0.41, -0.70], [-0.42, -0.62]],
  [[-0.41, -0.70], [-0.31, -0.74], [-0.26, -0.68]],
  [[0.15, 0.98], [0.16, 0.88], [0.26, 0.77], [0.24, 0.65]],
  [[0.26, 0.77], [0.38, 0.77], [0.47, 0.69]],
  [[0.97, 0.23], [0.87, 0.27], [0.82, 0.15], [0.71, 0.14], [0.61, 0.05]],
  [[0.87, 0.27], [0.80, 0.39], [0.71, 0.44]],
  [[0.86, 0.49], [0.78, 0.54], [0.67, 0.53], [0.59, 0.45]],
  [[0.49, -0.87], [0.45, -0.75], [0.52, -0.64], [0.49, -0.54]],
  [[0.52, -0.64], [0.63, -0.62], [0.70, -0.54]],
];

// Short, separated strokes let some of the smaller branches fade into the grain.
const veinTwigs = [
  [[-0.87, -0.19], [-0.91, -0.25], [-0.95, -0.26]],
  [[-0.81, -0.29], [-0.73, -0.34], [-0.70, -0.39]],
  [[-0.67, -0.44], [-0.63, -0.47]],
  [[-0.83, -0.43], [-0.89, -0.47], [-0.91, -0.42]],
  [[-0.81, 0.31], [-0.88, 0.28], [-0.92, 0.31]],
  [[-0.64, 0.51], [-0.65, 0.59], [-0.58, 0.64]],
  [[-0.50, -0.75], [-0.56, -0.70], [-0.62, -0.69]],
  [[-0.31, -0.74], [-0.29, -0.81], [-0.23, -0.84]],
  [[-0.18, -0.85], [-0.12, -0.83]],
  [[0.16, 0.88], [0.09, 0.83], [0.06, 0.77]],
  [[0.38, 0.77], [0.41, 0.84], [0.47, 0.85]],
  [[0.87, 0.27], [0.92, 0.32], [0.93, 0.37]],
  [[0.82, 0.15], [0.87, 0.09], [0.92, 0.08]],
  [[0.78, 0.54], [0.75, 0.60], [0.68, 0.64]],
  [[0.63, 0.68], [0.58, 0.70]],
  [[0.45, -0.75], [0.52, -0.76], [0.57, -0.73]],
  [[0.63, -0.62], [0.66, -0.68], [0.71, -0.68]],
];

function makeVeinSegments(paths, width, strength) {
  return paths.flatMap((points) => points.slice(1).map(([endX, endY], index) => {
    const [x, y] = points[index];
    const dx = endX - x;
    const dy = endY - y;
    return {
      x, y, dx, dy, strength,
      lengthSquared: dx * dx + dy * dy,
      widthSquared: width * width,
      minX: Math.min(x, endX) - width,
      maxX: Math.max(x, endX) + width,
      minY: Math.min(y, endY) - width,
      maxY: Math.max(y, endY) + width,
    };
  }));
}

const veinSegments = [
  ...makeVeinSegments(veinPaths, 0.035, 0.24),
  ...makeVeinSegments(veinTwigs, 0.028, 0.17),
];

function veinShade(u, v) {
  let shade = 0;
  for (const segment of veinSegments) {
    if (u < segment.minX || u > segment.maxX || v < segment.minY || v > segment.maxY) continue;
    const { x, y, dx, dy, lengthSquared, widthSquared, strength } = segment;
    const offsetX = u - x;
    const offsetY = v - y;
    const projection = (offsetX * dx + offsetY * dy) / lengthSquared;
    const position = Math.max(0, Math.min(1, projection));
    const segmentDistance = (offsetX - position * dx) ** 2 + (offsetY - position * dy) ** 2;
    shade = Math.max(shade, strength * (1 - segmentDistance / widthSquared));
  }
  return shade;
}

function irisShade(angle, radius, outerEdge, diffuse) {
  const pupilEdge = pupilRadius + 0.015 * Math.sin(3 * angle + 0.4)
    + 0.009 * Math.sin(7 * angle - 0.7);
  if (radius < pupilEdge) return 0.015;

  const sector = 0.67 + 0.21 * Math.sin(5 * angle + 0.6) + 0.12 * Math.cos(9 * angle);
  const fibers = 0.58 * Math.sin(39 * angle + 10 * radius)
    + 0.42 * Math.sin(67 * angle - 13 * radius);
  const pits = Math.max(0, Math.cos(13 * angle + 11 * radius) - 0.35)
    * Math.exp(-(((radius - 0.43 - 0.043 * Math.sin(7 * angle)) / 0.054) ** 2));
  const flecks = Math.max(0, Math.sin(27 * angle - 17 * radius) - 0.6)
    * Math.exp(-(((radius - 0.49 - 0.05 * Math.cos(11 * angle)) / 0.04) ** 2));
  const rimWidth = 0.082 + 0.013 * Math.sin(11 * angle) + 0.008 * Math.cos(23 * angle);
  const rim = Math.max(0, 1 - (outerEdge - radius) / rimWidth);
  const texture = 0.32 + 0.25 * sector * fibers - 0.34 * sector * pits + 0.65 * sector * flecks;
  return texture * (0.55 + 0.45 * diffuse) * (1 - 0.85 * rim);
}

const upperLashes = [
  { u: -0.66, length: 0.097 },
  { u: -0.46, length: 0.139 },
  { u: -0.23, length: 0.104 },
  { u: 0.04, length: 0.150 },
  { u: 0.27, length: 0.118 },
  { u: 0.49, length: 0.135 },
  { u: 0.67, length: 0.090 },
];

function eyelashShade(u, distance) {
  let shade = 0;
  for (const lash of upperLashes) {
    if (distance >= lash.length) continue;
    const progress = distance / lash.length;
    const center = lash.u + lash.u * distance * 0.72;
    const width = 0.037 - 0.02 * progress;
    const coverage = Math.max(0, 1 - Math.abs(u - center) / width);
    shade = Math.max(shade, coverage * (1 - progress));
  }
  return shade;
}

let yaw = 0;
let pitch = 0;
let targetYaw = 0;
let targetPitch = 0;
let pupilRadius = relaxedPupilRadius;
let targetPupilRadius = relaxedPupilRadius;
let squintAmount = 0;
let targetSquint = 0;
let frame = 0;
let rippleFrame = 0;
let previousTime = 0;
let blinkStartedAt = -Infinity;
let activeBlink = fullBlink;
let tremorStartedAt = -Infinity;
let blinkTimer;
let previousBlinkDelay;
let tremorTimer;
let fixationTimer;
let idleGazeTimer;
let glanceTimer;
let projectGazeTimer;
let projectGazeActive = false;
let squintTimer;
let pointerNearEye = false;
let startleTimer;
let pointerX = null;
let pointerY = null;
let pointerYaw = 0;
let pointerPitch = 0;

function blinkAmountAt(time) {
  const elapsed = Math.max(0, time - blinkStartedAt);
  const { closeDuration, holdUntil, duration } = activeBlink;
  if (elapsed < closeDuration) return 1 - Math.cos(elapsed / closeDuration * Math.PI / 2);

  const opening = Math.max(0, Math.min(1, (elapsed - holdUntil) / (duration - holdUntil)));
  return 1 - Math.sin(opening * Math.PI / 2);
}

function drawEye(time = performance.now()) {
  const cellWidth = canvas.width / columns;
  const cellHeight = canvas.height / rows;
  const cosPitch = Math.cos(pitch);
  const gazeX = Math.sin(yaw) * cosPitch;
  const gazeY = Math.sin(pitch);
  const gazeZ = Math.cos(yaw) * cosPitch;
  // Rotate the face of the eye directly toward its gaze, including diagonal tilt.
  const rotationScale = 1 / (1 + gazeZ);
  const faceXX = 1 - gazeX * gazeX * rotationScale;
  const faceYY = 1 - gazeY * gazeY * rotationScale;
  const faceXY = -gazeX * gazeY * rotationScale;
  const blinkAmount = blinkAmountAt(time);
  const upperClosure = Math.max(blinkAmount * activeBlink.upper, squintAmount * 0.72);
  const lowerClosure = Math.max(blinkAmount * activeBlink.lower, squintAmount * 0.64);
  const upperLid = 0.21 - 1.27 * (1 - upperClosure);
  const lowerLid = 0.21 + 0.83 * (1 - lowerClosure);
  const lidDetail = Math.max(0, Math.min(1, (Math.max(blinkAmount, squintAmount * 0.45) - 0.22) * 3));
  // The reflections slide against the iris as the eye turns away from the light.
  const glintU = 0.15 - 0.26 * gazeX;
  const glintV = -0.24 - 0.18 * gazeY;
  const tremorProgress = Math.max(0, time - tremorStartedAt) / tremorDuration;
  let irisOffsetU = 0;
  let irisOffsetV = 0;
  if (tremorProgress < 1 && blinkAmount === 0 && !reducedMotion.matches) {
    const strength = Math.sin(Math.PI * tremorProgress);
    irisOffsetU = 0.021 * strength * Math.sin(tremorProgress * 39);
    irisOffsetV = 0.014 * strength * Math.sin(tremorProgress * 57);
  }

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.font = 'bold ' + (cellHeight * 0.94) + 'px "Courier New", monospace';
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  for (const { column, row, x, y, z, diffuse } of surface) {
    const u = faceXX * x + faceXY * y - gazeX * z;
    const v = faceXY * x + faceYY * y - gazeY * z;
    const localDepth = gazeX * x + gazeY * y + gazeZ * z;
    const irisU = u - irisOffsetU;
    const irisV = v - irisOffsetV;
    const irisRadius = Math.hypot(irisU, irisV);
    let irisAngle = 0;
    let irisEdge = 0;
    if (localDepth > 0 && irisRadius < 0.665) {
      irisAngle = Math.atan2(irisV, irisU);
      irisEdge = 0.64 + 0.016 * Math.sin(7 * irisAngle + 0.4) + 0.009 * Math.cos(17 * irisAngle);
    }

    let light;
    if (irisRadius < irisEdge) {
      const glintX = u - glintU;
      const glintY = v - glintV;
      const mainGlint = Math.exp(-((glintX / 0.069) ** 2 + (glintY / 0.039) ** 2));
      const faintGlint = Math.exp(-(((glintX - 0.12) / 0.037) ** 2 + ((glintY - 0.105) / 0.041) ** 2));
      light = irisShade(irisAngle, irisRadius, irisEdge, diffuse) + 0.99 * mainGlint + 0.34 * faintGlint;
    } else {
      const grain = Math.sin(u * 124 + v * 82) * Math.sin(v * 107 - u * 51);
      light = (0.26 + 0.61 * diffuse) * (0.72 + 0.28 * z) + 0.035 * grain;
      if (localDepth > 0) light -= veinShade(u, v);
    }

    // The lids cover only the forward hemisphere and fade into the globe at its edge.
    if (upperClosure > 0 && localDepth > 0) {
      const lidCurve = Math.sqrt(Math.max(0, 1 - u * u));
      const upperDistance = upperLid * lidCurve - v;
      const lowerDistance = v - lowerLid * lidCurve;
      const distanceToOpening = Math.max(upperDistance, lowerDistance);
      if (distanceToOpening >= 0) {
        const coverage = Math.min(1, localDepth / 0.16);
        const crease = 1 - 0.8 * Math.max(0, 1 - distanceToOpening / 0.13);
        let lidLight = (0.21 + 0.46 * diffuse) * (0.7 + 0.3 * z) * crease;
        if (lidDetail > 0) {
          if (upperDistance >= lowerDistance && upperDistance < 0.15) {
            lidLight -= 0.48 * lidDetail * eyelashShade(u, upperDistance);
          } else if (lowerDistance > upperDistance) {
            const rim = Math.max(0, 1 - Math.abs(lowerDistance - 0.042) / 0.045);
            lidLight += 0.29 * lidDetail * rim * (1 - u * u);
          }
        }
        light += coverage * (lidLight - light);
      }
    }
    light = Math.max(0, Math.min(1, light));

    const character = characters[Math.round(light * (characters.length - 1))];
    if (character === ' ') continue;

    context.fillStyle = shades[Math.floor(light * (shades.length - 1))];
    context.fillText(character, (column + 0.5) * cellWidth, (row + 0.5) * cellHeight);
  }
}

function requestDraw() {
  if (!frame) frame = requestAnimationFrame(animate);
}

function animate(time) {
  frame = 0;
  const elapsed = previousTime ? time - previousTime : 1000 / 60;
  const snap = reducedMotion.matches;
  const step = snap ? 1 : 1 - Math.exp(-elapsed / 48);
  yaw += (targetYaw - yaw) * step;
  pitch += (targetPitch - pitch) * step;

  const turning = Math.hypot(targetYaw - yaw, targetPitch - pitch) >= 0.002;
  if (!turning) {
    yaw = targetYaw;
    pitch = targetPitch;
  }

  const pupilDifference = targetPupilRadius - pupilRadius;
  const pupilResponseTime = pupilDifference < 0 ? 90 : 420;
  pupilRadius += pupilDifference * (snap ? 1 : 1 - Math.exp(-elapsed / pupilResponseTime));
  const adjustingPupil = Math.abs(targetPupilRadius - pupilRadius) >= 0.0005;
  if (!adjustingPupil) pupilRadius = targetPupilRadius;

  const squintResponseTime = targetSquint > squintAmount ? 190 : 110;
  squintAmount += (targetSquint - squintAmount) * (snap ? 1 : 1 - Math.exp(-elapsed / squintResponseTime));
  const adjustingSquint = Math.abs(targetSquint - squintAmount) >= 0.002;
  if (!adjustingSquint) squintAmount = targetSquint;

  const blinking = time - blinkStartedAt < activeBlink.duration;
  const trembling = time - tremorStartedAt < tremorDuration;
  if (turning || adjustingPupil || adjustingSquint || blinking || trembling) {
    previousTime = time;
    requestDraw();
  } else {
    previousTime = 0;
  }

  drawEye(time);
}

function lookAt(nextYaw, nextPitch) {
  targetYaw = nextYaw;
  targetPitch = nextPitch;
  if (yaw !== targetYaw || pitch !== targetPitch) requestDraw();
}

function gazeToward(dx, dy, distance) {
  const focusDistance = Math.max(90, Math.min(innerWidth, innerHeight) * 0.34);
  const turn = Math.min(maxTurn, Math.atan2(distance, focusDistance));
  const scale = distance > 0 ? Math.sin(turn) / distance : 0;
  return [Math.atan2(dx * scale, Math.cos(turn)), Math.asin(dy * scale)];
}

function setPupilTarget(radius) {
  targetPupilRadius = radius;
  if (pupilRadius !== targetPupilRadius) requestDraw();
}

function scheduleBlink() {
  clearTimeout(blinkTimer);
  if (document.hidden || reducedMotion.matches) return;
  let delay = 3000 + Math.floor(Math.random() * 3000);
  if (delay === previousBlinkDelay) delay += 1;
  previousBlinkDelay = delay;
  blinkTimer = setTimeout(() => {
    const style = !pointerNearEye && activeBlink !== partialBlink && Math.random() < 0.27 ? partialBlink : fullBlink;
    blink(style);
  }, delay);
}

function blink(style = fullBlink) {
  const now = performance.now();
  const started = now - blinkStartedAt >= activeBlink.duration;
  if (started) {
    activeBlink = style;
    blinkStartedAt = now;
    tremorStartedAt = -Infinity;
    requestDraw();
  }
  scheduleBlink();
  return started;
}

function stopBlinkRipple() {
  if (!rippleFrame) return;
  cancelAnimationFrame(rippleFrame);
  rippleFrame = 0;
  rippleContext.clearRect(0, 0, rippleCanvas.width, rippleCanvas.height);
}

function startBlinkRipple() {
  if (!rippleContext || reducedMotion.matches || document.hidden) return;
  stopBlinkRipple();

  const page = document.documentElement;
  const spacing = parseFloat(getComputedStyle(page).backgroundSize);
  const grid = page.getBoundingClientRect();
  const eye = canvas.getBoundingClientRect();
  const centerX = eye.left + eye.width / 2;
  const centerY = eye.top + eye.height / 2;
  const gridX = grid.left + grid.width / 2;
  const gridY = grid.top + grid.height / 2;
  const startRadius = eye.width * 0.46;
  const endRadius = eye.width * 0.9;
  const band = 15;
  const reach = endRadius + band;
  const width = rippleCanvas.clientWidth;
  const height = rippleCanvas.clientHeight;
  const scale = Math.min(devicePixelRatio, 2);
  rippleCanvas.width = Math.ceil(width * scale);
  rippleCanvas.height = Math.ceil(height * scale);
  rippleContext.setTransform(scale, 0, 0, scale, 0, 0);
  rippleContext.fillStyle = '#9ab3c9';

  const firstX = gridX + Math.ceil((Math.max(0, centerX - reach) - gridX) / spacing) * spacing;
  const firstY = gridY + Math.ceil((Math.max(0, centerY - reach) - gridY) / spacing) * spacing;
  const lastX = Math.min(width, centerX + reach);
  const lastY = Math.min(height, centerY + reach);
  const dots = [];
  for (let y = firstY; y <= lastY; y += spacing) {
    for (let x = firstX; x <= lastX; x += spacing) {
      const distance = Math.hypot(x - centerX, y - centerY);
      if (distance < startRadius - band || distance > reach || Math.random() > 0.4) continue;
      dots.push({ x, y, distance, strength: 0.14 + Math.random() * 0.15 });
    }
  }

  const startedAt = performance.now();
  function drawRipple(time) {
    rippleFrame = 0;
    rippleContext.clearRect(0, 0, width, height);
    const progress = Math.max(0, (time - startedAt) / 920);
    if (progress >= 1) return;

    const spread = 1 - (1 - progress) ** 1.45;
    const radius = startRadius + (endRadius - startRadius) * spread;
    const fade = Math.sin(Math.PI * progress);
    for (const { x, y, distance, strength } of dots) {
      const intensity = 1 - Math.abs(distance - radius) / band;
      if (intensity <= 0) continue;
      rippleContext.globalAlpha = fade * intensity * strength;
      rippleContext.beginPath();
      rippleContext.arc(x, y, 0.75, 0, Math.PI * 2);
      rippleContext.fill();
    }
    rippleFrame = requestAnimationFrame(drawRipple);
  }
  rippleFrame = requestAnimationFrame(drawRipple);
}

function scheduleTremor() {
  clearTimeout(tremorTimer);
  if (document.hidden || reducedMotion.matches) return;
  tremorTimer = setTimeout(() => {
    const now = performance.now();
    if (now - blinkStartedAt >= activeBlink.duration) {
      tremorStartedAt = now;
      requestDraw();
    }
    scheduleTremor();
  }, 2700 + Math.random() * 2800);
}

function scheduleGlance() {
  clearTimeout(glanceTimer);
  if (document.hidden || reducedMotion.matches) return;
  glanceTimer = setTimeout(() => {
    const cornerYaw = Math.random() < 0.5 ? -0.85 : 0.85;
    const cornerPitch = Math.random() < 0.5 ? -0.48 : 0.48;
    lookAt(cornerYaw, cornerPitch);
    glanceTimer = setTimeout(() => {
      lookAt(0, 0);
      scheduleGlance();
    }, 650);
  }, 8000 + Math.random() * 7000);
}

function updateIdleEffects() {
  if (document.hidden || reducedMotion.matches) {
    tremorStartedAt = -Infinity;
    stopBlinkRipple();
    releasePointer();
    requestDraw();
  } else {
    scheduleGlance();
  }
  scheduleBlink();
  scheduleTremor();
}

function updateEyeHover(nearEye) {
  if (nearEye === pointerNearEye) return;
  pointerNearEye = nearEye;
  clearTimeout(squintTimer);
  if (nearEye) {
    clearTimeout(glanceTimer);
    if (!startleTimer) {
      const hasDirection = Math.hypot(pointerYaw, pointerPitch) > 0.12;
      startle(hasDirection ? pointerYaw : 0.65, hasDirection ? pointerPitch : -0.25);
    }
    squintTimer = setTimeout(() => {
      targetSquint = 1;
      requestDraw();
    }, 620);
  } else {
    targetSquint = 0;
    if (squintAmount > 0) requestDraw();
  }
}

function startle(incomingYaw, incomingPitch) {
  blink(reflexBlink);
  if (reducedMotion.matches) return;

  clearTimeout(fixationTimer);
  fixationTimer = undefined;
  lookAt(-0.76 * incomingYaw, -0.76 * incomingPitch);
  startleTimer = setTimeout(() => {
    startleTimer = undefined;
    lookAt(pointerYaw, pointerPitch);
  }, 540);
}

function followPointer(event) {
  if (event.pointerType === 'touch' || projectGazeActive) return;
  if (pointerX !== null && Math.hypot(event.clientX - pointerX, event.clientY - pointerY) < 3) return;

  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width) return;
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  const dx = event.clientX - centerX;
  const dy = event.clientY - centerY;
  const distance = Math.hypot(dx, dy);
  pointerX = event.clientX;
  pointerY = event.clientY;

  updateEyeHover(Math.abs(dx) <= bounds.width / 2 && Math.abs(dy) <= bounds.height / 2);
  const proximity = Math.max(0, Math.min(1, (0.68 - distance / bounds.width) / 0.48));
  const constriction = proximity * proximity * (3 - 2 * proximity);
  setPupilTarget(relaxedPupilRadius - (relaxedPupilRadius - constrictedPupilRadius) * constriction);

  [pointerYaw, pointerPitch] = gazeToward(dx, dy, distance);

  if (reducedMotion.matches) {
    lookAt(pointerYaw, pointerPitch);
    return;
  }

  clearTimeout(glanceTimer);
  // Hold a brief fixation before jumping to the latest pointer position.
  if (!startleTimer && !fixationTimer) {
    fixationTimer = setTimeout(() => {
      fixationTimer = undefined;
      lookAt(pointerYaw, pointerPitch);
    }, 90 + Math.random() * 55);
  }
  clearTimeout(idleGazeTimer);
  idleGazeTimer = setTimeout(() => {
    lookAt(0, 0);
    if (!pointerNearEye) scheduleGlance();
  }, 1050 + Math.random() * 450);
}

function cancelPointerGaze() {
  clearTimeout(fixationTimer);
  clearTimeout(idleGazeTimer);
  clearTimeout(startleTimer);
  fixationTimer = undefined;
  startleTimer = undefined;
  updateEyeHover(false);
}

function alternateProjectGaze(towardLabel) {
  if (towardLabel) {
    const eyeBounds = canvas.getBoundingClientRect();
    const labelBounds = projectLabel.getBoundingClientRect();
    const dx = labelBounds.left + labelBounds.width / 2 - (eyeBounds.left + eyeBounds.width / 2);
    const dy = labelBounds.top + labelBounds.height / 2 - (eyeBounds.top + eyeBounds.height / 2);
    lookAt(...gazeToward(dx, dy, Math.hypot(dx, dy)));
  } else {
    lookAt(0, 0);
  }

  const hold = towardLabel ? 400 + Math.random() * 180 : 900 + Math.random() * 420;
  projectGazeTimer = setTimeout(() => alternateProjectGaze(!towardLabel), hold);
}

function scheduleProjectGaze(event) {
  if (event.pointerType === 'touch' || document.hidden || reducedMotion.matches || projectGazeActive) return;
  if (projectLabel.getAttribute('aria-expanded') === 'true') return;
  clearTimeout(projectGazeTimer);
  projectGazeTimer = setTimeout(() => {
    cancelPointerGaze();
    clearTimeout(glanceTimer);
    projectGazeActive = true;
    alternateProjectGaze(true);
  }, 3500);
}

function stopProjectGaze() {
  clearTimeout(projectGazeTimer);
  projectGazeTimer = undefined;
  projectGazeActive = false;
}

function releasePointer() {
  cancelPointerGaze();
  stopProjectGaze();
  pointerX = null;
  pointerY = null;
  pointerYaw = 0;
  pointerPitch = 0;
  setPupilTarget(relaxedPupilRadius);
  lookAt(0, 0);
  scheduleGlance();
}

function resizeEye() {
  const size = Math.round(canvas.getBoundingClientRect().width * devicePixelRatio);
  if (!size) return;
  canvas.width = size;
  canvas.height = size;
  drawEye();
}

new ResizeObserver(resizeEye).observe(canvas);
eyeTrigger.addEventListener('click', () => {
  if (blink()) startBlinkRipple();
});
eyeTrigger.addEventListener('pointerenter', (event) => {
  if (event.pointerType !== 'touch') updateEyeHover(true);
});
eyeTrigger.addEventListener('pointerleave', (event) => {
  if (event.pointerType !== 'touch') updateEyeHover(false);
});
projectLabel?.closest('nav')?.addEventListener('click', releasePointer);
projectLabel?.addEventListener('pointerenter', scheduleProjectGaze);
projectLabel?.addEventListener('pointerleave', (event) => {
  if (event.pointerType === 'touch') return;
  if (projectGazeActive) releasePointer();
  else stopProjectGaze();
});
document.addEventListener('visibilitychange', updateIdleEffects);
reducedMotion.addEventListener('change', updateIdleEffects);
window.addEventListener('resize', stopBlinkRipple);
window.addEventListener('pointermove', followPointer, { passive: true });
window.addEventListener('pointerout', (event) => {
  if (!event.relatedTarget) releasePointer();
});
window.addEventListener('blur', releasePointer);
updateIdleEffects();
