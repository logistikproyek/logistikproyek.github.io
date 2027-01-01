// Hitungan masa langganan. Tanggal berupa teks YYYY-MM-DD waktu WIB, hari terakhir masih boleh dipakai.
import { plus } from "./mesin.js";
export const GRATIS = 30; // hari ambil data tanpa biaya setelah masa berakhir
export const beda = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
export function masa(u, t) {
  const unduh = !!u.unduh_sampai && t <= u.unduh_sampai;
  if (u.dihentikan) return { aktif: false, sisa: null, gratis: true, batas: null, unduh };
  if (!u.berakhir) return { aktif: true, sisa: null };
  const sisa = beda(u.berakhir, t), batas = plus(u.berakhir, GRATIS);
  return { aktif: sisa >= 0, sisa, batas, gratis: t <= batas, unduh };
}
// Sampai tanggal berapa kalau dimulai t selama n bulan: 5 Jan + 1 bulan = 4 Feb, 31 Jan + 1 bulan = 28 Feb.
export function tambahBulan(t, n) {
  const [y, m, d] = t.split("-").map(Number), ak = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  const x = new Date(Date.UTC(y, m - 1 + n, Math.min(d, ak))).toISOString().slice(0, 10); return d > ak ? x : plus(x, -1);
}
