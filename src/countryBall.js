import * as THREE from 'three';
import { createFlagTexture } from './flags.js';
import { PORTAL_KEEP_OUT_RADIUS } from './constants.js';
import { chooseNonRepeatingNumber, isRandomingEnabled } from './randoming.js';

export const BALL_RADIUS = 0.4;
const ARENA_RADIUS = 5.95;
const flagGeometry = new THREE.CircleGeometry(BALL_RADIUS, 48);
const rimGeometry = new THREE.RingGeometry(BALL_RADIUS * 0.92, BALL_RADIUS * 1.045, 48);
const shadowGeometry = new THREE.CircleGeometry(BALL_RADIUS * 1.1, 40);
const saveShieldGeometry = new THREE.SphereGeometry(BALL_RADIUS * 1.65, 24, 16);

export class CountryBall {
  constructor(scene, physics, country, index, position, velocity) {
    this.name = country.name;
    this.code = country.code;
    this.radius = BALL_RADIUS;
    this.active = true;
    this.eliminating = false;
    this.eliminationTime = 0;
    this.group = new THREE.Group();
    this.group.position.copy(position);
    const flag = createFlagTexture(THREE, country.code, index);
    this.texture = flag.texture;
    this.canvas2DFlagImage = flag.texture.image;
    this.material = new THREE.MeshBasicMaterial({
      map: flag.texture,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: false
    });
    this.mesh = new THREE.Mesh(flagGeometry, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = -BALL_RADIUS + 0.016;
    this.group.add(this.mesh);
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      color: 0x02060b,
      transparent: true,
      opacity: 0.32,
      depthWrite: false
    });
    this.shadow = new THREE.Mesh(shadowGeometry, this.shadowMaterial);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = -BALL_RADIUS + 0.003;
    this.group.add(this.shadow);
    this.rimMaterial = new THREE.MeshBasicMaterial({
      color: 0xe9faff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      toneMapped: false
    });
    this.rim = new THREE.Mesh(rimGeometry, this.rimMaterial);
    this.rim.rotation.x = -Math.PI / 2;
    this.rim.position.y = -BALL_RADIUS + 0.019;
    this.rim.renderOrder = 1;
    this.group.add(this.rim);
    this.saveModeProtected = false;
    this.saveModeFlash = 0;
    this.saveModeShieldGroup = new THREE.Group();
    this.saveModeShieldGroup.visible = false;
    this.saveModeShieldMaterial = new THREE.MeshBasicMaterial({
      color: 0x54eaff,
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.saveModeShieldWireMaterial = new THREE.MeshBasicMaterial({
      color: 0x9af5ff,
      transparent: true,
      opacity: 0.58,
      wireframe: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.saveModeShieldGroup.add(
      new THREE.Mesh(saveShieldGeometry, this.saveModeShieldMaterial),
      new THREE.Mesh(saveShieldGeometry, this.saveModeShieldWireMaterial)
    );
    this.group.add(this.saveModeShieldGroup);
    scene.add(this.group);
    this.physics = physics.addBall(position, velocity, BALL_RADIUS);
    this.phase = Math.random() * Math.PI * 2;
    this.driftTimer = Math.random() * 1.5;
    this.speedChangeTimer = 2 + Math.random() * 4;
  }

  sync(x, y, z) {
    this.group.position.set(x, y, z);
  }

  nudge(body, elapsed, delta) {
    if (!this.active || this.eliminating) return;
    this.updateSaveModeShield(delta, elapsed);
    this.driftTimer -= delta;
    if (isRandomingEnabled()) {
      this.speedChangeTimer -= delta;
      if (this.speedChangeTimer <= 0) {
        this.speedChangeTimer = 2 + Math.random() * 4;
        const velocity = body.linvel();
        const horizontal = Math.hypot(velocity.x, velocity.z);
        const speed = chooseNonRepeatingNumber('flag-speed', 0.8, 2.2, 0.05);
        const angle = horizontal > 0.001 ? Math.atan2(velocity.z, velocity.x) : this.phase + elapsed * 0.4;
        body.setLinvel({
          x: Math.cos(angle) * speed,
          y: velocity.y,
          z: Math.sin(angle) * speed
        }, true);
      }
    }
    if (this.driftTimer <= 0) {
      this.driftTimer = 0.8 + Math.random() * 1.2;
      const angle = Math.random() * Math.PI * 2;
      const position = body.translation();
      const distance = Math.hypot(position.x, position.z);
      const nearWall = distance > ARENA_RADIUS - this.radius - 0.7;
      const inwardStrength = nearWall && distance > 0.001 ? 0.12 : 0;
      body.applyImpulse({
        x: Math.cos(angle) * 0.16 - (position.x / Math.max(distance, 0.001)) * inwardStrength,
        y: Math.sin(elapsed * 1.4 + this.phase) * 0.045,
        z: Math.sin(angle) * 0.16 - (position.z / Math.max(distance, 0.001)) * inwardStrength
      }, true);
    }
    const v = body.linvel();
    const horizontal = Math.hypot(v.x, v.z);
    if (horizontal > 3.2) body.setLinvel({ x: v.x * 3.2 / horizontal, y: v.y, z: v.z * 3.2 / horizontal }, true);
    else if (horizontal < 0.8) {
      const angle = this.phase + elapsed * 0.4;
      body.applyImpulse({ x: Math.cos(angle) * 0.045, y: 0, z: Math.sin(angle) * 0.045 }, true);
    }
  }

  setSaveModeProtected(protectedState) {
    this.saveModeProtected = protectedState;
    this.saveModeShieldGroup.visible = protectedState;
    this.saveModeFlash = 0;
    this.saveModeShieldGroup.scale.setScalar(1);
    this.saveModeShieldMaterial.opacity = 0.12;
    this.saveModeShieldWireMaterial.opacity = 0.58;
  }

  flashSaveModeShield() {
    if (this.saveModeProtected) this.saveModeFlash = 0.25;
  }

  updateSaveModeShield(delta, elapsed) {
    if (!this.saveModeProtected) return;
    this.saveModeFlash = Math.max(0, this.saveModeFlash - delta);
    const pulse = (Math.sin(elapsed * 6) + 1) / 2;
    this.saveModeShieldGroup.scale.setScalar(1 + pulse * 0.035);
    this.saveModeShieldMaterial.opacity = 0.08 + pulse * 0.06 + this.saveModeFlash * 0.5;
    this.saveModeShieldWireMaterial.opacity = 0.4 + pulse * 0.2 + this.saveModeFlash;
  }

  eliminate() {
    this.eliminating = true;
    this.eliminationTime = 0;
    if (this.physics?.body) {
      this.physics.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.physics.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.physics.collider.setEnabled(false);
      this.physics.body.setBodyType(1, true);
    }
  }

  updateElimination(delta) {
    if (!this.eliminating) return false;
    this.eliminationTime += delta;
    const t = Math.min(this.eliminationTime / 0.48, 1);
    this.group.scale.setScalar(Math.max(0.001, 1 - t));
    this.material.opacity = 1 - t;
    this.material.transparent = true;
    return t >= 1;
  }

  dispose(scene, physics) {
    this.setSaveModeProtected(false);
    this.active = false;
    scene.remove(this.group);
    physics.removeBall(this.physics);
    this.texture.dispose();
    this.material.dispose();
    this.rimMaterial.dispose();
    this.shadowMaterial.dispose();
    this.saveModeShieldMaterial.dispose();
    this.saveModeShieldWireMaterial.dispose();
  }
}

export function randomSpawn(index, count) {
  const golden = Math.PI * (3 - Math.sqrt(5));
  const innerRadius = PORTAL_KEEP_OUT_RADIUS + BALL_RADIUS + 0.05;
  const spread = Math.sqrt((index + 0.5) / count);
  const radius = innerRadius + (4.65 - innerRadius) * spread * (0.92 + Math.random() * 0.08);
  const angle = index * golden + Math.random() * 0.4;
  const speed = isRandomingEnabled()
    ? chooseNonRepeatingNumber('flag-speed', 0.8, 2.2, 0.05)
    : 0.8 + Math.random() * 1.4;
  const direction = Math.random() * Math.PI * 2;
  return {
    position: { x: Math.cos(angle) * radius, y: BALL_RADIUS + 0.015, z: Math.sin(angle) * radius },
    velocity: { x: Math.cos(direction) * speed, y: 0, z: Math.sin(direction) * speed }
  };
}
