// world.js — генерация мира, освещение, рендер

// Словарь свойств тайлов
window.Game.TILE_PROPS = {
  [0]:  { name: 'Air',        color: '#0a0c12', hardness: 0,        solid: false, light: 0   },
  [1]:  { name: 'Grass',      color: '#4a9e3f', hardness: 1,        solid: true,  light: 0   },
  [2]:  { name: 'Dirt',       color: '#7a5a3a', hardness: 1,        solid: true,  light: 0   },
  [3]:  { name: 'Stone',      color: '#6a6a72', hardness: 2,        solid: true,  light: 0   },
  [4]:  { name: 'Coal',       color: '#3a3a42', hardness: 2.5,      solid: true,  light: 0   },
  [5]:  { name: 'Iron',       color: '#b08d6a', hardness: 3,        solid: true,  light: 0   },
  [6]:  { name: 'Gold',       color: '#e0c04a', hardness: 4,        solid: true,  light: 0   },
  [7]:  { name: 'Wood',       color: '#8a5a2a', hardness: 1.5,      solid: true,  light: 0   },
  [8]:  { name: 'Leaves',     color: '#3a8a3a', hardness: 0.5,      solid: false, light: 0   },
  [9]:  { name: 'Brick',      color: '#8a4a4a', hardness: Infinity, solid: true,  light: 0   },
  [10]: { name: 'DoorOpen',   color: '#4a6a9a', hardness: 2,        solid: false, light: 0   },
  [11]: { name: 'DoorLocked', color: '#9a4a4a', hardness: Infinity, solid: true,  light: 0   },
  [12]: { name: 'Torch',      color: '#ffb040', hardness: 0.5,      solid: false, light: 1.0 },
  [13]: { name: 'Chest',      color: '#a07a3a', hardness: 2,        solid: true,  light: 0   }
};

(function () {
  'use strict';

  const T = window.Game.TILES;
  const PROPS = window.Game.TILE_PROPS;

  // Затемнение цвета по уровню света
  function shadeColor(hex, light) {
    const c = hex.replace('#', '');
    let r = parseInt(c.substring(0, 2), 16);
    let g = parseInt(c.substring(2, 4), 16);
    let b = parseInt(c.substring(4, 6), 16);
    const f = Math.max(0, Math.min(1, light));
    r = Math.round(r * f);
    g = Math.round(g * f);
    b = Math.round(b * f);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  class World {
    constructor(width, height) {
      this.width  = width  || 160;
      this.height = height || 100;

      this.tiles = new Array(this.height);
      this.lightMap = new Array(this.height);

      for (let y = 0; y < this.height; y++) {
        this.tiles[y]    = new Array(this.width).fill(T.AIR);
        this.lightMap[y] = new Array(this.width).fill(0.05);
      }

      this.rooms = [];

      this.generate();
      this.updateLighting();

      console.log('[World] generated ' + this.width + 'x' + this.height +
                  ', rooms: ' + this.rooms.length);
    }

    // ---------- Базовые операции ----------

    getTile(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return T.AIR;
      return this.tiles[ty][tx];
    }

    setTile(tx, ty, type) {
      if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return;
      this.tiles[ty][tx] = type;
    }

    isSolid(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return true;
      const t = this.tiles[ty][tx];
      const p = PROPS[t];
      return p ? p.solid : false;
    }

    getTileProps(tile) {
      return PROPS[tile] || null;
    }

    breakTile(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return false;
      const t = this.tiles[ty][tx];
      if (t === T.AIR) return false;
      const p = PROPS[t];
      if (!p || p.hardness === Infinity) return false;
      this.tiles[ty][tx] = T.AIR;
      return true;
    }

    getRoomAt(tx, ty) {
      for (let i = 0; i < this.rooms.length; i++) {
        const r = this.rooms[i];
        if (tx >= r.x - 1 && tx <= r.x + r.w &&
            ty >= r.y - 1 && ty <= r.y + r.h) {
          return r;
        }
      }
      return null;
    }

    setRoomDoors(room, locked) {
      const tile = locked ? T.DOOR_LOCKED : T.DOOR_OPEN;
      const midY = room.y + Math.floor(room.h / 2);
      this.setTile(room.x - 1, midY, tile);
      this.setTile(room.x + room.w, midY, tile);
    }

    // ---------- Генерация мира ----------

    generate() {
      const W = this.width;
      const H = this.height;

      // Сброс
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          this.tiles[y][x] = T.AIR;
        }
      }
      this.rooms = [];

      // --- 1. Высота поверхности (плавные холмы) ---
      const surface = new Array(W);
      for (let x = 0; x < W; x++) {
        let h = 34;
        h += Math.sin(x * 0.07) * 5;
        h += Math.sin(x * 0.13 + 2.1) * 3;
        h += Math.sin(x * 0.31 + 0.7) * 1.5;
        surface[x] = Math.max(20, Math.min(45, Math.round(h)));
      }

      // --- 2. Заполнение рельефа ---
      for (let x = 0; x < W; x++) {
        const s = surface[x];
        for (let y = 0; y < H; y++) {
          if (y < s)        this.tiles[y][x] = T.AIR;
          else if (y === s) this.tiles[y][x] = T.GRASS;
          else if (y < s + 4) this.tiles[y][x] = T.DIRT;
          else              this.tiles[y][x] = T.STONE;
        }
      }

      // --- 3. Пещеры (клеточный автомат) ---
      const cave = new Array(H);
      for (let y = 0; y < H; y++) {
        cave[y] = new Array(W);
        for (let x = 0; x < W; x++) {
          if (y > surface[x] + 6) {
            cave[y][x] = Math.random() < 0.45 ? 1 : 0; // 1 = стена
          } else {
            cave[y][x] = 1; // у поверхности оставляем монолит
          }
        }
      }

      for (let iter = 0; iter < 5; iter++) {
        const next = new Array(H);
        for (let y = 0; y < H; y++) next[y] = cave[y].slice();

        for (let y = 1; y < H - 1; y++) {
          for (let x = 1; x < W - 1; x++) {
            if (y <= surface[x] + 6) continue;

            let count = 0;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                count += cave[y + dy][x + dx];
              }
            }
            if (count >= 5)      next[y][x] = 1;
            else if (count <= 3) next[y][x] = 0;
          }
        }

        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            cave[y][x] = next[y][x];
          }
        }
      }

      // Применяем пещеры
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if (cave[y][x] === 0 && this.tiles[y][x] === T.STONE) {
            this.tiles[y][x] = T.AIR;
          }
        }
      }

      // --- 4. Жилы руд ---
      this.generateOres(surface);

      // --- 5. Деревья ---
      this.generateTrees(surface);

      // --- 6. Подземные комнаты-арены ---
      this.generateRooms(surface);
    }

    generateOres(surface) {
      const W = this.width;
      const H = this.height;

      const configs = [
        { tile: T.COAL, veins: 80, size: 6 },
        { tile: T.IRON, veins: 50, size: 5 },
        { tile: T.GOLD, veins: 25, size: 4 }
      ];

      for (let ci = 0; ci < configs.length; ci++) {
        const cfg = configs[ci];

        for (let v = 0; v < cfg.veins; v++) {
          let x = 1 + Math.floor(Math.random() * (W - 2));
          let y = 44 + Math.floor(Math.random() * (H - 46));

          for (let i = 0; i < cfg.size; i++) {
            if (x >= 0 && x < W && y >= 0 && y < H &&
                y > surface[x] + 8 && this.tiles[y][x] === T.STONE) {
              this.tiles[y][x] = cfg.tile;
            }

            x += Math.floor(Math.random() * 3) - 1;
            y += Math.floor(Math.random() * 3) - 1;
            x = Math.max(1, Math.min(W - 2, x));
            y = Math.max(44, Math.min(H - 2, y));
          }
        }
      }
    }

    generateTrees(surface) {
      const W = this.width;
      const H = this.height;
      let lastTreeX = -10;

      for (let x = 5; x < W - 5; x++) {
        if (x - lastTreeX < 4) continue;
        if (Math.random() > 0.12) continue;

        const s = surface[x];
        if (s < 6) continue;
        if (this.tiles[s][x] !== T.GRASS) continue;

        lastTreeX = x;
        const trunkH = 3 + Math.floor(Math.random() * 3);

        // Ствол
        for (let i = 1; i <= trunkH; i++) {
          const ty = s - i;
          if (ty >= 0) this.tiles[ty][x] = T.WOOD;
        }

        // Крона
        const leafY = s - trunkH - 1;

        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (Math.abs(dx) === 2 && dy !== 0) continue;
            const lx = x + dx;
            const ly = leafY + dy;
            if (lx >= 0 && lx < W && ly >= 0 && ly < H &&
                this.tiles[ly][lx] === T.AIR) {
              this.tiles[ly][lx] = T.LEAVES;
            }
          }
        }

        // Верхний ряд
        for (let dx = -1; dx <= 1; dx++) {
          const lx = x + dx;
          const ly = leafY - 2;
          if (lx >= 0 && lx < W && ly >= 0 && ly < H &&
              this.tiles[ly][lx] === T.AIR) {
            this.tiles[ly][lx] = T.LEAVES;
          }
        }
      }
    }

    generateRooms(surface) {
      const defs = [
        { x: 18,  y: 55, w: 12, h: 8 },
        { x: 50,  y: 62, w: 12, h: 8 },
        { x: 88,  y: 52, w: 12, h: 8 },
        { x: 125, y: 66, w: 12, h: 8 }
      ];

      for (let i = 0; i < defs.length; i++) {
        const d = defs[i];
        const room = {
          id: i,
          x: d.x,
          y: d.y,
          w: d.w,
          h: d.h,
          cleared: false,
          active: false
        };
        this.generateRoom(room);
        this.rooms.push(room);
      }
    }

    generateRoom(room) {
      const W = this.width;
      const H = this.height;
      const x = room.x;
      const y = room.y;
      const w = room.w;
      const h = room.h;

      // Очищаем всё пространство (интерьер + стены)
      for (let ty = y - 1; ty <= y + h; ty++) {
        for (let tx = x - 1; tx <= x + w; tx++) {
          if (ty >= 0 && ty < H && tx >= 0 && tx < W) {
            this.tiles[ty][tx] = T.AIR;
          }
        }
      }

      // Стены — рамка из BRICK
      for (let ty = y - 1; ty <= y + h; ty++) {
        for (let tx = x - 1; tx <= x + w; tx++) {
          const isBorder =
            (tx === x - 1 || tx === x + w || ty === y - 1 || ty === y + h);
          if (isBorder && ty >= 0 && ty < H && tx >= 0 && tx < W) {
            this.tiles[ty][tx] = T.BRICK;
          }
        }
      }

      // Двери по бокам (посередине)
      const midY = y + Math.floor(h / 2);
      if (midY >= 0 && midY < H) {
        if (x - 1 >= 0) this.tiles[midY][x - 1] = T.DOOR_OPEN;
        if (x + w < W)  this.tiles[midY][x + w] = T.DOOR_OPEN;
      }

      // Внутренняя платформа с проходом в центре
      const platY = y + h - 3;
      const midX  = x + Math.floor(w / 2);
      if (platY >= 0 && platY < H) {
        for (let tx = x + 1; tx <= x + w - 2; tx++) {
          if (tx === midX || tx === midX + 1) continue;
          if (tx >= 0 && tx < W && this.tiles[platY][tx] === T.AIR) {
            this.tiles[platY][tx] = T.WOOD;
          }
        }
      }

      // Факелы в углах интерьера
      const torchSpots = [
        [x,         y],
        [x + w - 1, y],
        [x,         y + h - 1],
        [x + w - 1, y + h - 1]
      ];

      for (let i = 0; i < torchSpots.length; i++) {
        const tx = torchSpots[i][0];
        const ty = torchSpots[i][1];
        if (ty >= 0 && ty < H && tx >= 0 && tx < W &&
            this.tiles[ty][tx] === T.AIR) {
          this.tiles[ty][tx] = T.TORCH;
        }
      }

      // Сундук внизу по центру
      const chestX = x + Math.floor(w / 2);
      const chestY = y + h - 2;
      if (chestY >= 0 && chestY < H && chestX >= 0 && chestX < W &&
          this.tiles[chestY][chestX] === T.AIR) {
        this.tiles[chestY][chestX] = T.CHEST;
      }
    }

    // ---------- Освещение ----------

    updateLighting() {
      const W = this.width;
      const H = this.height;
      const L = this.lightMap;
      const BASE = 0.05;
      const BUCKETS = 256;
      const DECAY = 0.86;

      // Сброс
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          L[y][x] = BASE;
        }
      }

      // Bucket-queue для BFS (обрабатываем по убыванию яркости)
      const buckets = new Array(BUCKETS);
      for (let i = 0; i < BUCKETS; i++) buckets[i] = [];

      const put = function (x, y, v) {
        if (v <= L[y][x]) return;
        L[y][x] = v;
        let b = Math.floor(v * (BUCKETS - 1));
        if (b < 0) b = 0;
        if (b >= BUCKETS) b = BUCKETS - 1;
        buckets[b].push(y * W + x);
      };

      // --- Солнечный свет ---
      for (let x = 0; x < W; x++) {
        let y = 0;
        while (y < H) {
          const t = this.tiles[y][x];
          const p = PROPS[t];
          if (p && p.solid) break;
          put(x, y, 1.0);
          y++;
        }
      }

      // --- Источники света (факелы) ---
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const t = this.tiles[y][x];
          const p = PROPS[t];
          if (p && p.light > 0) {
            put(x, y, p.light);
          }
        }
      }

      // --- BFS ---
      for (let b = BUCKETS - 1; b >= 0; b--) {
        const bucket = buckets[b];

        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          const x = idx % W;
          const y = (idx / W) | 0;
          const cur = L[y][x];

          // Проверка «устаревшей» записи
          let curBucket = Math.floor(cur * (BUCKETS - 1));
          if (curBucket >= BUCKETS) curBucket = BUCKETS - 1;
          if (curBucket !== b) continue;

          const nv = cur * DECAY;
          if (nv <= BASE) continue;

          if (x > 0)     put(x - 1, y, nv);
          if (x < W - 1) put(x + 1, y, nv);
          if (y > 0)     put(x, y - 1, nv);
          if (y < H - 1) put(x, y + 1, nv);
        }
      }
    }

    // ---------- Рендер ----------

    render(ctx, camera) {
      const TS = window.Game.TILE_SIZE;
      const W = this.width;
      const H = this.height;
      const camX = camera.x;
      const camY = camera.y;
      const camW = camera.w || ctx.canvas.width;
      const camH = camera.h || ctx.canvas.height;

      const startX = Math.max(0, Math.floor(camX / TS));
      const startY = Math.max(0, Math.floor(camY / TS));
      const endX   = Math.min(W - 1, Math.floor((camX + camW) / TS));
      const endY   = Math.min(H - 1, Math.floor((camY + camH) / TS));

      for (let ty = startY; ty <= endY; ty++) {
        for (let tx = startX; tx <= endX; tx++) {
          const t = this.tiles[ty][tx];
          const light = this.lightMap[ty][tx];
          const sx = Math.floor(tx * TS - camX);
          const sy = Math.floor(ty * TS - camY);

          // Воздух — тёмный фон, слегка подсвеченный
          if (t === T.AIR) {
            const l = Math.max(0.05, light);
            const v = Math.round(32 * l);
            ctx.fillStyle = 'rgb(' +
              Math.round(v * 0.7) + ',' +
              Math.round(v * 0.8) + ',' +
              Math.round(v * 1.2) + ')';
            ctx.fillRect(sx, sy, TS, TS);
            continue;
          }

          const p = PROPS[t];
          if (!p) {
            ctx.fillStyle = '#ff00ff';
            ctx.fillRect(sx, sy, TS, TS);
            continue;
          }

          // Основной цвет с учётом освещения
          ctx.fillStyle = shadeColor(p.color, Math.max(0.08, light));
          ctx.fillRect(sx, sy, TS, TS);

          // Детерминированная «текстура» — тёмный квадратик
          const hash = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;
          const dark = 0.06 + (hash % 5) * 0.025;
          ctx.fillStyle = 'rgba(0, 0, 0, ' + dark.toFixed(3) + ')';
          const px = 2 + (hash % 3) * 8;
          const py = 2 + ((hash >> 4) % 3) * 8;
          ctx.fillRect(sx + px, sy + py, 7, 7);

          // Специальные подсветки
          if (t === T.GRASS) {
            ctx.fillStyle = 'rgba(140, 230, 110, ' + (0.35 * light).toFixed(3) + ')';
            ctx.fillRect(sx, sy, TS, 5);
          }
          if (t === T.COAL || t === T.IRON || t === T.GOLD) {
            ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.12 * light).toFixed(3) + ')';
            ctx.fillRect(sx + 4, sy + 4, TS - 8, TS - 8);
          }
          if (t === T.TORCH) {
            ctx.fillStyle = 'rgba(255, 200, 80, 0.8)';
            ctx.fillRect(sx + 11, sy + 9, 10, 10);
          }
          if (t === T.CHEST) {
            ctx.fillStyle = 'rgba(255, 220, 100, ' + (0.4 * light).toFixed(3) + ')';
            ctx.fillRect(sx + 8, sy + 12, TS - 16, 4);
          }
        }
      }
    }
  }

  window.Game.World = World;
})();