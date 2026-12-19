// ui.js — интерфейс: сердца, хотбар, артефакты, крафт (клавиатура),
//         миникарта, полоса босса, Game Over / Victory

(function () {
  'use strict';

  const T  = window.Game.TILES;
  const TS = window.Game.TILE_SIZE;

  const ARTIFACT_COLORS = {
    triple_shot: '#ffcc40',
    homing:      '#c060ff',
    piercing:    '#40d0ff',
    explosive:   '#ff5040',
    fire_tears:  '#ff8020',
    boomerang:   '#40ff80',
    stats_up:    '#ff60a0',
    familiar:    '#60a0ff'
  };

  function getArtifactColor(id) {
    return ARTIFACT_COLORS[id] || '#a0a0a0';
  }

  function drawHeartPath(ctx, w, h) {
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.3);
    ctx.bezierCurveTo(-w * 0.5, -h * 0.6, -w * 0.5, h * 0.1, 0, h * 0.4);
    ctx.bezierCurveTo(w * 0.5, h * 0.1, w * 0.5, -h * 0.6, 0, -h * 0.3);
    ctx.closePath();
  }

  function drawHeart(ctx, cx, cy, size, style) {
    const w = size * 0.9;
    const h = size;

    ctx.save();
    ctx.translate(cx, cy);

    if (style === 'full') {
      drawHeartPath(ctx, w, h);
      ctx.fillStyle = '#e03030';
      ctx.fill();
      ctx.strokeStyle = '#7a0010';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-w * 0.18, -h * 0.18, w * 0.18, h * 0.14, -0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'half') {
      drawHeartPath(ctx, w, h);
      ctx.fillStyle = '#1a0000';
      ctx.fill();
      ctx.strokeStyle = '#3a1010';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.rect(-w, -h, w, h * 2);
      ctx.clip();
      drawHeartPath(ctx, w, h);
      ctx.fillStyle = '#e03030';
      ctx.fill();
      ctx.restore();

      drawHeartPath(ctx, w, h);
      ctx.strokeStyle = '#7a0010';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-w * 0.18, -h * 0.18, w * 0.18, h * 0.14, -0.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      drawHeartPath(ctx, w, h);
      ctx.fillStyle = '#1a0000';
      ctx.fill();
      ctx.strokeStyle = '#3a1010';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.restore();
  }

  class UI {
    constructor(canvas, ctx) {
      this.canvas = canvas;
      this.ctx    = ctx;

      this.mouse = { x: 0, y: 0 };

      this.craftMenuOpen = false;
      this.craftSelectedIndex = 0;

      this.gameOver  = false;
      this.victory   = false;
      this._requestRestart = false;

      this.time    = 0;
      this.dayInfo = { timeName: 'День', sunLight: 1.0 };

      this.recipeRects       = [];
      this.artifactRects     = [];
      this.restartButtonRect = null;

      this.hoveredArtifact = -1;
    }

    // ------------------------------------------------------------
    //  ВВОД (КЛАВИАТУРА)
    // ------------------------------------------------------------

    handleKeyDown(e) {
      const code = e.code;

      // Переключение меню крафта — E
      if (code === 'KeyE') {
        if (!this.gameOver && !this.victory) {
          this.craftMenuOpen = !this.craftMenuOpen;
          if (this.craftMenuOpen) this.craftSelectedIndex = 0;
          return true;
        }
      }

      // Навигация в меню крафта
      if (this.craftMenuOpen) {
        if (code === 'Escape') {
          this.craftMenuOpen = false;
          return true;
        }

        const recipes = window.Game.crafting
          ? window.Game.crafting.getRecipes()
          : [];

        if (code === 'ArrowUp') {
          this.craftSelectedIndex = Math.max(0, this.craftSelectedIndex - 1);
          return true;
        }
        if (code === 'ArrowDown') {
          this.craftSelectedIndex = Math.min(
            recipes.length - 1, this.craftSelectedIndex + 1
          );
          return true;
        }
        if (code === 'Enter' || code === 'Space') {
          const recipe = recipes[this.craftSelectedIndex];
          if (recipe && window.Game.player) {
            window.Game.crafting.craft(recipe.id, window.Game.player);
          }
          return true;
        }

        // Любые другие клавиши в меню — поглощаем
        return true;
      }

      // Game Over / Victory
      if (this.gameOver || this.victory) {
        if (code === 'Enter' || code === 'Space') {
          this._requestRestart = true;
          return true;
        }
        return false;
      }

      return false;
    }

    handleMouseMove(x, y) {
      this.mouse.x = x;
      this.mouse.y = y;
    }

    handleMouseDown(x, y, button) {
      if (this.gameOver || this.victory) {
        const r = this.restartButtonRect;
        if (r && x >= r.x && x <= r.x + r.w &&
                 y >= r.y && y <= r.y + r.h) {
          return 'restart';
        }
        return true;
      }

      if (this.craftMenuOpen) {
        for (let i = 0; i < this.recipeRects.length; i++) {
          const r = this.recipeRects[i];
          if (x >= r.x && x <= r.x + r.w &&
              y >= r.y && y <= r.y + r.h) {
            return { type: 'craft', recipeId: r.recipeId };
          }
        }
        return false;
      }

      return false;
    }

    update(dt) {
      this.time += dt;
    }

    setDayInfo(timeName, sunLight) {
      this.dayInfo.timeName = timeName;
      this.dayInfo.sunLight = sunLight;
    }

    // ------------------------------------------------------------
    //  ГЛАВНЫЙ РЕНДЕР
    // ------------------------------------------------------------

    render() {
      if (this.gameOver) {
        this._renderGameOver();
        return;
      }

      if (this.victory) {
        this._renderVictory();
        return;
      }

      this._renderBossBar();
      this._renderHearts();
      this._renderArtifacts();
      this._renderMinimap();
      this._renderHotbar();
      this._renderDayInfo();

      if (this.craftMenuOpen) {
        this._renderCraftMenu();
      }
    }

    // ------------------------------------------------------------
    //  СЕРДЦА
    // ------------------------------------------------------------

    _renderHearts() {
      const player = window.Game.player;
      if (!player) return;

      const ctx = this.ctx;
      const hearts = Math.ceil(player.maxHp / 2);
      const size = 22;
      const gap  = 4;
      const startX = 20;
      const startY = 20;

      for (let i = 0; i < hearts; i++) {
        const cx = startX + i * (size + gap) + size / 2;
        const cy = startY + size / 2;

        const hpForHeart = player.hp - i * 2;

        let style;
        if (hpForHeart >= 2)      style = 'full';
        else if (hpForHeart >= 1) style = 'half';
        else                      style = 'empty';

        drawHeart(ctx, cx, cy, size, style);
      }
    }

    // ------------------------------------------------------------
    //  АРТЕФАКТЫ
    // ------------------------------------------------------------

    _renderArtifacts() {
      const player = window.Game.player;
      if (!player || player.artifacts.length === 0) {
        this.artifactRects = [];
        this.hoveredArtifact = -1;
        return;
      }

      const ctx = this.ctx;
      const startX = 20;
      const startY = 52;
      const iconSize = 28;
      const gap = 4;
      const iconsPerRow = 6;

      this.artifactRects = [];
      let hoveredIndex = -1;

      for (let i = 0; i < player.artifacts.length; i++) {
        const id = player.artifacts[i];
        const col = i % iconsPerRow;
        const row = Math.floor(i / iconsPerRow);

        const ix = startX + col * (iconSize + gap);
        const iy = startY + row * (iconSize + gap);

        this.artifactRects.push({
          x: ix, y: iy, w: iconSize, h: iconSize,
          id: id, index: i
        });

        const color = getArtifactColor(id);

        const mx = this.mouse.x;
        const my = this.mouse.y;
        const hovered =
          mx >= ix && mx <= ix + iconSize &&
          my >= iy && my <= iy + iconSize;

        if (hovered) hoveredIndex = i;

        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.fillRect(ix, iy, iconSize, iconSize);

        ctx.fillStyle = color;
        ctx.fillRect(ix + 3, iy + 3, iconSize - 6, iconSize - 6);

        ctx.strokeStyle = hovered ? '#ffffff' : '#a0a0a0';
        ctx.lineWidth = hovered ? 2 : 1;
        ctx.strokeRect(ix + 0.5, iy + 0.5, iconSize - 1, iconSize - 1);

        ctx.fillStyle = '#000000';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), ix + iconSize / 2, iy + iconSize / 2);
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      this.hoveredArtifact = hoveredIndex;

      if (hoveredIndex >= 0 && hoveredIndex < player.artifacts.length) {
        this._renderArtifactTooltip(player.artifacts[hoveredIndex]);
      }
    }

    _renderArtifactTooltip(id) {
      const art = window.Game.ARTIFACTS[id];
      if (!art) return;

      const ctx = this.ctx;

      let rect = null;
      for (let i = 0; i < this.artifactRects.length; i++) {
        if (this.artifactRects[i].id === id) {
          rect = this.artifactRects[i];
          break;
        }
      }
      if (!rect) return;

      const pad = 10;
      const titleText = art.name || id;
      const descText  = art.description || '';

      ctx.font = 'bold 13px monospace';
      const titleW = ctx.measureText(titleText).width;

      ctx.font = '11px monospace';
      const descW = ctx.measureText(descText).width;

      const boxW = Math.max(titleW, descW) + pad * 2;
      const boxH = 46;

      let tx = rect.x + rect.w + 10;
      let ty = rect.y;

      if (tx + boxW > this.canvas.width - 8) {
        tx = this.canvas.width - boxW - 8;
      }
      if (ty + boxH > this.canvas.height - 8) {
        ty = this.canvas.height - boxH - 8;
      }

      ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
      ctx.fillRect(tx, ty, boxW, boxH);

      ctx.strokeStyle = '#ffe060';
      ctx.lineWidth = 2;
      ctx.strokeRect(tx, ty, boxW, boxH);

      ctx.fillStyle = '#ffe060';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(titleText, tx + pad, ty + 6);

      ctx.fillStyle = '#a0d0ff';
      ctx.font = '11px monospace';
      ctx.fillText(descText, tx + pad, ty + 26);
    }

    // ------------------------------------------------------------
    //  ХОТБАР
    // ------------------------------------------------------------

    _renderHotbar() {
      const player = window.Game.player;
      if (!player) return;

      const ctx = this.ctx;
      const slotSize = 56;
      const gap = 6;
      const totalW = 9 * slotSize + 8 * gap;
      const hx = Math.floor((this.canvas.width - totalW) / 2);
      const hy = this.canvas.height - slotSize - 24;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.fillRect(hx - 8, hy - 8, totalW + 16, slotSize + 16);

      ctx.strokeStyle = '#404040';
      ctx.lineWidth = 2;
      ctx.strokeRect(hx - 8, hy - 8, totalW + 16, slotSize + 16);

      const selected = player.hotbar[player.selectedSlot];
      if (selected) {
        ctx.font = 'bold 14px monospace';
        const nameW = ctx.measureText(selected.name).width;
        const nameX = (this.canvas.width - nameW) / 2 - 10;
        const nameY = hy - 42;

        ctx.fillStyle = 'rgba(0, 0, 0, 0.82)';
        ctx.fillRect(nameX, nameY, nameW + 20, 28);

        ctx.strokeStyle = '#ffe060';
        ctx.lineWidth = 1;
        ctx.strokeRect(nameX, nameY, nameW + 20, 28);

        ctx.fillStyle = '#ffe060';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(selected.name, nameX + 10, nameY + 14);
      }

      for (let i = 0; i < 9; i++) {
        const sx = hx + i * (slotSize + gap);
        const slot = player.hotbar[i];
        const isSelected = (i === player.selectedSlot);

        ctx.fillStyle = isSelected
          ? 'rgba(255, 255, 255, 0.22)'
          : 'rgba(0, 0, 0, 0.45)';
        ctx.fillRect(sx, hy, slotSize, slotSize);

        ctx.strokeStyle = isSelected ? '#ffe060' : '#555555';
        ctx.lineWidth = isSelected ? 3 : 1;
        ctx.strokeRect(sx + 0.5, hy + 0.5, slotSize - 1, slotSize - 1);

        ctx.fillStyle = '#aaaaaa';
        ctx.font = '10px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(String(i + 1), sx + 4, hy + 4);

        if (slot) {
          this._renderItemIcon(sx, hy, slotSize, slot);

          if (slot.count > 1 || slot.itemType !== 'pickaxe') {
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 12px monospace';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.fillText(String(slot.count),
                         sx + slotSize - 4, hy + slotSize - 4);
            ctx.textAlign = 'left';
          }
        }
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }

    _renderItemIcon(sx, sy, size, slot) {
      const ctx = this.ctx;
      const cx = sx + size / 2;
      const cy = sy + size / 2;

      if (slot.itemType === 'pickaxe') {
        ctx.fillStyle = '#6a4a2a';
        ctx.fillRect(cx - 2, cy - 2, 4, 18);

        ctx.fillStyle = '#aaaaaa';
        ctx.beginPath();
        ctx.moveTo(cx - 12, cy - 8);
        ctx.lineTo(cx + 12, cy - 8);
        ctx.lineTo(cx + 8, cy - 2);
        ctx.lineTo(cx - 8, cy - 2);
        ctx.closePath();
        ctx.fill();

        if (slot.pickaxePower) {
          ctx.fillStyle = '#ffe060';
          ctx.font = 'bold 10px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText('×' + slot.pickaxePower, cx, sy + size - 4);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }
      } else if (slot.itemType === 'boss_summon') {
        ctx.fillStyle = '#c02040';
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.28, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.15, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#000000';
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.08, 0, Math.PI * 2);
        ctx.fill();
      } else if (slot.itemType === 'torch') {
        ctx.fillStyle = '#6a4a2a';
        ctx.fillRect(cx - 2, cy, 4, 14);

        const flicker = Math.sin(this.time * 20) * 2;

        ctx.fillStyle = '#ff8020';
        ctx.beginPath();
        ctx.arc(cx, cy - 6 + flicker * 0.3, 6 + flicker * 0.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffee80';
        ctx.beginPath();
        ctx.arc(cx, cy - 6 + flicker * 0.3, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const props =
          (window.Game.world && window.Game.world.TILE_PROPS) ||
          window.Game.TILE_PROPS;
        const p = props ? props[slot.type] : null;
        const col = p ? p.color : '#888888';

        const blockSize = size * 0.5;
        const bx = cx - blockSize / 2;
        const by = cy - blockSize / 2;

        ctx.fillStyle = col;
        ctx.fillRect(bx, by, blockSize, blockSize);

        ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
        ctx.fillRect(bx + blockSize * 0.2, by + blockSize * 0.2,
                     blockSize * 0.25, blockSize * 0.25);
        ctx.fillRect(bx + blockSize * 0.6, by + blockSize * 0.4,
                     blockSize * 0.25, blockSize * 0.25);

        ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, blockSize - 1, blockSize - 1);
      }
    }

    // ------------------------------------------------------------
    //  МИНИ-КАРТА
    // ------------------------------------------------------------

    _renderMinimap() {
      const world = window.Game.world;
      if (!world) return;

      const ctx = this.ctx;
      const player = window.Game.player;
      const entities = window.Game.entities;

      const mapW = 180;
      const mapH = Math.round(mapW * world.height / world.width);
      const mapX = this.canvas.width - mapW - 16;
      const mapY = 16;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.fillRect(mapX - 6, mapY - 6, mapW + 12, mapH + 12);

      ctx.fillStyle = 'rgb(15, 20, 40)';
      ctx.fillRect(mapX, mapY, mapW, mapH);

      const step = 4;
      const pixW = Math.ceil(world.width / step);
      const pixH = Math.ceil(world.height / step);
      const cellW = mapW / pixW;
      const cellH = mapH / pixH;

      for (let py = 0; py < pixH; py++) {
        for (let px = 0; px < pixW; px++) {
          const tx = px * step;
          const ty = py * step;
          const tile = world.getTile(tx, ty);

          let color = null;

          if (tile === T.AIR) {
            color = null;
          } else if (tile === T.GRASS) {
            color = '#4a9e3f';
          } else if (tile === T.DIRT) {
            color = '#7a5a3a';
          } else if (tile === T.STONE) {
            color = '#6a6a72';
          } else if (tile === T.BRICK) {
            color = '#c04040';
          } else if (tile === T.WOOD) {
            color = '#8a5a2a';
          } else if (tile === T.LEAVES) {
            color = '#3a8a3a';
          } else if (tile === T.COAL) {
            color = '#1a1a20';
          } else if (tile === T.IRON) {
            color = '#b08d6a';
          } else if (tile === T.GOLD) {
            color = '#e0c04a';
          } else if (tile === T.TORCH) {
            color = '#ffb040';
          } else if (tile === T.DOOR_OPEN || tile === T.DOOR_LOCKED) {
            color = '#4a6a9a';
          } else if (tile === T.CHEST) {
            color = '#a07a3a';
          } else {
            color = '#555555';
          }

          if (color) {
            ctx.fillStyle = color;
            ctx.fillRect(
              mapX + px * cellW,
              mapY + py * cellH,
              cellW + 0.5,
              cellH + 0.5
            );
          }
        }
      }

      for (let i = 0; i < world.rooms.length; i++) {
        const room = world.rooms[i];

        const rx = mapX + (room.x / step) * cellW;
        const ry = mapY + (room.y / step) * cellH;
        const rw = (room.w / step) * cellW;
        const rh = (room.h / step) * cellH;

        let color;
        if (room.cleared)      color = '#40ff40';
        else if (room.active)  color = '#ff4040';
        else                   color = '#ff40ff';

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, ry, rw, rh);
      }

      if (entities && entities.boss && !entities.boss.dead) {
        const bx = mapX + ((entities.boss.x + entities.boss.width / 2) / TS / step) * cellW;
        const by = mapY + ((entities.boss.y + entities.boss.height / 2) / TS / step) * cellH;
        const pulse = 0.6 + 0.4 * Math.sin(this.time * 8);

        ctx.fillStyle = 'rgba(255, 0, 0, ' + pulse.toFixed(2) + ')';
        ctx.beginPath();
        ctx.arc(bx, by, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      if (player) {
        const ptx = (player.x + player.width / 2) / TS;
        const pty = (player.y + player.height / 2) / TS;
        const px = mapX + (ptx / step) * cellW;
        const py = mapY + (pty / step) * cellH;

        ctx.fillStyle = '#ffff00';
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      ctx.strokeStyle = '#a0a0a0';
      ctx.lineWidth = 2;
      ctx.strokeRect(mapX - 2, mapY - 2, mapW + 4, mapH + 4);
    }

    // ------------------------------------------------------------
    //  ПОЛОСА БОССА
    // ------------------------------------------------------------

    _renderBossBar() {
      const entities = window.Game.entities;
      if (!entities || !entities.boss || entities.boss.dead) return;

      const ctx  = this.ctx;
      const boss = entities.boss;

      const barW = 400;
      const barH = 18;
      const barX = (this.canvas.width - barW) / 2;
      const barY = 16;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.fillRect(barX - 6, barY - 6, barW + 12, barH + 12);

      ctx.fillStyle = '#2a0010';
      ctx.fillRect(barX, barY, barW, barH);

      const ratio = Math.max(0, boss.hp / boss.maxHp);
      const grad = ctx.createLinearGradient(
        barX, barY, barX + barW * ratio, barY
      );

      if (boss.phase === 2) {
        grad.addColorStop(0, '#ff3050');
        grad.addColorStop(1, '#ff8020');
      } else {
        grad.addColorStop(0, '#8020c0');
        grad.addColorStop(1, '#c060ff');
      }

      ctx.fillStyle = grad;
      ctx.fillRect(barX, barY, barW * ratio, barH);

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(barX - 1, barY - 1, barW + 2, barH + 2);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        'ГЛАЗ БЕЗДНЫ  —  Фаза ' + boss.phase +
        '  [' + Math.ceil(boss.hp) + '/' + boss.maxHp + ']',
        this.canvas.width / 2, barY - 8
      );

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }

    // ------------------------------------------------------------
    //  ВРЕМЯ СУТОК
    // ------------------------------------------------------------

    _renderDayInfo() {
      const ctx = this.ctx;
      const x = 20;
      const y = this.canvas.height - 42;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
      ctx.fillRect(x, y, 130, 28);

      ctx.strokeStyle = '#808080';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, 130 - 1, 28 - 1);

      ctx.fillStyle = '#ffe060';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.dayInfo.timeName, x + 10, y + 14);

      const cx = x + 108;
      const cy = y + 14;

      if (this.dayInfo.sunLight > 0.5) {
        ctx.fillStyle = '#ffcc40';
        ctx.beginPath();
        ctx.arc(cx, cy, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#ffcc40';
        ctx.lineWidth = 2;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * 7, cy + Math.sin(a) * 7);
          ctx.lineTo(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#c0c0d0';
        ctx.beginPath();
        ctx.arc(cx, cy, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgb(40, 40, 60)';
        ctx.beginPath();
        ctx.arc(cx + 3, cy - 2, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // ------------------------------------------------------------
    //  МЕНЮ КРАФТА
    // ------------------------------------------------------------

    _renderCraftMenu() {
      const ctx      = this.ctx;
      const player   = window.Game.player;
      const crafting = window.Game.crafting;

      if (!player || !crafting) return;

      const recipes = crafting.getRecipes();

      const rowH = 62;
      const rowGap = 6;
      const menuW = 520;
      const menuH = 90 + recipes.length * (rowH + rowGap) + 20;
      const menuX = (this.canvas.width  - menuW) / 2;
      const menuY = (this.canvas.height - menuH) / 2;

      ctx.fillStyle = 'rgba(10, 10, 20, 0.94)';
      ctx.fillRect(menuX, menuY, menuW, menuH);

      ctx.strokeStyle = '#8080c0';
      ctx.lineWidth = 3;
      ctx.strokeRect(menuX, menuY, menuW, menuH);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('КРАФТ', menuX + menuW / 2, menuY + 16);

      ctx.font = '12px monospace';
      ctx.fillStyle = '#a0a0c0';
      ctx.fillText(
        '↑↓ — выбор  |  Enter/Space — создать  |  E / Esc — закрыть',
        menuX + menuW / 2, menuY + 46
      );

      this.recipeRects = [];

      const startY = menuY + 78;
      const rowX   = menuX + 16;
      const rowW   = menuW - 32;

      ctx.textAlign = 'left';

      for (let i = 0; i < recipes.length; i++) {
        const recipe = recipes[i];
        const ry = startY + i * (rowH + rowGap);

        const canCraft = crafting.canCraft(recipe.id, player);
        const isSelected = (i === this.craftSelectedIndex);

        const hovered =
          this.mouse.x >= rowX && this.mouse.x <= rowX + rowW &&
          this.mouse.y >= ry   && this.mouse.y <= ry + rowH;

        this.recipeRects.push({
          x: rowX, y: ry, w: rowW, h: rowH,
          recipeId: recipe.id
        });

        // Фон строки
        if (canCraft) {
          ctx.fillStyle = isSelected
            ? 'rgba(120, 255, 120, 0.55)'
            : (hovered ? 'rgba(80, 220, 80, 0.45)' : 'rgba(40, 140, 40, 0.30)');
        } else {
          ctx.fillStyle = isSelected
            ? 'rgba(120, 120, 120, 0.55)'
            : (hovered ? 'rgba(80, 80, 80, 0.35)' : 'rgba(40, 40, 40, 0.30)');
        }
        ctx.fillRect(rowX, ry, rowW, rowH);

        // Рамка строки
        ctx.strokeStyle = isSelected ? '#ffffff'
                         : (canCraft ? '#60ff60' : '#505050');
        ctx.lineWidth = isSelected ? 3 : (canCraft ? 2 : 1);
        ctx.strokeRect(rowX + 0.5, ry + 0.5, rowW - 1, rowH - 1);

        // Название
        ctx.fillStyle = canCraft ? '#ffffff' : '#909090';
        ctx.font = 'bold 15px monospace';
        ctx.textBaseline = 'top';
        ctx.fillText(recipe.name, rowX + 12, ry + 8);

        // Описание
        ctx.fillStyle = canCraft ? '#c0e0c0' : '#707070';
        ctx.font = '11px monospace';
        ctx.fillText(recipe.description, rowX + 12, ry + 28);

        // Требования
        const reqY = ry + 44;
        let reqX = rowX + 12;

        for (const key in recipe.requirements) {
          if (!Object.prototype.hasOwnProperty.call(recipe.requirements, key)) {
            continue;
          }

          const tileType = parseInt(key, 10);
          const need = recipe.requirements[key];
          const have = this._countItems(player, tileType);
          const enough = have >= need;

          const props =
            (window.Game.world && window.Game.world.TILE_PROPS) ||
            window.Game.TILE_PROPS;
          const p = props ? props[tileType] : null;
          const col = p ? p.color : '#888888';

          ctx.fillStyle = col;
          ctx.fillRect(reqX, reqY, 14, 14);

          ctx.strokeStyle = enough ? '#60ff60' : '#ff6060';
          ctx.lineWidth = 1;
          ctx.strokeRect(reqX + 0.5, reqY + 0.5, 13, 13);

          ctx.fillStyle = enough ? '#80ff80' : '#ff8080';
          ctx.font = 'bold 11px monospace';
          ctx.textBaseline = 'top';
          ctx.fillText(have + '/' + need, reqX + 18, reqY + 1);

          reqX += 72;
        }
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }

    _countItems(player, type) {
      let total = 0;
      for (let i = 1; i < 9; i++) {
        const slot = player.hotbar[i];
        if (slot && slot.type === type) total += slot.count;
      }
      return total;
    }

    // ------------------------------------------------------------
    //  GAME OVER
    // ------------------------------------------------------------

    _renderGameOver() {
      const ctx = this.ctx;
      const W = this.canvas.width;
      const H = this.canvas.height;

      ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.fillRect(0, 0, W, H);

      const grad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2);
      grad.addColorStop(0, 'rgba(120, 0, 0, 0.4)');
      grad.addColorStop(1, 'rgba(120, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#ff2020';
      ctx.font = 'bold 64px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('GAME OVER', W / 2, H / 2 - 80);

      ctx.fillStyle = '#a0a0a0';
      ctx.font = '18px monospace';
      ctx.fillText('Ты пал в бою...', W / 2, H / 2 - 10);

      const btnW = 260;
      const btnH = 60;
      const btnX = (W - btnW) / 2;
      const btnY = H / 2 + 40;

      this.restartButtonRect = { x: btnX, y: btnY, w: btnW, h: btnH };

      const hovered =
        this.mouse.x >= btnX && this.mouse.x <= btnX + btnW &&
        this.mouse.y >= btnY && this.mouse.y <= btnY + btnH;

      ctx.fillStyle = hovered ? '#ff4040' : '#e02020';
      ctx.fillRect(btnX, btnY, btnW, btnH);

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.strokeRect(btnX, btnY, btnW, btnH);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText('ИГРАТЬ ЗАНОВО', W / 2, btnY + btnH / 2);

      ctx.fillStyle = '#a0a0a0';
      ctx.font = '13px monospace';
      ctx.fillText('или нажми Enter / Space', W / 2, btnY + btnH + 24);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }

    // ------------------------------------------------------------
    //  VICTORY
    // ------------------------------------------------------------

    _renderVictory() {
      const ctx = this.ctx;
      const W = this.canvas.width;
      const H = this.canvas.height;

      ctx.fillStyle = 'rgba(20, 15, 0, 0.88)';
      ctx.fillRect(0, 0, W, H);

      const grad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2);
      grad.addColorStop(0, 'rgba(255, 200, 50, 0.35)');
      grad.addColorStop(1, 'rgba(255, 200, 50, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#ffe060';
      ctx.font = 'bold 64px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ПОБЕДА!', W / 2, H / 2 - 80);

      ctx.fillStyle = '#ffffff';
      ctx.font = '20px monospace';
      ctx.fillText('Глаз Бездны повержен!', W / 2, H / 2 - 10);

      const artifactsCount =
        window.Game.player ? window.Game.player.artifacts.length : 0;

      ctx.fillStyle = '#c0c0c0';
      ctx.font = '14px monospace';
      ctx.fillText(
        'Собрано артефактов: ' + artifactsCount,
        W / 2, H / 2 + 24
      );

      const btnW = 260;
      const btnH = 60;
      const btnX = (W - btnW) / 2;
      const btnY = H / 2 + 80;

      this.restartButtonRect = { x: btnX, y: btnY, w: btnW, h: btnH };

      const hovered =
        this.mouse.x >= btnX && this.mouse.x <= btnX + btnW &&
        this.mouse.y >= btnY && this.mouse.y <= btnY + btnH;

      ctx.fillStyle = hovered ? '#ffcc40' : '#e0a020';
      ctx.fillRect(btnX, btnY, btnW, btnH);

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.strokeRect(btnX, btnY, btnW, btnH);

      ctx.fillStyle = '#000000';
      ctx.font = 'bold 22px monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText('ИГРАТЬ ЗАНОВО', W / 2, btnY + btnH / 2);

      ctx.fillStyle = '#c0c0c0';
      ctx.font = '13px monospace';
      ctx.fillText('или нажми Enter / Space', W / 2, btnY + btnH + 24);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  }

  window.Game.UI = UI;

})();