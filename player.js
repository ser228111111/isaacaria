// player.js — класс window.Game.Player
// Физика, инвентарь, копание/строительство, стрельба слезами, процедурный рендер

(function () {
  'use strict';

  const T  = window.Game.TILES;
  const TS = window.Game.TILE_SIZE;

  // ---------- Вспомогательные ----------

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function aabbOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  // ---------- Класс Player ----------

  class Player {
    constructor(world) {
      this.world = world;

      // Размеры AABB
      this.width  = 24;
      this.height = 28;

      // ----- Спавн в центре поверхности -----
      const spawnTx = Math.floor(world.width / 2);
      const surfaceY = this._findSurface(spawnTx);
      this.x = spawnTx * TS + (TS - this.width) / 2;
      this.y = surfaceY * TS - this.height - 1;

      // ----- Физика -----
      this.vx = 0;
      this.vy = 0;
      this.onGround = false;
      this._prevJumpHeld = false;

      this.speed        = 180;    // px/сек
      this.gravity      = 1400;   // px/сек²
      this.maxFallSpeed = 900;
      this.jumpVelocity = -420;

      // ----- Характеристики (в духе Isaac) -----
      this.maxHp        = 6;
      this.hp           = 6;
      this.fireRate     = 3.0;    // выстрелов в секунду
      this.shotSpeed    = 400;    // px/сек
      this.tearDamage   = 1;
      this.tearRange    = 200;    // px
      this.invulnTimer  = 0;      // сек неуязвимости
      this.artifacts    = [];     // массив ID собранных артефактов

      this.fireCooldown = 0;
      this.placeCooldown = 0;
      this.fireDirX     = 0;
      this.fireDirY     = 0;

      // ----- Инвентарь -----
      this.hotbar = new Array(9);
      this.hotbar[0] = {
        type: 'pickaxe',
        name: 'Pickaxe',
        count: 1,
        isBlock: false,
        itemType: 'pickaxe',
        pickaxePower: 1
      };
      for (let i = 1; i < 9; i++) this.hotbar[i] = null;
      this.selectedSlot = 0;

      // ----- Копание -----
      this.miningTx = -1;
      this.miningTy = -1;
      this.miningProgress = 0; // 0..1
      this.miningTime = 0;     // для анимации замаха
      this.miningActive = false;

      // ----- Рендер -----
      this.facing = 1;          // 1 — вправо, -1 — влево
      this.walkPhase = 0;
      this._warnedProjectiles = false;

      console.log('[Player] spawned at ' +
                  this.x.toFixed(1) + ', ' + this.y.toFixed(1));
    }

    // ---------- Поиск поверхности ----------

    _findSurface(tx) {
      if (this.world.surfaceHeights &&
          this.world.surfaceHeights[tx] != null) {
        return this.world.surfaceHeights[tx];
      }
      for (let ty = 0; ty < this.world.height; ty++) {
        if (this.world.isSolid(tx, ty)) return ty;
      }
      return Math.floor(this.world.height / 2);
    }

    // ---------- Доступ к TILE_PROPS ----------

    _getTileProps(tile) {
      const props = this.world.TILE_PROPS || window.Game.TILE_PROPS;
      return props ? props[tile] : null;
    }

    // ---------- Коллизии ----------

    _collides() {
      const tx1 = Math.floor(this.x / TS);
      const tx2 = Math.floor((this.x + this.width - 0.001) / TS);
      const ty1 = Math.floor(this.y / TS);
      const ty2 = Math.floor((this.y + this.height - 0.001) / TS);

      for (let ty = ty1; ty <= ty2; ty++) {
        for (let tx = tx1; tx <= tx2; tx++) {
          if (this.world.isSolid(tx, ty)) return true;
        }
      }
      return false;
    }

    _moveAxis(dt, axis) {
      const STEP = 4;

      if (axis === 'x') {
        const dx = this.vx * dt;
        if (dx === 0) return;

        const steps = Math.max(1, Math.ceil(Math.abs(dx) / STEP));
        const stepDx = dx / steps;

        for (let i = 0; i < steps; i++) {
          this.x += stepDx;
          if (this._collides()) {
            this.x -= stepDx;
            this.vx = 0;
            break;
          }
        }
      } else {
        const dy = this.vy * dt;
        if (dy === 0) return;

        const steps = Math.max(1, Math.ceil(Math.abs(dy) / STEP));
        const stepDy = dy / steps;

        this.onGround = false;

        for (let i = 0; i < steps; i++) {
          this.y += stepDy;
          if (this._collides()) {
            if (this.vy > 0) {
              // Падение — прижимаем к верху тайла
              const bottomY = this.y + this.height;
              const ty = Math.floor(bottomY / TS);
              this.y = ty * TS - this.height;
              if (this._collides()) this.y -= stepDy;
              this.onGround = true;
            } else if (this.vy < 0) {
              // Подъём — прижимаем к низу тайла
              const ty = Math.floor(this.y / TS);
              this.y = (ty + 1) * TS;
              if (this._collides()) this.y += stepDy;
            } else {
              this.y -= stepDy;
            }
            this.vy = 0;
            break;
          }
        }
      }
    }

    // ---------- Инвентарь ----------

    addItem(item) {
      if (!item || item.count <= 0) return false;

      // Сначала стакаем в существующие слоты (кроме слота 0 — кирка)
      for (let i = 1; i < 9; i++) {
        const slot = this.hotbar[i];
        if (slot &&
            slot.type === item.type &&
            slot.itemType === item.itemType) {
          slot.count += item.count;
          return true;
        }
      }

      // Затем в первый пустой
      for (let i = 1; i < 9; i++) {
        if (!this.hotbar[i]) {
          this.hotbar[i] = {
            type: item.type,
            name: item.name,
            count: item.count,
            isBlock: !!item.isBlock,
            itemType: item.itemType
          };
          return true;
        }
      }
      return false; // инвентарь полон
    }

    removeItem(type, count) {
      let remaining = count;
      for (let i = 1; i < 9 && remaining > 0; i++) {
        const slot = this.hotbar[i];
        if (slot && slot.type === type) {
          const take = Math.min(slot.count, remaining);
          slot.count -= take;
          remaining -= take;
          if (slot.count <= 0) this.hotbar[i] = null;
        }
      }
      return remaining === 0;
    }

    hasItem(type, count) {
      let total = 0;
      for (let i = 1; i < 9; i++) {
        const slot = this.hotbar[i];
        if (slot && slot.type === type) total += slot.count;
      }
      return total >= (count || 1);
    }

    selectSlot(index) {
      this.selectedSlot = ((index % 9) + 9) % 9;
    }

    nextSlot() {
      this.selectSlot(this.selectedSlot + 1);
    }

    prevSlot() {
      this.selectSlot(this.selectedSlot - 1);
    }

    // ---------- Урон ----------

    takeDamage(amount) {
      if (this.invulnTimer > 0) return false;
      this.hp = Math.max(0, this.hp - amount);
      this.invulnTimer = 1.0;
      if (this.hp <= 0) {
        this.respawn();
        this.hp = this.maxHp;
      }
      return true;
    }

    respawn() {
      const spawnTx = Math.floor(this.world.width / 2);
      const surfaceY = this._findSurface(spawnTx);
      this.x = spawnTx * TS + (TS - this.width) / 2;
      this.y = surfaceY * TS - this.height - 1;
      this.vx = 0;
      this.vy = 0;
      this.onGround = false;
      this.invulnTimer = 0;
      this._prevJumpHeld = false;
      this.miningActive = false;
      this.miningProgress = 0;
      this.miningTx = -1;
      this.miningTy = -1;
    }

    // ---------- Главный апдейт ----------

    update(dt, input) {
      // Таймеры
      this.invulnTimer    = Math.max(0, this.invulnTimer    - dt);
      this.fireCooldown   = Math.max(0, this.fireCooldown   - dt);
      this.placeCooldown  = Math.max(0, this.placeCooldown  - dt);

      // Физика
      this._updatePhysics(dt, input);

      // Взаимодействие с миром (копание / строительство)
      this._updateInteraction(dt, input);

      // Стрельба
      this._updateShooting(dt, input);

      // Анимация шагов
      if (this.onGround && Math.abs(this.vx) > 10) {
        this.walkPhase += dt * Math.abs(this.vx) * 0.05;
        if (this.walkPhase > Math.PI * 2) this.walkPhase -= Math.PI * 2;
      } else {
        this.walkPhase = 0;
      }
    }

    // ---------- Физика ----------

    _updatePhysics(dt, input) {
      // Горизонтальное движение
      let moveX = 0;
      if (input.left)  moveX -= 1;
      if (input.right) moveX += 1;

      if (moveX !== 0) {
        this.vx = moveX * this.speed;
        this.facing = moveX > 0 ? 1 : -1;
      } else {
        this.vx *= 0.85;
        if (Math.abs(this.vx) < 5) this.vx = 0;
      }

      // Прыжок по нажатию (не по удержанию)
      const jumpPressed = input.jumpHeld && !this._prevJumpHeld;
      this._prevJumpHeld = !!input.jumpHeld;

      if (jumpPressed && this.onGround) {
        this.vy = this.jumpVelocity;
        this.onGround = false;
      }

      // Гравитация
      this.vy += this.gravity * dt;
      if (this.vy > this.maxFallSpeed) this.vy = this.maxFallSpeed;

      // Движение с коллизиями
      this._moveAxis(dt, 'x');
      this._moveAxis(dt, 'y');
    }

    // ---------- Копание / строительство ----------

    _updateInteraction(dt, input) {
      const slot = this.hotbar[this.selectedSlot];

      // Кистевой режим: кирка
      if (slot && slot.itemType === 'pickaxe') {
        this._updateMining(dt, input, slot);
        return;
      }

      // Сбрасываем копание, если не кирка
      this.miningActive = false;
      this.miningProgress = 0;
      this.miningTx = -1;
      this.miningTy = -1;

      // Режим строительства
      if (slot && slot.isBlock) {
        this._updatePlacing(dt, input, slot);
      }
    }

    _updateMining(dt, input, slot) {
      if (!input.mouseLeft) {
        this.miningActive = false;
        this.miningProgress = 0;
        this.miningTx = -1;
        this.miningTy = -1;
        return;
      }

      const tx = input.mouseTx;
      const ty = input.mouseTy;

      if (tx < 0 || ty < 0 ||
          tx >= this.world.width || ty >= this.world.height) {
        this.miningActive = false;
        return;
      }

      // Проверка радиуса 4.5 тайла
      const pcx = this.x + this.width / 2;
      const pcy = this.y + this.height / 2;
      const tcx = tx * TS + TS / 2;
      const tcy = ty * TS + TS / 2;
      const dist = Math.hypot(tcx - pcx, tcy - pcy);

      if (dist > 4.5 * TS) {
        this.miningActive = false;
        this.miningProgress = 0;
        return;
      }

      const tile = this.world.getTile(tx, ty);
      if (tile === T.AIR) {
        this.miningActive = false;
        this.miningProgress = 0;
        return;
      }

      const tileProp = this._getTileProps(tile);
      if (!tileProp || tileProp.hardness === Infinity) {
        this.miningActive = false;
        return;
      }

      // Смена цели — сброс прогресса
      if (tx !== this.miningTx || ty !== this.miningTy) {
        this.miningTx = tx;
        this.miningTy = ty;
        this.miningProgress = 0;
      }

      this.miningActive = true;
      this.miningTime += dt;

      const power = slot.pickaxePower || 1;
      // Множитель 2 для приятной скорости
      this.miningProgress += dt * power * 2 / tileProp.hardness;

      if (this.miningProgress >= 1) {
        // Ломаем блок
        this.world.breakTile(tx, ty);
        this.world.updateLighting();

        // Добываем ресурс
        const item = this._tileToItem(tile);
        if (item) this.addItem(item);

        this.miningProgress = 0;
        this.miningTx = -1;
        this.miningTy = -1;
        this.miningActive = false;
      }
    }

    _updatePlacing(dt, input, slot) {
      if (!input.mouseLeft) return;
      if (this.placeCooldown > 0) return;

      const tx = input.mouseTx;
      const ty = input.mouseTy;

      if (tx < 0 || ty < 0 ||
          tx >= this.world.width || ty >= this.world.height) return;

      // Радиус 4.5 тайла
      const pcx = this.x + this.width / 2;
      const pcy = this.y + this.height / 2;
      const tcx = tx * TS + TS / 2;
      const tcy = ty * TS + TS / 2;

      if (Math.hypot(tcx - pcx, tcy - pcy) > 4.5 * TS) return;

      // Цель должна быть воздухом
      if (this.world.getTile(tx, ty) !== T.AIR) return;

      // Не должна пересекаться с игроком
      if (aabbOverlap(
        this.x, this.y, this.width, this.height,
        tx * TS, ty * TS, TS, TS
      )) {
        return;
      }

      // Ставим
      this.world.setTile(tx, ty, slot.type);
      this.world.updateLighting();
      this.removeItem(slot.type, 1);
      this.placeCooldown = 0.1;
    }

    _tileToItem(tile) {
      const p = this._getTileProps(tile);
      if (!p) return null;

      // Факелы — особый itemType
      if (tile === T.TORCH) {
        return {
          type: tile,
          name: p.name,
          count: 1,
          isBlock: true,
          itemType: 'torch'
        };
      }

      // Всё остальное — блок
      return {
        type: tile,
        name: p.name,
        count: 1,
        isBlock: true,
        itemType: 'block'
      };
    }

    // ---------- Стрельба слезами ----------

    _updateShooting(dt, input) {
      if (this.fireCooldown > 0) return;

      let dx = 0;
      let dy = 0;

      if (input.shootLeft)  dx -= 1;
      if (input.shootRight) dx += 1;
      if (input.shootUp)    dy -= 1;
      if (input.shootDown)  dy += 1;

      if (dx === 0 && dy === 0) return;

      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;

      this.fireDirX = dx;
      this.fireDirY = dy;

      if (dx !== 0) this.facing = dx > 0 ? 1 : -1;

      // Точка вылета — край игрока в направлении выстрела
      const cx = this.x + this.width / 2;
      const cy = this.y + this.height / 2;
      const spawnX = cx + dx * (this.width  / 2 + 6);
      const spawnY = cy + dy * (this.height / 2 + 6);

      // Скорость с учётом инерции игрока
      const vx = dx * this.shotSpeed + this.vx * 0.5;
      const vy = dy * this.shotSpeed + this.vy * 0.5;

      if (window.Game.projectiles &&
          typeof window.Game.projectiles.spawnPlayerTear === 'function') {
        window.Game.projectiles.spawnPlayerTear(
          spawnX, spawnY,
          vx, vy,
          this.tearDamage,
          this.tearRange,
          this
        );
      } else if (!this._warnedProjectiles) {
        console.log('[Player] window.Game.projectiles not ready — tears skipped');
        this._warnedProjectiles = true;
      }

      this.fireCooldown = 1 / this.fireRate;
    }

    // ---------- Рендер ----------

    render(ctx, camera) {
      // Трещины на блоке, который копаем
      if (this.miningActive && this.miningTx >= 0 &&
          this.miningProgress > 0) {
        this._renderCracks(ctx, camera);
      }

      const px = Math.floor(this.x - camera.x);
      const py = Math.floor(this.y - camera.y);

      // Мигание при неуязвимости
      const blink = this.invulnTimer > 0 &&
                    Math.floor(this.invulnTimer * 20) % 2 === 0;

      ctx.save();
      if (blink) ctx.globalAlpha = 0.35;

      // Тень
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(
        px + this.width / 2,
        py + this.height,
        this.width * 0.5,
        4, 0, 0, Math.PI * 2
      );
      ctx.fill();

      // Ноги (анимация шагов)
      const legSwing = (this.onGround && Math.abs(this.vx) > 10)
        ? Math.sin(this.walkPhase) * 3
        : 0;

      ctx.fillStyle = '#3a4a6a';
      ctx.fillRect(px + 3,  py + 20, 7, 8 + legSwing);
      ctx.fillRect(px + 14, py + 20, 7, 8 - legSwing);

      // Тело
      ctx.fillStyle = '#e8b88a';
      ctx.fillRect(px + 2, py + 10, 20, 14);

      // Голова
      ctx.fillStyle = '#f0c8a0';
      ctx.fillRect(px + 3, py, 18, 14);

      // Волосы / шапка
      ctx.fillStyle = '#5a3a2a';
      ctx.fillRect(px + 3, py, 18, 4);

      // Глаза
      const eyeDir = this.facing > 0 ? 2 : -2;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px + 6,  py + 6, 5, 5);
      ctx.fillRect(px + 13, py + 6, 5, 5);

      ctx.fillStyle = '#000000';
      ctx.fillRect(px + 7 + eyeDir,  py + 7, 3, 3);
      ctx.fillRect(px + 14 + eyeDir, py + 7, 3, 3);

      // Рот (когда ранен)
      if (this.hp < this.maxHp) {
        ctx.fillStyle = '#6a2a2a';
        ctx.fillRect(px + 9, py + 12, 6, 2);
      }

      // Кирка при копании
      if (this.miningActive) {
        this._renderPickaxe(ctx, px, py);
      }

      ctx.restore();
    }

    _renderCracks(ctx, camera) {
      const tx = this.miningTx;
      const ty = this.miningTy;
      const sx = tx * TS - camera.x;
      const sy = ty * TS - camera.y;

      const progress = clamp(this.miningProgress, 0, 1);
      const cracks = Math.floor(progress * 5) + 1;

      const cx = sx + TS / 2;
      const cy = sy + TS / 2;

      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';

      for (let i = 0; i < cracks; i++) {
        const angle = (i / 5) * Math.PI * 2 + 0.5;
        const len = 6 + progress * 10;

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(angle) * len,
                   cy + Math.sin(angle) * len);
        ctx.stroke();
      }

      ctx.restore();
    }

    _renderPickaxe(ctx, px, py) {
      const cx = px + this.width / 2;
      const cy = py + this.height / 2;

      let angle;

      if (this.miningTx >= 0 && this.miningTy >= 0) {
        const tcx = this.miningTx * TS + TS / 2;
        const tcy = this.miningTy * TS + TS / 2;
        const pcx = this.x + this.width / 2;
        const pcy = this.y + this.height / 2;
        angle = Math.atan2(tcy - pcy, tcx - pcx);
      } else {
        angle = this.facing > 0 ? 0 : Math.PI;
      }

      const swing = Math.sin(this.miningTime * 15) * 0.5;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle + swing);

      // Рукоятка
      ctx.fillStyle = '#6a4a2a';
      ctx.fillRect(6, -2, 18, 4);

      // Головка кирки
      ctx.fillStyle = '#aaaaaa';
      ctx.beginPath();
      ctx.moveTo(24, -10);
      ctx.lineTo(30, 0);
      ctx.lineTo(24, 10);
      ctx.lineTo(22, 4);
      ctx.lineTo(22, -4);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }
  }

  window.Game.Player = Player;
})();