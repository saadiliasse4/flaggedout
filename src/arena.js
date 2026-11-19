import * as THREE from 'three';
import { isRandomingEnabled } from './randoming.js';

const ARENA_RADIUS = 5.95;
const ARENA_SURFACE_COLOR = 0x101b32;
const SHADOW_ROTATION_SPEED = 0.32;
const BORDER_ROTATION_SPEED = (Math.PI * 2) / 9;
const BORDER_HUE_SPEED = 0.08;
const DEFAULT_ARENA_THEME = {
  name: 'Midnight',
  surfaceColor: 0x101b32,
  surfaceCenter: '#14243c',
  surfaceEdge: '#0b1325',
  centerColor: 0x17436a,
  accentColor: 0x41dff5,
  secondaryColor: 0x43aaff,
  shadowColor: 0x8f82ff,
  borderHueOffset: 0,
  tickCount: 0,
  markingStyle: 'none',
  centerShape: 'circle',
  borderStyle: 'single',
  borderDetailRadii: [],
  borderSegmentCount: 0,
  lightIntensity: 31,
  ringShape: { name: 'Circle', kind: 'circle', angleOffset: 0 },
  ringRadii: [1.35],
  shadowShapeIndex: 0,
  shadowRotationMultiplier: 1,
  borderRotationMultiplier: 1,
  rotationPauseChance: 0
};
const CENTER_SHAPES = ['circle', 'hexagon', 'diamond', 'star', 'cross'];
const RING_SHAPES = [
  { name: 'Circle', kind: 'circle' },
  { name: 'Oval', kind: 'ellipse', horizontalScale: 1.3, verticalScale: 0.76 },
  { name: 'Triangle', kind: 'polygon', sides: 3 },
  { name: 'Square', kind: 'polygon', sides: 4 },
  { name: 'Diamond', kind: 'polygon', sides: 4, rotation: Math.PI / 4 },
  { name: 'Pentagon', kind: 'polygon', sides: 5 },
  { name: 'Hexagon', kind: 'polygon', sides: 6 },
  { name: 'Octagon', kind: 'polygon', sides: 8 },
  { name: 'Four-point star', kind: 'star', points: 4, innerScale: 0.52 },
  { name: 'Five-point star', kind: 'star', points: 5, innerScale: 0.48 },
  { name: 'Six-point star', kind: 'star', points: 6, innerScale: 0.52 },
  { name: 'Six-wave', kind: 'wave', lobes: 6, amplitude: 0.14 },
  { name: 'Eight-wave', kind: 'wave', lobes: 8, amplitude: 0.12 },
  { name: 'Twelve-tooth gear', kind: 'gear', teeth: 12, amplitude: 0.16 },
  { name: 'Four-leaf clover', kind: 'clover', lobes: 4, amplitude: 0.22 }
];
const SHADOW_SHAPES = [
  { name: 'Slim blades', innerWidth: 0.12, outerWidth: 0.07 },
  { name: 'Broad fans', innerWidth: 0.3, outerWidth: 0.24 },
  { name: 'Pointed tips', innerWidth: 0.28, outerWidth: 0.015 },
  { name: 'Root-pointed', innerWidth: 0.015, outerWidth: 0.28 },
  { name: 'Short blades', innerScale: 0.45, innerWidth: 0.22, outerWidth: 0.16 },
  { name: 'Long blades', innerScale: 0.08, innerWidth: 0.2, outerWidth: 0.12 },
  { name: 'Clockwise curves', innerWidth: 0.2, outerWidth: 0.14, curve: 0.34 },
  { name: 'Counterclockwise curves', innerWidth: 0.2, outerWidth: 0.14, curve: -0.34 },
  { name: 'S-curves', innerWidth: 0.18, outerWidth: 0.14, curve: 0.12, edgeWave: 0.08, waves: 2 },
  { name: 'Scalloped blades', innerWidth: 0.21, outerWidth: 0.16, edgeWave: 0.07, waves: 4 },
  { name: 'Hourglass blades', kind: 'hourglass', innerWidth: 0.32, outerWidth: 0.32 },
  { name: 'Double blades', kind: 'double', innerWidth: 0.09, outerWidth: 0.06, separation: 0.11 },
  { name: 'Dotted rays', kind: 'dots', innerWidth: 0.08, outerWidth: 0.06 },
  { name: 'Forked tips', kind: 'fork', innerWidth: 0.22, outerWidth: 0.08, separation: 0.09 },
  { name: 'Petal fans', innerWidth: 0.34, outerWidth: 0.1, edgeWave: 0.05, waves: 1 }
];
const RING_LAYOUTS = [[1.55], [1.2, 2.55], [1.05, 1.85, 2.7], [2.2, 2.8]];
const MARKING_STYLES = ['none', 'ticks', 'spokes', 'quadrants'];
const BORDER_STYLES = ['single', 'double', 'triple', 'segmented'];

function randomBetween(minimum, maximum) {
  return minimum + Math.random() * (maximum - minimum);
}

function randomColor(hue, minimumSaturation, maximumSaturation, minimumLightness, maximumLightness) {
  return new THREE.Color().setHSL(
    (hue + 1) % 1,
    randomBetween(minimumSaturation, maximumSaturation),
    randomBetween(minimumLightness, maximumLightness)
  );
}

function getRingShapePoints(shape, radius, angleOffset = 0) {
  const pointCount = shape.kind === 'polygon' ? shape.sides
    : shape.kind === 'star' ? shape.points * 2
      : 128;
  const points = [];
  for (let index = 0; index < pointCount; index++) {
    const angle = angleOffset + (shape.rotation || 0) + (index / pointCount) * Math.PI * 2 - Math.PI / 2;
    let pointRadius = radius;
    if (shape.kind === 'star' && index % 2 === 1) pointRadius *= shape.innerScale;
    if (shape.kind === 'wave') pointRadius *= 1 + shape.amplitude * Math.cos(shape.lobes * angle);
    if (shape.kind === 'gear') pointRadius *= 1 + shape.amplitude * Math.cos(shape.teeth * angle);
    if (shape.kind === 'clover') pointRadius *= 1 + shape.amplitude * Math.cos(shape.lobes * angle);
    const horizontalScale = shape.kind === 'ellipse' ? shape.horizontalScale : 1;
    const verticalScale = shape.kind === 'ellipse' ? shape.verticalScale : 1;
    points.push(new THREE.Vector3(
      Math.cos(angle) * pointRadius * horizontalScale,
      0,
      Math.sin(angle) * pointRadius * verticalScale
    ));
  }
  return points;
}

function createRandomArenaTheme() {
  const hue = Math.random();
  const center = randomColor(hue + randomBetween(-0.025, 0.025), 0.38, 0.62, 0.11, 0.18);
  const edge = randomColor(hue + randomBetween(-0.035, 0.035), 0.42, 0.68, 0.045, 0.09);
  const floor = randomColor(hue + randomBetween(-0.025, 0.025), 0.48, 0.72, 0.16, 0.25);
  const accentHue = (hue + randomBetween(0.2, 0.68)) % 1;
  const accent = randomColor(accentHue, 0.78, 1, 0.58, 0.76);
  const secondary = randomColor(accentHue + randomBetween(0.08, 0.42), 0.72, 1, 0.48, 0.68);
  const shadow = randomColor(hue + randomBetween(0.1, 0.9), 0.58, 0.92, 0.48, 0.68);
  const markingStyle = MARKING_STYLES[Math.floor(Math.random() * MARKING_STYLES.length)];
  const borderStyle = BORDER_STYLES[Math.floor(Math.random() * BORDER_STYLES.length)];
  const shadowShapeIndex = Math.floor(Math.random() * SHADOW_SHAPES.length);
  const ringShape = {
    ...RING_SHAPES[Math.floor(Math.random() * RING_SHAPES.length)],
    angleOffset: randomBetween(0, Math.PI * 2)
  };
  const borderDetailRadii = borderStyle === 'double'
    ? [5.55]
    : borderStyle === 'triple'
      ? [5.35, 5.62]
      : [];
  return {
    name: 'Random',
    surfaceColor: floor.getHex(),
    surfaceCenter: `#${center.getHexString()}`,
    surfaceEdge: `#${edge.getHexString()}`,
    centerColor: center.getHex(),
    accentColor: accent.getHex(),
    secondaryColor: secondary.getHex(),
    shadowColor: shadow.getHex(),
    borderHueOffset: Math.random(),
    ringShape,
    ringRadii: RING_LAYOUTS[Math.floor(Math.random() * RING_LAYOUTS.length)].slice(),
    shadowShapeIndex,
    shadowShapeName: SHADOW_SHAPES[shadowShapeIndex].name,
    tickCount: markingStyle === 'ticks' ? [8, 12, 16, 24, 32][Math.floor(Math.random() * 5)]
      : markingStyle === 'spokes' ? [8, 12, 16][Math.floor(Math.random() * 3)]
        : markingStyle === 'quadrants' ? 4 : 0,
    markingStyle,
    centerShape: CENTER_SHAPES[Math.floor(Math.random() * CENTER_SHAPES.length)],
    borderStyle,
    borderDetailRadii,
    borderSegmentCount: borderStyle === 'segmented' ? [32, 40, 48, 56][Math.floor(Math.random() * 4)] : 0,
    lightIntensity: randomBetween(22, 38),
    shadowRotationMultiplier: randomBetween(0.28, 2.2),
    borderRotationMultiplier: randomBetween(0.3, 2.5),
    rotationPauseChance: randomBetween(0.3, 0.7)
  };
}

function drawShadowBlade(context, center, innerRadius, outerRadius, startAngle, shape, angleShift = 0, widthScale = 1) {
  const edgePoints = [];
  const pointCount = 32;
  for (let index = 0; index <= pointCount; index++) {
    const progress = index / pointCount;
    let width = shape.innerWidth + (shape.outerWidth - shape.innerWidth) * progress;
    if (shape.kind === 'hourglass') width *= 0.12 + Math.abs(progress - 0.5) * 1.76;
    if (shape.edgeWave) width += Math.sin(progress * Math.PI * 2 * shape.waves) * shape.edgeWave;
    const angle = startAngle + angleShift + (shape.curve || 0) * progress;
    const radius = innerRadius + (outerRadius - innerRadius) * progress;
    edgePoints.push({
      x: center + Math.cos(angle + width * widthScale / 2) * radius,
      y: center + Math.sin(angle + width * widthScale / 2) * radius
    });
  }
  for (let index = pointCount; index >= 0; index--) {
    const progress = index / pointCount;
    let width = shape.innerWidth + (shape.outerWidth - shape.innerWidth) * progress;
    if (shape.kind === 'hourglass') width *= 0.12 + Math.abs(progress - 0.5) * 1.76;
    if (shape.edgeWave) width += Math.sin(progress * Math.PI * 2 * shape.waves) * shape.edgeWave;
    const angle = startAngle + angleShift + (shape.curve || 0) * progress;
    const radius = innerRadius + (outerRadius - innerRadius) * progress;
    edgePoints.push({
      x: center + Math.cos(angle - width * widthScale / 2) * radius,
      y: center + Math.sin(angle - width * widthScale / 2) * radius
    });
  }
  context.beginPath();
  context.moveTo(edgePoints[0].x, edgePoints[0].y);
  for (let index = 1; index < edgePoints.length; index++) {
    context.lineTo(edgePoints[index].x, edgePoints[index].y);
  }
  context.closePath();
  context.fill();
}

function drawRotatingShadows(canvas, shapeIndex) {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not draw the rotating arena shadows.');
  context.clearRect(0, 0, canvas.width, canvas.height);
  const center = canvas.width / 2;
  const shape = SHADOW_SHAPES[shapeIndex];
  const innerRadius = center * (shape.innerScale ?? 0.2);
  const outerRadius = center * 0.96;
  const gradient = context.createRadialGradient(center, center, innerRadius, center, center, outerRadius);
  gradient.addColorStop(0, 'rgba(121, 116, 255, 0.08)');
  gradient.addColorStop(0.28, 'rgba(143, 130, 255, 0.48)');
  gradient.addColorStop(0.78, 'rgba(155, 139, 255, 0.58)');
  gradient.addColorStop(1, 'rgba(119, 128, 242, 0.18)');
  context.fillStyle = gradient;
  context.shadowColor = 'rgba(142, 126, 255, 0.45)';
  context.shadowBlur = 12;

  for (let index = 0; index < 6; index++) {
    const startAngle = (index / 6) * Math.PI * 2;
    if (shape.kind === 'dots') {
      for (let dot = 0; dot < 8; dot++) {
        const progress = dot / 7;
        const radius = innerRadius + (outerRadius - innerRadius) * progress;
        const angle = startAngle + 0.06 * progress;
        const dotRadius = center * (0.012 - progress * 0.006);
        context.beginPath();
        context.arc(center + Math.cos(angle) * radius, center + Math.sin(angle) * radius, dotRadius, 0, Math.PI * 2);
        context.fill();
      }
    } else if (shape.kind === 'double') {
      drawShadowBlade(context, center, innerRadius, outerRadius, startAngle, shape, -shape.separation, 0.62);
      drawShadowBlade(context, center, innerRadius, outerRadius, startAngle, shape, shape.separation, 0.62);
    } else if (shape.kind === 'fork') {
      drawShadowBlade(context, center, innerRadius, outerRadius * 0.82, startAngle, shape);
      drawShadowBlade(context, center, outerRadius * 0.8, outerRadius, startAngle, shape, -shape.separation, 0.52);
      drawShadowBlade(context, center, outerRadius * 0.8, outerRadius, startAngle, shape, shape.separation, 0.52);
    } else {
      drawShadowBlade(context, center, innerRadius, outerRadius, startAngle, shape);
    }
  }
}

function createRotatingShadows() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  drawRotatingShadows(canvas, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createArenaBorderTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 16;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the arena border texture.');

  const gradient = context.createLinearGradient(0, 0, canvas.width, 0);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 0.68)');
  gradient.addColorStop(0.65, 'rgba(255, 255, 255, 0.68)');
  gradient.addColorStop(0.75, 'rgba(255, 255, 255, 0.95)');
  gradient.addColorStop(0.772, '#fff');
  gradient.addColorStop(0.783, '#fff');
  gradient.addColorStop(0.806, '#fff');
  gradient.addColorStop(0.85, 'rgba(255, 255, 255, 0.68)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0.68)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function addRing(parent, radius, thickness, color, opacity = 1) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius - thickness, radius + thickness, 160),
    new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false
    })
  );
  ring.rotation.x = -Math.PI / 2;
  parent.add(ring);
  return ring;
}

export function createArena(scene) {
  const floorGroup = new THREE.Group();
  const flatGroup = new THREE.Group();
  const threeDGroup = new THREE.Group();
  const glowGroup = new THREE.Group();
  const shadowGroup = new THREE.Group();
  const themeDecorationGroup = new THREE.Group();
  const centerMarkGroup = new THREE.Group();
  threeDGroup.visible = false;
  floorGroup.add(flatGroup, threeDGroup);
  scene.add(floorGroup);
  flatGroup.add(glowGroup);
  glowGroup.add(shadowGroup);
  glowGroup.add(themeDecorationGroup, centerMarkGroup);

  const surface = new THREE.Mesh(
    new THREE.CircleGeometry(ARENA_RADIUS, 160),
    new THREE.MeshBasicMaterial({
      color: ARENA_SURFACE_COLOR,
      fog: false
    })
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = -0.035;
  surface.receiveShadow = true;
  flatGroup.add(surface);

  const shadows = new THREE.Mesh(
    new THREE.CircleGeometry(ARENA_RADIUS - 0.08, 160),
    new THREE.MeshBasicMaterial({
      map: createRotatingShadows(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false
    })
  );
  shadows.rotation.x = -Math.PI / 2;
  shadows.position.y = -0.024;
  shadows.renderOrder = 1;
  shadowGroup.add(shadows);

  addRing(glowGroup, 1.35, 0.018, 0x8beaff, 0.42).position.y = -0.014;

  const center = new THREE.Mesh(
    new THREE.CircleGeometry(1.16, 96),
    new THREE.MeshBasicMaterial({ color: 0x17436a, transparent: true, opacity: 0.32, fog: false, toneMapped: false })
  );
  center.rotation.x = -Math.PI / 2;
  center.position.y = -0.012;
  glowGroup.add(center);

  const arenaEdge = addRing(glowGroup, ARENA_RADIUS, 0.06, 0x85bce0, 0.9);
  arenaEdge.position.y = -0.012;
  arenaEdge.renderOrder = 1;

  const animatedBorder = new THREE.Group();
  const border = new THREE.Mesh(
    new THREE.RingGeometry(ARENA_RADIUS - 0.19, ARENA_RADIUS + 0.025, 192),
    new THREE.MeshBasicMaterial({
      map: createArenaBorderTexture(),
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false
    })
  );
  border.rotation.x = -Math.PI / 2;
  border.renderOrder = 2;
  animatedBorder.position.y = -0.006;
  animatedBorder.add(border);
  flatGroup.add(animatedBorder);

  const edgeHighlight = addRing(glowGroup, ARENA_RADIUS, 0.012, 0x8beaff, 0.72);
  edgeHighlight.position.y = 0.001;
  edgeHighlight.renderOrder = 3;
  let borderHue = 0.78;
  let currentTheme = DEFAULT_ARENA_THEME;
  const borderColor = new THREE.Color();
  const borderHighlightColor = new THREE.Color();
  let borderHueProgress = borderHue;
  let borderPauseRemaining = 0;
  let borderPauseModeEnabled = isRandomingEnabled();
  let borderPauseTarget = 0;
  let borderPauseWillHappen = false;
  let rotationPauseRemaining = 0;
  let rotationPauseWait = 0;
  function scheduleBorderPause(firstCycle = false) {
    const cycleStart = Math.floor(borderHueProgress) + (firstCycle ? 0 : 1);
    borderPauseTarget = cycleStart + Math.random();
    if (borderPauseTarget <= borderHueProgress) borderPauseTarget += 1;
    borderPauseWillHappen = Math.random() < 0.5;
  }
  scheduleBorderPause(true);
  let borderMovementWait = 1.5 + Math.random() * 3.5;
  let borderMovementDuration = 0;
  let borderMovementElapsed = 0;
  const borderMovementStart = new THREE.Vector2();
  const borderMovementTarget = new THREE.Vector2();

  function scheduleRotationPause() {
    rotationPauseWait = randomBetween(5, 18);
  }

  function configureRotation(theme) {
    rotationPauseRemaining = 0;
    if (theme.rotationPauseChance > 0) scheduleRotationPause();
    else rotationPauseWait = 0;
  }

  function getRotationDelta(delta) {
    if (rotationPauseRemaining > 0) {
      rotationPauseRemaining = Math.max(0, rotationPauseRemaining - delta);
      if (rotationPauseRemaining === 0) scheduleRotationPause();
      return 0;
    }

    if (currentTheme.rotationPauseChance > 0) {
      rotationPauseWait -= delta;
      if (rotationPauseWait <= 0) {
        if (Math.random() < currentTheme.rotationPauseChance) {
          rotationPauseRemaining = randomBetween(1.5, 4.5);
          return 0;
        }
        scheduleRotationPause();
      }
    }
    return delta;
  }

  function applyTheme(theme) {
    currentTheme = theme;
    surface.material.color.setHex(theme.surfaceColor);
    solidSurface.material.color.setHex(theme.surfaceColor);
    center.material.color.setHex(theme.centerColor);
    shadows.material.color.setHex(theme.shadowColor);
    upperRail.material.color.setHex(theme.accentColor);
    lowerRail.material.color.setHex(theme.secondaryColor);
    supportMaterial.color.setHex(theme.secondaryColor);
    supportMaterial.emissive.setHex(theme.centerColor);
    blueLight.color.setHex(theme.accentColor);
    drawRotatingShadows(shadows.material.map.image, theme.shadowShapeIndex);
    shadows.material.map.needsUpdate = true;
    for (const group of [themeDecorationGroup, centerMarkGroup]) {
      while (group.children.length > 0) {
        const decoration = group.children[0];
        group.remove(decoration);
        decoration.geometry.dispose();
        if (Array.isArray(decoration.material)) decoration.material.forEach((material) => material.dispose());
        else decoration.material.dispose();
      }
    }

    for (let ringIndex = 0; ringIndex < theme.ringRadii.length; ringIndex++) {
      const ringRadius = theme.ringRadii[ringIndex];
      const ringColor = ringIndex % 2 === 0 ? theme.accentColor : theme.secondaryColor;
      const outerLine = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(getRingShapePoints(theme.ringShape, ringRadius, theme.ringShape.angleOffset)),
        new THREE.LineBasicMaterial({ color: ringColor, transparent: true, opacity: 0.7, toneMapped: false })
      );
      outerLine.position.y = -0.017;
      themeDecorationGroup.add(outerLine);
      const innerLine = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(getRingShapePoints(theme.ringShape, ringRadius - 0.035, theme.ringShape.angleOffset)),
        new THREE.LineBasicMaterial({ color: ringColor, transparent: true, opacity: 0.34, toneMapped: false })
      );
      innerLine.position.y = -0.017;
      themeDecorationGroup.add(innerLine);
    }
    for (const radius of theme.borderDetailRadii) {
      const ring = addRing(themeDecorationGroup, radius, 0.018, theme.secondaryColor, 0.5);
      ring.position.y = -0.016;
    }
    for (let index = 0; index < theme.tickCount; index++) {
      const spoke = theme.markingStyle === 'spokes';
      const radius = spoke ? 1.8 : 2.85;
      const angle = (index / theme.tickCount) * Math.PI * 2;
      const isMajorMark = index % 4 === 0;
      const tick = new THREE.Mesh(
        new THREE.BoxGeometry(spoke ? (isMajorMark ? 1.4 : 0.9) : (isMajorMark ? 0.22 : 0.12), 0.008, 0.022),
        new THREE.MeshBasicMaterial({
          color: isMajorMark ? theme.accentColor : theme.secondaryColor,
          transparent: true,
          opacity: 0.52,
          toneMapped: false
        })
      );
      tick.position.set(Math.cos(angle) * radius, -0.018, Math.sin(angle) * radius);
      tick.rotation.y = -angle;
      themeDecorationGroup.add(tick);
    }

    if (theme.markingStyle === 'quadrants') {
      for (let index = 0; index < 4; index++) {
        const divider = new THREE.Mesh(
          new THREE.BoxGeometry(4.6, 0.006, 0.016),
          new THREE.MeshBasicMaterial({ color: theme.secondaryColor, transparent: true, opacity: 0.26, toneMapped: false })
        );
        divider.position.set(0, -0.019, 0);
        divider.rotation.y = index * Math.PI / 4;
        themeDecorationGroup.add(divider);
      }
    }

    if (theme.borderSegmentCount > 0) {
      for (let index = 0; index < theme.borderSegmentCount; index++) {
        const angle = (index / theme.borderSegmentCount) * Math.PI * 2;
        const segment = new THREE.Mesh(
          new THREE.BoxGeometry(index % 4 === 0 ? 0.18 : 0.09, 0.012, 0.04),
          new THREE.MeshBasicMaterial({
            color: index % 4 === 0 ? theme.accentColor : theme.secondaryColor,
            transparent: true,
            opacity: 0.62,
            toneMapped: false
          })
        );
        segment.position.set(Math.cos(angle) * 5.72, -0.014, Math.sin(angle) * 5.72);
        segment.rotation.y = -angle;
        themeDecorationGroup.add(segment);
      }
    }

    const centerPoints = [];
    const pointCount = theme.centerShape === 'circle' ? 48
      : theme.centerShape === 'star' ? 10
        : theme.centerShape === 'cross' ? 12
          : theme.centerShape === 'hexagon' ? 6 : 4;
    const centerShape = new THREE.Shape();
    for (let index = 0; index < pointCount; index++) {
      const angle = (index / pointCount) * Math.PI * 2
        - (theme.centerShape === 'diamond' ? 0 : Math.PI / 2);
      let radius = 0.68;
      if (theme.centerShape === 'star' && index % 2 === 1) radius *= 0.48;
      if (theme.centerShape === 'cross') radius = index % 3 === 0 ? 0.68 : 0.34;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      centerPoints.push(new THREE.Vector3(x, -0.006, y));
      if (index === 0) centerShape.moveTo(x, y);
      else centerShape.lineTo(x, y);
    }
    centerShape.closePath();
    const centerGeometry = new THREE.ShapeGeometry(centerShape);
    const centerMaterial = new THREE.MeshBasicMaterial({
      color: theme.accentColor,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false
    });
    const centerMark = new THREE.Mesh(centerGeometry, centerMaterial);
    centerMark.rotation.x = -Math.PI / 2;
    centerMark.position.y = -0.008;
    centerMarkGroup.add(centerMark);
    const outlineGeometry = new THREE.BufferGeometry().setFromPoints(centerPoints);
    const outline = new THREE.LineLoop(
      outlineGeometry,
      new THREE.LineBasicMaterial({ color: theme.accentColor, transparent: true, opacity: 0.78, toneMapped: false })
    );
    centerMarkGroup.add(outline);
  }

  const solidFloor = new THREE.Mesh(
    new THREE.CylinderGeometry(6.22, 6.22, 0.3, 128),
    new THREE.MeshStandardMaterial({ color: 0x101c2d, metalness: 0.72, roughness: 0.38 })
  );
  solidFloor.position.y = -0.2;
  solidFloor.receiveShadow = true;
  threeDGroup.add(solidFloor);

  const solidSurface = new THREE.Mesh(
    new THREE.CylinderGeometry(5.98, 5.98, 0.035, 128),
    new THREE.MeshBasicMaterial({ color: ARENA_SURFACE_COLOR, fog: false })
  );
  solidSurface.position.y = -0.035;
  solidSurface.receiveShadow = true;
  threeDGroup.add(solidSurface);

  const arenaWall = new THREE.Mesh(
    new THREE.CylinderGeometry(5.91, 5.91, 1.35, 128, 1, true),
    new THREE.MeshPhysicalMaterial({
      color: 0x8db4d8,
      metalness: 0.18,
      roughness: 0.24,
      transmission: 0.42,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  arenaWall.position.y = 0.64;
  arenaWall.renderOrder = 1;
  threeDGroup.add(arenaWall);

  const upperRail = new THREE.Mesh(
    new THREE.TorusGeometry(5.96, 0.085, 12, 160),
    new THREE.MeshBasicMaterial({ color: 0x35dff5, toneMapped: false })
  );
  upperRail.rotation.x = Math.PI / 2;
  upperRail.position.y = 1.32;
  threeDGroup.add(upperRail);

  const lowerRail = new THREE.Mesh(
    new THREE.TorusGeometry(5.96, 0.068, 10, 160),
    new THREE.MeshStandardMaterial({
      color: 0x43aaff,
      metalness: 0.46,
      roughness: 0.24,
      emissive: 0x1168ff,
      emissiveIntensity: 1.4
    })
  );
  lowerRail.rotation.x = Math.PI / 2;
  lowerRail.position.y = 0.02;
  threeDGroup.add(lowerRail);

  const supportMaterial = new THREE.MeshStandardMaterial({
    color: 0x708ba9,
    metalness: 0.72,
    roughness: 0.28,
    emissive: 0x173454,
    emissiveIntensity: 0.35
  });
  const supportGeometry = new THREE.BoxGeometry(0.095, 1.12, 0.095);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const support = new THREE.Mesh(supportGeometry, supportMaterial);
    support.position.set(Math.sin(angle) * 6.08, 0.65, Math.cos(angle) * 6.08);
    threeDGroup.add(support);
  }

  const threeDBorder = new THREE.Group();
  const threeDBorderMesh = new THREE.Mesh(
    new THREE.TorusGeometry(5.95, 0.06, 10, 192),
    new THREE.MeshBasicMaterial({ color: 0xff5ae9, toneMapped: false })
  );
  threeDBorderMesh.rotation.x = Math.PI / 2;
  threeDBorderMesh.position.y = 0.02;
  threeDBorder.add(threeDBorderMesh);
  threeDGroup.add(threeDBorder);

  const outsideRing = new THREE.Mesh(
    new THREE.TorusGeometry(6.42, 0.025, 8, 160),
    new THREE.MeshBasicMaterial({ color: 0x4789ba, transparent: true, opacity: 0.45 })
  );
  outsideRing.rotation.x = Math.PI / 2;
  outsideRing.position.y = -0.32;
  threeDGroup.add(outsideRing);

  const blueLight = new THREE.PointLight(0x387dff, 34, 9, 1.8);
  blueLight.position.set(-4.2, 2.3, -3.2);
  threeDGroup.add(blueLight);

  return {
    group: floorGroup,
    floorGroup,
    wallGroup: floorGroup,
    canvas2D: {
      radius: ARENA_RADIUS,
      flatGroup,
      glowGroup,
      shadowGroup,
      shadowImage: shadows.material.map.image,
      animatedBorder
    },
    get theme() {
      return currentTheme;
    },
    startCycle(randomThemeEnabled) {
      if (!randomThemeEnabled) {
        applyTheme(DEFAULT_ARENA_THEME);
        configureRotation(DEFAULT_ARENA_THEME);
        borderHueProgress = 0.78;
        if (borderPauseModeEnabled) scheduleBorderPause(true);
        return currentTheme.name;
      }
      currentTheme = createRandomArenaTheme();
      applyTheme(currentTheme);
      configureRotation(currentTheme);
      borderHueProgress = (0.78 - currentTheme.borderHueOffset + 1) % 1;
      if (borderPauseModeEnabled) scheduleBorderPause(true);
      return currentTheme.name;
    },
    update(delta) {
      const rotationDelta = getRotationDelta(delta);
      shadowGroup.rotation.y += rotationDelta * SHADOW_ROTATION_SPEED * currentTheme.shadowRotationMultiplier;
      animatedBorder.rotation.y += rotationDelta * BORDER_ROTATION_SPEED * currentTheme.borderRotationMultiplier;
      threeDBorder.rotation.y += rotationDelta * BORDER_ROTATION_SPEED * currentTheme.borderRotationMultiplier;
      const randomingEnabled = isRandomingEnabled();
      if (randomingEnabled !== borderPauseModeEnabled) {
        borderPauseModeEnabled = randomingEnabled;
        borderPauseRemaining = 0;
        if (randomingEnabled) scheduleBorderPause(true);
      }
      if (randomingEnabled && borderPauseRemaining > 0) {
        borderPauseRemaining = Math.max(0, borderPauseRemaining - delta);
        if (borderPauseRemaining === 0) scheduleBorderPause();
      } else {
        const nextHueProgress = borderHueProgress + delta * BORDER_HUE_SPEED;
        if (randomingEnabled && borderPauseTarget > borderHueProgress && borderPauseTarget <= nextHueProgress) {
          borderHueProgress = borderPauseTarget;
          if (borderPauseWillHappen) borderPauseRemaining = 1 + Math.random() * 44;
          else scheduleBorderPause();
        } else {
          borderHueProgress = nextHueProgress;
        }
      }
      borderHue = borderHueProgress % 1;
      const themedHue = (borderHue + currentTheme.borderHueOffset) % 1;
      borderColor.setHSL(themedHue, 0.92, 0.62);
      borderHighlightColor.setHSL((themedHue + 0.12) % 1, 0.92, 0.68);
      arenaEdge.material.color.copy(borderColor);
      edgeHighlight.material.color.copy(borderHighlightColor);
      border.material.color.copy(borderColor);
      upperRail.material.color.copy(borderColor);
      lowerRail.material.color.copy(borderHighlightColor);
      threeDBorderMesh.material.color.copy(borderColor);

      if (borderMovementDuration > 0) {
        borderMovementElapsed = Math.min(borderMovementElapsed + delta, borderMovementDuration);
        const progress = borderMovementElapsed / borderMovementDuration;
        const easedProgress = progress * progress * (3 - 2 * progress);
        animatedBorder.position.x = THREE.MathUtils.lerp(borderMovementStart.x, borderMovementTarget.x, easedProgress);
        animatedBorder.position.z = THREE.MathUtils.lerp(borderMovementStart.y, borderMovementTarget.y, easedProgress);
        threeDBorder.position.x = animatedBorder.position.x;
        threeDBorder.position.z = animatedBorder.position.z;
        if (progress === 1) {
          borderMovementDuration = 0;
          borderMovementWait = 1.5 + Math.random() * 3.5;
        }
      } else {
        borderMovementWait -= delta;
        if (borderMovementWait <= 0) {
          borderMovementStart.set(animatedBorder.position.x, animatedBorder.position.z);
          borderMovementTarget.set((Math.random() - 0.5) * 0.24, (Math.random() - 0.5) * 0.24);
          borderMovementDuration = 0.45 + Math.random() * 0.55;
          borderMovementElapsed = 0;
        }
      }
      blueLight.intensity = currentTheme.lightIntensity * (0.94 + Math.sin(performance.now() * 0.0016) * 0.06);
    },
    get borderColor() {
      return `hsl(${(((borderHue + currentTheme.borderHueOffset) % 1) * 360).toFixed(1)} 92% 62%)`;
    },
    get borderHighlightColor() {
      return `hsl(${((((borderHue + currentTheme.borderHueOffset) % 1 + 0.12) % 1) * 360).toFixed(1)} 92% 68%)`;
    },
    set3D(enabled) {
      flatGroup.visible = !enabled;
      threeDGroup.visible = enabled;
    },
    setDiagnosticLayerVisible(layer, visible) {
      if (layer === 'border') animatedBorder.visible = visible;
      if (layer === 'glow') glowGroup.visible = visible;
    },
    get angularSpeed() { return BORDER_ROTATION_SPEED; },
    get radius() { return ARENA_RADIUS; }
  };
}
