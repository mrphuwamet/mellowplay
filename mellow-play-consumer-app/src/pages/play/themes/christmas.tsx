import React from 'react';
import type { DrawTheme, GiftPalette } from './types';
import { christmasSongs } from './christmasSongs';
import modelUrl from '../../../assets/play/christmas.glb?url';
import atlasUrl from '../../../assets/play/christmas-atlas.png';

const PALETTES: GiftPalette[] = [
  { box: ['#e63946', '#a4161a'], ribbon: ['#ffe27a', '#e0a800'] },
  { box: ['#2a9d5c', '#14633a'], ribbon: ['#ff6b6b', '#c1121f'] },
  { box: ['#4895ef', '#2457b5'], ribbon: ['#f1f5f9', '#b8c4d6'] },
  { box: ['#9d6bff', '#5e3bb8'], ribbon: ['#ff9ec7', '#e0558f'] },
  { box: ['#ff9f43', '#d9640f'], ribbon: ['#7ae7d4', '#1fa890'] },
  { box: ['#f8fafc', '#c9d3e0'], ribbon: ['#e63946', '#a4161a'] },
];

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Drawn once per palette into an offscreen sprite; never repainted per frame. */
function paintGift(ctx: CanvasRenderingContext2D, S: number, p: GiftPalette) {
  ctx.clearRect(0, 0, S, S);

  // soft ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(S * 0.5, S * 0.93, S * 0.34, S * 0.04, 0, 0, Math.PI * 2);
  ctx.fill();

  const boxGrad = ctx.createLinearGradient(0, S * 0.32, 0, S * 0.9);
  boxGrad.addColorStop(0, p.box[0]);
  boxGrad.addColorStop(1, p.box[1]);

  // body
  ctx.fillStyle = boxGrad;
  roundRect(ctx, S * 0.14, S * 0.44, S * 0.72, S * 0.46, S * 0.05);
  ctx.fill();
  // lid
  roundRect(ctx, S * 0.08, S * 0.33, S * 0.84, S * 0.17, S * 0.045);
  ctx.fill();
  // lid shade line
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(S * 0.14, S * 0.5, S * 0.72, S * 0.018);

  // ribbon strip
  const rib = ctx.createLinearGradient(0, 0, 0, S);
  rib.addColorStop(0, p.ribbon[0]);
  rib.addColorStop(1, p.ribbon[1]);
  ctx.fillStyle = rib;
  ctx.fillRect(S * 0.44, S * 0.33, S * 0.12, S * 0.57);

  // bow loops
  ctx.strokeStyle = p.ribbon[1];
  ctx.lineWidth = S * 0.022;
  ctx.fillStyle = rib;
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(S * 0.5 + dir * S * 0.13, S * 0.27);
    ctx.rotate(dir * 0.55);
    ctx.beginPath();
    ctx.ellipse(0, 0, S * 0.14, S * 0.085, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(S * 0.5, S * 0.3, S * 0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // highlight
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  roundRect(ctx, S * 0.17, S * 0.54, S * 0.07, S * 0.3, S * 0.03);
  ctx.fill();
}

const Santa: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 200 220" className={className} aria-hidden="true">
    {/* shoulders + fur collar */}
    <path d="M14 220 Q18 148 100 144 Q182 148 186 220 Z" fill="#d62828" />
    <ellipse cx="100" cy="150" rx="64" ry="15" fill="#fff" />
    {/* head */}
    <circle cx="100" cy="100" r="44" fill="#ffd9b8" />
    {/* beard */}
    <path d="M54 100 Q54 172 100 180 Q146 172 146 100 Q126 130 100 128 Q74 130 54 100 Z" fill="#fff" />
    <path d="M54 100 Q54 172 100 180 Q146 172 146 100" fill="none" stroke="#e3e8f2" strokeWidth="3" />
    {/* cheeks, nose */}
    <circle cx="70" cy="106" r="8" fill="#ff8fa3" opacity="0.5" />
    <circle cx="130" cy="106" r="8" fill="#ff8fa3" opacity="0.5" />
    <circle cx="100" cy="108" r="7.5" fill="#f4a98c" />
    {/* eyes + brows */}
    <g className="santa-eyes">
      <circle cx="84" cy="93" r="4.8" fill="#2b2d42" />
      <circle cx="116" cy="93" r="4.8" fill="#2b2d42" />
      <circle cx="85.6" cy="91.4" r="1.5" fill="#fff" />
      <circle cx="117.6" cy="91.4" r="1.5" fill="#fff" />
    </g>
    <path d="M74 82 Q84 75 94 82" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
    <path d="M106 82 Q116 75 126 82" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
    {/* mouth + moustache */}
    <path d="M91 130 Q100 140 109 130 Q100 134 91 130 Z" fill="#b5333f" />
    <ellipse cx="86" cy="119" rx="18" ry="10" fill="#fff" stroke="#e3e8f2" strokeWidth="2" transform="rotate(14 86 119)" />
    <ellipse cx="114" cy="119" rx="18" ry="10" fill="#fff" stroke="#e3e8f2" strokeWidth="2" transform="rotate(-14 114 119)" />
    {/* hat */}
    <path d="M54 80 Q56 26 106 22 Q146 20 172 54 Q150 46 148 80 Z" fill="#d62828" />
    <path d="M70 60 Q90 36 120 34" fill="none" stroke="#f25c5c" strokeWidth="5" strokeLinecap="round" opacity="0.6" />
    <rect x="46" y="68" width="108" height="26" rx="13" fill="#fff" />
    <circle cx="172" cy="55" r="13" fill="#fff" />
  </svg>
);

const Backdrop: React.FC = () => (
  <>
    {/* moon glow */}
    <div style={{ position: 'absolute', top: '6%', right: '10%', width: 90, height: 90, borderRadius: '50%',
      background: 'radial-gradient(circle,#fffbe6 0%,rgba(255,244,200,0.55) 40%,rgba(255,244,200,0) 70%)' }} />
    {/* snowy hills */}
    <div style={{ position: 'absolute', left: '-20%', right: '-20%', bottom: '-14%', height: '30%', borderRadius: '50%',
      background: 'linear-gradient(180deg,#ffffff,#dfe9f7)' }} />
    <div style={{ position: 'absolute', left: '30%', right: '-40%', bottom: '-18%', height: '26%', borderRadius: '50%',
      background: 'linear-gradient(180deg,#f4f8ff,#cfdcf0)' }} />
  </>
);

export const christmasTheme: DrawTheme = {
  key: 'christmas',
  background: 'linear-gradient(180deg,#0b1d4a 0%,#1c2f72 40%,#5a3f8e 74%,#e7b4a6 100%)',
  Backdrop,
  snowColor: '#ffffff',
  sparkleColors: ['#fff6c2', '#ffe27a', '#ffffff', '#bfe3ff'],
  burst: {
    standard: ['#fff6c2', '#ffe27a', '#ffffff', '#ffd1e8'],
    special: ['#ffe27a', '#ffb703', '#ffffff', '#ff6b6b', '#7ae7d4'],
    confetti: ['#e63946', '#ffe27a', '#2a9d5c', '#4895ef', '#ff9ec7', '#ffffff'],
  },
  palettes: PALETTES,
  paintGift,
  Character: Santa,
  audio: { songs: christmasSongs },
  stage3d: {
    modelUrl,
    atlasUrl,
    gifts: ['gift_1', 'gift_2', 'gift_3', 'gift_4', 'gift_5', 'gift_6'],
    // Santa stands in the lower-left corner, a snowman answers on the right,
    // and two trees sit far back on the hills.
    character: { name: 'santa', x: 0.11, feet: 0.985, height: 0.34, z: 1.2, rotY: 0.45 },
    props: [
      { name: 'snowman', x: 0.9, feet: 0.975, height: 0.24, z: 0.6, rotY: -0.45 },
      { name: 'tree', x: 0.045, feet: 0.9, height: 0.52, z: -4, rotY: 0.3 },
      { name: 'tree', x: 0.955, feet: 0.9, height: 0.44, z: -5, rotY: -0.5 },
    ],
    light: { sky: 0xe4efff, ground: 0xa27bc8, key: 0xfff3d9, rim: 0x9fc0ff },
    flyer: { body: 'sleigh', pullers: ['reindeer', 'reindeer'], height: 0.19, y: 0.21, z: -1.2, seconds: 10 },
    auraColors: ['#ffd25a', '#ff7aa8', '#6fd8ff', '#8dffa0', '#c58bff', '#ff9a4d'],
  },
  text: {
    th: {
      title: 'จับรางวัลกับซานต้า',
      subtitle: 'โฮ่ โฮ่ โฮ่! มาเลือกของขวัญกันเถอะ',
      pickCategory: 'เลือกกลุ่มรางวัล',
      categoryUnavailable: 'รางวัลหมดแล้ว',
      nicknameLabel: 'ชื่อเล่น (ไม่ใส่ก็ได้)',
      pickGift: 'แตะกล่องของขวัญที่ชอบเลย!',
      openGift: 'เปิดกล่องของขวัญ',
      opening: 'กำลังเปิด...',
      congrats: 'ยินดีด้วย! คุณได้รับ',
      special: 'รางวัลพิเศษ!',
      again: 'จับอีกครั้ง',
      changeCategory: 'เปลี่ยนหมวด',
      finish: 'เสร็จสิ้น',
      allClaimed: 'รางวัลในหมวดนี้ถูกรับไปหมดแล้ว',
      pinTitle: 'ใส่รหัสเข้าร่วม',
      enter: 'เข้าร่วม',
      closed: 'กิจกรรมนี้ปิดแล้วหรือลิงก์ไม่ถูกต้อง',
      expired: 'หมดเวลาการเข้าร่วม กรุณาเปิดลิงก์ใหม่',
      retryNetwork: 'สัญญาณช้า ลองอีกครั้งนะ (ไม่เสียสิทธิ์)',
      thanks: 'ขอบคุณที่ร่วมสนุก!',
      installTitle: 'เล่นแบบเต็มจอบน iPad',
      installBody: 'แตะปุ่มแชร์ (สี่เหลี่ยมมีลูกศรขึ้น) แล้วเลือก "เพิ่มลงในหน้าจอโฮม" จากนั้นเปิดจากไอคอนที่หน้าโฮม',
      fullscreen: 'เต็มจอ',
      dismiss: 'ปิด',
      soundMusic: 'ดนตรีประกอบ',
      soundEffects: 'เสียงเอฟเฟกต์',
      changeBox: 'เปลี่ยนกล่อง',
      changeBoxHint: 'แตะย้ำๆ ที่กล่องเพื่อเปิด หรือกดปุ่มด้านล่างเพื่อเปลี่ยนกล่อง',
      pinWrong: 'รหัสไม่ถูกต้อง',
      pinTooMany: 'ลองผิดหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่',
      retry: 'ลองใหม่',
      genericError: 'เกิดข้อผิดพลาด กรุณาลองอีกครั้ง',
      testModeBadge: 'โหมดทดสอบ · ไม่หักสต็อก',
      testModeResult: 'ผลทดสอบ (ไม่หักสต็อก)',
    },
    en: {
      title: 'Prize Draw with Santa',
      subtitle: 'Ho ho ho! Pick a present!',
      pickCategory: 'Choose a prize group',
      categoryUnavailable: 'All prizes claimed',
      nicknameLabel: 'Nickname (optional)',
      pickGift: 'Tap a present you like!',
      openGift: 'Open the present',
      opening: 'Opening...',
      congrats: 'Congratulations! You got',
      special: 'Special Prize!',
      again: 'Draw again',
      changeCategory: 'Change group',
      finish: 'Finish',
      allClaimed: 'All prizes in this group have been claimed',
      pinTitle: 'Enter the access code',
      enter: 'Enter',
      closed: 'This event is closed or the link is invalid',
      expired: 'Your session has ended. Please open the link again',
      retryNetwork: "Slow connection. Try again (you won't lose your turn)",
      thanks: 'Thanks for playing!',
      installTitle: 'Play full screen on iPad',
      installBody: 'Tap the Share button (the square with an up arrow), choose "Add to Home Screen", then open the game from the icon on your home screen.',
      fullscreen: 'Full screen',
      dismiss: 'Close',
      soundMusic: 'Music',
      soundEffects: 'Sound effects',
      changeBox: 'Change present',
      changeBoxHint: 'Tap the present repeatedly to open it, or press below to pick a different one.',
      pinWrong: 'Incorrect code',
      pinTooMany: 'Too many attempts. Please wait a moment and try again.',
      retry: 'Try again',
      genericError: 'Something went wrong. Please try again.',
      testModeBadge: 'Test Mode · Stock not affected',
      testModeResult: 'Test Result (No stock deducted)',
    },
  },
};
