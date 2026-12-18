/**
 * v36 · Scheda PNG 1080×1350 (4:5) del tabellone «Difendi la Terra», fedele al concept di Lui:
 * header DIFENDI LA TERRA / EARTHTRIP / HIGH SCORES, Hero dorata #1 con trofeo vettoriale,
 * righe #02–#05 con barre energia (2–5 record) o griglia a 2 colonne #02–#10 (6–10 record),
 * orizzonte terrestre con torrette/laser/griglia, scanline CRT. Generata su <canvas> offscreen,
 * nessuna libreria esterna, 100% offline.
 */
import type { SharedEntry } from "./arcade-lb-share";

export const PNG_W = 1080;
export const PNG_H = 1350;
export const PNG_FILENAME = "earthtrip-record.png";
export const PNG_FOOTER = "teo2810.github.io/EarthTrip";
export const PNG_MAX_ROWS = 10;

type Row = { n: string; s: number; w: number };
type TextOpts = {
  w?: string;
  s?: number;
  ls?: number;
  a?: CanvasTextAlign;
  b?: CanvasTextBaseline;
  glow?: string;
  blur?: number;
  fill?: string | CanvasGradient;
};

/** Punteggio con separatore delle migliaia «.» (es. 4.200, 999.999.999). */
export function formatCardScore(v: number): string {
  const n = Number.isFinite(v) ? Math.max(0, Math.min(999_999_999, Math.floor(v))) : 0;
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Normalizza e limita le righe: max 10, sigla 1–3 caratteri A-Z0-9, punti e ondata interi validi. */
export function normalizeCardRows(rows: readonly SharedEntry[]): Row[] {
  return rows.slice(0, PNG_MAX_ROWS).map((r) => {
    const n = String(r?.name ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "???";
    const s = Number.isFinite(r?.score) ? Math.max(0, Math.min(999_999_999, Math.floor(r.score))) : 0;
    const w = Number.isFinite(r?.wave) ? Math.max(0, Math.min(9999, Math.floor(r.wave))) : 1;
    return { n, s, w };
  });
}

/** Disposizione della lista in base al numero di record: 0–1 nessuna riga, 2–5 righe ariose, 6–10 due colonne. */
export function cardListLayout(count: number): "none" | "rows" | "grid" {
  if (count <= 1) return "none";
  return count <= 5 ? "rows" : "grid";
}

export function drawLeaderboardPng(canvas: HTMLCanvasElement, rows: readonly SharedEntry[], subtitle = ""): void {
  canvas.width = PNG_W;
  canvas.height = PNG_H;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) throw new Error("canvas 2d non disponibile");
  const ctx: CanvasRenderingContext2D = ctx2d;
  const DATA: Row[] = normalizeCardRows(rows);
  const SUBTITLE = subtitle.trim().toUpperCase();

  const W=1080, H=1350;
  const MONO = '"Courier New", ui-monospace, Menlo, monospace';
  const C = {mint:"#3ee0a0", cyan:"#22d3ee", mintHi:"#5bf7c2", pink:"#ff5e8a", gold:"#fbbf24", goldHi:"#fff3b0", amber:"#f59e0b",
    silver:"#94f7e4", bronze:"#f6ad7b", ink:"#e8f6ff"};
  const fmt = (v: number) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  function rng(seed: number){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};}

  function font(weight: string, size: number, spacing: number){ ctx.font = weight+" "+size+"px "+MONO; try{ctx.letterSpacing=(spacing||0)+"px";}catch{ /* letterSpacing non supportato */ } }
  function rr(x: number,y: number,w: number,h: number,r: number){ctx.beginPath();ctx.roundRect(x,y,w,h,r);}
  function chamfer(x: number,y: number,w: number,h: number,c: number){ctx.beginPath();ctx.moveTo(x+c,y);ctx.lineTo(x+w-c,y);ctx.lineTo(x+w,y+c);ctx.lineTo(x+w,y+h-c);ctx.lineTo(x+w-c,y+h);ctx.lineTo(x+c,y+h);ctx.lineTo(x,y+h-c);ctx.lineTo(x,y+c);ctx.closePath();}
  function text(t: string,x: number,y: number,opts: TextOpts={}){
    font(opts.w||"bold", opts.s||24, opts.ls||0);
    ctx.textAlign=opts.a||"left"; ctx.textBaseline=opts.b||"alphabetic";
    ctx.save();
    if(opts.glow){ctx.shadowColor=opts.glow;ctx.shadowBlur=opts.blur||16;}
    if(opts.fill){ctx.fillStyle=opts.fill;}
    ctx.fillText(t,x,y);
    ctx.restore();
  }
  function measure(t: string,weight: string,size: number,ls: number){font(weight,size,ls);return ctx.measureText(t).width;}

  // ---------- background ----------
  function background(){
    const g=ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0,"#050812");g.addColorStop(0.5,"#091326");g.addColorStop(1,"#04070e");
    ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    // nebulae
    const neb=(x: number,y: number,r: number,col: string,a: number)=>{const rg=ctx.createRadialGradient(x,y,0,x,y,r);rg.addColorStop(0,col.replace("A",String(a)));rg.addColorStop(1,col.replace("A","0"));ctx.fillStyle=rg;ctx.fillRect(0,0,W,H);};
    neb(180,330,520,"rgba(34,211,238,A)",0.16);
    neb(930,180,480,"rgba(255,94,138,A)",0.11);
    neb(540,760,560,"rgba(62,224,160,A)",0.10);
    neb(120,1180,420,"rgba(139,92,246,A)",0.13);
  }
  function stars(){
    const R=rng(20261218);
    for(let i=0;i<260;i++){
      const x=R()*W,y=R()*H, s=R();
      const r=s<0.75?0.9:s<0.94?1.5:2.1;
      const a=0.25+R()*0.6;
      ctx.fillStyle = R()<0.2 ? "rgba(148,247,228,"+a+")" : "rgba(232,246,255,"+a+")";
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
    }
    const flares=[[128,150],[952,118],[214,470],[880,520],[96,760],[990,860],[160,1060]];
    for(const [x,y] of flares){
      const L=26;
      for(const [dx,dy] of [[1,0],[0,1]]){
        const lg=ctx.createLinearGradient(x-dx*L,y-dy*L,x+dx*L,y+dy*L);
        lg.addColorStop(0,"rgba(190,240,255,0)");lg.addColorStop(0.5,"rgba(220,248,255,0.85)");lg.addColorStop(1,"rgba(190,240,255,0)");
        ctx.strokeStyle=lg;ctx.lineWidth=1.4;ctx.beginPath();ctx.moveTo(x-dx*L,y-dy*L);ctx.lineTo(x+dx*L,y+dy*L);ctx.stroke();
      }
      ctx.save();ctx.shadowColor="#bff3ff";ctx.shadowBlur=14;ctx.fillStyle="#ffffff";ctx.beginPath();ctx.arc(x,y,2.4,0,Math.PI*2);ctx.fill();ctx.restore();
    }
  }
  // radar semicircles behind header
  function radar(){
    ctx.save();
    const cx=540, cy=300;
    for(const [r,a] of [[250,0.16],[330,0.12],[410,0.08]]){
      ctx.strokeStyle="rgba(91,247,194,"+a+")";ctx.lineWidth=1.5;
      ctx.beginPath();ctx.arc(cx,cy,r,Math.PI*1.08,Math.PI*1.92);ctx.stroke();
    }
    ctx.strokeStyle="rgba(91,247,194,0.22)";ctx.lineWidth=1.5;
    for(let d=-80;d<=80;d+=10){
      const ang=-Math.PI/2 + d*Math.PI/180; const big=d%30===0;
      const r0=410, r1=410+(big?18:9);
      ctx.beginPath();ctx.moveTo(cx+Math.cos(ang)*r0,cy+Math.sin(ang)*r0);ctx.lineTo(cx+Math.cos(ang)*r1,cy+Math.sin(ang)*r1);ctx.stroke();
    }
    // sweep
    const sw=ctx.createLinearGradient(cx,cy,cx+300*Math.cos(-Math.PI*0.72),cy+300*Math.sin(-Math.PI*0.72));
    sw.addColorStop(0,"rgba(91,247,194,0)");sw.addColorStop(1,"rgba(91,247,194,0.25)");
    ctx.strokeStyle=sw;ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+410*Math.cos(-Math.PI*0.70),cy+410*Math.sin(-Math.PI*0.70));ctx.stroke();
    ctx.restore();
  }

  // ---------- earth ----------
  const EX=540;
  let EY=1900, ER=770; // top of earth at EY-ER
  const eTop=()=>EY-ER;
  function earth(){
    // outer atmosphere glow
    const ag=ctx.createRadialGradient(EX,EY,ER-10,EX,EY,ER+130);
    ag.addColorStop(0,"rgba(62,224,160,0.55)");ag.addColorStop(0.25,"rgba(34,211,238,0.28)");ag.addColorStop(1,"rgba(34,211,238,0)");
    ctx.fillStyle=ag;ctx.beginPath();ctx.arc(EX,EY,ER+130,0,Math.PI*2);ctx.fill();
    // body
    ctx.save();ctx.beginPath();ctx.arc(EX,EY,ER,0,Math.PI*2);ctx.clip();
    const bg=ctx.createRadialGradient(EX,EY-ER+60,40,EX,EY-ER+300,ER*1.1);
    bg.addColorStop(0,"#1b6f8f");bg.addColorStop(0.35,"#0d3f63");bg.addColorStop(1,"#061a33");
    ctx.fillStyle=bg;ctx.fillRect(EX-ER,EY-ER,ER*2,ER*2);
    // continents: geometric polygons, low opacity
    const cont=(pts: readonly (readonly [number, number])[],fill: string)=>{ctx.beginPath();pts.forEach(([x,y]: readonly [number, number], i: number)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fillStyle=fill;ctx.fill();};
    cont([[150,eTop()+110],[250,eTop()+65],[340,eTop()+85],[380,eTop()+130],[330,eTop()+170],[360,eTop()+220],[300,eTop()+250],[250,eTop()+200],[190,eTop()+190],[140,eTop()+150]],"rgba(62,224,160,0.30)");
    cont([[470,eTop()+38],[560,eTop()+20],[650,eTop()+42],[700,eTop()+70],[660,eTop()+100],[600,eTop()+92],[560,eTop()+120],[500,eTop()+102],[450,eTop()+70]],"rgba(91,247,194,0.28)");
    cont([[760,eTop()+80],[860,eTop()+60],[940,eTop()+105],[920,eTop()+160],[850,eTop()+180],[790,eTop()+150]],"rgba(62,224,160,0.28)");
    cont([[560,eTop()+150],[640,eTop()+138],[700,eTop()+170],[680,eTop()+230],[600,eTop()+240],[540,eTop()+200]],"rgba(34,211,238,0.16)");
    // latitude/longitude grid on globe
    ctx.strokeStyle="rgba(148,247,228,0.10)";ctx.lineWidth=1.2;
    for(let k=1;k<7;k++){const yy=EY-ER+k*70; ctx.beginPath();ctx.ellipse(EX,yy,Math.sqrt(Math.max(0,ER*ER-(yy-EY)*(yy-EY))),18,0,0,Math.PI*2);ctx.stroke();}
    for(let k=-3;k<=3;k++){ctx.beginPath();ctx.ellipse(EX,EY,Math.abs(k)*180+40,ER,0,Math.PI,Math.PI*2);ctx.stroke();}
    // night-side shading + limb darkening
    const sh=ctx.createLinearGradient(0,EY-ER,0,H);
    sh.addColorStop(0,"rgba(4,7,14,0)");sh.addColorStop(1,"rgba(4,7,14,0.75)");
    ctx.fillStyle=sh;ctx.fillRect(EX-ER,EY-ER,ER*2,ER*2);
    const limb=ctx.createRadialGradient(EX,EY,ER-60,EX,EY,ER);
    limb.addColorStop(0,"rgba(0,0,0,0)");limb.addColorStop(1,"rgba(3,6,12,0.6)");
    ctx.fillStyle=limb;ctx.fillRect(EX-ER,EY-ER,ER*2,ER*2);
    ctx.restore();
    // atmosphere rim
    ctx.save();ctx.shadowColor="#5bf7c2";ctx.shadowBlur=26;ctx.strokeStyle="rgba(120,255,215,0.95)";ctx.lineWidth=3.5;
    ctx.beginPath();ctx.arc(EX,EY,ER,Math.PI*1.12,Math.PI*1.88);ctx.stroke();ctx.restore();
    ctx.strokeStyle="rgba(34,211,238,0.6)";ctx.lineWidth=2;
    ctx.beginPath();ctx.arc(EX,EY,ER+16,Math.PI*1.16,Math.PI*1.84);ctx.stroke();
  }
  function orbits(){
    ctx.save();
    const orbs=[[ER+70,0.30],[ER+150,0.20]];
    for(const [r,a] of orbs){
      ctx.setLineDash([6,10]);ctx.strokeStyle="rgba(148,247,228,"+a+")";ctx.lineWidth=1.6;
      ctx.beginPath();ctx.arc(EX,EY,r,Math.PI*1.1,Math.PI*1.9);ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }
  function defenses(){
    ctx.save();
    const sats: [number, number][]=[[-31,ER+40],[31,ER+40],[-40,ER+86]];
    const pts=sats.map(([d,r]: readonly [number, number])=>{const a=-Math.PI/2+d*Math.PI/180;return [EX+Math.cos(a)*r, EY+Math.sin(a)*r];});
    const lasers: [number[], [number, number], string][]=[[pts[0],[-58,-96],"#ff5e8a"],[pts[1],[58,-96],"#fbbf24"]];
    for(const [p,[dx,dy],col] of lasers){
      const lg=ctx.createLinearGradient(p[0],p[1],p[0]+dx,p[1]+dy);
      lg.addColorStop(0,col);lg.addColorStop(1,"rgba(0,0,0,0)");
      ctx.save();ctx.shadowColor=col;ctx.shadowBlur=12;ctx.strokeStyle=lg;ctx.lineWidth=3;
      ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(p[0]+dx,p[1]+dy);ctx.stroke();ctx.restore();
      ctx.save();ctx.shadowColor=col;ctx.shadowBlur=10;ctx.fillStyle=col;
      ctx.translate(p[0]+dx,p[1]+dy);ctx.rotate(Math.PI/4);ctx.fillRect(-5,-5,10,10);ctx.restore();
    }
    for(const [x,y] of pts){
      ctx.save();ctx.shadowColor="#5bf7c2";ctx.shadowBlur=16;ctx.fillStyle="#eafff7";ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.fill();ctx.restore();
      ctx.strokeStyle="rgba(91,247,194,0.85)";ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(x,y,11,0,Math.PI*2);ctx.stroke();
    }
    ctx.restore();
  }
  function grid(){
    // perspective grid on the lower band, horizon at earth top area
    ctx.save();
    const hz=1130, vp=540;
    for(let i=-12;i<=12;i++){
      const xb=vp+i*110;
      const lg=ctx.createLinearGradient(0,hz,0,H);
      lg.addColorStop(0,"rgba(34,211,238,0)");lg.addColorStop(0.35,"rgba(34,211,238,0.22)");lg.addColorStop(1,"rgba(167,139,250,0.30)");
      ctx.strokeStyle=lg;ctx.lineWidth=1.3;
      ctx.beginPath();ctx.moveTo(vp+i*14,hz);ctx.lineTo(xb,H);ctx.stroke();
    }
    for(let k=1;k<=9;k++){
      const t=k/9; const y=hz+Math.pow(t,1.8)*(H-hz);
      ctx.strokeStyle="rgba(34,211,238,"+(0.05+0.22*t)+")";ctx.lineWidth=1.2;
      ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();
    }
    ctx.restore();
  }

  // ---------- frame ----------
  function frame(){
    ctx.save();
    chamfer(26,26,W-52,H-52,34);
    ctx.strokeStyle="rgba(62,224,160,0.55)";ctx.lineWidth=2;ctx.stroke();
    chamfer(38,38,W-76,H-76,26);
    ctx.strokeStyle="rgba(34,211,238,0.16)";ctx.lineWidth=1;ctx.stroke();
    // corner brackets
    const B=70, o=18;
    const corners=[[o,o,1,1],[W-o,o,-1,1],[o,H-o,1,-1],[W-o,H-o,-1,-1]];
    for(const [x,y,sx,sy] of corners){
      ctx.save();ctx.shadowColor=C.gold;ctx.shadowBlur=14;ctx.strokeStyle=C.gold;ctx.lineWidth=5;ctx.lineCap="square";
      ctx.beginPath();ctx.moveTo(x+sx*B,y);ctx.lineTo(x+sx*30,y);ctx.lineTo(x,y+sy*30);ctx.lineTo(x,y+sy*B);ctx.stroke();ctx.restore();
      ctx.fillStyle=C.mintHi;ctx.fillRect(x+sx*44-3,y+sy*44-3,6,6);
    }
    // side ticks
    ctx.fillStyle="rgba(91,247,194,0.55)";
    for(let y=300;y<=1050;y+=50){ctx.fillRect(26,y,8,2);ctx.fillRect(W-34,y,8,2);}
    ctx.restore();
  }
  function scanlines(){
    ctx.save();ctx.fillStyle="rgba(0,0,0,0.06)";
    for(let y=0;y<H;y+=4)ctx.fillRect(0,y,W,1.5);
    // vignette
    const v=ctx.createRadialGradient(W/2,H/2,H*0.35,W/2,H/2,H*0.78);
    v.addColorStop(0,"rgba(0,0,0,0)");v.addColorStop(1,"rgba(0,0,0,0.45)");
    ctx.fillStyle=v;ctx.fillRect(0,0,W,H);
    ctx.restore();
  }

  // ---------- header ----------
  function header(){
    // badge DIFENDI LA TERRA
    const t = SUBTITLE ? "DIFENDI LA TERRA · " + SUBTITLE : "DIFENDI LA TERRA"; const tw=measure(t,"bold",24,5);
    const bw=tw+64, bh=46, bx=W/2-bw/2, by=64;
    ctx.save();chamfer(bx,by,bw,bh,12);ctx.fillStyle="rgba(255,94,138,0.10)";ctx.fill();
    ctx.shadowColor=C.pink;ctx.shadowBlur=14;ctx.strokeStyle=C.pink;ctx.lineWidth=2;ctx.stroke();ctx.restore();
    text(t,W/2+2.5,by+bh/2+1,{s:24,ls:5,a:"center",b:"middle",fill:C.pink,glow:"rgba(255,94,138,0.8)",blur:12});
    // EARTHTRIP
    const g=ctx.createLinearGradient(0,130,0,232);
    g.addColorStop(0,C.goldHi);g.addColorStop(0.5,C.gold);g.addColorStop(1,C.amber);
    ctx.save();ctx.shadowColor="rgba(0,0,0,0.8)";ctx.shadowBlur=0;ctx.shadowOffsetY=6;
    text("EARTHTRIP",W/2+5,232,{s:104,ls:10,a:"center",fill:g,glow:"rgba(251,191,36,0.55)",blur:30});
    ctx.restore();
    // HIGH SCORES + rules
    const hs="HIGH SCORES"; const hw=measure(hs,"bold",40,12);
    text(hs,W/2+6,300,{s:40,ls:12,a:"center",fill:C.mintHi,glow:"rgba(91,247,194,0.8)",blur:18});
    const gap=28, x1=W/2+6-hw/2-gap, x2=W/2+6+hw/2+gap;
    for(const [a,b,dir] of [[x1-190,x1,-1],[x2,x2+190,1]]){
      const lg=ctx.createLinearGradient(a,0,b,0);
      if(dir<0){lg.addColorStop(0,"rgba(91,247,194,0)");lg.addColorStop(1,"rgba(91,247,194,0.9)");}
      else{lg.addColorStop(0,"rgba(91,247,194,0.9)");lg.addColorStop(1,"rgba(91,247,194,0)");}
      ctx.strokeStyle=lg;ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(a,287);ctx.lineTo(b,287);ctx.stroke();
      // small square end
      ctx.fillStyle=C.mintHi;const sx=dir<0?b:a;ctx.fillRect(sx-5,282,10,10);
    }
  }

  // ---------- trophy ----------
  function trophy(cx: number, cy: number, s: number){
    // pixel-ish geometric trophy, s = scale
    ctx.save();ctx.translate(cx,cy);ctx.scale(s,s);
    const gold=ctx.createLinearGradient(0,-60,0,70);gold.addColorStop(0,"#fff3b0");gold.addColorStop(0.5,"#fbbf24");gold.addColorStop(1,"#d97706");
    ctx.shadowColor="rgba(251,191,36,0.8)";ctx.shadowBlur=22;
    // handles
    ctx.lineWidth=9;ctx.strokeStyle="#fbbf24";
    ctx.beginPath();ctx.moveTo(-44,-44);ctx.lineTo(-70,-44);ctx.lineTo(-70,-14);ctx.lineTo(-46,-2);ctx.stroke();
    ctx.beginPath();ctx.moveTo(44,-44);ctx.lineTo(70,-44);ctx.lineTo(70,-14);ctx.lineTo(46,-2);ctx.stroke();
    // cup
    ctx.beginPath();ctx.moveTo(-48,-58);ctx.lineTo(48,-58);ctx.lineTo(44,-8);ctx.lineTo(26,16);ctx.lineTo(-26,16);ctx.lineTo(-44,-8);ctx.closePath();
    ctx.fillStyle=gold;ctx.fill();
    ctx.shadowBlur=0;
    ctx.strokeStyle="#fff7cf";ctx.lineWidth=3;ctx.stroke();
    // star on cup
    ctx.fillStyle="#7a3e00";star(0,-24,17,7.5);
    // stem + base
    ctx.fillStyle=gold;ctx.fillRect(-8,16,16,22);
    ctx.fillRect(-30,38,60,10);ctx.fillRect(-40,48,80,14);
    ctx.fillStyle="rgba(255,255,255,0.35)";ctx.fillRect(-38,-52,8,40);
    ctx.restore();
  }
  function star(cx: number,cy: number,R: number,r: number){ctx.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5;const rr2=i%2?r:R;const x=cx+Math.cos(a)*rr2,y=cy+Math.sin(a)*rr2;if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);}ctx.closePath();ctx.fill();}

  // ---------- hero ----------
  function hero(top: number, h: number){
    const e: Row = DATA[0] ?? { n: "", s: 0, w: 0 };
    const x=76, w=W-152, y=top;
    ctx.save();
    chamfer(x,y,w,h,26);
    const bg=ctx.createLinearGradient(x,y,x+w,y+h);
    bg.addColorStop(0,"rgba(40,30,8,0.92)");bg.addColorStop(0.5,"rgba(14,16,26,0.92)");bg.addColorStop(1,"rgba(30,22,6,0.92)");
    ctx.fillStyle=bg;ctx.fill();
    const gg=ctx.createRadialGradient(x+w*0.72,y+h*0.5,10,x+w*0.72,y+h*0.5,w*0.55);
    gg.addColorStop(0,"rgba(251,191,36,0.20)");gg.addColorStop(1,"rgba(251,191,36,0)");
    ctx.fillStyle=gg;ctx.fill();
    ctx.shadowColor="rgba(251,191,36,0.75)";ctx.shadowBlur=28;ctx.strokeStyle=C.gold;ctx.lineWidth=3.5;ctx.stroke();
    ctx.restore();
    // inner hairline
    chamfer(x+10,y+10,w-20,h-20,18);ctx.strokeStyle="rgba(255,243,176,0.18)";ctx.lineWidth=1;ctx.stroke();
    // corner ticks gold
    ctx.fillStyle=C.goldHi;
    const cy0=y+h/2;

    // trophy medallion
    const mx=x+128, mr=Math.min(86,h*0.36);
    ctx.save();ctx.beginPath();ctx.arc(mx,cy0,mr,0,Math.PI*2);
    const mg=ctx.createRadialGradient(mx,cy0-mr*0.3,5,mx,cy0,mr);mg.addColorStop(0,"rgba(251,191,36,0.28)");mg.addColorStop(1,"rgba(251,191,36,0.05)");
    ctx.fillStyle=mg;ctx.fill();ctx.strokeStyle="rgba(251,191,36,0.8)";ctx.lineWidth=2.5;ctx.stroke();ctx.restore();
    trophy(mx,cy0+4,mr/100);

    const tx=x+250;
    if (!DATA.length) {
      text("NESSUN RECORD ANCORA", tx, y + h * 0.5, { s: Math.round(44 * (h / 280)), ls: 4, fill: C.goldHi, b: "middle", glow: "rgba(251,191,36,0.5)", blur: 10 });
      return;
    }
    const k=h/280; // scale factor
    const nameSize=Math.round(92*k);
    // tag
    text("RECORD #1 · CAMPIONE",tx,y+h*0.22,{s:Math.round(26*Math.min(1,k+0.1)),ls:4,fill:C.goldHi,b:"middle",glow:"rgba(251,191,36,0.5)",blur:8});
    // name
    text(e.n,tx,y+h*0.60,{s:nameSize,ls:6,fill:"#ffffff",b:"middle",glow:"rgba(255,255,255,0.35)",blur:10});
    // score right-aligned
    const right=x+w-44;
    const onda="ONDA "+e.w;
    // onda badge top right
    const ow=measure(onda,"bold",26,3)+40, oh=48;
    ctx.save();chamfer(right-ow,y+h*0.22-oh/2,ow,oh,10);ctx.fillStyle="rgba(251,191,36,0.16)";ctx.fill();ctx.strokeStyle=C.gold;ctx.lineWidth=2;ctx.stroke();ctx.restore();
    text(onda,right-ow/2+1.5,y+h*0.22+1,{s:26,ls:3,a:"center",b:"middle",fill:C.goldHi});
    // score
    const sc=fmt(e.s);
    const ptw=measure("PT","bold",34,2);
    let sSize=Math.round(124*k);
    const nameEnd=tx+measure(e.n,"bold",nameSize,6);
    const avail=right-ptw-18-nameEnd-36;
    while(sSize>56 && measure(sc,"bold",sSize,0)>avail+16) sSize-=2;
      const sg=ctx.createLinearGradient(0,y+h*0.45,0,y+h*0.85);sg.addColorStop(0,C.goldHi);sg.addColorStop(0.55,C.gold);sg.addColorStop(1,C.amber);
    text("PT",right,y+h*0.66+sSize*0.26,{s:34,ls:2,a:"right",fill:C.gold});
    text(sc,right-ptw-18,y+h*0.66+sSize*0.34,{s:sSize,a:"right",fill:sg,glow:"rgba(251,191,36,0.6)",blur:26});
  }

  // ---------- rows ----------
  const RANK_COL: Record<number, string> = {1:C.gold,2:C.silver,3:C.bronze};
  function row(x: number,y: number,w: number,h: number,i: number,e: Row,compact: boolean){
    const rank=i+1;
    const acc=RANK_COL[rank]||"#7dd3fc";
    ctx.save();
    chamfer(x,y,w,h,compact?10:16);
    const bg=ctx.createLinearGradient(x,y,x+w,y);
    bg.addColorStop(0,"rgba(8,14,28,0.88)");bg.addColorStop(1,"rgba(6,10,20,0.80)");
    ctx.fillStyle=bg;ctx.fill();
    ctx.strokeStyle=rank<=3?acc.replace(")",""):"rgba(125,211,252,0.35)";
    ctx.globalAlpha=rank<=3?0.55:1;
    ctx.lineWidth=2;ctx.stroke();ctx.globalAlpha=1;
    // left accent stripe
    ctx.fillStyle=acc;ctx.save();chamfer(x,y,w,h,compact?10:16);ctx.clip();ctx.globalAlpha=0.95;ctx.fillRect(x,y,compact?6:8,h);ctx.restore();
    ctx.restore();
    const mid=y+h/2;
    const fs = compact? Math.round(h*0.42) : Math.round(h*0.40);
    // rank
    const rx=x+(compact?22:30);
    text(String(rank).padStart(2,"0"),rx,mid+1,{s:fs,fill:acc,b:"middle",glow:rank<=3?acc:"none",blur:10});
    const nx=x+(compact?78:112);
    text(e.n,nx,mid+1,{s:Math.round(fs*1.08),ls:2,fill:"#f2fbff",b:"middle"});
    // wave badge right (si allarga per ondate a 3–4 cifre)
    const wv="W"+e.w;
    const wfs0=Math.round(fs*0.72);
    const bw=Math.max(compact?58:76, Math.ceil(measure(wv,"bold",wfs0,0))+ (compact?16:22)), bh=Math.round(h*(compact?0.56:0.52));
    const bx=x+w-(compact?12:20)-bw;
    ctx.save();rr(bx,mid-bh/2,bw,bh,8);ctx.fillStyle="rgba(91,247,194,0.08)";ctx.fill();ctx.strokeStyle="rgba(91,247,194,0.45)";ctx.lineWidth=1.5;ctx.stroke();ctx.restore();
    text(wv,bx+bw/2,mid+1,{s:wfs0,a:"center",b:"middle",fill:C.mintHi});
    // score: riduce il corpo se il punteggio è lungo (fino a 999.999.999) senza toccare la sigla
    const sx=bx-(compact?14:24);
    const scTxt=fmt(e.s);
    const nameEnd=nx+measure(e.n,"bold",Math.round(fs*1.08),2);
    const barX0=x+(compact?170:250);
    const gapNS=compact?14:24;
    let sfs=fs;
    // spazio minimo riservato: nessuno per la barra se il punteggio è lungo
    while(sfs>16 && measure(scTxt,"bold",sfs,0) > sx-nameEnd-gapNS) sfs-=1;
    text(scTxt,sx,mid+1,{s:sfs,a:"right",b:"middle",fill:acc,glow:rank<=3?acc:"none",blur:8});
    // energy bar
    const maxS=DATA[0].s||1;
    const barX = Math.max(barX0, nameEnd + gapNS);
    const barEnd = sx - measure(scTxt,"bold",sfs,0) - (compact?18:34);
    const bwTot = barEnd-barX;
    if(bwTot>40){
      const bh2=compact?8:12;
      rr(barX,mid-bh2/2,bwTot,bh2,bh2/2);ctx.fillStyle="rgba(255,255,255,0.07)";ctx.fill();
      const fw=Math.max(bh2,bwTot*Math.min(1,e.s/maxS));
      const fg=ctx.createLinearGradient(barX,0,barX+fw,0);fg.addColorStop(0,acc);fg.addColorStop(1,"rgba(255,255,255,0.85)");
      ctx.save();ctx.shadowColor=acc;ctx.shadowBlur=10;rr(barX,mid-bh2/2,fw,bh2,bh2/2);ctx.fillStyle=fg;ctx.globalAlpha=0.9;ctx.fill();ctx.restore();
      // segments
      ctx.save();rr(barX,mid-bh2/2,bwTot,bh2,bh2/2);ctx.clip();ctx.fillStyle="rgba(4,7,14,0.55)";
      for(let sxp=barX+bh2;sxp<barX+bwTot;sxp+= (compact?14:18)) ctx.fillRect(sxp,mid-bh2/2,2,bh2);
      ctx.restore();
    }
  }

  function leaderboard(top: number, bottom: number){
    const n=DATA.length;
    const rest=DATA.slice(1);
    const x=76, w=W-152;
    if(n<=5){
      const m=rest.length; if(!m) return;
      const gap = n<=4?22:16;
      const avail=bottom-top;
      const rh=Math.min(n<=4?104:92,(avail-gap*(m-1))/m);
        let y=top;
      rest.forEach((e: Row,j: number)=>{row(x,y,w,rh,j+1,e,false);y+=rh+gap;});
    } else {
      // two columns
      const colGap=20, cw=(w-colGap)/2;
      const perCol=Math.ceil(rest.length/2);
      const gap=12;
      const avail=bottom-top;
      const rh=Math.min(78,(avail-gap*(perCol-1))/perCol);
        const y0=top;
      rest.forEach((e: Row,j: number)=>{
        const col=Math.floor(j/perCol), r=j%perCol;
        row(x+col*(cw+colGap), y0+r*(rh+gap), cw, rh, j+1, e, true);
      });
    }
  }

  function footer(y: number){
    const a="SFIDAMI SU", b="teo2810.github.io/EarthTrip";
    const aw=measure(a,"bold",26,4), bw=measure(b,"bold",28,1);
    const pw=aw+bw+34+80, ph=68, px=W/2-pw/2;
    ctx.save();chamfer(px,y,pw,ph,16);
    ctx.fillStyle="rgba(4,10,20,0.86)";ctx.fill();
    ctx.shadowColor="rgba(91,247,194,0.6)";ctx.shadowBlur=16;ctx.strokeStyle=C.mintHi;ctx.lineWidth=2;ctx.stroke();ctx.restore();
    const sx=px+40;
    text(a,sx,y+ph/2+1,{s:26,ls:4,b:"middle",fill:C.gold});
    text(b,sx+aw+34,y+ph/2+1,{s:28,ls:1,b:"middle",fill:"#eafff7"});
  }

  function draw(){
    const n=DATA.length;
    // Orizzonte rialzato solo con 0–1 record (nessuna riga): con 2–3 record le righe finirebbero sopra la Terra
    if(n<=1){ ER=860; EY=860+ER-40; }
    background();stars();radar();grid();earth();orbits();
    header();
    // 0–1 record: Hero centrata verticalmente tra l'header e l'orizzonte terrestre (nessuno spazio vuoto spezzato)
    const heroTop = n<=1 ? 420 : n<=5 ? 340 : 330;
    const heroH = n<=5 ? 280 : 236;
    hero(heroTop, heroH);
    const listTop = heroTop+heroH+ (n<=5?30:22);
    const footY = 1218;
    leaderboard(listTop, footY-34);
    defenses();
    footer(footY);
    frame();
    scanlines();
  }
  draw();
}

export async function renderLeaderboardPng(rows: readonly SharedEntry[], subtitle = ""): Promise<Blob> {
  const canvas = document.createElement("canvas");
  drawLeaderboardPng(canvas, rows, subtitle);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob || blob.size === 0) throw new Error("PNG vuoto");
  return blob;
}
