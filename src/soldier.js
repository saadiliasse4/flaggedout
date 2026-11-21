import * as THREE from 'three';
import { chooseNonRepeatingValue, isRandomingEnabled } from './randoming.js';

const DEFAULT_SOLDIER_PALETTE = {
  uniform: 0x526b3e,
  uniformLight: 0x718952,
  vest: 0x303b32,
  vestEdge: 0x89956e,
  helmet: 0x455b35,
  flatUniform: '#536b3f',
  outline: '#1d2921'
};
const SOLDIER_PALETTES = [
  DEFAULT_SOLDIER_PALETTE,
  { uniform: 0x3d6478, uniformLight: 0x668da1, vest: 0x263d4f, vestEdge: 0x8cbbc9, helmet: 0x35596d, outline: '#213747' },
  { uniform: 0x794744, uniformLight: 0xad6a5a, vest: 0x4e2e33, vestEdge: 0xd3977c, helmet: 0x693b3a, outline: '#382327' },
  { uniform: 0x66527f, uniformLight: 0x8d79a7, vest: 0x3f354f, vestEdge: 0xb5a1d0, helmet: 0x55446d, outline: '#2d2638' },
  { uniform: 0x8a7147, uniformLight: 0xb79a67, vest: 0x514532, vestEdge: 0xd7bd8a, helmet: 0x735d3d, outline: '#392f22' },
  { uniform: 0x36726d, uniformLight: 0x5ca39a, vest: 0x284944, vestEdge: 0x8bc4b7, helmet: 0x315e59, outline: '#1d3633' },
  { uniform: 0x985e38, uniformLight: 0xc88754, vest: 0x5a3b2b, vestEdge: 0xe2ad77, helmet: 0x7d4d32, outline: '#3e2b20' },
  { uniform: 0x626a78, uniformLight: 0x8994a5, vest: 0x393e4a, vestEdge: 0xb0bac8, helmet: 0x4f5665, outline: '#292d36' }
];
const SOLDIER_SHAPES = [
  { name: 'Standard', width: 1, height: 1, depth: 1 },
  { name: 'Heavy', width: 1.18, height: 0.94, depth: 1.14 },
  { name: 'Scout', width: 0.84, height: 1.08, depth: 0.9 },
  { name: 'Tall', width: 0.93, height: 1.18, depth: 0.95 },
  { name: 'Compact', width: 1.1, height: 0.84, depth: 1.06 }
];

export function createSoldier(scene) {
  const root = new THREE.Group();
  root.name = 'Arena soldier';
  root.scale.setScalar(1.55);
  root.position.y = -1.2;
  root.visible = false;
  scene.add(root);
  let emergeProgress = 0;
  let portalProgress = 0;
  let movement = 'hidden';
  let diagnosticVisible = true;
  let currentShape = SOLDIER_SHAPES[0];
  const portal = new THREE.Group();
  portal.position.y = -0.002;
  portal.visible = false;
  scene.add(portal);

  const portalMaterials = [
    new THREE.MeshBasicMaterial({ color: 0x42eaff, transparent: true, opacity: 0, toneMapped: false }),
    new THREE.MeshBasicMaterial({ color: 0x388eff, transparent: true, opacity: 0, toneMapped: false }),
    new THREE.MeshBasicMaterial({ color: 0x9bf5ff, transparent: true, opacity: 0, toneMapped: false })
  ];
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.05, 10, 96), portalMaterials[0]);
  outerRing.rotation.x = Math.PI / 2;
  portal.add(outerRing);
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.67, 0.028, 8, 72), portalMaterials[1]);
  innerRing.rotation.x = Math.PI / 2;
  portal.add(innerRing);
  for (let i = 0; i < 3; i++) {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.024, 8, 56, Math.PI * 0.44), portalMaterials[2]);
    arc.rotation.set(Math.PI / 2, 0, i * Math.PI * 2 / 3);
    portal.add(arc);
  }
  const portalDisk = new THREE.Mesh(
    new THREE.CircleGeometry(0.66, 64),
    new THREE.MeshBasicMaterial({ color: 0x27b9e9, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
  );
  portalDisk.rotation.x = -Math.PI / 2;
  portalDisk.position.y = 0.006;
  portal.add(portalDisk);
  const portalLight = new THREE.PointLight(0x3bdcf5, 0, 4, 2);
  portalLight.position.set(0, 0.18, 0);
  portal.add(portalLight);

  const materials = {
    uniform: new THREE.MeshStandardMaterial({ color: 0x526b3e, roughness: 0.84 }),
    uniformLight: new THREE.MeshStandardMaterial({ color: 0x718952, roughness: 0.82 }),
    vest: new THREE.MeshStandardMaterial({ color: 0x303b32, roughness: 0.78 }),
    vestEdge: new THREE.MeshStandardMaterial({ color: 0x89956e, roughness: 0.65 }),
    helmet: new THREE.MeshStandardMaterial({ color: 0x455b35, roughness: 0.73 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xc9946e, roughness: 0.8 }),
    mask: new THREE.MeshStandardMaterial({ color: 0x414a3b, roughness: 0.9 }),
    boot: new THREE.MeshStandardMaterial({ color: 0x252c28, roughness: 0.82 }),
    rifle: new THREE.MeshStandardMaterial({ color: 0x202a2d, metalness: 0.42, roughness: 0.52 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x65757b, metalness: 0.72, roughness: 0.31 }),
    eye: new THREE.MeshBasicMaterial({ color: 0x171b18 })
  };

  const flashMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd18a,
    transparent: true,
    opacity: 0,
    toneMapped: false
  });
  const muzzleLight = new THREE.PointLight(0xffa34a, 0, 4, 2);
  const rifle = new THREE.Group();
  rifle.position.set(0, 0.88, -0.58);
  root.add(rifle);

  const flatSoldierCanvas = document.createElement('canvas');
  flatSoldierCanvas.width = 256;
  flatSoldierCanvas.height = 256;
  const flatSoldierContext = flatSoldierCanvas.getContext('2d');
  if (!flatSoldierContext) throw new Error('Could not create the 2D soldier graphic.');
  const toCssColor = (color) => `#${color.toString(16).padStart(6, '0')}`;
  const drawFlatSoldier = (palette) => {
    flatSoldierContext.clearRect(0, 0, 256, 256);
    flatSoldierContext.fillStyle = 'rgba(0, 0, 0, 0.36)';
    flatSoldierContext.beginPath();
    flatSoldierContext.ellipse(128, 142, 76, 100, 0, 0, Math.PI * 2);
    flatSoldierContext.fill();
    flatSoldierContext.strokeStyle = palette.outline;
    flatSoldierContext.lineWidth = 27;
    flatSoldierContext.lineCap = 'round';
    flatSoldierContext.beginPath();
    flatSoldierContext.moveTo(93, 174);
    flatSoldierContext.lineTo(86, 221);
    flatSoldierContext.moveTo(163, 174);
    flatSoldierContext.lineTo(170, 221);
    flatSoldierContext.stroke();
    flatSoldierContext.fillStyle = palette.flatUniform || toCssColor(palette.uniform);
    flatSoldierContext.beginPath();
    flatSoldierContext.roundRect(76, 91, 104, 112, 28);
    flatSoldierContext.fill();
    flatSoldierContext.fillStyle = toCssColor(palette.vest);
    flatSoldierContext.beginPath();
    flatSoldierContext.roundRect(87, 110, 82, 68, 18);
    flatSoldierContext.fill();
    flatSoldierContext.fillStyle = '#c9946e';
    flatSoldierContext.beginPath();
    flatSoldierContext.arc(128, 69, 29, 0, Math.PI * 2);
    flatSoldierContext.fill();
    flatSoldierContext.fillStyle = toCssColor(palette.helmet);
    flatSoldierContext.beginPath();
    flatSoldierContext.arc(128, 63, 35, Math.PI, 0);
    flatSoldierContext.lineTo(163, 77);
    flatSoldierContext.lineTo(93, 77);
    flatSoldierContext.closePath();
    flatSoldierContext.fill();
    flatSoldierContext.strokeStyle = '#202a2d';
    flatSoldierContext.lineWidth = 14;
    flatSoldierContext.beginPath();
    flatSoldierContext.moveTo(128, 126);
    flatSoldierContext.lineTo(128, 21);
    flatSoldierContext.stroke();
    flatSoldierContext.fillStyle = '#a8f2cb';
    flatSoldierContext.beginPath();
    flatSoldierContext.arc(128, 13, 8, 0, Math.PI * 2);
    flatSoldierContext.fill();
  };
  drawFlatSoldier(DEFAULT_SOLDIER_PALETTE);
  const flatSoldierTexture = new THREE.CanvasTexture(flatSoldierCanvas);
  flatSoldierTexture.colorSpace = THREE.SRGBColorSpace;
  const flatSoldierMaterial = new THREE.MeshBasicMaterial({
    map: flatSoldierTexture,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  let activePalette = DEFAULT_SOLDIER_PALETTE;
  const applyPalette = (palette) => {
    if (activePalette === palette) return;
    materials.uniform.color.set(palette.uniform);
    materials.uniformLight.color.set(palette.uniformLight);
    materials.vest.color.set(palette.vest);
    materials.vestEdge.color.set(palette.vestEdge);
    materials.helmet.color.set(palette.helmet);
    drawFlatSoldier(palette);
    flatSoldierTexture.needsUpdate = true;
    activePalette = palette;
  };
  const flatRoot = new THREE.Group();
  flatRoot.visible = false;
  scene.add(flatRoot);
  const flatSoldier = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.35), flatSoldierMaterial);
  flatSoldier.rotation.x = -Math.PI / 2;
  flatSoldier.position.y = 0.035;
  flatRoot.add(flatSoldier);
  const flatFlash = new THREE.Mesh(
    new THREE.CircleGeometry(0.17, 24),
    new THREE.MeshBasicMaterial({ color: 0xffd18a, transparent: true, opacity: 0, toneMapped: false })
  );
  flatFlash.rotation.x = -Math.PI / 2;
  flatFlash.position.set(0, 0.045, -0.73);
  flatRoot.add(flatFlash);

  const flatPortal = new THREE.Group();
  flatPortal.visible = false;
  flatPortal.position.y = -0.006;
  scene.add(flatPortal);
  const flatPortalMaterials = [
    new THREE.MeshBasicMaterial({ color: 0x42eaff, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false }),
    new THREE.MeshBasicMaterial({ color: 0x388eff, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false }),
    new THREE.MeshBasicMaterial({ color: 0x9bf5ff, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false })
  ];
  const makeFlatPortalRing = (radius, thickness, material, arc = Math.PI * 2) => {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(radius - thickness, radius + thickness, 72, 1, 0, arc), material);
    mesh.rotation.x = -Math.PI / 2;
    flatPortal.add(mesh);
    return mesh;
  };
  makeFlatPortalRing(1.12, 0.05, flatPortalMaterials[0]);
  makeFlatPortalRing(0.67, 0.028, flatPortalMaterials[1]);
  for (let i = 0; i < 3; i++) {
    const arc = makeFlatPortalRing(0.9, 0.024, flatPortalMaterials[2], Math.PI * 0.44);
    arc.rotation.set(-Math.PI / 2, 0, i * Math.PI * 2 / 3);
  }
  const flatPortalDisk = new THREE.Mesh(
    new THREE.CircleGeometry(0.66, 64),
    new THREE.MeshBasicMaterial({ color: 0x27b9e9, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
  );
  flatPortalDisk.rotation.x = -Math.PI / 2;
  flatPortalDisk.position.y = 0.008;
  flatPortal.add(flatPortalDisk);
  let is3D = false;

  function syncRenderMode() {
    const bodyVisible = ['rising', 'standing', 'sinking'].includes(movement) && emergeProgress > 0;
    const portalVisible = movement !== 'hidden' && movement !== 'standing' && portalProgress > 0;
    root.visible = diagnosticVisible && is3D && bodyVisible;
    portal.visible = diagnosticVisible && is3D && portalVisible;
    flatRoot.visible = diagnosticVisible && !is3D && bodyVisible;
    flatPortal.visible = diagnosticVisible && !is3D && portalVisible;
  }

  function addMesh(parent, geometry, material, position, rotation) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(position[0], position[1], position[2]);
    if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function box(parent, material, position, size, rotation) {
    return addMesh(parent, new THREE.BoxGeometry(size[0], size[1], size[2]), material, position, rotation);
  }

  function capsule(parent, material, position, radius, length, rotation) {
    return addMesh(parent, new THREE.CapsuleGeometry(radius, length, 4, 8), material, position, rotation);
  }

  const torso = capsule(root, materials.uniform, [0, 0.76, 0], 0.28, 0.43);
  torso.scale.set(1, 1, 0.76);
  addMesh(root, new THREE.CylinderGeometry(0.14, 0.17, 0.16, 12), materials.uniform, [0, 1.13, 0], null);

  const vest = box(root, materials.vest, [0, 0.78, -0.178], [0.48, 0.48, 0.16]);
  vest.rotation.x = -0.04;
  box(root, materials.vestEdge, [0, 0.78, -0.264], [0.32, 0.32, 0.025]);
  box(root, materials.vest, [-0.19, 0.62, -0.276], [0.12, 0.19, 0.08]);
  box(root, materials.vest, [0.19, 0.62, -0.276], [0.12, 0.19, 0.08]);
  box(root, materials.vestEdge, [0, 0.49, -0.02], [0.55, 0.09, 0.34]);
  box(root, materials.vest, [0.24, 0.89, 0.02], [0.12, 0.19, 0.16]);
  box(root, materials.vestEdge, [0.24, 0.92, -0.07], [0.08, 0.035, 0.025]);

  const backpack = box(root, materials.vest, [0, 0.83, 0.23], [0.39, 0.48, 0.22]);
  backpack.rotation.x = -0.08;
  box(root, materials.uniformLight, [0, 0.84, 0.35], [0.22, 0.15, 0.035]);
  box(root, materials.vestEdge, [-0.115, 0.83, 0.36], [0.045, 0.42, 0.025]);
  box(root, materials.vestEdge, [0.115, 0.83, 0.36], [0.045, 0.42, 0.025]);
  box(root, materials.vest, [-0.27, 1.01, 0.15], [0.12, 0.2, 0.13]);
  addMesh(root, new THREE.CylinderGeometry(0.012, 0.012, 0.25, 6), materials.metal, [-0.28, 1.235, 0.17]);

  for (const side of [-1, 1]) {
    const leg = capsule(root, materials.uniform, [side * 0.15, 0.29, 0.015], 0.105, 0.34, [0, 0, side * -0.035]);
    leg.scale.set(1, 1, 0.92);
    box(root, materials.vest, [side * 0.15, 0.3, -0.087], [0.19, 0.13, 0.055]);
    box(root, materials.boot, [side * 0.15, 0.075, -0.075], [0.2, 0.13, 0.34]);
    box(root, materials.vestEdge, [side * 0.15, 0.13, -0.2], [0.2, 0.035, 0.08]);

    const shoulder = addMesh(root, new THREE.SphereGeometry(0.17, 12, 10), materials.uniformLight, [side * 0.34, 0.96, -0.02]);
    shoulder.scale.set(1, 0.84, 0.82);
    capsule(root, materials.uniform, [side * 0.34, 0.76, -0.16], 0.095, 0.27, [-0.62, 0, side * -0.2]);
    addMesh(root, new THREE.SphereGeometry(0.095, 10, 8), materials.uniformLight, [side * 0.27, 0.61, -0.35]);
  }

  const head = addMesh(root, new THREE.SphereGeometry(0.205, 18, 14), materials.skin, [0, 1.28, 0]);
  head.scale.set(0.94, 1, 0.88);
  addMesh(root, new THREE.SphereGeometry(0.222, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), materials.helmet, [0, 1.37, 0.005]);
  addMesh(root, new THREE.SphereGeometry(0.22, 16, 8, 0, Math.PI), materials.helmet, [0, 1.385, -0.015]);
  box(root, materials.helmet, [0, 1.345, -0.194], [0.39, 0.045, 0.16]);

  for (const side of [-1, 1]) {
    addMesh(root, new THREE.SphereGeometry(0.058, 10, 8), materials.vestEdge, [side * 0.2, 1.31, 0.005]);
    addMesh(root, new THREE.SphereGeometry(0.024, 8, 6), materials.vest, [side * 0.2, 1.31, -0.045]);
    addMesh(root, new THREE.SphereGeometry(0.028, 8, 6), materials.eye, [side * 0.068, 1.302, -0.177]);
  }
  box(root, materials.mask, [0, 1.205, -0.175], [0.25, 0.12, 0.055]);
  box(root, materials.vestEdge, [0, 1.405, -0.224], [0.18, 0.035, 0.025]);

  box(rifle, materials.rifle, [0, 0, 0], [0.12, 0.15, 0.57]);
  box(rifle, materials.rifle, [0, 0.015, -0.38], [0.075, 0.09, 0.47]);
  box(rifle, materials.rifle, [0, -0.035, 0.32], [0.09, 0.12, 0.36], [0.25, 0, 0]);
  box(rifle, materials.rifle, [0, -0.11, 0.01], [0.075, 0.17, 0.1], [-0.22, 0, 0]);
  box(rifle, materials.metal, [0, 0.105, -0.12], [0.12, 0.035, 0.18]);
  box(rifle, materials.metal, [0, 0.155, -0.39], [0.035, 0.08, 0.08]);
  const muzzle = addMesh(rifle, new THREE.CylinderGeometry(0.046, 0.036, 0.16, 10), materials.metal, [0, 0.015, -0.66], [Math.PI / 2, 0, 0]);
  muzzle.add(addMesh(muzzle, new THREE.SphereGeometry(0.08, 10, 8), flashMaterial, [0, 0.08, 0]));
  muzzleLight.position.set(0, 0.04, -0.72);
  rifle.add(muzzleLight);

  return {
    root,
    rifle,
    flashMaterial,
    muzzleLight,
    canvas2D: {
      root: flatRoot,
      image: flatSoldierCanvas,
      flash: flatFlash,
      portal: flatPortal,
      portalMaterials: flatPortalMaterials,
      portalDisk: flatPortalDisk
    },
    emerge() {
      if (movement !== 'hidden') return;
      applyPalette(isRandomingEnabled()
        ? chooseNonRepeatingValue('soldier-color', SOLDIER_PALETTES)
        : DEFAULT_SOLDIER_PALETTE);
      emergeProgress = 0;
      portalProgress = 0;
      movement = 'opening';
      root.visible = false;
      root.position.y = -1.2;
      portal.visible = true;
    },
    setCycleShape() {
      currentShape = SOLDIER_SHAPES[Math.floor(Math.random() * SOLDIER_SHAPES.length)];
      root.scale.set(
        1.55 * currentShape.width,
        1.55 * currentShape.height,
        1.55 * currentShape.depth
      );
      return currentShape.name;
    },
    setRandomingEnabled(enabled) {
      if (!enabled) applyPalette(DEFAULT_SOLDIER_PALETTE);
    },
    beginHide() {
      if (movement === 'hidden' || movement === 'sinking') return;
      movement = 'sinking';
    },
    hide() {
      movement = 'hidden';
      root.visible = false;
      root.position.y = -1.2;
      emergeProgress = 0;
      portal.visible = false;
      portalLight.intensity = 0;
      portal.scale.setScalar(0.45);
      portalProgress = 0;
      portalMaterials.forEach((material) => { material.opacity = 0; });
      portalDisk.material.opacity = 0;
    },
    aimAt(target) {
      const dx = target.x - root.position.x;
      const dz = target.z - root.position.z;
      root.userData.targetYaw = Math.atan2(-dx, -dz);
    },
    isTargetInFront(target) {
      const directionX = target.x - root.position.x;
      const directionZ = target.z - root.position.z;
      const distance = Math.hypot(directionX, directionZ);
      if (distance === 0) return false;
      const forwardX = -Math.sin(root.rotation.y);
      const forwardZ = -Math.cos(root.rotation.y);
      return (directionX * forwardX + directionZ * forwardZ) / distance > 0.15;
    },
    getForwardDirection() {
      return new THREE.Vector3(-Math.sin(root.rotation.y), 0, -Math.cos(root.rotation.y));
    },
    fire() {
      flashMaterial.opacity = 1;
      muzzleLight.intensity = 4.4;
      rifle.position.z = -0.48;
    },
    getMuzzleWorld() {
      if (!is3D) {
        const offset = new THREE.Vector3(0, 0, -0.76).applyAxisAngle(new THREE.Vector3(0, 1, 0), root.rotation.y);
        return new THREE.Vector3(root.position.x + offset.x, 0.12, root.position.z + offset.z);
      }
      const point = new THREE.Vector3(0, 0.04, -0.79);
      rifle.localToWorld(point);
      return point;
    },
    set3D(enabled) {
      is3D = enabled;
      root.position.y = -1.2 * (1 - THREE.MathUtils.smoothstep(emergeProgress, 0, 1));
      syncRenderMode();
    },
    setDiagnosticVisible(visible) {
      diagnosticVisible = visible;
      syncRenderMode();
    },
    update(delta, time, active) {
      const targetYaw = root.userData.targetYaw ?? 0;
      const difference = Math.atan2(Math.sin(targetYaw - root.rotation.y), Math.cos(targetYaw - root.rotation.y));
      root.rotation.y += difference * Math.min(1, delta * 8);
      if (movement === 'opening') {
        portalProgress = Math.min(1, portalProgress + delta * 3.5);
        if (portalProgress === 1) {
          movement = 'rising';
          root.visible = true;
        }
      } else if (movement === 'rising') {
        emergeProgress = Math.min(1, emergeProgress + delta * 1.5);
        if (emergeProgress === 1) movement = 'standing';
      } else if (movement === 'sinking') {
        emergeProgress = Math.max(0, emergeProgress - delta * 1.5);
        portalProgress = THREE.MathUtils.smoothstep(emergeProgress, 0, 1);
        if (emergeProgress === 0) {
          movement = 'hidden';
          root.visible = false;
          portal.visible = false;
          portalProgress = 0;
        }
      }
      if (root.visible) {
        const rise = THREE.MathUtils.smoothstep(emergeProgress, 0, 1);
        const bob = emergeProgress >= 1 ? Math.sin(time * (active ? 4.5 : 1.8)) * (active ? 0.018 : 0.008) : 0;
        root.position.y = -1.2 * (1 - rise) + bob;
      }
      if (portal.visible) {
        const progress = portalProgress;
        portal.scale.setScalar(0.45 + progress * 0.55);
        portal.rotation.y += delta * (movement === 'sinking' ? -2.8 : 2.8);
        portalMaterials[0].opacity = progress * 0.92;
        portalMaterials[1].opacity = progress * 0.7;
        portalMaterials[2].opacity = progress * 0.88;
        portalDisk.material.opacity = progress * 0.17;
        portalLight.intensity = progress * (8 + Math.sin(time * 8) * 1.5);
      }
      syncRenderMode();
      flatRoot.position.set(root.position.x, 0.025, root.position.z);
      flatRoot.rotation.y = root.rotation.y;
      const flatScale = 1.55 * (0.35 + THREE.MathUtils.smoothstep(emergeProgress, 0, 1) * 0.65);
      flatRoot.scale.set(flatScale * currentShape.width, 1, flatScale * currentShape.height);
      flatPortal.position.x = root.position.x;
      flatPortal.position.z = root.position.z;
      flatPortal.rotation.y = portal.rotation.y;
      flatPortal.scale.setScalar(portal.scale.x);
      flatPortalMaterials[0].opacity = portalProgress * 0.92;
      flatPortalMaterials[1].opacity = portalProgress * 0.7;
      flatPortalMaterials[2].opacity = portalProgress * 0.88;
      flatPortalDisk.material.opacity = portalProgress * 0.17;
      flatFlash.material.opacity = flashMaterial.opacity;
      flashMaterial.opacity = Math.max(0, flashMaterial.opacity - delta * 8);
      muzzleLight.intensity = Math.max(0, muzzleLight.intensity - delta * 24);
      rifle.position.z = THREE.MathUtils.lerp(rifle.position.z, -0.58, Math.min(1, delta * 18));
    }
  };
}
