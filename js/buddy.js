// ক্লাস-সাথী: original little mascots drawn in SVG (no images to load). Collected by joining live classes, they level up with class time.
import { raw } from './lib.js';

export const BUDDIES = {
  tuntuni: { name: 'টুনটুনি', mood: 'হাসিখুশি', color: '#ffd23f', dark: '#e0a800', quote: 'একটু একটু করে শিখলেই বড় হওয়া যায়!' },
  meghla: { name: 'মেঘলা', mood: 'স্বপ্নালু', color: '#8ecae6', dark: '#4a9cc4', quote: 'মাথায় মেঘ জমলে প্রশ্ন করে ফেলো, বৃষ্টি হবে বুদ্ধির!' },
  jonaki: { name: 'জোনাকি', mood: 'আলোকিত', color: '#3b3b58', dark: '#23233a', quote: 'অন্ধকার কঠিন অঙ্কও একদিন আলো হয়ে যায়।' },
  dhiro: { name: 'ধীরু', mood: 'শান্ত', color: '#7bc67b', dark: '#4e9d4e', quote: 'ধীরে হলেও থামা যাবে না, ঠিক পৌঁছাবে।' },
  pechu: { name: 'প্যাঁচু', mood: 'জ্ঞানী', color: '#c49a6c', dark: '#8f6a3f', quote: 'যে প্রশ্ন করে, সে-ই সবচেয়ে বেশি জানে।' },
  rongon: { name: 'রঙন', mood: 'চটপটে', color: '#ff9f55', dark: '#e07a1f', quote: 'ভুল করলে ভয় নেই, ভুল থেকেই রং ছড়ায়!' },
  tara: { name: 'তারা', mood: 'ঝলমলে', color: '#ffe066', dark: '#f0b400', quote: 'প্রতিদিনের ক্লাস, একেকটা নতুন তারা।' },
  boipoka: { name: 'বইপোকা', mood: 'পড়ুয়া', color: '#f4a7c0', dark: '#d8728f', quote: 'আজ এক পাতা বেশি পড়ো, কাল এক ধাপ এগিয়ে থাকো।' },
};
export const BUDDY_KEYS = Object.keys(BUDDIES);
export const levelOf = (sec) => Math.min(10, 1 + Math.floor((sec || 0) / 1800));         // একটি স্তর = ৩০ মিনিট ক্লাস
export const levelProgress = (sec) => (levelOf(sec) >= 10 ? 1 : ((sec || 0) % 1800) / 1800);

// Each character = body shape + one feature, all sharing the same friendly face.
const SHAPES = {
  tuntuni: (c, d) => `<ellipse cx="50" cy="56" rx="30" ry="27" fill="${c}"/><path d="M44 29 q6 -14 12 0 q-6 -4 -12 0z" fill="${d}"/><path d="M78 58 l14 -4 l-4 12z" fill="${d}"/><ellipse cx="30" cy="62" rx="9" ry="14" fill="${d}" opacity=".55"/>`,
  meghla: (c, d) => `<circle cx="32" cy="58" r="18" fill="${c}"/><circle cx="52" cy="46" r="24" fill="${c}"/><circle cx="72" cy="58" r="18" fill="${c}"/><rect x="26" y="56" width="52" height="20" rx="10" fill="${c}"/><path d="M40 82 l-3 8 M52 84 l-3 8 M64 82 l-3 8" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`,
  jonaki: (c, d) => `<circle cx="50" cy="50" r="38" fill="#ffe96b" opacity=".25"/><ellipse cx="50" cy="52" rx="26" ry="28" fill="${c}"/><ellipse cx="50" cy="76" rx="14" ry="10" fill="#ffe96b"/><path d="M42 24 q-6 -12 -14 -12 M58 24 q6 -12 14 -12" stroke="${d}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  dhiro: (c, d) => `<ellipse cx="50" cy="52" rx="34" ry="28" fill="${d}"/><path d="M34 46 h12 v10 h-12z M54 46 h12 v10 h-12z M44 34 h12 v8 h-12z" fill="${c}" opacity=".55"/><ellipse cx="50" cy="66" rx="26" ry="16" fill="${c}"/><rect x="26" y="78" width="12" height="9" rx="4" fill="${d}"/><rect x="62" y="78" width="12" height="9" rx="4" fill="${d}"/>`,
  pechu: (c, d) => `<ellipse cx="50" cy="56" rx="29" ry="32" fill="${c}"/><path d="M26 34 l8 -14 l8 12z M74 34 l-8 -14 l-8 12z" fill="${d}"/><ellipse cx="50" cy="72" rx="15" ry="13" fill="#f3e2c7"/><path d="M44 66 q6 4 12 0 M42 72 q8 5 16 0" stroke="${d}" stroke-width="2" fill="none"/>`,
  rongon: (c, d) => `<path d="M22 40 l6 -22 l16 16z M78 40 l-6 -22 l-16 16z" fill="${d}"/><ellipse cx="50" cy="56" rx="31" ry="28" fill="${c}"/><path d="M26 64 q24 24 48 0 q-6 18 -24 18 q-18 0 -24 -18z" fill="#fff4e6"/><path d="M82 70 q14 -4 10 -22 q-2 14 -14 16z" fill="${d}"/>`,
  tara: (c, d) => `<path d="M50 8 l11 26 l28 3 l-21 19 l6 28 l-24 -14 l-24 14 l6 -28 l-21 -19 l28 -3z" fill="${c}" stroke="${d}" stroke-width="3" stroke-linejoin="round"/>`,
  boipoka: (c, d) => `<circle cx="22" cy="68" r="11" fill="${c}"/><circle cx="38" cy="58" r="13" fill="${c}"/><circle cx="56" cy="52" r="15" fill="${c}"/><circle cx="76" cy="46" r="17" fill="${c}"/><path d="M76 30 q-3 -14 -12 -16 M82 30 q3 -14 12 -16" stroke="${d}" stroke-width="3" fill="none" stroke-linecap="round"/><rect x="52" y="72" width="24" height="16" rx="2" fill="#fff" stroke="${d}" stroke-width="2"/><path d="M64 72 v16" stroke="${d}" stroke-width="2"/>`,
};
// face centre per character (so the eyes sit on the body)
const FACE = { tuntuni: [52, 52], meghla: [52, 58], jonaki: [50, 50], dhiro: [50, 62], pechu: [50, 50], rongon: [50, 52], tara: [50, 50], boipoka: [76, 46] };

export function buddySvg(key, size = 64) {
  const b = BUDDIES[key]; if (!b) return '';
  const [fx, fy] = FACE[key];
  const eye = key === 'jonaki' ? '#fff' : '#2b2b3a';
  return `<svg class="bd-svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${b.name}">${SHAPES[key](b.color, b.dark)}`
    + `<circle cx="${fx - 9}" cy="${fy - 2}" r="3.6" fill="${eye}"/><circle cx="${fx + 9}" cy="${fy - 2}" r="3.6" fill="${eye}"/>`
    + `<path d="M${fx - 6} ${fy + 6} q6 6 12 0" stroke="${eye}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`
    + `<circle cx="${fx - 15}" cy="${fy + 4}" r="3" fill="#ff8a8a" opacity=".5"/><circle cx="${fx + 15}" cy="${fy + 4}" r="3" fill="#ff8a8a" opacity=".5"/></svg>`;
}
// the SVG is built only from the hard-coded table above, so it is safe to insert as raw markup
export const buddyAvatar = (key, size) => (BUDDIES[key] ? raw(`<span class="bd-av">${buddySvg(key, size || 64)}</span>`) : '');
