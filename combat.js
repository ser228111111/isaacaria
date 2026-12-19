// combat.js — ProjectileManager, ARTIFACTS, CraftingSystem
// Слёзы игрока ломают блоки (основной способ добычи)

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

  function pointHitsAabb(px, py, r, bx, by, bw, bh) {
    return aabbOverlap(px - r, py - r, r * 2, r * 2, bx, by, bw, bh);
  }

  function rotateVec(vx, vy, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [vx * c - vy * s, vx * s + vy * c];
  }

  function normalizeAngle(a) {
    while (a >  Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  // ============================================================
  //  1. СЛОВАРЬ АРТЕФАКТОВ
  // ============================================================

  window.Game.ARTIFACTS = {
    triple_shot: {
      id: 'triple_shot',
      name: 'Тройной глаз',
      description: 'Выстрел веером из 3 слёз',
      apply: function (player) {}
    },
    homing: {
      id: 'homing',
      name: 'Ложка мага',
      description: 'Слёзы становятся фиолетовыми и преследуют врагов',
      apply: function (player) {}
    },
    piercing: {
      id: 'piercing',
      name: 'Стрела Купидона',
      description: 'Слёзы пробивают врагов насквозь',
      apply: function (player) {}
    },
    explosive: {
      id: 'explosive',
      name: 'Ипекак',
      description: 'Слёзы взрываются, разрушая мягкие блоки и нанося урон по площади',
      apply: function (player) {}
    },
    fire_tears: {
      id: 'fire_tears',
      name: 'Огненный разум',
      description: 'Оранжевые слёзы поджигают врагов и освещают пространство',
      apply: function (player) {}
    },
    boomerang: {
      id: 'boomerang',
      name: 'Бумеранг',
      description: 'Слёзы возвращаются к игроку',
      apply: function (player) {}
    },
    stats_up: {
      id: 'stats_up',
      name: 'Сырой ливер + Слёзы',
      description: '+2 макс. сердца (+2 лечения), +скорострельность, +урон',
      apply: function (player) {
        player.maxHp += 2;
        player.hp = Math.min(player.maxHp, player.hp + 2);
        player.fireRate *= 1.4;
        player.tearDamage += 1;
      }
    },
    familiar: {
      id: 'familiar',
      name: 'Брат Бобби',
      description: 'Летающий спутник, который сам стреляет во врагов',
      apply: function (player) {}
    }
  };

  // ============================================================
  //  2. PROJECTILE MANAGER
  // ============================================================

  class ProjectileManager {
    constructor(world) {
      this.world = world || window.Game.world || null;

      this.playerTears      = [];
      this.enemyProjectiles = [];
      this.particles        = [];
      this.familiars        = [];

      this._nextId = 1;
      this._time = 0;

      // --- Кэш урона, нанесённого блокам ---
      // Ключ: "tx,ty"  Значение: { damage, lastHit }
      // Позволяет накапливать урон и не ломать блоки «мгновенно».
      this._tileDamage = {};
    }

    _getPlayer() {
      return window.Game.player || null;
    }

    _getEnemies() {
      if (window.Game.entities && Array.isArray(window.Game.entities.enemies)) {
        return window.Game.entities.enemies;
      }
      return [];
    }

    _getTileProps(tile) {
      const props = (this.world && this.world.TILE_PROPS) ||
                    window.Game.TILE_PROPS;
      return props ? props[tile] : null;
    }

    // ---------- Спавн слезы игрока ----------

    spawnPlayerTear(x, y, vx, vy, statsOrDamage, modifiersOrRange, maybeOwner) {
      let stats;
      let modifiers;
      let owner;

      if (typeof statsOrDamage === 'number') {
        const damage = statsOrDamage;
        const range  = (typeof modifiersOrRange === 'number')
          ? modifiersOrRange : 200;
        owner = maybeOwner || this._getPlayer();
        stats = { damage: damage, range: range };
        modifiers = (owner && Array.isArray(owner.artifacts))
          ? owner.artifacts : [];
      } else {
        if (statsOrDamage && typeof statsOrDamage === 'object') {
          if (typeof statsOrDamage.tearDamage === 'number') {
            stats = {
              damage: statsOrDamage.tearDamage,
              range:  statsOrDamage.tearRange
            };
            owner = owner || statsOrDamage;
          } else {
            stats = {
              damage: typeof statsOrDamage.damage === 'number'
                ? statsOrDamage.damage : 1,
              range: typeof statsOrDamage.range === 'number'
                ? statsOrDamage.range : 200
            };
            owner = owner || statsOrDamage.owner || null;
          }
        } else {
          stats = { damage: 1, range: 200 };
        }

        if (Array.isArray(modifiersOrRange)) {
          modifiers = modifiersOrRange;
        } else if (modifiersOrRange &&
                   Array.isArray(modifiersOrRange.artifacts)) {
          modifiers = modifiersOrRange.artifacts;
          if (!owner) owner = modifiersOrRange;
        } else {
          modifiers = [];
        }

        if (!owner) owner = this._getPlayer();
      }

      if (modifiers.indexOf('triple_shot') !== -1) {
        const FAN = 0.35;
        const baseStats = {
          damage: stats.damage,
          range:  stats.range,
          owner:  owner,
          source: 'player'
        };

        const angles = [-FAN, 0, FAN];
        for (let i = 0; i < angles.length; i++) {
          const rot = rotateVec(vx, vy, angles[i]);
          this._spawnTearInternal(
            x, y, rot[0], rot[1], baseStats, modifiers
          );
        }
        return;
      }

      this._spawnTearInternal(x, y, vx, vy, {
        damage: stats.damage,
        range:  stats.range,
        owner:  owner,
        source: 'player'
      }, modifiers);
    }

    _spawnTearInternal(x, y, vx, vy, stats, modifiers) {
      const tear = {
        id: this._nextId++,
        x: x, y: y,
        vx: vx, vy: vy,
        radius: 5,

        damage:      stats.damage || 1,
        maxRange:    stats.range  || 200,
        distanceTraveled: 0,
        originX: x,
        originY: y,

        owner:  stats.owner  || this._getPlayer(),
        source: stats.source || 'player',

        homing:    false,
        piercing:  false,
        explosive: false,
        fire:      false,
        boomerang: false,
        returning: false,
        hitEnemies: null,

        color: '#80c0ff',

        dead: false
      };

      if (modifiers && modifiers.length > 0) {
        this._applyModifiersToTear(tear, modifiers);
      }

      if (tear.piercing) {
        tear.hitEnemies = new Set();
      }

      this.playerTears.push(tear);
      return tear;
    }

    _applyModifiersToTear(tear, modifiers) {
      const mods = {};
      for (let i = 0; i < modifiers.length; i++) {
        mods[modifiers[i]] = true;
      }

      tear.homing    = !!mods.homing;
      tear.piercing  = !!mods.piercing;
      tear.explosive = !!mods.explosive;
      tear.fire      = !!mods.fire_tears;
      tear.boomerang = !!mods.boomerang;

      if (tear.fire)          tear.color = '#ff8020';
      else if (tear.explosive) tear.color = '#c04040';
      else if (tear.homing)    tear.color = '#c060ff';
      else if (tear.piercing)  tear.color = '#ffe060';
      else                     tear.color = '#80c0ff';
    }

    spawnEnemyShot(x, y, vx, vy, damage, color) {
      const shot = {
        id: this._nextId++,
        x: x, y: y,
        vx: vx, vy: vy,
        radius: 6,
        damage: (typeof damage === 'number') ? damage : 1,
        color: color || '#e03030',
        distanceTraveled: 0,
        maxRange: 600,
        dead: false
      };

      this.enemyProjectiles.push(shot);
      return shot;
    }

    spawnFamiliar(player) {
      if (!player) return null;

      const fam = {
        owner: player,
        x: player.x + player.width / 2,
        y: player.y + player.height / 2 - 40,
        offsetX: -40,
        offsetY: -40,
        bobPhase: Math.random() * Math.PI * 2,
        fireCooldown: 0.5,
        fireRate: 1.5,
        damage: 0.5,
        range: 200,
        radius: 7,
        color: '#ff9040'
      };

      this.familiars.push(fam);
      return fam;
    }

    applyArtifact(player, artifactId) {
      const art = window.Game.ARTIFACTS[artifactId];
      if (!art) {
        console.warn('[applyArtifact] unknown artifact: ' + artifactId);
        return false;
      }
      if (!player) return false;
      if (player.artifacts.indexOf(artifactId) !== -1) return false;

      player.artifacts.push(artifactId);

      if (typeof art.apply === 'function') art.apply(player);
      if (artifactId === 'familiar') this.spawnFamiliar(player);

      console.log('[applyArtifact] ' + art.name + ' applied');
      return true;
    }

    // ---------- Главный апдейт ----------

    update(dt) {
      this._time += dt;

      this._updatePlayerTears(dt);
      this._updateEnemyProjectiles(dt);
      this._updateParticles(dt);
      this._updateFamiliars(dt);

      // Чистим «застарелый» кэш урона по блокам (каждые 5 сек)
      this._cleanTileDamageCache(dt);

      this.playerTears      = this.playerTears.filter(function (t) { return !t.dead; });
      this.enemyProjectiles = this.enemyProjectiles.filter(function (p) { return !p.dead; });
    }

    _cleanTileDamageCache(dt) {
      this._cleanTimer = (this._cleanTimer || 0) + dt;
      if (this._cleanTimer < 5) return;
      this._cleanTimer = 0;

      const now = this._time;
      for (const key in this._tileDamage) {
        if (!Object.prototype.hasOwnProperty.call(this._tileDamage, key)) continue;
        if (now - this._tileDamage[key].lastHit > 4) {
          delete this._tileDamage[key];
        }
      }
    }

    // ---------- Слезы игрока ----------

    _updatePlayerTears(dt) {
      const arr = this.playerTears;
      for (let i = 0; i < arr.length; i++) {
        const t = arr[i];
        if (t.dead) continue;
        this._updatePlayerTear(t, dt);
      }
    }

    _updatePlayerTear(t, dt) {
      if (t.homing && !t.returning) this._applyHoming(t, dt);

      if (t.boomerang && !t.returning &&
          t.distanceTraveled > t.maxRange * 0.55) {
        t.returning = true;
      }

      if (t.returning) this._applyBoomerangReturn(t, dt);

      if (!t.returning && t.distanceTraveled > t.maxRange * 0.75) {
        const progress =
          (t.distanceTraveled - t.maxRange * 0.75) / (t.maxRange * 0.25);
        t.vy += 800 * Math.min(1, progress) * dt;
      }

      const stepX = t.vx * dt;
      const stepY = t.vy * dt;
      t.x += stepX;
      t.y += stepY;
      t.distanceTraveled += Math.hypot(stepX, stepY);

      if (t.returning) {
        const p = this._getPlayer();
        if (p && pointHitsAabb(t.x, t.y, t.radius, p.x, p.y, p.width, p.height)) {
          t.dead = true;
          return;
        }
      }

      // Коллизия с врагами
      const enemies = this._getEnemies();
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e || e.dead === true ||
            (typeof e.hp === 'number' && e.hp <= 0)) continue;

        if (t.piercing && t.hitEnemies && t.hitEnemies.has(e)) continue;

        if (this._tearHitsEnemy(t, e)) {
          if (t.explosive) {
            this._explode(t.x, t.y, 60, t.damage * 0.7, t.fire);
            t.dead = true;
            return;
          }

          this._hitEnemy(t, e);

          if (t.piercing && t.hitEnemies) {
            t.hitEnemies.add(e);
          } else {
            t.dead = true;
            return;
          }
        }
      }

      // Коллизия со стенами + РАЗРУШЕНИЕ БЛОКОВ
      const wallHit = this._checkTearWallCollision(t);
      if (wallHit) {
        // Слёзы игрока ломают блоки
        if (t.source === 'player' || t.source === 'familiar') {
          this._damageTileByTear(wallHit.tx, wallHit.ty, t);
        }

        if (t.explosive) {
          this._explode(t.x, t.y, 60, t.damage * 0.7, t.fire);
        } else {
          this._spawnTearSplash(t.x, t.y, t.color);
        }
        t.dead = true;
        return;
      }

      if (!t.boomerang && t.distanceTraveled > t.maxRange) {
        this._spawnTearSplash(t.x, t.y, t.color);
        t.dead = true;
        return;
      }
    }

    // ---------- Повреждение блоков слёзами ----------

    _damageTileByTear(tx, ty, tear) {
      if (!this.world) return;

      const tile = this.world.getTile(tx, ty);
      if (tile === T.AIR) return;

      const props = this._getTileProps(tile);
      if (!props) return;

      // Неразрушимые блоки (BRICK, DOOR_LOCKED, ...) не ломаем
      if (props.hardness === Infinity) return;

      // Кирпич/дверь — твёрдые, но их нельзя разрушать (hardness=Infinity
      // уже отсеяно). Остальные — ломаем.

      const key = tx + ',' + ty;

      if (!this._tileDamage[key]) {
        this._tileDamage[key] = { damage: 0, lastHit: this._time };
      }
      const entry = this._tileDamage[key];

      // Урон = damage слезы (минимум 1)
      const dmg = Math.max(1, tear.damage || 1);
      entry.damage += dmg;
      entry.lastHit = this._time;

      // Ломаем, если накопленного урона >= прочности
      if (entry.damage >= props.hardness) {
        this.world.breakTile(tx, ty);
        if (typeof this.world.updateLighting === 'function') {
          this.world.updateLighting();
        }

        // Добываем ресурс в инвентарь игрока
        const player = this._getPlayer();
        if (player && typeof player.addItem === 'function') {
          const item = this._tileToItem(tile, props);
          if (item) player.addItem(item);
        }

        delete this._tileDamage[key];
      }
    }

    _tileToItem(tile, props) {
      if (!props) props = this._getTileProps(tile);
      if (!props) return null;

      if (tile === T.TORCH) {
        return {
          type: tile,
          name: props.name,
          count: 1,
          isBlock: true,
          itemType: 'torch'
        };
      }

      return {
        type: tile,
        name: props.name,
        count: 1,
        isBlock: true,
        itemType: 'block'
      };
    }

    // ---------- Homing / Boomerang ----------

    _applyHoming(t, dt) {
      const enemies = this._getEnemies();
      const target = this._findNearestEnemy(t.x, t.y, enemies, 400);
      if (!target) return;

      const ex = target.x + (target.width  || 0) / 2;
      const ey = target.y + (target.height || 0) / 2;

      const desiredAngle = Math.atan2(ey - t.y, ex - t.x);
      const currentAngle = Math.atan2(t.vy, t.vx);
      let diff = normalizeAngle(desiredAngle - currentAngle);

      const maxTurn = 4.0 * dt;
      diff = clamp(diff, -maxTurn, maxTurn);

      const speed = Math.hypot(t.vx, t.vy);
      const newAngle = currentAngle + diff;

      t.vx = Math.cos(newAngle) * speed;
      t.vy = Math.sin(newAngle) * speed;
    }

    _applyBoomerangReturn(t, dt) {
      const p = this._getPlayer();
      if (!p) return;

      const px = p.x + p.width  / 2;
      const py = p.y + p.height / 2;

      const dx = px - t.x;
      const dy = py - t.y;
      const dist = Math.hypot(dx, dy) || 1;

      const speed = Math.max(200, Math.hypot(t.vx, t.vy));
      const targetVx = (dx / dist) * speed;
      const targetVy = (dy / dist) * speed;

      const lerp = Math.min(1, dt * 6);
      t.vx += (targetVx - t.vx) * lerp;
      t.vy += (targetVy - t.vy) * lerp;
    }

    _tearHitsEnemy(t, e) {
      const ew = (typeof e.width  === 'number') ? e.width  : 24;
      const eh = (typeof e.height === 'number') ? e.height : 24;
      const ex = (typeof e.x === 'number') ? e.x : 0;
      const ey = (typeof e.y === 'number') ? e.y : 0;

      return aabbOverlap(
        t.x - t.radius, t.y - t.radius, t.radius * 2, t.radius * 2,
        ex, ey, ew, eh
      );
    }

    _hitEnemy(t, enemy) {
      this._damageEnemy(enemy, t.damage);

      if (t.fire) {
        this._igniteEnemy(enemy, 0.5, 3.0);
      }

      const ex = (typeof enemy.x === 'number')
        ? enemy.x + (enemy.width || 0) / 2 : t.x;
      const ey = (typeof enemy.y === 'number')
        ? enemy.y + (enemy.height || 0) / 2 : t.y;

      this._spawnTearSplash(ex, ey, t.color);
    }

    _damageEnemy(enemy, amount) {
      if (typeof enemy.takeDamage === 'function') {
        enemy.takeDamage(amount);
      } else if (typeof enemy.hp === 'number') {
        enemy.hp -= amount;
      }
    }

    _igniteEnemy(enemy, dps, duration) {
      if (typeof enemy.burn === 'function') {
        enemy.burn(dps, duration);
        return;
      }
      if (!enemy.burning || typeof enemy.burning !== 'object') {
        enemy.burning = { timer: 0, dps: 0 };
      }
      enemy.burning.timer = Math.max(enemy.burning.timer, duration);
      enemy.burning.dps   = Math.max(enemy.burning.dps,   dps);
    }

    _checkTearWallCollision(t) {
      if (!this.world) return null;

      const r = t.radius;
      const tx1 = Math.floor((t.x - r) / TS);
      const tx2 = Math.floor((t.x + r) / TS);
      const ty1 = Math.floor((t.y - r) / TS);
      const ty2 = Math.floor((t.y + r) / TS);

      for (let ty = ty1; ty <= ty2; ty++) {
        for (let tx = tx1; tx <= tx2; tx++) {
          if (this.world.isSolid(tx, ty)) {
            return { tx: tx, ty: ty };
          }
        }
      }
      return null;
    }

    _explode(x, y, radius, damage, ignite) {
      const enemies = this._getEnemies();
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e || e.dead === true ||
            (typeof e.hp === 'number' && e.hp <= 0)) continue;

        const ew = (typeof e.width  === 'number') ? e.width  : 24;
        const eh = (typeof e.height === 'number') ? e.height : 24;
        const ex = (typeof e.x === 'number') ? e.x + ew / 2 : x;
        const ey = (typeof e.y === 'number') ? e.y + eh / 2 : y;

        if (Math.hypot(ex - x, ey - y) < radius) {
          this._damageEnemy(e, damage);
          if (ignite) this._igniteEnemy(e, 0.5, 3.0);
        }
      }

      if (this.world) {
        const minTx = Math.floor((x - radius) / TS);
        const maxTx = Math.floor((x + radius) / TS);
        const minTy = Math.floor((y - radius) / TS);
        const maxTy = Math.floor((y + radius) / TS);

        let anyBroken = false;

        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            const tcx = tx * TS + TS / 2;
            const tcy = ty * TS + TS / 2;

            if (Math.hypot(tcx - x, tcy - y) > radius) continue;

            const tile = this.world.getTile(tx, ty);
            if (tile === T.AIR) continue;

            const props = this._getTileProps(tile);
            if (!props || props.hardness === Infinity) continue;

            this.world.breakTile(tx, ty);
            anyBroken = true;
          }
        }

        if (anyBroken && typeof this.world.updateLighting === 'function') {
          this.world.updateLighting();
        }
      }

      this._spawnExplosionParticles(x, y, radius);
    }

    // ---------- Снаряды врагов ----------

    _updateEnemyProjectiles(dt) {
      const arr = this.enemyProjectiles;
      const player = this._getPlayer();

      for (let i = 0; i < arr.length; i++) {
        const p = arr[i];
        if (p.dead) continue;

        const stepX = p.vx * dt;
        const stepY = p.vy * dt;
        p.x += stepX;
        p.y += stepY;
        p.distanceTraveled += Math.hypot(stepX, stepY);

        if (p.distanceTraveled > p.maxRange) {
          p.dead = true;
          continue;
        }

        if (this.world) {
          const tx = Math.floor(p.x / TS);
          const ty = Math.floor(p.y / TS);
          if (this.world.isSolid(tx, ty)) {
            this._spawnTearSplash(p.x, p.y, p.color);
            p.dead = true;
            continue;
          }
        }

        if (player) {
          if (aabbOverlap(
            p.x - p.radius, p.y - p.radius, p.radius * 2, p.radius * 2,
            player.x, player.y, player.width, player.height
          )) {
            if (player.invulnTimer <= 0) {
              player.takeDamage(p.damage);
            }
            this._spawnTearSplash(p.x, p.y, p.color);
            p.dead = true;
            continue;
          }
        }
      }
    }

    _updateParticles(dt) {
      const arr = this.particles;
      for (let i = arr.length - 1; i >= 0; i--) {
        const p = arr[i];
        p.life -= dt;
        if (p.life <= 0) {
          arr.splice(i, 1);
          continue;
        }

        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }

    _updateFamiliars(dt) {
      for (let i = 0; i < this.familiars.length; i++) {
        const fam = this.familiars[i];
        const player = fam.owner;
        if (!player) continue;

        fam.bobPhase += dt * 4;

        const targetX = player.x + player.width  / 2 + fam.offsetX;
        const targetY = player.y + player.height / 2 + fam.offsetY +
                        Math.sin(fam.bobPhase) * 5;

        const lerp = Math.min(1, dt * 10);
        fam.x += (targetX - fam.x) * lerp;
        fam.y += (targetY - fam.y) * lerp;

        fam.fireCooldown -= dt;
        if (fam.fireCooldown <= 0) {
          const enemies = this._getEnemies();
          const target = this._findNearestEnemy(fam.x, fam.y, enemies, 250);

          if (target) {
            const ew = (typeof target.width  === 'number') ? target.width  : 24;
            const eh = (typeof target.height === 'number') ? target.height : 24;
            const ex = (typeof target.x === 'number') ? target.x + ew / 2 : fam.x;
            const ey = (typeof target.y === 'number') ? target.y + eh / 2 : fam.y;

            const dx = ex - fam.x;
            const dy = ey - fam.y;
            const len = Math.hypot(dx, dy) || 1;
            const speed = 350;

            this._spawnTearInternal(
              fam.x, fam.y,
              (dx / len) * speed, (dy / len) * speed,
              {
                damage: fam.damage,
                range:  fam.range,
                owner:  fam.owner,
                source: 'familiar'
              },
              null
            );

            fam.fireCooldown = 1 / fam.fireRate;
          }
        }
      }
    }

    _findNearestEnemy(x, y, enemies, maxDist) {
      let best = null;
      let bestDist = (typeof maxDist === 'number') ? maxDist : Infinity;

      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e || e.dead === true ||
            (typeof e.hp === 'number' && e.hp <= 0)) continue;

        const ew = (typeof e.width  === 'number') ? e.width  : 24;
        const eh = (typeof e.height === 'number') ? e.height : 24;
        const ex = (typeof e.x === 'number') ? e.x + ew / 2 : x;
        const ey = (typeof e.y === 'number') ? e.y + eh / 2 : y;

        const d = Math.hypot(ex - x, ey - y);
        if (d < bestDist) {
          bestDist = d;
          best = e;
        }
      }

      return best;
    }

    _spawnTearSplash(x, y, color, count) {
      const n = count || 8;
      for (let i = 0; i < n; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 60 + Math.random() * 140;

        this.particles.push({
          x: x, y: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0.3 + Math.random() * 0.3,
          maxLife: 0.6,
          size: 2 + Math.random() * 2,
          color: color || '#80c0ff',
          gravity: 400
        });
      }
    }

    _spawnExplosionParticles(x, y, radius) {
      const count = 24;
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const dist = Math.random() * radius * 0.6;

        const px = x + Math.cos(angle) * dist;
        const py = y + Math.sin(angle) * dist;
        const speed = 100 + Math.random() * 200;

        this.particles.push({
          x: px, y: py,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 50,
          life: 0.5 + Math.random() * 0.5,
          maxLife: 1.0,
          size: 3 + Math.random() * 4,
          color: (Math.random() < 0.5) ? '#ffb040' : '#ff6020',
          gravity: 200
        });
      }

      this.particles.push({
        x: x, y: y,
        vx: 0, vy: 0,
        life: 0.22,
        maxLife: 0.22,
        size: radius * 0.65,
        color: '#ffee80',
        gravity: 0
      });
    }

    // ---------- Рендер ----------

    render(ctx, camera) {
      for (let i = 0; i < this.familiars.length; i++) {
        this._renderFamiliar(ctx, this.familiars[i], camera);
      }

      this._renderParticles(ctx, camera);

      for (let i = 0; i < this.playerTears.length; i++) {
        this._renderTear(ctx, this.playerTears[i], camera);
      }

      for (let i = 0; i < this.enemyProjectiles.length; i++) {
        this._renderEnemyShot(ctx, this.enemyProjectiles[i], camera);
      }
    }

    _renderParticles(ctx, camera) {
      const arr = this.particles;
      for (let i = 0; i < arr.length; i++) {
        const p = arr[i];
        const sx = p.x - camera.x;
        const sy = p.y - camera.y;

        const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));

        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;

        const r = Math.max(1, p.size * (0.5 + alpha * 0.5));
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    _renderTear(ctx, t, camera) {
      const sx = t.x - camera.x;
      const sy = t.y - camera.y;

      if (t.fire) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, 56);
        grad.addColorStop(0, 'rgba(255, 150, 50, 0.7)');
        grad.addColorStop(1, 'rgba(255, 150, 50, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(sx - 56, sy - 56, 112, 112);
        ctx.restore();
      }

      const speed = Math.hypot(t.vx, t.vy);
      if (speed > 1) {
        const trailLen = 10;
        const tailX = sx - (t.vx / speed) * trailLen;
        const tailY = sy - (t.vy / speed) * trailLen;

        ctx.strokeStyle = t.color;
        ctx.lineWidth = t.radius * 1.3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }

      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.arc(sx, sy, t.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.beginPath();
      ctx.arc(
        sx - t.radius * 0.3,
        sy - t.radius * 0.3,
        t.radius * 0.4,
        0, Math.PI * 2
      );
      ctx.fill();

      ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, t.radius + 0.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    _renderEnemyShot(ctx, p, camera) {
      const sx = p.x - camera.x;
      const sy = p.y - camera.y;

      const speed = Math.hypot(p.vx, p.vy);
      if (speed > 1) {
        const trailLen = 14;
        const tailX = sx - (p.vx / speed) * trailLen;
        const tailY = sy - (p.vy / speed) * trailLen;

        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.radius * 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }

      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx, sy, p.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.arc(
        sx - p.radius * 0.35,
        sy - p.radius * 0.35,
        p.radius * 0.4,
        0, Math.PI * 2
      );
      ctx.fill();

      ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, p.radius + 0.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    _renderFamiliar(ctx, fam, camera) {
      const sx = fam.x - camera.x;
      const sy = fam.y - camera.y;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, 26);
      grad.addColorStop(0, 'rgba(255, 150, 80, 0.45)');
      grad.addColorStop(1, 'rgba(255, 150, 80, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(sx - 26, sy - 26, 52, 52);
      ctx.restore();

      ctx.fillStyle = fam.color;
      ctx.beginPath();
      ctx.arc(sx, sy, fam.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sx, sy, fam.radius + 0.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 4, sy - 3, 3, 3);
      ctx.fillRect(sx + 1, sy - 3, 3, 3);

      ctx.fillStyle = '#000000';
      ctx.fillRect(sx - 3, sy - 2, 1, 1);
      ctx.fillRect(sx + 2, sy - 2, 1, 1);
    }
  }

  window.Game.ProjectileManager = ProjectileManager;

  // ============================================================
  //  3. CRAFTING SYSTEM
  // ============================================================

  class CraftingSystem {
    constructor(world) {
      this.world = world || window.Game.world || null;
      this.recipes = this._buildRecipes();
    }

    _buildRecipes() {
      const TT = window.Game.TILES;

      return [
        {
          id: 'torch',
          name: 'Факелы ×4',
          description: '1 Дерево + 1 Уголь → 4 Факела',
          requirements: (function () { const r = {}; r[TT.WOOD] = 1; r[TT.COAL] = 1; return r; })(),
          outputType: 'item',
          output: {
            type: TT.TORCH,
            name: 'Torch',
            count: 4,
            isBlock: true,
            itemType: 'torch'
          }
        },
        {
          id: 'iron_pickaxe',
          name: 'Железная кирка',
          description: '5 Дерева + 6 Железа → Кирка (power 2)',
          requirements: (function () { const r = {}; r[TT.WOOD] = 5; r[TT.IRON] = 6; return r; })(),
          outputType: 'pickaxe',
          output: {
            type: 'pickaxe',
            name: 'Iron Pickaxe',
            pickaxePower: 2,
            itemType: 'pickaxe',
            isBlock: false,
            count: 1
          }
        },
        {
          id: 'gold_pickaxe',
          name: 'Золотая кирка',
          description: '5 Дерева + 8 Золота → Кирка (power 3.5)',
          requirements: (function () { const r = {}; r[TT.WOOD] = 5; r[TT.GOLD] = 8; return r; })(),
          outputType: 'pickaxe',
          output: {
            type: 'pickaxe',
            name: 'Gold Pickaxe',
            pickaxePower: 3.5,
            itemType: 'pickaxe',
            isBlock: false,
            count: 1
          }
        },
        {
          id: 'healing_potion',
          name: 'Зелье лечения',
          description: '3 Дерева + 2 Золота → +4 HP',
          requirements: (function () { const r = {}; r[TT.WOOD] = 3; r[TT.GOLD] = 2; return r; })(),
          outputType: 'potion',
          output: {
            name: 'Healing Potion',
            heal: 4
          }
        },
        {
          id: 'boss_eye',
          name: 'Подозрительный глаз',
          description: '10 Железа + 5 Золота → Предмет призыва босса',
          requirements: (function () { const r = {}; r[TT.IRON] = 10; r[TT.GOLD] = 5; return r; })(),
          outputType: 'item',
          output: {
            type: 'boss_eye',
            name: 'Suspicious Eye',
            count: 1,
            isBlock: false,
            itemType: 'boss_summon'
          }
        }
      ];
    }

    getRecipes() {
      return this.recipes;
    }

    _findRecipe(recipeId) {
      for (let i = 0; i < this.recipes.length; i++) {
        if (this.recipes[i].id === recipeId) return this.recipes[i];
      }
      return null;
    }

    canCraft(recipeId, player) {
      const recipe = this._findRecipe(recipeId);
      if (!recipe) return false;
      if (!player) return false;

      for (const key in recipe.requirements) {
        if (!Object.prototype.hasOwnProperty.call(recipe.requirements, key)) {
          continue;
        }
        const tileType = parseInt(key, 10);
        const need = recipe.requirements[key];

        if (!player.hasItem(tileType, need)) return false;
      }

      return true;
    }

    craft(recipeId, player) {
      if (!this.canCraft(recipeId, player)) return false;

      const recipe = this._findRecipe(recipeId);

      for (const key in recipe.requirements) {
        if (!Object.prototype.hasOwnProperty.call(recipe.requirements, key)) {
          continue;
        }
        const tileType = parseInt(key, 10);
        const need = recipe.requirements[key];

        player.removeItem(tileType, need);
      }

      if (recipe.outputType === 'pickaxe') {
        player.hotbar[0] = {
          type: 'pickaxe',
          name: recipe.output.name,
          count: 1,
          isBlock: false,
          itemType: 'pickaxe',
          pickaxePower: recipe.output.pickaxePower
        };
      } else if (recipe.outputType === 'potion') {
        player.hp = Math.min(player.maxHp, player.hp + recipe.output.heal);
      } else {
        player.addItem({
          type: recipe.output.type,
          name: recipe.output.name,
          count: recipe.output.count,
          isBlock: !!recipe.output.isBlock,
          itemType: recipe.output.itemType
        });
      }

      return true;
    }
  }

  window.Game.CraftingSystem = CraftingSystem;

  window.Game.applyArtifact = function (player, artifactId) {
    if (window.Game.projectiles &&
        typeof window.Game.projectiles.applyArtifact === 'function') {
      return window.Game.projectiles.applyArtifact(player, artifactId);
    }

    const art = window.Game.ARTIFACTS[artifactId];
    if (!art || !player) return false;
    if (player.artifacts.indexOf(artifactId) !== -1) return false;

    player.artifacts.push(artifactId);
    if (typeof art.apply === 'function') art.apply(player);
    return true;
  };

})();