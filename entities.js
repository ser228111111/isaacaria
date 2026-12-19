// entities.js — враги (Slime, Bat, SkeletonMage, BossEye), пьедесталы, сердечки,
//                механика комнат-арен из Isaac

(function () {
  'use strict';

  const T  = window.Game.TILES;
  const TS = window.Game.TILE_SIZE;

  // ============================================================
  //  ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
  // ============================================================

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function aabbOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  // ============================================================
  //  БАЗОВЫЙ КЛАСС ВРАГА
  // ============================================================

  class Enemy {
    constructor(world, x, y, config) {
      config = config || {};

      this.world = world;
      this.x = x;
      this.y = y;
      this.width  = config.width  || 24;
      this.height = config.height || 24;

      this.vx = 0;
      this.vy = 0;

      this.hp    = config.hp    || 10;
      this.maxHp = this.hp;
      this.damage = config.damage || 1;
      this.dead = false;

      this.type = config.type || 'enemy';

      // Физика
      this.gravity        = config.gravity !== undefined ? config.gravity : 1400;
      this.maxFallSpeed   = config.maxFallSpeed || 900;
      this.onGround       = false;

      // Связь с комнатой
      this.roomId = (config.roomId !== undefined) ? config.roomId : null;

      // Визуальные состояния
      this.hitFlash = 0;      // сек. белой вспышки после урона
      this.invulnTimer = 0;   // сек. неуязвимости (обычно 0)

      // Горение (от fire_tears)
      this.burning = null;    // { timer, dps }

      // Флаги обработки
      this._deathHandled = false;
    }

    // ----- Базовые операции -----

    takeDamage(amount) {
      if (this.dead) return;
      this.hp -= amount;
      this.hitFlash = 0.12;
      if (this.hp <= 0) {
        this.hp = 0;
        this.dead = true;
      }
    }

    burn(dps, duration) {
      if (!this.burning) this.burning = { timer: 0, dps: 0 };
      this.burning.timer = Math.max(this.burning.timer, duration);
      this.burning.dps   = Math.max(this.burning.dps,   dps);
    }

    _applyBurning(dt) {
      if (!this.burning) return;
      this.burning.timer -= dt;
      this.hp -= this.burning.dps * dt;
      if (this.hp <= 0) {
        this.hp = 0;
        this.dead = true;
      }
      if (this.burning.timer <= 0) this.burning = null;
    }

    _overlapsPlayer(player) {
      if (!player) return false;
      return aabbOverlap(
        this.x, this.y, this.width, this.height,
        player.x, player.y, player.width, player.height
      );
    }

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
              const ty = Math.floor((this.y + this.height) / TS);
              this.y = ty * TS - this.height;
              if (this._collides()) this.y -= stepDy;
              this.onGround = true;
            } else {
              const ty = Math.floor(this.y / TS);
              this.y = (ty + 1) * TS;
              if (this._collides()) this.y += stepDy;
            }
            this.vy = 0;
            break;
          }
        }
      }
    }

    // Попытка движения без коллизий (для летающих врагов)
    _tryMove(vx, vy, dt) {
      const newX = this.x + vx * dt;
      const newY = this.y + vy * dt;

      const tx1 = Math.floor(newX / TS);
      const tx2 = Math.floor((newX + this.width - 0.001) / TS);
      const ty1 = Math.floor(newY / TS);
      const ty2 = Math.floor((newY + this.height - 0.001) / TS);

      for (let ty = ty1; ty <= ty2; ty++) {
        for (let tx = tx1; tx <= tx2; tx++) {
          if (this.world.isSolid(tx, ty)) return false;
        }
      }

      this.x = newX;
      this.y = newY;
      return true;
    }

    // Точка над головой — для отрисовки HP-бара
    _healthBarPos(camera) {
      return {
        x: this.x + this.width / 2 - camera.x,
        y: this.y - camera.y - 8
      };
    }

    _renderHealthBar(ctx, camera) {
      if (this.hp >= this.maxHp) return;
      if (this.type === 'boss') return;

      const pos = this._healthBarPos(camera);
      const w = this.width;
      const h = 3;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(pos.x - w / 2, pos.y, w, h);

      const ratio = Math.max(0, this.hp / this.maxHp);
      ctx.fillStyle = '#e03030';
      ctx.fillRect(pos.x - w / 2, pos.y, w * ratio, h);
    }

    // Переопределяется в наследниках
    update(dt, player) {}
    render(ctx, camera) {}
  }

  // ============================================================
  //  SLIME — прыгающий слизень
  // ============================================================

  class Slime extends Enemy {
    constructor(world, x, y, config) {
      config = config || {};
      config.hp     = config.hp     || 12;
      config.damage = config.damage || 1;
      config.width  = 26;
      config.height = 22;
      config.type   = 'slime';

      super(world, x, y, config);

      this.idleTimer = Math.random() * 0.8;
      this.jumpCooldown = 1.0;
      this.squash = 0; // визуальное сжатие
      this.color = config.color || '#4aa850';
      this.darkColor = '#2a6a30';
    }

    update(dt, player) {
      if (this.dead) return;

      this._applyBurning(dt);

      // Гравитация
      this.vy += this.gravity * dt;
      if (this.vy > this.maxFallSpeed) this.vy = this.maxFallSpeed;

      // Горизонтальное торможение в воздухе/на земле, если не прыгает
      if (this.onGround) {
        this.vx *= 0.85;
        if (Math.abs(this.vx) < 5) this.vx = 0;
      }

      // Движение
      this._moveAxis(dt, 'x');
      this._moveAxis(dt, 'y');

      // Прыжок в сторону игрока
      if (this.onGround) {
        this.idleTimer += dt;
        this.squash = Math.max(0, this.squash - dt * 5);

        if (this.idleTimer > this.jumpCooldown && player) {
          this.idleTimer = 0;
          this._startJump(player);
        }
      } else {
        this.squash = Math.min(0.3, this.squash + dt * 2);
      }

      // Урон игроку
      if (player && player.invulnTimer <= 0 && this._overlapsPlayer(player)) {
        player.takeDamage(this.damage);
      }

      this.hitFlash = Math.max(0, this.hitFlash - dt);
    }

    _startJump(player) {
      const px = player.x + player.width / 2;
      const cx = this.x + this.width / 2;
      const dir = px > cx ? 1 : -1;

      this.vx = dir * 180;
      this.vy = -420;
      this.onGround = false;
      this.squash = -0.2;
    }

    render(ctx, camera) {
      const sx = this.x - camera.x;
      const sy = this.y - camera.y;

      // Анимация сжатия/растяжения
      const sq = this.squash;
      const w = this.width  * (1 + sq * 0.5);
      const h = this.height * (1 - sq * 0.5);
      const ox = (this.width  - w) / 2;
      const oy = (this.height - h);

      // Тень
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.beginPath();
      ctx.ellipse(
        sx + this.width / 2,
        sy + this.height + 2,
        this.width / 2,
        4, 0, 0, Math.PI * 2
      );
      ctx.fill();

      // Тело
      ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : this.color;
      ctx.beginPath();
      ctx.ellipse(
        sx + this.width / 2,
        sy + oy + h / 2,
        w / 2,
        h / 2,
        0, 0, Math.PI * 2
      );
      ctx.fill();

      // Тёмная обводка
      ctx.strokeStyle = this.darkColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Блик
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.beginPath();
      ctx.ellipse(
        sx + this.width / 2 - w * 0.15,
        sy + oy + h * 0.25,
        w * 0.18,
        h * 0.15,
        0, 0, Math.PI * 2
      );
      ctx.fill();

      // Глаза
      const eyeY = sy + oy + h * 0.35;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(sx + this.width / 2 - 5, eyeY, 3, 0, Math.PI * 2);
      ctx.arc(sx + this.width / 2 + 5, eyeY, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(sx + this.width / 2 - 5, eyeY, 1.5, 0, Math.PI * 2);
      ctx.arc(sx + this.width / 2 + 5, eyeY, 1.5, 0, Math.PI * 2);
      ctx.fill();

      // Рот
      ctx.strokeStyle = this.darkColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx + this.width / 2, eyeY + 5, 4, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.stroke();

      this._renderHealthBar(ctx, camera);
    }
  }

  // ============================================================
  //  BAT — летучая мышь
  // ============================================================

  class Bat extends Enemy {
    constructor(world, x, y, config) {
      config = config || {};
      config.hp     = config.hp     || 8;
      config.damage = config.damage || 1;
      config.width  = 20;
      config.height = 16;
      config.gravity = 0;
      config.type = 'bat';

      super(world, x, y, config);

      this.speed = config.speed || 130;
      this.sinePhase = Math.random() * Math.PI * 2;
      this.wingPhase = Math.random() * Math.PI * 2;
    }

    update(dt, player) {
      if (this.dead) return;

      this._applyBurning(dt);

      this.sinePhase += dt * 5;
      this.wingPhase += dt * 18;

      if (player) {
        const px = player.x + player.width / 2;
        const py = player.y + player.height / 2;
        const cx = this.x + this.width / 2;
        const cy = this.y + this.height / 2;

        const dx = px - cx;
        const dy = py - cy;
        const len = Math.hypot(dx, dy) || 1;

        // Основное направление к игроку
        let vx = (dx / len) * this.speed;
        let vy = (dy / len) * this.speed;

        // Синусоидальная перпендикулярная добавка
        const perpVx = -dy / len;
        const perpVy =  dx / len;
        const sineOffset = Math.sin(this.sinePhase) * 70;
        vx += perpVx * sineOffset;
        vy += perpVy * sineOffset;

        // Попытка движения напрямую
        if (!this._tryMove(vx, vy, dt)) {
          // Пробуем перпендикуляр
          const pvx1 = -vy;
          const pvy1 =  vx;
          if (!this._tryMove(pvx1, pvy1, dt)) {
            // Пробуем в противоположную сторону
            if (!this._tryMove(-pvx1, -pvy1, dt)) {
              // Пробуем обратное направление от игрока
              this._tryMove(-vx, -vy, dt);
            }
          }
        }
      }

      // Урон игроку
      if (player && player.invulnTimer <= 0 && this._overlapsPlayer(player)) {
        player.takeDamage(this.damage);
      }

      this.hitFlash = Math.max(0, this.hitFlash - dt);
    }

    render(ctx, camera) {
      const sx = this.x - camera.x;
      const sy = this.y - camera.y;

      // Крылья
      const wingSwing = Math.sin(this.wingPhase) * 6;

      ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : '#3a2a4a';

      // Левое крыло
      ctx.beginPath();
      ctx.moveTo(sx + 2, sy + this.height / 2);
      ctx.quadraticCurveTo(
        sx - 8, sy + 4 - wingSwing,
        sx - 2, sy + this.height - 2
      );
      ctx.closePath();
      ctx.fill();

      // Правое крыло
      ctx.beginPath();
      ctx.moveTo(sx + this.width - 2, sy + this.height / 2);
      ctx.quadraticCurveTo(
        sx + this.width + 8, sy + 4 - wingSwing,
        sx + this.width + 2, sy + this.height - 2
      );
      ctx.closePath();
      ctx.fill();

      // Тело
      ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : '#5a4a6a';
      ctx.beginPath();
      ctx.ellipse(
        sx + this.width / 2,
        sy + this.height / 2,
        this.width / 2,
        this.height / 2,
        0, 0, Math.PI * 2
      );
      ctx.fill();

      // Ушки
      ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : '#5a4a6a';
      ctx.beginPath();
      ctx.moveTo(sx + 4, sy + 3);
      ctx.lineTo(sx + 6, sy - 3);
      ctx.lineTo(sx + 9, sy + 2);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx + this.width - 4, sy + 3);
      ctx.lineTo(sx + this.width - 6, sy - 3);
      ctx.lineTo(sx + this.width - 9, sy + 2);
      ctx.closePath();
      ctx.fill();

      // Глаза (красные)
      ctx.fillStyle = '#ff2020';
      ctx.beginPath();
      ctx.arc(sx + this.width / 2 - 3, sy + this.height / 2 - 1, 2, 0, Math.PI * 2);
      ctx.arc(sx + this.width / 2 + 3, sy + this.height / 2 - 1, 2, 0, Math.PI * 2);
      ctx.fill();

      this._renderHealthBar(ctx, camera);
    }
  }

  // ============================================================
  //  SKELETON MAGE — скелет-маг
  // ============================================================

  class SkeletonMage extends Enemy {
    constructor(world, x, y, config) {
      config = config || {};
      config.hp     = config.hp     || 18;
      config.damage = config.damage || 1;
      config.width  = 22;
      config.height = 32;
      config.type   = 'skeleton_mage';

      super(world, x, y, config);

      this.speed = config.speed || 70;
      this.shootTimer = 1.5 + Math.random() * 1.0;
      this.shootCooldown = 2.0;
      this.facing = 1;
      this.walkPhase = 0;
    }

    update(dt, player) {
      if (this.dead) return;

      this._applyBurning(dt);

      // Гравитация
      this.vy += this.gravity * dt;
      if (this.vy > this.maxFallSpeed) this.vy = this.maxFallSpeed;

      // Ходьба и дистанция
      if (player) {
        const px = player.x + player.width / 2;
        const cx = this.x + this.width / 2;
        const dx = px - cx;
        const dist = Math.abs(dx);

        const idealMin = 150;
        const idealMax = 250;

        if (dist < idealMin) {
          // Слишком близко — отходим
          this.vx = (dx > 0 ? -1 : 1) * this.speed;
          this.facing = dx > 0 ? -1 : 1;
        } else if (dist > idealMax) {
          // Слишком далеко — подходим
          this.vx = (dx > 0 ? 1 : -1) * this.speed;
          this.facing = dx > 0 ? 1 : -1;
        } else {
          // Хорошая дистанция — стоим
          this.vx *= 0.85;
          if (Math.abs(this.vx) < 5) this.vx = 0;
        }
      }

      // Движение
      const oldX = this.x;
      this._moveAxis(dt, 'x');
      this._moveAxis(dt, 'y');

      // Если застряли на земле — небольшой подскок
      const moved = Math.abs(this.x - oldX) > 0.5;
      if (!moved && this.onGround && Math.abs(this.vx) > 10) {
        this.vy = -350;
        this.onGround = false;
      }

      // Анимация шагов
      if (this.onGround && Math.abs(this.vx) > 10) {
        this.walkPhase += dt * 8;
      } else {
        this.walkPhase = 0;
      }

      // Стрельба
      this.shootTimer -= dt;
      if (this.shootTimer <= 0 && player &&
          window.Game.projectiles &&
          typeof window.Game.projectiles.spawnEnemyShot === 'function') {
        this._shoot(player);
        this.shootTimer = this.shootCooldown;
      }

      // Урон игроку
      if (player && player.invulnTimer <= 0 && this._overlapsPlayer(player)) {
        player.takeDamage(this.damage);
      }

      this.hitFlash = Math.max(0, this.hitFlash - dt);
    }

    _shoot(player) {
      const px = player.x + player.width / 2;
      const py = player.y + player.height / 2;
      const cx = this.x + this.width / 2;
      const cy = this.y + this.height / 2;

      const dx = px - cx;
      const dy = py - cy;
      const len = Math.hypot(dx, dy) || 1;
      const speed = 280;

      window.Game.projectiles.spawnEnemyShot(
        cx, cy,
        (dx / len) * speed,
        (dy / len) * speed,
        this.damage,
        '#a040ff'
      );
    }

    render(ctx, camera) {
      const sx = this.x - camera.x;
      const sy = this.y - camera.y;

      // Тень
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.beginPath();
      ctx.ellipse(
        sx + this.width / 2,
        sy + this.height,
        this.width / 2,
        3, 0, 0, Math.PI * 2
      );
      ctx.fill();

      // Роба (тело)
      ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : '#4a3a6a';
      ctx.beginPath();
      ctx.moveTo(sx + 3, sy + 12);
      ctx.lineTo(sx + this.width - 3, sy + 12);
      ctx.lineTo(sx + this.width, sy + this.height);
      ctx.lineTo(sx, sy + this.height);
      ctx.closePath();
      ctx.fill();

      // Тёмная обводка робы
      ctx.strokeStyle = '#2a1a3a';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Ноги (анимация)
      const legSwing = Math.sin(this.walkPhase) * 2;

      ctx.fillStyle = '#d0c0b0';
      ctx.fillRect(sx + 5, sy + this.height - 4 + legSwing, 5, 4);
      ctx.fillRect(sx + this.width - 10, sy + this.height - 4 - legSwing, 5, 4);

      // Череп
      ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : '#e8d8c8';
      ctx.beginPath();
      ctx.arc(
        sx + this.width / 2,
        sy + 7,
        8, 0, Math.PI * 2
      );
      ctx.fill();

      // Глазницы
      ctx.fillStyle = '#1a1a1a';
      ctx.beginPath();
      ctx.arc(sx + this.width / 2 - 3, sy + 6, 2, 0, Math.PI * 2);
      ctx.arc(sx + this.width / 2 + 3, sy + 6, 2, 0, Math.PI * 2);
      ctx.fill();

      // Светящиеся глаза (фиолетовые)
      ctx.fillStyle = '#c060ff';
      ctx.beginPath();
      ctx.arc(sx + this.width / 2 - 3, sy + 6, 1, 0, Math.PI * 2);
      ctx.arc(sx + this.width / 2 + 3, sy + 6, 1, 0, Math.PI * 2);
      ctx.fill();

      // Посох
      const staffX = sx + (this.facing > 0 ? this.width - 2 : 2);
      const staffY = sy + 8;

      ctx.strokeStyle = '#5a3a2a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(staffX, staffY);
      ctx.lineTo(staffX, sy + this.height - 4);
      ctx.stroke();

      // Магический кристалл на посохе
      const pulse = 0.7 + Math.sin(this.walkPhase * 2) * 0.3;
      ctx.fillStyle = 'rgba(160, 80, 255, ' + pulse.toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(staffX, staffY - 2, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(220, 180, 255, 1)';
      ctx.beginPath();
      ctx.arc(staffX, staffY - 2, 2, 0, Math.PI * 2);
      ctx.fill();

      this._renderHealthBar(ctx, camera);
    }
  }

  // ============================================================
  //  BOSS — «Глаз Бездны»
  // ============================================================

  class BossEye extends Enemy {
    constructor(world, x, y) {
      super(world, x, y, {
        hp: 450,
        damage: 3,
        width: 80,
        height: 80,
        gravity: 0,
        type: 'boss'
      });

      this.phase = 1;

      // Поведение
      this.hoverHeight = 220;
      this.shootTimer = 1.5;
      this.dashTimer = 5.0;
      this.summonTimer = 6.0;

      // Состояние рывка
      this.dashState = 'idle'; // idle, dashing, recovering
      this.dashTimeLeft = 0;
      this.dashVx = 0;
      this.dashVy = 0;
      this.dashDuration = 0.5;
      this.recoverDuration = 1.0;

      // Визуал
      this.mouthOpen = 0;    // 0..1
      this.pulse = 0;
      this.eyeLookX = 0;     // -1..1 взгляд в сторону игрока
      this.eyeLookY = 0;
    }

    update(dt, player) {
      if (this.dead) return;

      this._applyBurning(dt);

      // Таймеры
      this.shootTimer  -= dt;
      this.dashTimer   -= dt;
      this.summonTimer -= dt;

      // Смена фазы
      if (this.phase === 1 && this.hp <= this.maxHp * 0.5) {
        this.phase = 2;
        console.log('[BossEye] Phase 2!');
      }

      // Анимация
      this.pulse += dt * 2;
      if (this.phase === 2) {
        this.mouthOpen = Math.min(1, this.mouthOpen + dt * 2);
      }

      // Взгляд на игрока
      if (player) {
        const px = player.x + player.width / 2;
        const py = player.y + player.height / 2;
        const cx = this.x + this.width / 2;
        const cy = this.y + this.height / 2;

        const dx = px - cx;
        const dy = py - cy;
        const len = Math.hypot(dx, dy) || 1;

        this.eyeLookX = dx / len;
        this.eyeLookY = dy / len;
      }

      // --- Поведение ---
      if (this.dashState === 'dashing') {
        this.dashTimeLeft -= dt;
        this.x += this.dashVx * dt;
        this.y += this.dashVy * dt;

        // Не вылетаем за карту
        this.x = clamp(this.x, TS, (this.world.width  - 1) * TS - this.width);
        this.y = clamp(this.y, TS, (this.world.height - 1) * TS - this.height);

        if (this.dashTimeLeft <= 0) {
          this.dashState = 'recovering';
          this.dashTimeLeft = this.recoverDuration;
        }
      } else if (this.dashState === 'recovering') {
        this.dashTimeLeft -= dt;
        if (this.dashTimeLeft <= 0) {
          this.dashState = 'idle';
        }
      } else {
        // Парим над игроком
        if (player) {
          const targetX = player.x + player.width / 2 - this.width / 2;
          const targetY = player.y - this.hoverHeight - this.height / 2;

          const followSpeed = this.phase === 2 ? 3 : 2;
          const lerp = Math.min(1, dt * followSpeed);
          this.x += (targetX - this.x) * lerp;
          this.y += (targetY - this.y) * lerp;
        }

        // Рывок
        if (this.dashTimer <= 0 && player) {
          this._startDash(player);
        }
      }

      // --- Стрельба ---
      if (this.shootTimer <= 0 && player && this.dashState === 'idle') {
        this._shootFan(player);
        this.shootTimer = this.phase === 2 ? 1.2 : 1.8;
      }

      // --- Призыв мышей ---
      if (this.summonTimer <= 0) {
        this._summonBats();
        this.summonTimer = this.phase === 2 ? 5.0 : 7.5;
      }

      // Урон игроку при касании
      if (player && player.invulnTimer <= 0 && this._overlapsPlayer(player)) {
        player.takeDamage(this.damage);
      }

      this.hitFlash = Math.max(0, this.hitFlash - dt);
    }

    _startDash(player) {
      const px = player.x + player.width / 2;
      const py = player.y + player.height / 2;
      const cx = this.x + this.width / 2;
      const cy = this.y + this.height / 2;

      const dx = px - cx;
      const dy = py - cy;
      const len = Math.hypot(dx, dy) || 1;

      const speed = this.phase === 2 ? 750 : 550;

      this.dashVx = (dx / len) * speed;
      this.dashVy = (dy / len) * speed;
      this.dashState = 'dashing';
      this.dashTimeLeft = this.dashDuration;
      this.dashTimer = this.phase === 2 ? 3.5 : 5.5;
    }

    _shootFan(player) {
      if (!window.Game.projectiles) return;

      const px = player.x + player.width / 2;
      const py = player.y + player.height / 2;
      const cx = this.x + this.width / 2;
      const cy = this.y + this.height / 2;

      const baseAngle = Math.atan2(py - cy, px - cx);
      const count = this.phase === 2 ? 7 : 5;
      const spread = 0.22;
      const speed = this.phase === 2 ? 360 : 280;

      for (let i = 0; i < count; i++) {
        const offset = (i - (count - 1) / 2) * spread;
        const angle = baseAngle + offset;

        window.Game.projectiles.spawnEnemyShot(
          cx, cy,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          this.phase === 2 ? 2 : 1,
          this.phase === 2 ? '#ff40ff' : '#ff4080'
        );
      }
    }

    _summonBats() {
      const mgr = window.Game.entities;
      if (!mgr) return;

      const count = this.phase === 2 ? 3 : 2;

      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const dist = 60 + Math.random() * 50;
        const bx = this.x + this.width / 2 + Math.cos(angle) * dist;
        const by = this.y + this.height / 2 + Math.sin(angle) * dist;

        const bat = new Bat(this.world, bx - 10, by - 8, {});
        mgr.enemies.push(bat);
      }
    }

    render(ctx, camera) {
      const sx = this.x - camera.x;
      const sy = this.y - camera.y;

      const cx = sx + this.width / 2;
      const cy = sy + this.height / 2;

      const pulse = 1 + Math.sin(this.pulse) * 0.04;
      const radius = (this.width / 2) * pulse;

      // Тень (внизу, под боссом)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.beginPath();
      ctx.ellipse(cx, sy + this.height + 30, 40, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Внешнее свечение (аура)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const auraColor = this.phase === 2 ? 'rgba(255, 60, 100, 0.4)' : 'rgba(120, 60, 255, 0.35)';
      const aura = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 2.2);
      aura.addColorStop(0, auraColor);
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.fillRect(cx - radius * 2.2, cy - radius * 2.2,
                   radius * 4.4, radius * 4.4);
      ctx.restore();

      // Внешняя оболочка (белок глаза)
      ctx.fillStyle = this.hitFlash > 0 ? '#ffffff' : '#e8e0d8';
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Тёмная обводка
      ctx.strokeStyle = this.phase === 2 ? '#6a0020' : '#3a2060';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Внутреннее кольцо (радужка)
      const irisColor = this.phase === 2 ? '#ff2060' : '#c040ff';
      const irisRadius = radius * 0.55;

      ctx.fillStyle = irisColor;
      ctx.beginPath();
      ctx.arc(cx + this.eyeLookX * radius * 0.15,
              cy + this.eyeLookY * radius * 0.15,
              irisRadius, 0, Math.PI * 2);
      ctx.fill();

      // Внутреннее свечение радужки
      ctx.fillStyle = this.phase === 2 ? 'rgba(255, 150, 200, 0.6)'
                                       : 'rgba(200, 150, 255, 0.5)';
      ctx.beginPath();
      ctx.arc(cx + this.eyeLookX * radius * 0.15,
              cy + this.eyeLookY * radius * 0.15,
              irisRadius * 0.6, 0, Math.PI * 2);
      ctx.fill();

      // Зрачок
      const pupilColor = this.phase === 2 ? '#000000' : '#1a0020';
      ctx.fillStyle = pupilColor;
      ctx.beginPath();
      ctx.arc(cx + this.eyeLookX * radius * 0.28,
              cy + this.eyeLookY * radius * 0.28,
              radius * 0.22, 0, Math.PI * 2);
      ctx.fill();

      // Блик
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.beginPath();
      ctx.arc(cx - radius * 0.3, cy - radius * 0.3,
              radius * 0.12, 0, Math.PI * 2);
      ctx.fill();

      // --- Фаза 2: открытая пасть с зубами ---
      if (this.mouthOpen > 0.1) {
        const mouthW = radius * 0.9 * this.mouthOpen;
        const mouthH = radius * 0.5 * this.mouthOpen;
        const mouthY = cy + radius * 0.4;

        // Тёмная пасть
        ctx.fillStyle = '#000000';
        ctx.beginPath();
        ctx.ellipse(cx, mouthY, mouthW, mouthH, 0, 0, Math.PI * 2);
        ctx.fill();

        // Зубы (сверху)
        ctx.fillStyle = '#ffffff';
        const teethCount = 5;
        for (let i = 0; i < teethCount; i++) {
          const tx = cx - mouthW + (i + 0.5) * (mouthW * 2 / teethCount);
          ctx.beginPath();
          ctx.moveTo(tx - 4, mouthY - mouthH);
          ctx.lineTo(tx, mouthY - mouthH * 0.4);
          ctx.lineTo(tx + 4, mouthY - mouthH);
          ctx.closePath();
          ctx.fill();
        }

        // Зубы (снизу)
        for (let i = 0; i < teethCount; i++) {
          const tx = cx - mouthW + (i + 0.5) * (mouthW * 2 / teethCount);
          ctx.beginPath();
          ctx.moveTo(tx - 4, mouthY + mouthH);
          ctx.lineTo(tx, mouthY + mouthH * 0.4);
          ctx.lineTo(tx + 4, mouthY + mouthH);
          ctx.closePath();
          ctx.fill();
        }
      }

      // --- Фаза 1: веко (прищур) ---
      if (this.phase === 1 && this.dashState === 'dashing') {
        // При рывке — красный отблеск
        ctx.fillStyle = 'rgba(255, 100, 100, 0.35)';
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // --- HP-бар босса (сверху экрана) ---
      this._renderBossBar(ctx, camera);
    }

    _renderBossBar(ctx, camera) {
      // HP-бар рисуется на весь экран сверху — независимо от камеры
      const barW = 400;
      const barH = 16;
      const barX = (ctx.canvas.width  - barW) / 2;
      const barY = 16;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.fillRect(barX - 4, barY - 4, barW + 8, barH + 8);

      ctx.fillStyle = '#2a0010';
      ctx.fillRect(barX, barY, barW, barH);

      const ratio = Math.max(0, this.hp / this.maxHp);
      const grad = ctx.createLinearGradient(barX, barY, barX + barW * ratio, barY);
      if (this.phase === 2) {
        grad.addColorStop(0, '#ff3050');
        grad.addColorStop(1, '#ff8020');
      } else {
        grad.addColorStop(0, '#8020c0');
        grad.addColorStop(1, '#c060ff');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(barX, barY, barW * ratio, barH);

      // Рамка
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(barX - 1, barY - 1, barW + 2, barH + 2);

      // Название
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        'ГЛАЗ БЕЗДНЫ  —  Фаза ' + this.phase + '  [' +
        Math.ceil(this.hp) + '/' + this.maxHp + ']',
        ctx.canvas.width / 2, barY - 6
      );
      ctx.textAlign = 'left';
    }
  }

  // ============================================================
  //  HEART PICKUP — сердечко лечения
  // ============================================================

  class HeartPickup {
    constructor(world, x, y, value) {
      this.world = world;
      this.x = x;
      this.y = y;
      this.width = 16;
      this.height = 16;
      this.value = value || 1;
      this.vx = (Math.random() - 0.5) * 80;
      this.vy = -150 - Math.random() * 80;
      this.onGround = false;
      this.taken = false;
      this.bobPhase = Math.random() * Math.PI * 2;
      this.lifetime = 30; // сек. до исчезновения (потом просто не подбирается)
    }

    update(dt, player) {
      if (this.taken) return;

      this.lifetime -= dt;
      if (this.lifetime <= 0) {
        this.taken = true;
        return;
      }

      this.bobPhase += dt * 3;

      // Физика
      if (!this.onGround) {
        this.vy += 1400 * dt;
        const newY = this.y + this.vy * dt;
        const ty = Math.floor((newY + this.height) / TS);
        const tx = Math.floor((this.x + this.width / 2) / TS);

        if (this.world.isSolid(tx, ty)) {
          this.y = ty * TS - this.height;
          this.onGround = true;
          this.vy = 0;
          this.vx = 0;
        } else {
          this.y = newY;
        }

        // Горизонтальное трение
        this.vx *= 0.9;
        if (Math.abs(this.vx) < 5) this.vx = 0;
        this.x += this.vx * dt;
      }

      // Подбор игроком
      if (player && player.hp < player.maxHp &&
          aabbOverlap(
            this.x, this.y, this.width, this.height,
            player.x, player.y, player.width, player.height
          )) {
        player.hp = Math.min(player.maxHp, player.hp + this.value);
        this.taken = true;
      }
    }

    render(ctx, camera) {
      if (this.taken) return;

      const sx = this.x - camera.x;
      const sy = this.y - camera.y + Math.sin(this.bobPhase) * 2;

      const cx = sx + this.width / 2;
      const cy = sy + this.height / 2;

      // Свечение
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 20);
      grad.addColorStop(0, 'rgba(255, 80, 100, 0.5)');
      grad.addColorStop(1, 'rgba(255, 80, 100, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(cx - 20, cy - 20, 40, 40);
      ctx.restore();

      // Сердечко (два круга + треугольник)
      const color = this.value >= 2 ? '#ff4060' : '#e03030';

      ctx.fillStyle = color;

      // Верхние лепестки
      ctx.beginPath();
      ctx.arc(cx - 3, cy - 2, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx + 3, cy - 2, 4, 0, Math.PI * 2);
      ctx.fill();

      // Нижний треугольник
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy - 1);
      ctx.lineTo(cx + 7, cy - 1);
      ctx.lineTo(cx, cy + 7);
      ctx.closePath();
      ctx.fill();

      // Блик
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.beginPath();
      ctx.arc(cx - 2, cy - 3, 1.5, 0, Math.PI * 2);
      ctx.fill();

      // Если на земле — можно добавить «+1/+2» тускло
      if (this.onGround && this.value >= 2) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('+2', cx, cy + 8);
        ctx.textAlign = 'left';
      }
    }
  }

  // ============================================================
  //  PEDESTAL — пьедестал с артефактом
  // ============================================================

  class Pedestal {
    constructor(world, x, y, artifactId) {
      this.world = world;
      this.x = x;
      this.y = y;
      this.width = 24;
      this.height = 24;
      this.artifactId = artifactId;
      this.taken = false;
      this.bobPhase = Math.random() * Math.PI * 2;
    }

    update(dt, player) {
      if (this.taken) return;

      this.bobPhase += dt * 2.5;

      if (player && aabbOverlap(
        this.x, this.y, this.width, this.height,
        player.x, player.y, player.width, player.height
      )) {
        window.Game.applyArtifact(player, this.artifactId);
        this.taken = true;
      }
    }

    render(ctx, camera) {
      if (this.taken) return;

      const sx = this.x - camera.x;
      const sy = this.y - camera.y;

      const cx = sx + this.width / 2;
      const cy = sy + this.height / 2;

      // Свечение
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const grad = ctx.createRadialGradient(cx, cy - 10, 0, cx, cy - 10, 50);
      grad.addColorStop(0, 'rgba(255, 220, 100, 0.6)');
      grad.addColorStop(1, 'rgba(255, 220, 100, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(cx - 50, cy - 60, 100, 100);
      ctx.restore();

      // Пьедестал (колонна)
      ctx.fillStyle = '#6a6a72';
      ctx.fillRect(sx + 2, sy + 14, this.width - 4, this.height - 14);

      ctx.fillStyle = '#8a8a92';
      ctx.fillRect(sx, sy + 12, this.width, 4);

      ctx.fillStyle = '#5a5a62';
      ctx.fillRect(sx, sy + this.height - 2, this.width, 2);

      // Парящий артефакт — «кристалл»
      const itemY = sy - 8 + Math.sin(this.bobPhase) * 3;
      const itemX = cx;

      // Свечение вокруг предмета
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const itemGlow = ctx.createRadialGradient(itemX, itemY, 0, itemX, itemY, 16);
      itemGlow.addColorStop(0, 'rgba(255, 240, 120, 0.9)');
      itemGlow.addColorStop(1, 'rgba(255, 240, 120, 0)');
      ctx.fillStyle = itemGlow;
      ctx.fillRect(itemX - 16, itemY - 16, 32, 32);
      ctx.restore();

      // Кристалл — ромб
      ctx.fillStyle = '#ffe060';
      ctx.beginPath();
      ctx.moveTo(itemX, itemY - 8);
      ctx.lineTo(itemX + 7, itemY);
      ctx.lineTo(itemX, itemY + 8);
      ctx.lineTo(itemX - 7, itemY);
      ctx.closePath();
      ctx.fill();

      // Обводка
      ctx.strokeStyle = '#c0a020';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Блик
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.beginPath();
      ctx.moveTo(itemX - 2, itemY - 4);
      ctx.lineTo(itemX + 1, itemY - 4);
      ctx.lineTo(itemX - 1, itemY - 1);
      ctx.closePath();
      ctx.fill();

      // Название артефакта
      const art = window.Game.ARTIFACTS[this.artifactId];
      if (art) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.fillRect(cx - 80, sy - 40, 160, 16);

        ctx.fillStyle = '#ffe060';
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(art.name, cx, sy - 32);
        ctx.textAlign = 'left';
      }
    }
  }

  // ============================================================
  //  ENTITY MANAGER
  // ============================================================

  class EntityManager {
    constructor(world) {
      this.world = world || window.Game.world;

      this.enemies   = [];
      this.pickups   = [];    // HeartPickup
      this.pedestals = [];    // Pedestal

      this.boss = null;
      this.bossDefeated = false;
      this._bossHandled = false;

      // Ссылка для combat.js
      window.Game.entities = this;

      // Начальный спавн обычных врагов
      this._initialSpawn();

      console.log('[EntityManager] initialized, enemies: ' + this.enemies.length);
    }

    // ---------- Начальный спавн ----------

    _findSurface(tx) {
      if (this.world.surfaceHeights && this.world.surfaceHeights[tx] != null) {
        return this.world.surfaceHeights[tx];
      }
      for (let ty = 0; ty < this.world.height; ty++) {
        if (this.world.isSolid(tx, ty)) return ty;
      }
      return -1;
    }

    _initialSpawn() {
      // --- Слизни на поверхности ---
      const slimeCount = 8;
      let attempts = 0;

      for (let i = 0; i < slimeCount && attempts < 100; ) {
        attempts++;
        const tx = 8 + Math.floor(Math.random() * (this.world.width - 16));
        const sy = this._findSurface(tx);
        if (sy < 5 || sy > 45) continue;

        const tile = this.world.getTile(tx, sy);
        if (tile === T.WOOD || tile === T.LEAVES) continue;

        const px = tx * TS + TS / 2 - 13;
        const py = sy * TS - 22;

        const slime = new Slime(this.world, px, py, {});
        this.enemies.push(slime);
        i++;
      }

      // --- Летучие мыши в пещерах ---
      const batCount = 15;
      attempts = 0;

      for (let i = 0; i < batCount && attempts < 200; ) {
        attempts++;
        const tx = 8 + Math.floor(Math.random() * (this.world.width - 16));
        const ty = 48 + Math.floor(Math.random() * (this.world.height - 52));

        if (this.world.isSolid(tx, ty)) continue;
        if (this.world.isSolid(tx, ty - 1)) continue;

        const px = tx * TS;
        const py = ty * TS;

        const bat = new Bat(this.world, px, py, {});
        this.enemies.push(bat);
        i++;
      }
    }

    // ---------- Главный апдейт ----------

    update(dt) {
      const player = window.Game.player || null;

      // 1. Апдейт врагов
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead) continue;
        e.update(dt, player);
      }

      // 2. Обработка смертей (дроп сердечек)
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead && !e._deathHandled) {
          e._deathHandled = true;

          if (e.type !== 'boss') {
            this._maybeDropHeart(e);
          }
        }
      }

      // 3. Апдейт подборов
      for (let i = 0; i < this.pickups.length; i++) {
        this.pickups[i].update(dt, player);
      }
      this.pickups = this.pickups.filter(function (p) { return !p.taken; });

      // 4. Апдейт пьедесталов
      for (let i = 0; i < this.pedestals.length; i++) {
        this.pedestals[i].update(dt, player);
      }
      this.pedestals = this.pedestals.filter(function (p) { return !p.taken; });

      // 5. Комнаты — активация и проверка зачистки
      this._checkRoomEntry(player);
      this._checkRoomCleared(player);

      // 6. Проверка босса
      this._checkBossStatus(player);

      // 7. Чистка мёртвых врагов (с небольшой задержкой)
      //   Оставляем мёртвых ещё на 1 апдейт для визуала (опционально)
      //   Убираем через 0.1 сек — можно было бы с _deadTimer
      //   Для простоты — убираем сразу после обработки
      this.enemies = this.enemies.filter(function (e) {
        return !(e.dead && e._deathHandled);
      });
    }

    _maybeDropHeart(enemy) {
      // 25% шанс дропа
      if (Math.random() > 0.25) return;

      const value = Math.random() < 0.6 ? 1 : 2;
      const hx = enemy.x + enemy.width / 2 - 8;
      const hy = enemy.y + enemy.height / 2 - 8;

      this.pickups.push(new HeartPickup(this.world, hx, hy, value));
    }

    // ---------- Комнаты ----------

    _checkRoomEntry(player) {
      if (!player) return;

      const cx = player.x + player.width / 2;
      const cy = player.y + player.height / 2;
      const ptx = Math.floor(cx / TS);
      const pty = Math.floor(cy / TS);

      for (let i = 0; i < this.world.rooms.length; i++) {
        const room = this.world.rooms[i];
        if (room.cleared || room.active) continue;

        if (ptx >= room.x && ptx < room.x + room.w &&
            pty >= room.y && pty < room.y + room.h) {
          this._activateRoom(room);
          break;
        }
      }
    }

    _activateRoom(room) {
      room.active = true;
      this.world.setRoomDoors(room, true);
      this.world.updateLighting();

      // Спавн 3-5 скелетов-магов внутри комнаты
      const count = 3 + Math.floor(Math.random() * 3); // 3..5
      const padding = 2;

      for (let i = 0; i < count; i++) {
        const tx = room.x + padding +
                   Math.floor(Math.random() * (room.w - padding * 2));
        const ty = room.y + padding +
                   Math.floor(Math.random() * (Math.floor(room.h / 2) - 1));

        const px = tx * TS;
        const py = ty * TS;

        const mage = new SkeletonMage(this.world, px, py, {
          roomId: room.id
        });
        this.enemies.push(mage);
      }

      console.log('[Room ' + room.id + '] activated, spawned ' + count + ' enemies');
    }

    _checkRoomCleared(player) {
      for (let i = 0; i < this.world.rooms.length; i++) {
        const room = this.world.rooms[i];

        if (!room.active || room.cleared) continue;

        // Считаем живых врагов с roomId === room.id
        let alive = 0;
        for (let j = 0; j < this.enemies.length; j++) {
          const e = this.enemies[j];
          if (!e.dead && e.roomId === room.id) alive++;
        }

        // Проверка «игрок сбежал» (умер и возродился снаружи)
        let playerInside = true;
        if (player) {
          const cx = player.x + player.width / 2;
          const cy = player.y + player.height / 2;
          const ptx = Math.floor(cx / TS);
          const pty = Math.floor(cy / TS);

          playerInside =
            ptx >= room.x - 3 && ptx <= room.x + room.w + 3 &&
            pty >= room.y - 3 && pty <= room.y + room.h + 3;
        }

        if (alive === 0 && playerInside) {
          this._clearRoom(room);
        } else if (!playerInside) {
          // Игрок «сбежал» — деактивируем комнату
          this._abandonRoom(room);
        }
      }
    }

    _clearRoom(room) {
      room.cleared = true;
      room.active = false;
      this.world.setRoomDoors(room, false);
      this.world.updateLighting();

      // Спавн пьедестала
      this._spawnRoomPedestal(room);

      console.log('[Room ' + room.id + '] cleared');
    }

    _abandonRoom(room) {
      room.active = false;
      this.world.setRoomDoors(room, false);
      this.world.updateLighting();

      // Удаляем врагов этой комнаты
      this.enemies = this.enemies.filter(function (e) {
        return e.roomId !== room.id;
      });

      console.log('[Room ' + room.id + '] abandoned (player left)');
    }

    _spawnRoomPedestal(room) {
      // Центр комнаты, над платформой (в обход прохода в платформе)
      const pedTx = room.x + Math.floor(room.w / 2) - 2;
      const pedTy = room.y + room.h - 3;

      const px = pedTx * TS;
      const py = pedTy * TS - 24;

      const artifactId = this._randomArtifactId();
      this.pedestals.push(new Pedestal(this.world, px, py, artifactId));
    }

    _randomArtifactId() {
      const ids = Object.keys(window.Game.ARTIFACTS);
      if (ids.length === 0) return null;
      return ids[Math.floor(Math.random() * ids.length)];
    }

    // ---------- Босс ----------

    spawnBoss() {
      if (this.boss && !this.boss.dead) return null;
      if (this.bossDefeated) return null;

      const player = window.Game.player;
      if (!player) return null;

      const bx = player.x + player.width / 2 - 40;
      const by = Math.max(TS * 2, player.y - 260);

      this.boss = new BossEye(this.world, bx, by);
      this.enemies.push(this.boss);

      console.log('[Boss] Eye of the Abyss spawned!');

      return this.boss;
    }

    _checkBossStatus(player) {
      if (!this.boss) return;

      if (this.boss.dead && !this._bossHandled) {
        this._bossHandled = true;
        this.bossDefeated = true;

        this._spawnBossRewards(this.boss);

        console.log('[Boss] Defeated!');
      }
    }

    _spawnBossRewards(boss) {
      // Позиция — центр босса, ищем пол под ним
      const bx = boss.x + boss.width / 2;
      const by = boss.y + boss.height / 2;

      const tx = Math.floor(bx / TS);
      let ty = Math.floor(by / TS);
      while (ty < this.world.height && !this.world.isSolid(tx, ty)) ty++;

      const baseY = ty * TS - 24;

      // 2 случайных артефакта (разных)
      const ids = Object.keys(window.Game.ARTIFACTS);
      if (ids.length === 0) return;

      const id1 = ids[Math.floor(Math.random() * ids.length)];
      let id2 = ids[Math.floor(Math.random() * ids.length)];

      // Пытаемся сделать второй другим
      let tries = 0;
      while (id2 === id1 && ids.length > 1 && tries < 10) {
        id2 = ids[Math.floor(Math.random() * ids.length)];
        tries++;
      }

      this.pedestals.push(new Pedestal(this.world, bx - 60, baseY, id1));
      this.pedestals.push(new Pedestal(this.world, bx + 60, baseY, id2));
    }

    // ---------- Рендер ----------

    render(ctx, camera) {
      // 1. Враги
      for (let i = 0; i < this.enemies.length; i++) {
        const e = this.enemies[i];
        if (e.dead) continue;
        e.render(ctx, camera);
      }

      // 2. Подборы (сердечки)
      for (let i = 0; i < this.pickups.length; i++) {
        this.pickups[i].render(ctx, camera);
      }

      // 3. Пьедесталы (рисуем поверх врагов)
      for (let i = 0; i < this.pedestals.length; i++) {
        this.pedestals[i].render(ctx, camera);
      }
    }
  }

  // ============================================================
  //  ЭКСПОРТ
  // ============================================================

  window.Game.EntityManager = EntityManager;
  window.Game.Enemy = Enemy;
  window.Game.Slime = Slime;
  window.Game.Bat = Bat;
  window.Game.SkeletonMage = SkeletonMage;
  window.Game.BossEye = BossEye;
  window.Game.HeartPickup = HeartPickup;
  window.Game.Pedestal = Pedestal;

})();