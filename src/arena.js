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
  const flatGroup = new THREE.Group();
  const threeDGroup = new THREE.Group();
  const shadowGroup = new THREE.Group();
  threeDGroup.visible = false;
  floorGroup.add(flatGroup, threeDGroup);
  scene.add(floorGroup);
  flatGroup.add(shadowGroup);

  const surface = new THREE.Mesh(
    new THREE.CircleGeometry(ARENA_RADIUS, 160),
    new THREE.MeshBasicMaterial({ map: createSurfaceTexture() })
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
      toneMapped: false
    })
  );
  shadows.rotation.x = -Math.PI / 2;
  shadows.position.y = -0.024;
  shadows.renderOrder = 1;
  shadowGroup.add(shadows);

  addRing(flatGroup, ARENA_RADIUS - 0.04, 0.11, 0x192844, 0.95).position.y = -0.019;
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
  flatGroup.add(animatedBorder);

  addRing(flatGroup, 5.36, 0.012, 0x8dc8eb, 0.24).position.y = -0.018;
  addRing(flatGroup, 2.15, 0.012, 0x56c8f2, 0.3).position.y = -0.016;
  addRing(flatGroup, 1.35, 0.018, 0x8beaff, 0.42).position.y = -0.014;

  const center = new THREE.Mesh(
    new THREE.CircleGeometry(1.16, 96),
    new THREE.MeshBasicMaterial({ color: 0x17436a, transparent: true, opacity: 0.32, toneMapped: false })
  );
  center.rotation.x = -Math.PI / 2;
  center.position.y = -0.012;
  flatGroup.add(center);

  const tickGeometry = new THREE.BoxGeometry(0.045, 0.008, 0.22);
  const tickMaterial = new THREE.MeshBasicMaterial({ color: 0x91c9e8, transparent: true, opacity: 0.3 });
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    const tick = new THREE.Mesh(tickGeometry, tickMaterial);
    tick.position.set(Math.sin(angle) * 5.12, -0.015, Math.cos(angle) * 5.12);
    tick.rotation.y = angle;
    flatGroup.add(tick);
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
    new THREE.MeshStandardMaterial({
      color: 0x16365e,
      metalness: 0.14,
      roughness: 0.58,
      emissive: 0x092653,
      emissiveIntensity: 0.62
    })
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

  const threeDRings = new THREE.Group();
  threeDRings.add(
    new THREE.Mesh(new THREE.TorusGeometry(5.48, 0.014, 6, 128), new THREE.MeshBasicMaterial({ color: 0x89ceff, transparent: true, opacity: 0.24 })),
    new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.018, 8, 96), new THREE.MeshBasicMaterial({ color: 0x76dfff, transparent: true, opacity: 0.34 })),
    new THREE.Mesh(new THREE.CircleGeometry(1.16, 64), new THREE.MeshBasicMaterial({ color: 0x1b4e82, transparent: true, opacity: 0.3 }))
  );
  threeDRings.children.forEach((ring) => {
    ring.rotation.x = ring.geometry.type === 'CircleGeometry' ? -Math.PI / 2 : Math.PI / 2;
    ring.position.y = -0.014;
  });
  threeDGroup.add(threeDRings);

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
    update(delta) {
      shadowGroup.rotation.y += delta * SHADOW_ROTATION_SPEED;
      animatedBorder.rotation.y += delta * BORDER_ROTATION_SPEED;
      threeDBorder.rotation.y += delta * BORDER_ROTATION_SPEED;
      blueLight.intensity = 31 * (0.94 + Math.sin(performance.now() * 0.0016) * 0.06);
    },
    set3D(enabled) {
      flatGroup.visible = !enabled;
      threeDGroup.visible = enabled;
    },
    get angularSpeed() { return BORDER_ROTATION_SPEED; },
    get radius() { return ARENA_RADIUS; }
  };
}
