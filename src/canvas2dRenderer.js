const ARENA_RADIUS = 5.95;
const ARENA_CACHE_SIZE = 1024;
const FLAG_SPRITE_OVERSAMPLING = 2;
const FLAG_COLORS = ['#65e8ff', '#ffa14f', '#f4f8ff'];
const flagSpriteCache = new WeakMap();

function getFlagSprite(image, radius) {
  const diameter = radius * 2.2;
  const size = Math.ceil(diameter * FLAG_SPRITE_OVERSAMPLING);
  const cachedSprite = flagSpriteCache.get(image);
  const flagRevision = image.flagRevision || 0;
  if (cachedSprite && cachedSprite.revision === flagRevision && cachedSprite.canvas.width >= size) {
    return cachedSprite.canvas;
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create a cached Canvas 2D flag sprite.');

  const center = size / 2;
  const outerRadius = center;
  const flagRadius = outerRadius / 1.1;
  context.fillStyle = 'rgba(2,6,11,0.32)';
  context.beginPath();
  context.arc(center, center, outerRadius, 0, Math.PI * 2);
  context.fill();
  context.save();
  context.beginPath();
  context.arc(center, center, flagRadius, 0, Math.PI * 2);
  context.clip();
  context.drawImage(image, center - flagRadius, center - flagRadius, flagRadius * 2, flagRadius * 2);
  context.restore();
  context.globalAlpha = 0.72;
  context.strokeStyle = '#e9faff';
  context.lineWidth = Math.max(1, radius * 0.12) * (size / diameter);
  context.beginPath();
  context.arc(center, center, flagRadius * 0.98, 0, Math.PI * 2);
  context.stroke();

  flagSpriteCache.set(image, { canvas, revision: flagRevision });
  return canvas;
}

function createArenaCache() {
  const canvas = document.createElement('canvas');
  canvas.width = ARENA_CACHE_SIZE;
  canvas.height = ARENA_CACHE_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the cached Canvas 2D arena layer.');

  const center = ARENA_CACHE_SIZE / 2;
  const radius = center - 1;
  const unit = radius / ARENA_RADIUS;
  context.translate(center, center);
  const surface = context.createRadialGradient(-radius * 0.18, -radius * 0.2, radius * 0.08, 0, 0, radius);
  surface.addColorStop(0, '#14243c');
  surface.addColorStop(0.82, '#101b32');
  surface.addColorStop(1, '#0b1325');
  context.beginPath();
  context.arc(0, 0, radius, 0, Math.PI * 2);
  context.fillStyle = surface;
  context.fill();

  context.beginPath();
  context.arc(0, 0, 1.16 * unit, 0, Math.PI * 2);
  context.fillStyle = 'rgba(23, 67, 106, 0.32)';
  context.fill();
  context.beginPath();
  context.arc(0, 0, 1.35 * unit, 0, Math.PI * 2);
  context.strokeStyle = 'rgba(139, 234, 255, 0.42)';
  context.lineWidth = 0.036 * unit;
  context.stroke();
  return canvas;
}

function traceRingShape(context, shape, centerX, centerY, radius) {
  const pointCount = shape.kind === 'polygon' ? shape.sides
    : shape.kind === 'star' ? shape.points * 2
      : 128;
  context.beginPath();
  for (let index = 0; index < pointCount; index++) {
    const angle = shape.angleOffset + (shape.rotation || 0) + (index / pointCount) * Math.PI * 2 - Math.PI / 2;
    let pointRadius = radius;
    if (shape.kind === 'star' && index % 2 === 1) pointRadius *= shape.innerScale;
    if (shape.kind === 'wave') pointRadius *= 1 + shape.amplitude * Math.cos(shape.lobes * angle);
    if (shape.kind === 'gear') pointRadius *= 1 + shape.amplitude * Math.cos(shape.teeth * angle);
    if (shape.kind === 'clover') pointRadius *= 1 + shape.amplitude * Math.cos(shape.lobes * angle);
    const horizontalScale = shape.kind === 'ellipse' ? shape.horizontalScale : 1;
    const verticalScale = shape.kind === 'ellipse' ? shape.verticalScale : 1;
    const x = centerX + Math.cos(angle) * pointRadius * horizontalScale;
    const y = centerY + Math.sin(angle) * pointRadius * verticalScale;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
}

const arenaCache = createArenaCache();

export class Canvas2DRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!this.context) throw new Error('Could not create the experimental Canvas 2D rendering context.');
    this.arenaCache = arenaCache;
    this.profilingEnabled = false;
    this.lastWorkload = {
      drawOperations: 0,
      flags: 0,
      bullets: 0,
      particles: 0,
      phaseTimes: {}
    };
  }

  syncSize(width, height) {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  render({ arena, balls, soldier, effects, backdropPoints, camera }) {
    const context = this.context;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const horizontalSpan = camera.right - camera.left;
    const verticalSpan = camera.top - camera.bottom;
    const scaleX = width / horizontalSpan;
    const scaleY = height / verticalSpan;
    const viewCenterX = (camera.left + camera.right) / 2;
    // Keep Canvas 2D centered instead of inheriting the WebGL camera's horizontal shake.
    const centerZ = camera.position.z;
    const toX = (x) => width / 2 + (x - viewCenterX) * scaleX;
    const toY = (z) => (z - centerZ + camera.top) * scaleY;
    const profiling = this.profilingEnabled;
    let phaseStartedAt = profiling ? performance.now() : 0;
    const finishPhase = (name) => {
      if (!profiling) return;
      const phaseFinishedAt = performance.now();
      this.lastWorkload.phaseTimes[name] = phaseFinishedAt - phaseStartedAt;
      phaseStartedAt = phaseFinishedAt;
    };
    let drawOperations = 0;
    let flagsDrawn = 0;
    let bulletsDrawn = 0;
    let particlesDrawn = 0;

    context.clearRect(0, 0, width, height);
    if (backdropPoints.visible) {
      const positions = backdropPoints.geometry.attributes.position.array;
      context.fillStyle = 'rgba(138,181,209,0.6)';
      for (let index = 0; index < positions.length; index += 3) {
        const x = toX(positions[index]);
        const y = toY(positions[index + 2]);
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        context.fillRect(x, y, 1.5, 1.5);
        drawOperations++;
      }
    }
    finishPhase('background');

    const arenaCanvas = arena.canvas2D;
    const arenaX = width / 2 + (0 - viewCenterX) * scaleX;
    const arenaY = toY(0);
    const radius = arenaCanvas.radius * Math.min(scaleX, scaleY);
    context.drawImage(this.arenaCache, arenaX - radius, arenaY - radius, radius * 2, radius * 2);
    drawOperations++;

    if (arena.floorGroup.visible && arenaCanvas.flatGroup.visible) {
      const theme = arena.theme;
      const surfaceGradient = context.createRadialGradient(
        arenaX - radius * 0.18,
        arenaY - radius * 0.2,
        radius * 0.08,
        arenaX,
        arenaY,
        radius
      );
      surfaceGradient.addColorStop(0, theme.surfaceCenter);
      surfaceGradient.addColorStop(1, theme.surfaceEdge);
      context.beginPath();
      context.arc(arenaX, arenaY, radius, 0, Math.PI * 2);
      context.fillStyle = surfaceGradient;
      context.fill();
      drawOperations++;

      const shadowImage = arenaCanvas.shadowImage;
      if (arenaCanvas.glowGroup.visible && shadowImage) {
        context.save();
        context.beginPath();
        context.arc(arenaX, arenaY, radius - 0.08 * scaleX, 0, Math.PI * 2);
        context.clip();
        context.translate(arenaX, arenaY);
        context.rotate(-arenaCanvas.shadowGroup.rotation.y);
        context.globalAlpha = 0.78;
        context.drawImage(shadowImage, -radius, -radius, radius * 2, radius * 2);
        context.restore();
        drawOperations++;
      }

      const accentColor = `#${theme.accentColor.toString(16).padStart(6, '0')}`;
      const secondaryColor = `#${theme.secondaryColor.toString(16).padStart(6, '0')}`;
      context.save();
      context.lineWidth = Math.max(1, 0.025 * Math.min(scaleX, scaleY));
      for (let index = 0; index < theme.ringRadii.length; index++) {
        const ringRadius = theme.ringRadii[index] * Math.min(scaleX, scaleY);
        context.strokeStyle = index % 2 === 0 ? accentColor : secondaryColor;
        context.globalAlpha = 0.7;
        context.lineWidth = Math.max(1, 0.026 * Math.min(scaleX, scaleY));
        traceRingShape(context, theme.ringShape, arenaX, arenaY, ringRadius);
        context.stroke();
        context.globalAlpha = 0.34;
        context.lineWidth = Math.max(1, 0.018 * Math.min(scaleX, scaleY));
        traceRingShape(context, theme.ringShape, arenaX, arenaY, ringRadius - 0.035 * Math.min(scaleX, scaleY));
        context.stroke();
        drawOperations++;
      }
      if (theme.markingStyle === 'ticks' || theme.markingStyle === 'spokes') {
        for (let index = 0; index < theme.tickCount; index++) {
          const angle = (index / theme.tickCount) * Math.PI * 2;
          const unit = Math.min(scaleX, scaleY);
          const innerRadius = (theme.markingStyle === 'spokes' ? 0.78 : 2.73) * unit;
          const outerRadius = (theme.markingStyle === 'spokes' ? 2.8 : index % 4 === 0 ? 2.94 : 2.85) * unit;
          context.beginPath();
          context.moveTo(arenaX + Math.cos(angle) * innerRadius, arenaY + Math.sin(angle) * innerRadius);
          context.lineTo(arenaX + Math.cos(angle) * outerRadius, arenaY + Math.sin(angle) * outerRadius);
          context.strokeStyle = index % 4 === 0 ? accentColor : secondaryColor;
          context.globalAlpha = 0.52;
          context.lineWidth = Math.max(1, (index % 4 === 0 ? 0.035 : 0.02) * Math.min(scaleX, scaleY));
          context.stroke();
          drawOperations++;
        }
      }
      if (theme.markingStyle === 'quadrants') {
        context.strokeStyle = secondaryColor;
        context.globalAlpha = 0.3;
        context.lineWidth = Math.max(1, 0.018 * Math.min(scaleX, scaleY));
        for (let index = 0; index < 4; index++) {
          const angle = index * Math.PI / 4;
          const innerRadius = 0.82 * Math.min(scaleX, scaleY);
          const outerRadius = 2.65 * Math.min(scaleX, scaleY);
          context.beginPath();
          context.moveTo(arenaX + Math.cos(angle) * innerRadius, arenaY + Math.sin(angle) * innerRadius);
          context.lineTo(arenaX + Math.cos(angle) * outerRadius, arenaY + Math.sin(angle) * outerRadius);
          context.stroke();
          drawOperations++;
        }
      }

      const centerRadius = 0.68 * Math.min(scaleX, scaleY);
      const centerPointCount = theme.centerShape === 'circle' ? 48
        : theme.centerShape === 'star' ? 10
          : theme.centerShape === 'cross' ? 12
            : theme.centerShape === 'hexagon' ? 6 : 4;
      context.beginPath();
      for (let index = 0; index < centerPointCount; index++) {
        const angle = (index / centerPointCount) * Math.PI * 2
          - (theme.centerShape === 'diamond' ? 0 : Math.PI / 2);
        let pointRadius = centerRadius;
        if (theme.centerShape === 'star' && index % 2 === 1) pointRadius *= 0.48;
        if (theme.centerShape === 'cross') pointRadius = index % 3 === 0 ? centerRadius : centerRadius * 0.5;
        const x = arenaX + Math.cos(angle) * pointRadius;
        const y = arenaY + Math.sin(angle) * pointRadius;
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.closePath();
      context.fillStyle = accentColor;
      context.globalAlpha = 0.2;
      context.fill();
      context.globalAlpha = 0.72;
      context.strokeStyle = accentColor;
      context.lineWidth = Math.max(1, 0.025 * Math.min(scaleX, scaleY));
      context.stroke();
      drawOperations++;

      for (const borderRadius of theme.borderDetailRadii) {
        context.beginPath();
        context.arc(arenaX, arenaY, borderRadius * Math.min(scaleX, scaleY), 0, Math.PI * 2);
        context.strokeStyle = secondaryColor;
        context.globalAlpha = 0.58;
        context.lineWidth = Math.max(1, 0.035 * Math.min(scaleX, scaleY));
        context.stroke();
        drawOperations++;
      }
      if (theme.borderStyle === 'segmented') {
        context.beginPath();
        context.arc(arenaX, arenaY, 5.68 * Math.min(scaleX, scaleY), 0, Math.PI * 2);
        context.setLineDash([Math.max(2, 0.16 * Math.min(scaleX, scaleY)), Math.max(2, 0.1 * Math.min(scaleX, scaleY))]);
        context.strokeStyle = accentColor;
        context.globalAlpha = 0.62;
        context.lineWidth = Math.max(1, 0.04 * Math.min(scaleX, scaleY));
        context.stroke();
        context.setLineDash([]);
        drawOperations++;
      }
      context.restore();

      for (const flash of effects.arenaFlashes) {
        if (!effects.arenaEffectsGroup.visible || !flash.mesh.visible) continue;
        context.globalAlpha = flash.mesh.material.opacity;
        context.fillStyle = '#cfd2dc';
        context.beginPath();
        context.arc(arenaX, arenaY, radius, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 1;
        drawOperations++;
      }

      if (arenaCanvas.animatedBorder.visible) {
        const borderX = toX(arenaCanvas.animatedBorder.position.x);
        const borderY = toY(arenaCanvas.animatedBorder.position.z);
        const borderRadius = radius - 0.045 * Math.min(scaleX, scaleY);
        context.beginPath();
        context.arc(borderX, borderY, borderRadius, 0, Math.PI * 2);
        context.strokeStyle = arena.borderColor;
        context.lineWidth = Math.max(2, 0.14 * Math.min(scaleX, scaleY));
        context.stroke();
        context.beginPath();
        context.arc(borderX, borderY, borderRadius, 0, Math.PI * 2);
        context.strokeStyle = arena.borderHighlightColor;
        context.lineWidth = Math.max(1, 0.045 * Math.min(scaleX, scaleY));
        context.stroke();
        context.lineWidth = Math.max(1, 0.06 * Math.min(scaleX, scaleY));
        context.globalAlpha = 0.9;
        for (let index = 0; index < 4; index++) {
          const angle = arenaCanvas.animatedBorder.rotation.y + index * Math.PI / 2;
          context.beginPath();
          context.arc(borderX, borderY, borderRadius, angle, angle + 0.12);
          context.strokeStyle = arena.borderHighlightColor;
          context.stroke();
        }
        context.globalAlpha = 1;
        drawOperations += 6;
      }
    }
    finishPhase('arena');

    if (effects.arenaEffectsGroup.visible) {
      for (const shadow of effects.shadows) {
        const mesh = shadow.mesh;
        if (!mesh.visible || mesh.material.opacity <= 0) continue;
        const x = toX(mesh.position.x);
        const y = toY(mesh.position.z);
        const shadowRadius = 0.72 * mesh.scale.x * (scaleX + scaleY) / 2;
        context.globalAlpha = mesh.material.opacity;
        context.fillStyle = '#02060b';
        context.beginPath();
        context.arc(x, y, shadowRadius, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 1;
        drawOperations++;
      }
    }
    finishPhase('shadows');

    const portal = soldier.canvas2D.portal;
    if (portal.visible) {
      const x = toX(portal.position.x);
      const y = toY(portal.position.z);
      const scale = portal.scale.x * (scaleX + scaleY) / 2;
      this.drawPortal(context, x, y, scale, portal.rotation.y, soldier.canvas2D.portalMaterials, soldier.canvas2D.portalDisk.material.opacity);
      drawOperations += 8;
    }
    finishPhase('portal');

    for (const ball of balls) {
      if (!ball.active || !ball.group.visible || !ball.mesh.visible) continue;
      const x = toX(ball.group.position.x);
      const y = toY(ball.group.position.z);
      const scale = ball.group.scale.x;
      const ballRadius = ball.radius * scale * (scaleX + scaleY) / 2;
      const opacity = ball.material.opacity;
      const sprite = ball.canvas2DFlagImage ? getFlagSprite(ball.canvas2DFlagImage, ballRadius) : null;
      if (sprite) {
        context.globalAlpha = opacity;
        context.save();
        context.translate(x, y);
        context.rotate(-ball.group.rotation.y);
        context.drawImage(sprite, -ballRadius * 1.1, -ballRadius * 1.1, ballRadius * 2.2, ballRadius * 2.2);
        context.restore();
      } else {
        context.globalAlpha = opacity;
        context.fillStyle = 'rgba(2,6,11,0.32)';
        context.beginPath();
        context.arc(x, y, ballRadius * 1.1, 0, Math.PI * 2);
        context.fill();
        context.beginPath();
        context.arc(x, y, ballRadius * 0.98, 0, Math.PI * 2);
        context.globalAlpha = opacity * 0.72;
        context.strokeStyle = '#e9faff';
        context.lineWidth = Math.max(1, ballRadius * 0.12);
        context.stroke();
      }
      context.globalAlpha = 1;
      if (ball.saveModeProtected) {
        const shieldRadius = ballRadius * 1.72;
        const pulse = (Math.sin(performance.now() * 0.006) + 1) / 2;
        context.globalAlpha = 0.13 + pulse * 0.06 + ball.saveModeFlash * 0.4;
        context.fillStyle = '#54eaff';
        context.beginPath();
        context.arc(x, y, shieldRadius, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 0.65 + ball.saveModeFlash;
        context.strokeStyle = '#9af5ff';
        context.lineWidth = Math.max(1, 0.045 * (scaleX + scaleY) / 2);
        context.stroke();
        context.globalAlpha = 1;
        drawOperations += 2;
      }
      flagsDrawn++;
      drawOperations += sprite ? 1 : 2;
    }
    finishPhase('flags');

    const flatSoldier = soldier.canvas2D;
    if (flatSoldier.root.visible && flatSoldier.image) {
      const x = toX(flatSoldier.root.position.x);
      const y = toY(flatSoldier.root.position.z);
      const worldScale = flatSoldier.root.scale.x;
      const imageWidth = 1.05 * worldScale * scaleX;
      const imageHeight = 1.35 * worldScale * scaleY;
      context.save();
      context.translate(x, y);
      context.rotate(-flatSoldier.root.rotation.y);
      context.drawImage(flatSoldier.image, -imageWidth / 2, -imageHeight / 2, imageWidth, imageHeight);
      const flash = flatSoldier.flash.material.opacity;
      if (flash > 0) {
        context.globalAlpha = flash;
        context.fillStyle = '#ffd18a';
        context.beginPath();
        context.arc(0, -0.73 * worldScale * scaleY, 0.17 * worldScale * scaleX, 0, Math.PI * 2);
        context.fill();
      }
      context.restore();
      drawOperations++;
    }
    finishPhase('soldier');

    if (effects.bulletGroup.visible) {
      for (const bullet of effects.bullets) {
        if (!bullet.flatMesh.visible) continue;
        const startX = toX(bullet.previous.x);
        const startY = toY(bullet.previous.z);
        const endX = toX(bullet.flatMesh.position.x);
        const endY = toY(bullet.flatMesh.position.z);
        context.beginPath();
        context.moveTo(startX, startY);
        context.lineTo(endX, endY);
        context.strokeStyle = bullet.color;
        context.lineWidth = Math.max(1, 0.035 * scaleX);
        context.stroke();
        context.fillStyle = bullet.color;
        context.beginPath();
        context.arc(endX, endY, 0.13 * scaleX, 0, Math.PI * 2);
        context.fill();
        bulletsDrawn++;
        drawOperations += 2;
      }
    }
    finishPhase('bullets');

    if (effects.particleGroup.visible) {
      for (const particle of effects.particles) {
        if (!particle.flatMesh.visible) continue;
        const x = toX(particle.flatMesh.position.x);
        const y = toY(particle.flatMesh.position.z);
        const particleRadius = 0.045 * particle.flatMesh.scale.x * (scaleX + scaleY) / 2;
        const color = FLAG_COLORS[particle.materialIndex ?? 0];
        context.globalAlpha = Math.min(1, particle.life / 0.2);
        context.fillStyle = color;
        context.beginPath();
        context.arc(x, y, Math.max(0.5, particleRadius), 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 1;
        particlesDrawn++;
        drawOperations++;
      }
    }
    finishPhase('particles');

    this.lastWorkload.drawOperations = drawOperations;
    this.lastWorkload.flags = flagsDrawn;
    this.lastWorkload.bullets = bulletsDrawn;
    this.lastWorkload.particles = particlesDrawn;
    return drawOperations;
  }

  drawPortal(context, x, y, scale, rotation, materials, diskOpacity) {
    context.save();
    context.translate(x, y);
    context.rotate(-rotation);
    context.globalAlpha = diskOpacity;
    context.fillStyle = '#27b9e9';
    context.beginPath();
    context.arc(0, 0, 0.66 * scale, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = materials[0].opacity;
    context.strokeStyle = '#42eaff';
    context.lineWidth = 0.1 * scale;
    context.beginPath();
    context.arc(0, 0, 1.12 * scale, 0, Math.PI * 2);
    context.stroke();
    context.globalAlpha = materials[1].opacity;
    context.strokeStyle = '#388eff';
    context.lineWidth = 0.056 * scale;
    context.beginPath();
    context.arc(0, 0, 0.67 * scale, 0, Math.PI * 2);
    context.stroke();
    context.globalAlpha = materials[2].opacity;
    context.strokeStyle = '#9bf5ff';
    context.lineWidth = 0.048 * scale;
    for (let index = 0; index < 3; index++) {
      const start = index * Math.PI * 2 / 3;
      context.beginPath();
      context.arc(0, 0, 0.9 * scale, start, start + Math.PI * 0.44);
      context.stroke();
    }
    context.restore();
  }
}
