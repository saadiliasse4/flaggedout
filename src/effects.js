import * as THREE from 'three';
import { chooseNonRepeatingValue, isRandomingEnabled } from './randoming.js';

const MAX_PARTICLES = 140;
const PARTICLE_BURST_SCALE = 0.65;
const BULLET_COLORS = ['#35dff5', '#ff6384', '#ffd166', '#8b7bff', '#4ee59d', '#ff9b54'];

export class Effects {
  constructor(scene, arenaGroup) {
    this.scene = scene;
    this.arenaGroup = arenaGroup;
    this.bulletGroup = new THREE.Group();
    this.particleGroup = new THREE.Group();
    this.arenaEffectsGroup = new THREE.Group();
    this.scene.add(this.bulletGroup, this.particleGroup);
    this.arenaGroup.add(this.arenaEffectsGroup);
    this.particles = [];
    this.geometry = new THREE.SphereGeometry(0.045, 6, 5);
    this.materials = [
      new THREE.MeshBasicMaterial({ color: 0x65e8ff }),
      new THREE.MeshBasicMaterial({ color: 0xffa14f }),
      new THREE.MeshBasicMaterial({ color: 0xf4f8ff })
    ];
    this.bulletGeometry = new THREE.SphereGeometry(0.075, 10, 8);
    this.flatBulletGeometry = new THREE.CircleGeometry(0.13, 20);
    this.flatParticleGeometry = new THREE.CircleGeometry(0.045, 10);
    this.flatParticleMaterials = [
      new THREE.MeshBasicMaterial({ color: 0x65e8ff, toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: 0xffa14f, toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: 0xf4f8ff, toneMapped: false })
    ];
    this.bulletMaterials = BULLET_COLORS.map((color) => new THREE.MeshBasicMaterial({ color }));
    this.flatBulletMaterials = BULLET_COLORS.map((color) => new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    this.is3D = false;
    this.nextBulletColorIndex = 0;
    this.bullets = [];
    this.shadows = [];
    this.arenaFlashes = [];
    this.arenaFlashGeometry = new THREE.CircleGeometry(5.92, 96);
    this.arenaFlashMaterial = new THREE.MeshBasicMaterial({
      color: 0xcfd2dc,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false
    });
    this.shadowGeometry = new THREE.CircleGeometry(0.72, 40);
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      color: 0x02060b,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide
    });
  }

  spawnArenaShadow(position) {
    const mesh = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial.clone());
    mesh.rotation.x = -Math.PI / 2;
    const localPosition = position.clone();
    localPosition.y = 0;
    this.arenaGroup.worldToLocal(localPosition);
    mesh.position.set(localPosition.x, -0.008, localPosition.z);
    mesh.scale.setScalar(0.45);
    this.arenaEffectsGroup.add(mesh);
    this.shadows.push({ mesh, age: 0, duration: 0.34 });
  }

  spawnArenaFlash() {
    const mesh = new THREE.Mesh(this.arenaFlashGeometry, this.arenaFlashMaterial.clone());
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -0.01;
    mesh.renderOrder = 2;
    this.arenaEffectsGroup.add(mesh);
    this.arenaFlashes.push({ mesh, age: 0, duration: 0.42 });
  }

  spawnBullet(start, target, miss, targetName, forwardDirection = null) {
    const colorIndex = isRandomingEnabled()
      ? chooseNonRepeatingValue('bullet-color', BULLET_COLORS.map((_, index) => index))
      : this.nextBulletColorIndex;
    const color = BULLET_COLORS[colorIndex];
    if (!isRandomingEnabled()) this.nextBulletColorIndex = (this.nextBulletColorIndex + 1) % BULLET_COLORS.length;
    const mesh = new THREE.Mesh(this.bulletGeometry, this.bulletMaterials[colorIndex]);
    mesh.position.copy(start);
    this.bulletGroup.add(mesh);
    const flatMesh = new THREE.Mesh(this.flatBulletGeometry, this.flatBulletMaterials[colorIndex]);
    flatMesh.rotation.x = -Math.PI / 2;
    flatMesh.position.set(start.x, 0.14, start.z);
    flatMesh.visible = !this.is3D;
    this.bulletGroup.add(flatMesh);
    const end = target.clone();
    if (miss) {
      end.x += (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random() * 1.35);
      end.z += (Math.random() < 0.5 ? -1 : 1) * (0.75 + Math.random() * 1.25);
      if (forwardDirection) {
        const horizontalMiss = end.clone().sub(start);
        horizontalMiss.y = 0;
        const forwardDistance = horizontalMiss.dot(forwardDirection);
        if (forwardDistance < 0.1) end.addScaledVector(forwardDirection, 0.1 - forwardDistance);
      }
    }
    const delta = end.clone().sub(start);
    const distance = delta.length();
    const direction = delta.normalize();
    const speed = 17;
    const velocity = direction.multiplyScalar(speed);
    const trail = this.makeTrail(color);
    trail.position.copy(start);
    this.bulletGroup.add(trail);
    const flatTrail = this.makeTrail(color);
    flatTrail.visible = !this.is3D;
    this.bulletGroup.add(flatTrail);
    const bullet = { mesh, flatMesh, trail, flatTrail, velocity, age: 0, maxAge: Math.min(2.4, distance / speed + 0.3), miss, targetName, color, previous: start.clone() };
    this.bullets.push(bullet);
    return bullet;
  }

  makeTrail(color) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0,0,0,0], 3));
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
    return new THREE.Line(geometry, material);
  }

  updateBullets(delta, balls, onHit, onMiss) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const bullet = this.bullets[i];
      bullet.age += delta;
      bullet.previous.copy(bullet.mesh.position);
      bullet.mesh.position.addScaledVector(bullet.velocity, delta);
      bullet.flatMesh.position.set(bullet.mesh.position.x, 0.14, bullet.mesh.position.z);
      const trailPositions = bullet.trail.geometry.attributes.position;
      trailPositions.setXYZ(0, bullet.previous.x, bullet.previous.y, bullet.previous.z);
      trailPositions.setXYZ(1, bullet.mesh.position.x, bullet.mesh.position.y, bullet.mesh.position.z);
      trailPositions.needsUpdate = true;
      const flatTrailPositions = bullet.flatTrail.geometry.attributes.position;
      flatTrailPositions.setXYZ(0, bullet.previous.x, 0.14, bullet.previous.z);
      flatTrailPositions.setXYZ(1, bullet.mesh.position.x, 0.14, bullet.mesh.position.z);
      flatTrailPositions.needsUpdate = true;
      let hit = null;
      if (!bullet.miss) {
        const segmentX = bullet.mesh.position.x - bullet.previous.x;
        const segmentY = bullet.mesh.position.y - bullet.previous.y;
        const segmentZ = bullet.mesh.position.z - bullet.previous.z;
        const lengthSq = segmentX * segmentX + segmentY * segmentY + segmentZ * segmentZ;
        for (const ball of balls) {
          if (!ball.active || ball.eliminating) continue;
          const center = ball.group.position;
          const offsetX = center.x - bullet.previous.x;
          const offsetY = center.y - bullet.previous.y;
          const offsetZ = center.z - bullet.previous.z;
          const t = lengthSq
            ? THREE.MathUtils.clamp(
              (offsetX * segmentX + offsetY * segmentY + offsetZ * segmentZ) / lengthSq,
              0,
              1
            )
            : 0;
          const dx = bullet.previous.x + segmentX * t - center.x;
          const dy = bullet.previous.y + segmentY * t - center.y;
          const dz = bullet.previous.z + segmentZ * t - center.z;
          if (dx * dx + dy * dy + dz * dz <= (ball.radius + 0.12) ** 2) { hit = ball; break; }
        }
      }
      if (hit) {
        this.burst(bullet.mesh.position, 16);
        this.spawnArenaShadow(bullet.mesh.position);
        this.spawnArenaFlash();
        this.removeBullet(i);
        onHit(hit, bullet.mesh.position, bullet);
      } else if (bullet.age > bullet.maxAge || bullet.mesh.position.y < -0.15) {
        this.burst(bullet.mesh.position, bullet.miss ? 5 : 3);
        this.spawnArenaShadow(bullet.mesh.position);
        this.spawnArenaFlash();
        this.removeBullet(i);
        onMiss(bullet);
      }
    }
  }

  removeBullet(index) {
    const bullet = this.bullets[index];
    this.bulletGroup.remove(bullet.mesh, bullet.flatMesh, bullet.trail, bullet.flatTrail);
    bullet.trail.geometry.dispose();
    bullet.trail.material.dispose();
    bullet.flatTrail.geometry.dispose();
    bullet.flatTrail.material.dispose();
    this.bullets.splice(index, 1);
  }

  burst(position, count = 12) {
    const available = Math.max(0, MAX_PARTICLES - this.particles.length);
    const particleCount = count > 0 ? Math.max(1, Math.round(count * PARTICLE_BURST_SCALE)) : 0;
    for (let i = 0; i < Math.min(particleCount, available); i++) {
      const materialIndex = isRandomingEnabled()
        ? chooseNonRepeatingValue('particle-color', this.materials.map((_, index) => index))
        : Math.floor(Math.random() * this.materials.length);
      const particle = new THREE.Mesh(this.geometry, this.materials[materialIndex]);
      particle.position.copy(position);
      particle.scale.setScalar(0.6 + Math.random() * 1.5);
      const flatMesh = new THREE.Mesh(this.flatParticleGeometry, this.flatParticleMaterials[materialIndex]);
      flatMesh.rotation.x = -Math.PI / 2;
      flatMesh.position.set(position.x, 0.16, position.z);
      flatMesh.scale.setScalar(particle.scale.x);
      flatMesh.visible = !this.is3D;
      const velocity = new THREE.Vector3((Math.random() - .5) * 4, Math.random() * 3.2, (Math.random() - .5) * 4);
      this.particleGroup.add(particle, flatMesh);
      this.particles.push({ mesh: particle, flatMesh, velocity, life: 0.38 + Math.random() * 0.48, materialIndex });
    }
  }

  update(delta) {
    for (let i = this.arenaFlashes.length - 1; i >= 0; i--) {
      const flash = this.arenaFlashes[i];
      flash.age += delta;
      const progress = Math.min(1, flash.age / flash.duration);
      flash.mesh.material.opacity = Math.sin(progress * Math.PI) * 0.34;
      if (progress >= 1) {
        this.arenaEffectsGroup.remove(flash.mesh);
        flash.mesh.material.dispose();
        this.arenaFlashes.splice(i, 1);
      }
    }
    for (let i = this.shadows.length - 1; i >= 0; i--) {
      const shadow = this.shadows[i];
      shadow.age += delta;
      const progress = Math.min(1, shadow.age / shadow.duration);
      shadow.mesh.scale.setScalar(0.45 + progress * 0.85);
      shadow.mesh.material.opacity = Math.sin(progress * Math.PI) * 0.42;
      if (progress >= 1) {
        this.arenaEffectsGroup.remove(shadow.mesh);
        shadow.mesh.material.dispose();
        this.shadows.splice(i, 1);
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i];
      particle.life -= delta;
      particle.mesh.position.addScaledVector(particle.velocity, delta);
      particle.flatMesh.position.set(particle.mesh.position.x, 0.16, particle.mesh.position.z);
      particle.velocity.y -= delta * 2.3;
      particle.mesh.scale.multiplyScalar(Math.max(0, 1 - delta * 1.4));
      particle.flatMesh.scale.setScalar(particle.mesh.scale.x);
      if (particle.life <= 0) {
        this.particleGroup.remove(particle.mesh, particle.flatMesh);
        this.particles.splice(i, 1);
      }
    }
  }

  set3D(enabled) {
    this.is3D = enabled;
    for (const bullet of this.bullets) {
      bullet.mesh.visible = enabled;
      bullet.flatMesh.visible = !enabled;
      bullet.trail.visible = enabled;
      bullet.flatTrail.visible = !enabled;
    }
    for (const particle of this.particles) {
      particle.mesh.visible = enabled;
      particle.flatMesh.visible = !enabled;
    }
  }

  setDiagnosticLayerVisible(layer, visible) {
    if (layer === 'bullets') this.bulletGroup.visible = visible;
    if (layer === 'particles') this.particleGroup.visible = visible;
    if (layer === 'arenaEffects') this.arenaEffectsGroup.visible = visible;
  }

  clear() {
    for (const bullet of [...this.bullets]) {
      const index = this.bullets.indexOf(bullet);
      if (index >= 0) this.removeBullet(index);
    }
    for (const particle of this.particles) this.particleGroup.remove(particle.mesh, particle.flatMesh);
    this.particles.length = 0;
    for (const shadow of this.shadows) {
      this.arenaEffectsGroup.remove(shadow.mesh);
      shadow.mesh.material.dispose();
    }
    this.shadows.length = 0;
    for (const flash of this.arenaFlashes) {
      this.arenaEffectsGroup.remove(flash.mesh);
      flash.mesh.material.dispose();
    }
    this.arenaFlashes.length = 0;
  }
}
