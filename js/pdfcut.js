// Cuts a page range out of a PDF inside the admin's own browser (pdf-lib), so only the chosen sample pages are ever uploaded.
const PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
let libP;
function loadPdfLib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  return libP || (libP = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = PDFLIB; s.crossOrigin = 'anonymous';
    s.onload = () => (window.PDFLib ? res(window.PDFLib) : (libP = null, rej(new Error('পিডিএফ কাটার টুল লোড হয়নি।'))));
    s.onerror = () => { libP = null; rej(new Error('পিডিএফ কাটার টুল লোড হয়নি। ইন্টারনেট পরীক্ষা করে আবার চেষ্টা করুন।')); };
    document.head.append(s);
  }));
}
const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
export const SAMPLE_MAX_PAGES = 50;      // a sample is a taste, not the book
export const SAMPLE_MAX_MB = 150;        // the whole file is read into the browser's memory to cut it

/** file: a PDF File; from/to: 1-based page numbers (both blank = keep the whole file, only allowed for short files). Returns a File. */
export async function cutPdf(file, from, to) {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('নমুনার জন্য শুধু পিডিএফ ফাইল দিন।');
  if (file.size > SAMPLE_MAX_MB * 1048576) throw new Error(`ফাইলটি ${bn(Math.ceil(file.size / 1048576))} MB — এত বড় ফাইল ফোনে কাটা যায় না। নমুনা অংশটুকু অন্য কোনো টুলে (যেমন ilovepdf.com → Split PDF) আলাদা করে সেই ছোট ফাইলটি দিন।`);
  const { PDFDocument } = await loadPdfLib();
  let src; try { src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true }); } catch { throw new Error('পিডিএফ ফাইলটি পড়া যায়নি। ফাইলটি ঠিক আছে কি না দেখুন।'); }
  const n = src.getPageCount(), a = from == null ? null : Math.trunc(from), b = to == null ? null : Math.trunc(to);
  if ((a == null) !== (b == null)) throw new Error('কোন পাতা থেকে এবং কোন পাতা পর্যন্ত — দুটোই লিখুন।');
  if (a == null) {
    if (n > SAMPLE_MAX_PAGES) throw new Error(`এই ফাইলে ${bn(n)}টি পাতা আছে। কোন পাতা থেকে কোন পাতা পর্যন্ত নমুনা দেবেন তা লিখুন — নইলে পুরো বই সবার জন্য খোলা হয়ে যাবে।`);
    return file;
  }
  if (a < 1 || b < a) throw new Error('পাতার সীমা ঠিক নয় (শুরু ১ বা তার বেশি, আর শেষ শুরুর সমান বা বেশি হতে হবে)।');
  if (b > n) throw new Error(`ফাইলে মোট ${bn(n)}টি পাতা আছে, ${bn(b)} নম্বর পাতা নেই।`);
  if (b - a + 1 > SAMPLE_MAX_PAGES) throw new Error(`নমুনায় সর্বোচ্চ ${bn(SAMPLE_MAX_PAGES)}টি পাতা দেওয়া যায়।`);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i));
  pages.forEach((p) => out.addPage(p));
  const bytes = await out.save();
  return new File([bytes], file.name.replace(/\.pdf$/i, '') + `-sample-${a}-${b}.pdf`, { type: 'application/pdf' });
}
