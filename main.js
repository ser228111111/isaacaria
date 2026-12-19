// main.js — единая точка входа
// Управление полностью на клавиатуре (e.code — не зависит от раскладки)
// Слёзы ломают блоки (в combat.js)

(function () {
  'use strict';

  const canvas = document.getElementById('gameCanvas');
  const ctx    = canvas.getContext('2d');
  const T      = window.Game.TILES;
  const TS     = window.Game.TILE_SIZE;

  // ============================================================
  //  КАМЕРА
  // ============================================================

  const camera = { x: 0, y: 0, w: 0, h: 0 };

  function resize() {
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
    camera.w = canvas.width;
    camera.h = canvas.height;
    ctx.imageSmoothingEnabled = false;
  }
  window.addEventListener('resize', resize);
  resize();

  // ============================================================
  //  ИНИЦИАЛИЗАЦИЯ СИСТЕМ
  // ============================================================

  const world = new window.Game.World();
  window.Game.world = world;

  const player = new window.Game.Player(world);
  window.Game.player = player;

  window.Game.projectiles = new window.Game.ProjectileManager(world);
  window.Game.crafting    = new window.Game.CraftingSystem(world);
  window.Game.entities    = new window.Game.EntityManager(world);

  const ui = new window.Game.UI(canvas, ctx);
  window.Game.ui = ui;

  // ============================================================
  //  ОБНАРУЖЕНИЕ СМЕРТИ ИГРОКА
  // ============================================================

  const originalTakeDamage = player.takeDamage.bind(player);

  player.takeDamage = function (amount) {
    const wasInvuln = this.invulnTimer > 0;
    const hpBefore  = this.hp;

    const result = originalTakeDamage(amount);

    if (!wasInvuln && hpBefore > 0 && hpBefore <= amount) {
      ui.gameOver = true;
    }

    return result;
  };

  // ============================================================
  //  КАМЕРА — ЗАЖАТИЕ
  // ============================================================

  function clampCamera() {
    const maxX = Math.max(0, world.width  * TS - camera.w);
    const maxY = Math.max(0, world.height * TS - camera.h);
    camera.x = Math.max(0, Math.min(maxX, camera.x));
    camera.y = Math.max(0, Math.min(maxY, camera.y));
  }

  camera.x = player.x + player.width  / 2 - camera.w / 2;
  camera.y = player.y + player.height / 2 - camera.h / 2;
  clampCamera();

  // ============================================================
  //  ДЕНЬ / НОЧЬ
  // ============================================================

  const dayCycle = {
    duration: 120,
    time: 0.25,
    sunLight: 1.0,
    isNight: false,
    tintColor: 'rgba(0, 0, 0, 0)',
    tintAlpha: 0,
    timeName: 'День'
  };

  let nightSpawnTimer = 0;

  function updateDayCycle(dt) {
    dayCycle.time += dt / dayCycle.duration;
    if (dayCycle.time >= 1) dayCycle.time -= 1;

    const t = dayCycle.time;
    const brightness = 0.55 + 0.55 * Math.sin(t * Math.PI * 2 - Math.PI / 2);
    dayCycle.sunLight = Math.max(0.1, Math.min(1.0, brightness));
    dayCycle.isNight  = dayCycle.sunLight < 0.4;

    if (dayCycle.sunLight > 0.85) {
      dayCycle.tintColor = 'rgba(0, 0, 0, 0)';
      dayCycle.tintAlpha = 0;
    } else if (t > 0.15 && t < 0.35) {
      const p = (t - 0.15) / 0.2;
      const a = 0.18 * (1 - Math.abs(p * 2 - 1));
      dayCycle.tintColor = 'rgba(255, 140, 60, ' + a.toFixed(3) + ')';
      dayCycle.tintAlpha = a;
    } else if (t > 0.65 && t < 0.85) {
      const p = (t - 0.65) / 0.2;
      const a = 0.18 * (1 - Math.abs(p * 2 - 1));
      dayCycle.tintColor = 'rgba(255, 100, 60, ' + a.toFixed(3) + ')';
      dayCycle.tintAlpha = a;
    } else {
      const darkness = 1 - dayCycle.sunLight;
      const a = Math.min(0.55, darkness * 0.7);
      dayCycle.tintColor = 'rgba(10, 10, 40, ' + a.toFixed(3) + ')';
      dayCycle.tintAlpha = a;
    }

    if (t >= 0.20 && t < 0.40)      dayCycle.timeName = 'Утро';
    else if (t >= 0.40 && t < 0.60) dayCycle.timeName = 'День';
    else if (t >= 0.60 && t < 0.80) dayCycle.timeName = 'Вечер';
    else                            dayCycle.timeName = 'Ночь';

    ui.setDayInfo(dayCycle.timeName, dayCycle.sunLight);
  }

  function findSurface(w, tx) {
    for (let ty = 0; ty < w.height; ty++) {
      if (w.isSolid(tx, ty)) return ty;
    }
    return -1;
  }

  function spawnNightSlime() {
    const entities = window.Game.entities;
    if (!entities || !player) return;

    for (let attempts = 0; attempts < 20; attempts++) {
      const tx = 8 + Math.floor(Math.random() * (world.width - 16));
      const sy = findSurface(world, tx);

      if (sy < 5 || sy > 45) continue;

      const px = tx * TS - player.x;
      const py = sy * TS - player.y;
      if (Math.hypot(px, py) < 300) continue;

      const tile = world.getTile(tx, sy);
      if (tile === T.WOOD || tile === T.LEAVES) continue;

      const slime = new window.Game.Slime(
        world,
        tx * TS + TS / 2 - 13,
        sy * TS - 22,
        {}
      );
      entities.enemies.push(slime);
      return;
    }
  }

  function updateNightSpawning(dt) {
    if (!dayCycle.isNight) {
      nightSpawnTimer = 0;
      return;
    }
    nightSpawnTimer += dt;
    if (nightSpawnTimer > 5.0) {
      nightSpawnTimer = 0;
      spawnNightSlime();
    }
  }

  // ============================================================
  //  КЛАВИАТУРА (e.code — не зависит от раскладки)
  // ============================================================

  const keys = {};

  window.addEventListener('keydown', function (e) {
    const code = e.code;

    // UI первым обрабатывает клавиши
    if (ui.handleKeyDown(e)) {
      if (ui._requestRestart) {
        ui._requestRestart = false;
        restartGame();
      }
      e.preventDefault();
      return;
    }

    // В Game Over / Victory — только Enter/Space (обработано выше)
    if (ui.gameOver || ui.victory) return;

    // --- Тестовые / отладочные клавиши ---
    if (code === 'KeyR' && !e.repeat) regenerateWorldAndEntities();
    if (code === 'KeyH' && !e.repeat) player.takeDamage(1);
    if (code === 'KeyB' && !e.repeat) {
      const boss = window.Game.entities.spawnBoss();
      if (boss) console.log('[Debug] Boss spawned');
    }
    if (code === 'KeyC' && !e.repeat) {
      const recipes = window.Game.crafting.getRecipes();
      for (let i = 0; i < recipes.length; i++) {
        if (window.Game.crafting.canCraft(recipes[i].id, player)) {
          window.Game.crafting.craft(recipes[i].id, player);
          break;
        }
      }
    }
    if (code === 'F1') window.Game.applyArtifact(player, 'triple_shot');
    if (code === 'F2') window.Game.applyArtifact(player, 'homing');
    if (code === 'F3') window.Game.applyArtifact(player, 'piercing');
    if (code === 'F4') window.Game.applyArtifact(player, 'explosive');
    if (code === 'F5') window.Game.applyArtifact(player, 'fire_tears');
    if (code === 'F6') window.Game.applyArtifact(player, 'boomerang');
    if (code === 'F7') window.Game.applyArtifact(player, 'stats_up');
    if (code === 'F8') window.Game.applyArtifact(player, 'familiar');

    // --- Выбор слота хотбара ---
    if (code.indexOf('Digit') === 0) {
      const idx = parseInt(code.slice(5), 10) - 1;
      if (idx >= 0 && idx < 9) player.selectSlot(idx);
    }
    if (code === 'KeyQ') player.prevSlot();
    if (code === 'Tab') {
      player.nextSlot();
      e.preventDefault();
    }

    // --- F: использовать выбранный предмет (поставить блок / призвать босса) ---
    if (code === 'KeyF' && !e.repeat) {
      useSelectedItem();
    }

    keys[code] = true;

    if (code === 'ArrowUp' || code === 'ArrowDown' ||
        code === 'ArrowLeft' || code === 'ArrowRight' ||
        code === 'Space' || code === 'Tab') {
      e.preventDefault();
    }
  });

  window.addEventListener('keyup', function (e) {
    keys[e.code] = false;
  });

  window.addEventListener('blur', function () {
    for (const k in keys) keys[k] = false;
  });

  // ============================================================
  //  ИСПОЛЬЗОВАНИЕ ВЫБРАННОГО ПРЕДМЕТА (F)
  // ============================================================

  function useSelectedItem() {
    const slot = player.hotbar[player.selectedSlot];
    if (!slot) return;

    // Призыв босса «Подозрительным глазом»
    if (slot.itemType === 'boss_summon') {
      const boss = window.Game.entities.spawnBoss();
      if (boss) {
        player.removeItem(slot.type, 1);
        console.log('[Boss] Summoned via Suspicious Eye');
      }
      return;
    }

    // Установка блока / факела
    if (slot.isBlock || slot.itemType === 'torch') {
      placeBlockInFront(slot);
    }
  }

  function placeBlockInFront(slot) {
    const pcx = player.x + player.width / 2;
    const pcy = player.y + player.height - 4;

    const tx = Math.floor(pcx / TS) + player.facing;
    const ty = Math.floor(pcy / TS);

    if (tx < 0 || ty < 0 || tx >= world.width || ty >= world.height) return;
    if (world.getTile(tx, ty) !== T.AIR) return;

    // Проверка пересечения с игроком
    const tileLeft = tx * TS;
    const tileTop  = ty * TS;
    const tileRight  = tileLeft + TS;
    const tileBottom = tileTop + TS;

    const playerRight  = player.x + player.width;
    const playerBottom = player.y + player.height;

    const overlap = !(
      tileRight <= player.x ||
      tileLeft >= playerRight ||
      tileBottom <= player.y ||
      tileTop >= playerBottom
    );

    if (overlap) return;

    world.setTile(tx, ty, slot.type);
    world.updateLighting();
    player.removeItem(slot.type, 1);
  }

  // ============================================================
  //  BUILD INPUT
  // ============================================================

  function buildInput() {
    return {
      left:       !!keys['KeyA'],
      right:      !!keys['KeyD'],
      jumpHeld:   !!(keys['KeyW'] || keys['Space']),
      shootLeft:  !!keys['ArrowLeft'],
      shootRight: !!keys['ArrowRight'],
      shootUp:    !!keys['ArrowUp'],
      shootDown:  !!keys['ArrowDown'],

      // Мышь отключена — всегда false
      mouseLeft:  false,
      mouseRight: false,
      mouseTx:    -1,
      mouseTy:    -1
    };
  }

  // ============================================================
  //  РЕСТАРТ / РЕГЕНЕРАЦИЯ
  // ============================================================

  function regenerateWorldAndEntities() {
    world.generate();
    world.updateLighting();

    player.respawn();
    player.hp = player.maxHp;

    window.Game.projectiles.playerTears.length      = 0;
    window.Game.projectiles.enemyProjectiles.length = 0;
    window.Game.projectiles.particles.length        = 0;
    window.Game.projectiles.familiars.length        = 0;

    window.Game.entities = new window.Game.EntityManager(world);

    camera.x = player.x + player.width  / 2 - camera.w / 2;
    camera.y = player.y + player.height / 2 - camera.h / 2;
    clampCamera();
  }

  function restartGame() {
    world.generate();
    world.updateLighting();

    player.respawn();
    player.maxHp        = 6;
    player.hp           = 6;
    player.fireRate     = 3.0;
    player.tearDamage   = 1;
    player.artifacts    = [];
    player.selectedSlot = 0;
    player.invulnTimer  = 0;
    player.hotbar       = new Array(9).fill(null);
    player.hotbar[0]    = {
      type: 'pickaxe',
      name: 'Pickaxe',
      count: 1,
      isBlock: false,
      itemType: 'pickaxe',
      pickaxePower: 1
    };

    window.Game.projectiles.playerTears.length      = 0;
    window.Game.projectiles.enemyProjectiles.length = 0;
    window.Game.projectiles.particles.length        = 0;
    window.Game.projectiles.familiars.length        = 0;

    window.Game.entities = new window.Game.EntityManager(world);

    ui.gameOver           = false;
    ui.victory            = false;
    ui.craftMenuOpen      = false;
    ui.craftSelectedIndex = 0;

    dayCycle.time      = 0.25;
    dayCycle.sunLight  = 1.0;
    dayCycle.isNight   = false;
    dayCycle.tintColor = 'rgba(0, 0, 0, 0)';
    dayCycle.tintAlpha = 0;
    dayCycle.timeName  = 'День';
    nightSpawnTimer    = 0;

    camera.x = player.x + player.width  / 2 - camera.w / 2;
    camera.y = player.y + player.height / 2 - camera.h / 2;
    clampCamera();

    console.log('[Game] restarted');
  }

  // ============================================================
  //  ГЛАВНЫЙ ЦИКЛ
  // ============================================================

  let lastTime = performance.now();

  function loop(now) {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    ui.update(dt);

    const gameActive = !ui.gameOver && !ui.victory;
    // Игровой процесс останавливается на паузе (меню крафта / оверлеи)
    const gameRunning = gameActive && !ui.craftMenuOpen;

    if (gameRunning) {
      const input = buildInput();
      player.update(dt, input);

      window.Game.projectiles.update(dt);
      window.Game.entities.update(dt);

      updateDayCycle(dt);
      updateNightSpawning(dt);

      if (window.Game.entities.bossDefeated) {
        ui.victory = true;
        ui.craftMenuOpen = false;
      }

      const targetX = player.x + player.width  / 2 - camera.w / 2;
      const targetY = player.y + player.height / 2 - camera.h / 2;
      const follow  = Math.min(1, dt * 8);
      camera.x += (targetX - camera.x) * follow;
      camera.y += (targetY - camera.y) * follow;
      clampCamera();
    }

    // ---------- РЕНДЕР ----------

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    world.render(ctx, camera);
    window.Game.entities.render(ctx, camera);
    player.render(ctx, camera);
    window.Game.projectiles.render(ctx, camera);

    if (dayCycle.tintAlpha > 0) {
      ctx.fillStyle = dayCycle.tintColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    ui.render();

    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);

})();