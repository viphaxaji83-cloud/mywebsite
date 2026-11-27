const canvas = document.querySelector('#eye');
const eyeTrigger = document.querySelector('#eye-trigger');
const context = canvas.getContext('2d');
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
const veinSegments = veinPaths.flatMap((points) =>
  points.slice(1).map(([endX, endY], index) => {
    const [x, y] = points[index];
    const dx = endX - x;
    const dy = endY - y;
    return { x, y, dx, dy, lengthSquared: dx * dx + dy * dy };
  })
);

function veinShade(u, v) {
  let distanceSquared = Infinity;
  for (const { x, y, dx, dy, lengthSquared } of veinSegments) {
    const offsetX = u - x;
    const offsetY = v - y;
    const projection = (offsetX * dx + offsetY * dy) / lengthSquared;
    const position = Math.max(0, Math.min(1, projection));
    const segmentDistance = (offsetX - position * dx) ** 2 + (offsetY - position * dy) ** 2;
    distanceSquared = Math.min(distanceSquared, segmentDistance);
  }
  return 0.24 * Math.max(0, 1 - distanceSquared / 0.0012);
}

function irisShade(u, v, radius, diffuse) {
  const angle = Math.atan2(v, u);
  const pupilEdge = pupilRadius + 0.015 * Math.sin(3 * angle + 0.4)
    + 0.009 * Math.sin(7 * angle - 0.7);
  if (radius < pupilEdge) return 0.015;

  const fibers = 0.5 + 0.28 * Math.sin(39 * angle + 10 * radius)
    + 0.22 * Math.sin(67 * angle - 13 * radius);
  const rim = Math.max(0, (radius - 0.54) / 0.1);
  return (0.16 + 0.33 * fibers) * (0.55 + 0.45 * diffuse) * (1 - 0.85 * rim);
}

let yaw = 0;
let pitch = 0;
let targetYaw = 0;
let targetPitch = 0;
let pupilRadius = relaxedPupilRadius;
let targetPupilRadius = relaxedPupilRadius;
let frame = 0;
let previousTime = 0;
let blinkStartedAt = -Infinity;
let activeBlink = fullBlink;
let tremorStartedAt = -Infinity;
let blinkTimer;
let tremorTimer;
let fixationTimer;
let idleGazeTimer;
let glanceTimer;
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
  const upperLid = 0.21 - 1.27 * (1 - blinkAmount * activeBlink.upper);
  const lowerLid = 0.21 + 0.83 * (1 - blinkAmount * activeBlink.lower);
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

    // Project the eyelid curves in the same rotated coordinates as the iris.
    let distanceToOpening = -1;
    if (blinkAmount > 0) {
      const lidCurve = Math.sqrt(Math.max(0, 1 - u * u));
      distanceToOpening = Math.max(upperLid * lidCurve - v, v - lowerLid * lidCurve);
    }
    let light;
    if (distanceToOpening >= 0) {
      const front = Math.max(0, Math.min(1, localDepth / 0.16));
      const crease = 1 - 0.8 * front * Math.max(0, 1 - distanceToOpening / 0.13);
      light = (0.21 + 0.46 * diffuse) * (0.7 + 0.3 * z) * crease;
    } else if (localDepth > 0 && irisRadius < 0.64) {
      const glint = Math.exp(-175 * ((irisU - 0.22) ** 2 + (irisV + 0.29) ** 2));
      light = irisShade(irisU, irisV, irisRadius, diffuse) + 0.68 * glint;
    } else {
      const grain = Math.sin(u * 124 + v * 82) * Math.sin(v * 107 - u * 51);
      light = (0.26 + 0.61 * diffuse) * (0.72 + 0.28 * z) + 0.035 * grain;
      if (localDepth > 0) light -= veinShade(u, v);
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

  const blinking = time - blinkStartedAt < activeBlink.duration;
  const trembling = time - tremorStartedAt < tremorDuration;
  if (turning || adjustingPupil || blinking || trembling) {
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

function setPupilTarget(radius) {
  targetPupilRadius = radius;
  if (pupilRadius !== targetPupilRadius) requestDraw();
}

function scheduleBlink() {
  clearTimeout(blinkTimer);
  if (document.hidden || reducedMotion.matches) return;
  blinkTimer = setTimeout(() => {
    const style = activeBlink !== partialBlink && Math.random() < 0.27 ? partialBlink : fullBlink;
    blink(style);
  }, 5200 + Math.random() * 5100);
}

function blink(style = fullBlink) {
  const now = performance.now();
  if (now - blinkStartedAt >= activeBlink.duration) {
    activeBlink = style;
    blinkStartedAt = now;
    tremorStartedAt = -Infinity;
    requestDraw();
  }
  scheduleBlink();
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
    releasePointer();
    requestDraw();
  } else {
    scheduleGlance();
  }
  scheduleBlink();
  scheduleTremor();
}

function followPointer(event) {
  if (event.pointerType === 'touch') return;
  if (pointerX !== null && Math.hypot(event.clientX - pointerX, event.clientY - pointerY) < 3) return;
  pointerX = event.clientX;
  pointerY = event.clientY;

  const bounds = canvas.getBoundingClientRect();
  const dx = pointerX - (bounds.left + bounds.width / 2);
  const dy = pointerY - (bounds.top + bounds.height / 2);
  const distance = Math.hypot(dx, dy);
  const proximity = Math.max(0, Math.min(1, (0.68 - distance / bounds.width) / 0.48));
  const constriction = proximity * proximity * (3 - 2 * proximity);
  setPupilTarget(relaxedPupilRadius - (relaxedPupilRadius - constrictedPupilRadius) * constriction);

  const focusDistance = Math.max(90, Math.min(innerWidth, innerHeight) * 0.34);
  const turn = Math.min(maxTurn, Math.atan2(distance, focusDistance));
  const scale = distance > 0 ? Math.sin(turn) / distance : 0;
  pointerYaw = Math.atan2(dx * scale, Math.cos(turn));
  pointerPitch = Math.asin(dy * scale);
  if (reducedMotion.matches) {
    lookAt(pointerYaw, pointerPitch);
    return;
  }

  clearTimeout(glanceTimer);
  // Hold a brief fixation before jumping to the latest pointer position.
  if (!fixationTimer) {
    fixationTimer = setTimeout(() => {
      fixationTimer = undefined;
      lookAt(pointerYaw, pointerPitch);
    }, 90 + Math.random() * 55);
  }
  clearTimeout(idleGazeTimer);
  idleGazeTimer = setTimeout(() => {
    lookAt(0, 0);
    scheduleGlance();
  }, 1050 + Math.random() * 450);
}

function releasePointer() {
  clearTimeout(fixationTimer);
  clearTimeout(idleGazeTimer);
  fixationTimer = undefined;
  pointerX = null;
  pointerY = null;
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
eyeTrigger.addEventListener('click', () => blink());
document.addEventListener('visibilitychange', updateIdleEffects);
reducedMotion.addEventListener('change', updateIdleEffects);
window.addEventListener('pointermove', followPointer, { passive: true });
window.addEventListener('pointerout', (event) => {
  if (!event.relatedTarget) releasePointer();
});
window.addEventListener('blur', releasePointer);
updateIdleEffects();
