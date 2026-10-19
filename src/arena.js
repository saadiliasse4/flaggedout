import * as THREE from 'three';

const ARENA_RADIUS = 5.95;
const SHADOW_ROTATION_SPEED = 0.24;
const BORDER_ROTATION_SPEED = (Math.PI * 2) / 12;

function createSurfaceTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the arena surface texture.');

  const gradient = context.createRadialGradient(512, 512, 36, 512, 512, 512);
  gradient.addColorStop(0, '#1a3552');
  gradient.addColorStop(0.62, '#142b45');
  gradient.addColorStop(1, '#0b1b2e');
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createRotatingShadows() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the rotating arena shadows.');

  const center = canvas.width / 2;
  const innerRadius = center * 0.2;
  const outerRadius = center * 0.96;
  const gradient = context.createRadialGradient(center, center, innerRadius, center, center, outerRadius);
  gradient.addColorStop(0, 'rgba(121, 116, 255, 0.08)');
  gradient.addColorStop(0.28, 'rgba(143, 130, 255, 0.48)');
  gradient.addColorStop(0.78, 'rgba(155, 139, 255, 0.58)');
  gradient.addColorStop(1, 'rgba(119, 128, 242, 0.18)');

  for (let i = 0; i < 6; i++) {
    const start = (i / 6) * Math.PI * 2;
    const width = i % 2 === 0 ? 0.16 : 0.11;
    context.beginPath();
    context.moveTo(center + Math.cos(start) * innerRadius, center + Math.sin(start) * innerRadius);
    context.arc(center, center, outerRadius, start, start + width);
    context.lineTo(center + Math.cos(start + width) * innerRadius, center + Math.sin(start + width) * innerRadius);
    context.arc(center, center, innerRadius, start + width, start, true);
    context.closePath();
    context.fillStyle = gradient;
    context.shadowColor = 'rgba(142, 126, 255, 0.72)';
    context.shadowBlur = 28;
    context.fill();
  }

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
  gradient.addColorStop(0, 'rgba(173, 73, 255, 0.68)');
  gradient.addColorStop(0.65, 'rgba(173, 73, 255, 0.68)');
  gradient.addColorStop(0.75, 'rgba(218, 86, 255, 0.95)');
  gradient.addColorStop(0.772, '#fff1ff');
  gradient.addColorStop(0.783, '#ff5ae9');
  gradient.addColorStop(0.806, '#a84cff');
  gradient.addColorStop(0.85, 'rgba(173, 73, 255, 0.68)');
  gradient.addColorStop(1, 'rgba(173, 73, 255, 0.68)');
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
      toneMapped: false
    })
  );
  ring.rotation.x = -Math.PI / 2;
  parent.add(ring);
  return ring;
}

export function createArena(scene) {
  const floorGroup = new THREE.Group();
  const shadowGroup = new THREE.Group();
  scene.add(floorGroup);
  floorGroup.add(shadowGroup);

  const surface = new THREE.Mesh(
    new THREE.CircleGeometry(ARENA_RADIUS, 160),
    new THREE.MeshBasicMaterial({ map: createSurfaceTexture() })
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = -0.035;
  surface.receiveShadow = true;
  floorGroup.add(surface);

  const shadows = new THREE.Mesh(
    new THREE.CircleGeometry(ARENA_RADIUS - 0.08, 160),
    new THREE.MeshBasicMaterial({
      map: createRotatingShadows(),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false
    })
  );
  shadows.rotation.x = -Math.PI / 2;
  shadows.position.y = -0.024;
  shadows.renderOrder = 1;
  shadowGroup.add(shadows);

  addRing(floorGroup, ARENA_RADIUS - 0.04, 0.11, 0x192844, 0.95).position.y = -0.019;
  const animatedBorder = new THREE.Group();
  const border = new THREE.Mesh(
    new THREE.RingGeometry(ARENA_RADIUS - 0.19, ARENA_RADIUS + 0.025, 192),
    new THREE.MeshBasicMaterial({
      map: createArenaBorderTexture(),
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    })
  );
  border.rotation.x = -Math.PI / 2;
  border.renderOrder = 2;
  animatedBorder.position.y = -0.015;
  animatedBorder.add(border);
  floorGroup.add(animatedBorder);

  addRing(floorGroup, 5.36, 0.012, 0x8dc8eb, 0.24).position.y = -0.018;
  addRing(floorGroup, 2.15, 0.012, 0x56c8f2, 0.3).position.y = -0.016;
  addRing(floorGroup, 1.35, 0.018, 0x8beaff, 0.42).position.y = -0.014;

  const center = new THREE.Mesh(
    new THREE.CircleGeometry(1.16, 96),
    new THREE.MeshBasicMaterial({ color: 0x17436a, transparent: true, opacity: 0.32, toneMapped: false })
  );
  center.rotation.x = -Math.PI / 2;
  center.position.y = -0.012;
  floorGroup.add(center);

  const tickGeometry = new THREE.BoxGeometry(0.045, 0.008, 0.22);
  const tickMaterial = new THREE.MeshBasicMaterial({ color: 0x91c9e8, transparent: true, opacity: 0.3 });
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    const tick = new THREE.Mesh(tickGeometry, tickMaterial);
    tick.position.set(Math.sin(angle) * 5.12, -0.015, Math.cos(angle) * 5.12);
    tick.rotation.y = angle;
    floorGroup.add(tick);
  }

  return {
    group: floorGroup,
    floorGroup,
    wallGroup: floorGroup,
    update(delta) {
      shadowGroup.rotation.y += delta * SHADOW_ROTATION_SPEED;
      animatedBorder.rotation.y += delta * BORDER_ROTATION_SPEED;
    },
    get angularSpeed() { return BORDER_ROTATION_SPEED; },
    get radius() { return ARENA_RADIUS; }
  };
}
