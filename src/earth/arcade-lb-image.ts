/**
 * v35 · Immagine PNG «arcade anni '90» del tabellone, generata su <canvas> offscreen (nessuna libreria, offline).
 */
import type { SharedEntry } from "./arcade-lb-share";

export const PNG_W = 900;
export const PNG_H = 1120;
export const PNG_FILENAME = "earthtrip-record.png";
export const PNG_FOOTER = "teo2810.github.io/EarthTrip";

const MONO = '"Courier New", ui-monospace, Menlo, monospace';

export function drawLeaderboardPng(canvas: HTMLCanvasElement, rows: readonly SharedEntry[], subtitle = ""): void {
  canvas.width = PNG_W;
  canvas.height = PNG_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas 2d non disponibile");
  const W = PNG_W;
  const H = PNG_H;

  // Sfondo spazio profondo / CRT
  const bg = ctx.createRadialGradient(W / 2, H * 0.42, 60, W / 2, H * 0.5, H * 0.7);
  bg.addColorStop(0, "#0b1420");
  bg.addColorStop(1, "#020306");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Stelle discrete (pseudo-casuali deterministiche)
  let seed = 1337;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 140; i += 1) {
    const x = rnd() * W;
    const y = rnd() * H;
    const a = 0.15 + rnd() * 0.45;
    ctx.fillStyle = `rgba(200, 230, 255, ${a.toFixed(3)})`;
    ctx.fillRect(x, y, rnd() > 0.85 ? 2.5 : 1.5, rnd() > 0.85 ? 2.5 : 1.5);
  }

  // Bordo neon
  ctx.save();
  ctx.shadowColor = "rgba(0, 255, 159, 0.8)";
  ctx.shadowBlur = 26;
  ctx.strokeStyle = "#00ff9f";
  ctx.lineWidth = 5;
  ctx.strokeRect(34, 34, W - 68, H - 68);
  ctx.restore();
  ctx.strokeStyle = "rgba(0, 255, 159, 0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(50, 50, W - 100, H - 100);

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "center";

  // Titoli
  ctx.save();
  ctx.shadowColor = "rgba(255, 215, 0, 0.75)";
  ctx.shadowBlur = 18;
  ctx.fillStyle = "#ffd700";
  ctx.font = `bold 60px ${MONO}`;
  ctx.fillText("EARTHTRIP", W / 2, 140);
  ctx.restore();
  ctx.save();
  ctx.shadowColor = "rgba(0, 255, 159, 0.8)";
  ctx.shadowBlur = 16;
  ctx.fillStyle = "#00ff9f";
  ctx.font = `bold 50px ${MONO}`;
  ctx.fillText("HIGH SCORES", W / 2, 205);
  ctx.restore();
  ctx.fillStyle = "#ff5a7a";
  ctx.font = `bold 28px ${MONO}`;
  ctx.fillText("DIFENDI LA TERRA", W / 2, 250);
  if (subtitle) {
    ctx.fillStyle = "#9fe8ff";
    ctx.font = `24px ${MONO}`;
    ctx.fillText(subtitle, W / 2, 284);
  }

  // Intestazione tabella
  const left = 100;
  const right = W - 100;
  const colRank = left + 10;
  const colName = left + 130;
  const colScore = right - 150;
  const colWave = right - 10;
  const headY = 330;
  ctx.font = `bold 24px ${MONO}`;
  ctx.fillStyle = "rgba(0, 255, 159, 0.75)";
  ctx.textAlign = "left";
  ctx.fillText("#", colRank, headY);
  ctx.fillText("NOME", colName, headY);
  ctx.textAlign = "right";
  ctx.fillText("PUNTI", colScore, headY);
  ctx.fillText("ONDA", colWave, headY);
  ctx.strokeStyle = "rgba(0, 255, 159, 0.45)";
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(left, headY + 16);
  ctx.lineTo(right, headY + 16);
  ctx.stroke();
  ctx.setLineDash([]);

  const rowH = 62;
  const top = headY + 66;
  const list = rows.slice(0, 10);
  if (list.length === 0) {
    ctx.textAlign = "center";
    ctx.fillStyle = "#00ff9f";
    ctx.font = `30px ${MONO}`;
    ctx.fillText("NESSUN RECORD ANCORA", W / 2, top + 60);
  }
  list.forEach((r, i) => {
    const y = top + i * rowH;
    const first = i === 0;
    if (first) {
      ctx.fillStyle = "rgba(255, 215, 0, 0.12)";
      ctx.fillRect(left - 14, y - 40, right - left + 28, rowH - 8);
      ctx.strokeStyle = "rgba(255, 215, 0, 0.55)";
      ctx.lineWidth = 2;
      ctx.strokeRect(left - 14, y - 40, right - left + 28, rowH - 8);
    }
    ctx.save();
    ctx.shadowColor = first ? "rgba(255, 215, 0, 0.7)" : "rgba(0, 255, 159, 0.6)";
    ctx.shadowBlur = 8;
    ctx.font = `bold 36px ${MONO}`;
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffd700";
    ctx.fillText(String(i + 1).padStart(2, "0"), colRank, y);
    ctx.fillStyle = first ? "#ffe680" : "#00ff9f";
    ctx.fillText(r.name.slice(0, 3), colName, y);
    ctx.textAlign = "right";
    ctx.fillText(r.score.toLocaleString("it-IT"), colScore, y);
    ctx.font = `30px ${MONO}`;
    ctx.fillStyle = first ? "#ffe680" : "rgba(0, 255, 159, 0.85)";
    ctx.fillText("W" + r.wave, colWave, y);
    ctx.restore();
  });

  // Footer discreto
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(0, 255, 159, 0.7)";
  ctx.font = `24px ${MONO}`;
  ctx.fillText(PNG_FOOTER, W / 2, H - 72);

  // Scanline CRT sopra tutto
  ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
  for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1.5);
  // Vignettatura leggera
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
  vg.addColorStop(0, "rgba(0,0,0,0)");
  vg.addColorStop(1, "rgba(0,0,0,0.35)");
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

export async function renderLeaderboardPng(rows: readonly SharedEntry[], subtitle = ""): Promise<Blob> {
  const canvas = document.createElement("canvas");
  drawLeaderboardPng(canvas, rows, subtitle);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob || blob.size === 0) throw new Error("PNG vuoto");
  return blob;
}
