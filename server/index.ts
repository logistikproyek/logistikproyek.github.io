// @ts-nocheck
import postgres from "npm:postgres@3.4.5";
import webpush from "npm:web-push@3.6.7";
import { rakit, susun, temuan, syarat, susunBerkas, stok, norma, hitung, hari, plus, r1, nf, hr, u, meter, HAK, jamSesi, teksSesi, kartuSah, nikWajar } from "./mesin.js";

import { bukuExcel } from "./excel.js";
import { masa } from "./langganan.js";
import { kelola } from "./kelola.js";
import { DAFTAR, jalankan, jawabMcp } from "./asisten.js";

const env = (k) => Deno.env.get(k);
const sql = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 3, idle_timeout: 20 });
const kepala = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store" };
const jawab = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...kepala, "Content-Type": "application/json" } });
class Tolak extends Error { constructor(p, s = 400, x = {}) { super(p); this.s = s; this.x = x; } }
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const acak = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async (t) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
async function sandi(pin, garam) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(garam), iterations: 100000 }, k, 256));
}
const sama = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const cekPin = (p) => { if (!/^\d{6}$/.test(p || "")) throw new Tolak("PIN harus 6 angka."); if (/^(\d)\1+$/.test(p) || "0123456789876543210".includes(p)) throw new Tolak("PIN terlalu mudah ditebak. Pilih angka lain."); return p; };
const cekNama = (n) => { n = String(n || "").trim().replace(/\s+/g, " "); if (n.length < 2 || n.length > 40) throw new Tolak("Nama 2 sampai 40 huruf."); return n; };
const bolehExcel = (p) => p.peran === "pemilik" || p.excel === true;
const orang = (p) => ({ id: p.id, nama: p.nama, peran: p.peran, excel: bolehExcel(p), usaha: p.usaha_nama, kode: p.usaha_kode, langganan: { paket: p.paket, berakhir: p.berakhir, sisa: p.masa.sisa } });
// Setiap akun selalu dibaca bersama perusahaannya, dan setiap kueri data di bawah dibatasi p.usaha.
const AKUN = () => sql`select p.*,u.nama usaha_nama,u.kode usaha_kode,u.paket,u.berakhir,u.dihentikan,u.unduh_sampai,u.maks_unit from pengguna p join usaha u on u.id=p.usaha`;
const lengkap = (p) => p && { ...p, masa: masa(p, hari(Date.now())) };
const tarif = async () => (await sql`select tarif from konfig where id=1`)[0].tarif;
async function bukaSesi(p) {
  const t = acak(32);
  await sql`insert into sesi values(${await sha(t)},${p.id},now()+interval '30 days')`;
  await sql`delete from sesi where berakhir<now()`;
  return { token: t, saya: orang(p) };
}
async function siapa(t) {
  const p = lengkap((await sql`${AKUN()} join sesi s on s.pengguna=p.id where s.token=${await sha(String(t || ""))} and s.berakhir>now() and p.aktif`)[0]);
  if (!p) throw new Tolak("Sesi berakhir. Masuk lagi.", 401);
  return p;
}
// Masa langganan habis: data tetap tersimpan, tetapi aplikasi tertutup sampai diperpanjang.
async function jaga(p, b) {
  const m = p.masa; if (m.aktif || ["keluar", "langganan"].includes(b.aksi)) return;
  // Catatan lapangan yang dibuat tanpa sinyal sebelum masa habis tetap diterima.
  if (b.aksi === "simpan" && b.luring === true && !p.dihentikan && hari(Number(b.at) || Date.now()) <= p.berakhir) return;
  if (b.aksi === "excel" && p.peran === "pemilik" && m.unduh) return;
  throw new Tolak("Masa langganan sudah berakhir.", 402, { habis: await ketHabis(p) });
}
async function ketHabis(p) {
  const m = p.masa, o = { usaha: p.usaha_nama, kode: p.usaha_kode, paket: p.paket, berakhir: p.berakhir, dihentikan: p.dihentikan, maks: p.maks_unit, pemilik: p.peran === "pemilik", nama: p.nama };
  if (!o.pemilik) return o;
  const [d] = await sql`select isi from data where usaha=${p.usaha} and kol='setelan' and id='umum'`, [n] = await sql`select count(*)::int n from data where usaha=${p.usaha} and kol='alat' and isi->>'aktif' is distinct from 'false'`;
  return { ...o, unit: n.n, gratis: m.gratis, batas: m.batas, unduh: m.unduh ? p.unduh_sampai : null, proyek: m.unduh ? d?.isi?.proyek || [] : [], tarif: await tarif() };
}

/* ---- aturan isi tiap catatan: n angka, t teks, d tanggal, b ya/tidak ---- */
const BENTUK = {
  isi: { alat: "t", liter: "n", hm: "n", kupon: "t?", penuh: "b", operator: "t?", kartu: "t?", tanpaKartu: "t?", cocok: "b" },
  lap: { alat: "t", tgl: "d", hm: "n", jam: "n", rusak: "b", ket: "t?", operator: "t", sesi: "s" },
  masuk: { proyek: "t", ajuan: "t?", pemasok: "t", nodo: "t", surat: "n", liter: "n" },
  opname: { proyek: "t", liter: "n" },
  minta: { alat: "t", tgl: "d", jenis: "t", jam: "n", liter: "n", alasan: "t" },
  klar: { proyek: "t", kunci: "t", penjelasan: "t" },
  ajuan: { proyek: "t", liter: "n", hari: "n", rencana: "t" },
  putusan: { status: "t", jam: "n", liter: "n", catatan: "t?" },
  batal: { alasan: "t" },
  alat: { nama: "t", jenis: "t", proyek: "t", satuan: "t", kapasitas: "n", operator: "t?", lph: "n", std: "n", hmAwal: "n", saldoAwal: "n", aktif: "b", meter: "t?", tipe: "t?", seri: "t" },
  operator: { nama: "t", nik: "t?", izin: "b", proyek: "t", alat: "l", aktif: "b", ganti: "b" },
  setelan: { harga: "n", toleransi: "n", tolStok: "n", foto: "b" },
};
function saring(kol, x) {
  const o = {};
  for (const [k, j] of Object.entries(BENTUK[kol])) {
    const v = x?.[k];
    if (j === "l") o[k] = [...new Set((Array.isArray(v) ? v : []).map(String))].slice(0, 30);
    else if (j === "s") o[k] = (Array.isArray(v) ? v : []).slice(0, 10).map((p) => [String(p?.[0] ?? "").slice(0, 5), String(p?.[1] ?? "").slice(0, 5)]);
    else if (j === "b") o[k] = v === true;
    else if (j === "n") { const n = Number(v ?? 0); if (!Number.isFinite(n) || n < 0 || n > 1e7) throw new Tolak("Ada angka yang tidak wajar."); o[k] = Math.round(n * 100) / 100; }
    else if (j === "d") { if (!/^\d{4}-\d\d-\d\d$/.test(v || "")) throw new Tolak("Tanggal tidak dikenali."); o[k] = v; }
    else { const s = String(v ?? "").trim().slice(0, 600); if (!s && !j.endsWith("?")) throw new Tolak("Ada isian yang masih kosong."); o[k] = s; }
  }
  return o;
}
const KOL = ["setelan", "alat", "isi", "lap", "minta", "putusan", "masuk", "opname", "batal", "klar", "ajuan", "log", "operator"];
async function muat(q, us) {
  const raw = Object.fromEntries(KOL.map((k) => [k, {}]));
  for (const r of await q`select kol,id,isi from data where usaha=${us} and kol<>'log'`) raw[r.kol][r.id] = r.isi;
  return raw;
}
const tulis = (q, us, kol, id, isi) => q`insert into data(usaha,kol,id,isi) values(${us},${kol},${id},${q.json(isi)}) on conflict(usaha,kol,id) do update set isi=excluded.isi,urut=nextval('urut_data')`;

function bacaFoto(b64) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(b64 || "");
  if (!m) throw new Tolak("Foto tidak dikenali.");
  const b = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  if (b.length > 1500000 || b[0] !== 0xff || b[1] !== 0xd8) throw new Tolak("Foto terlalu besar atau rusak.");
  return b;
}
async function simpanFoto(us, id, b) {
  const r = await fetch(`${env("SUPABASE_URL")}/storage/v1/object/foto/${us}/${id}.jpg`, { method: "POST", headers: { Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, apikey: env("SUPABASE_SERVICE_ROLE_KEY"), "Content-Type": "image/jpeg" }, body: b });
  if (!r.ok) { console.error("foto", r.status, await r.text()); throw new Tolak("Foto gagal disimpan. Coba lagi.", 503); }
}

async function simpan(p, it) {
  const { kol } = it, luring = it.luring === true, kini = Date.now();
  if (!BENTUK[kol] || !(HAK[p.peran] || []).includes(kol)) throw new Tolak("Akun ini tidak berhak mencatat bagian ini.", 403);
  if (!/^[\w.-]{1,80}$/.test(it.id || "")) throw new Tolak("Catatan tidak dikenali.");
  const x = saring(kol, it.isi);
  // Catatan tanpa sinyal memakai jam HP, paling lama 3 hari ke belakang.
  let at = kini;
  if (luring) { at = Math.min(kini, Number(it.at) || kini); if (at < kini - 3 * 864e5) throw new Tolak("Catatan lebih dari 3 hari. Laporkan ke pimpinan."); }
  const bita = it.foto ? bacaFoto(it.foto) : null, foto = bita ? acak(16) : "";
  let kabar = null;
  await sql.begin(async (q) => {
    await q`select pg_advisory_xact_lock(7001,hashtext(${p.usaha}))`;
    const [ada] = await q`select isi from data where usaha=${p.usaha} and kol=${kol} and id=${it.id}`;
    if (ada && !["alat", "setelan", "operator"].includes(kol)) { if (ada.isi.uid === p.id) return; throw new Tolak("Catatan ini sudah ada."); }
    const raw = await muat(q, p.usaha), D = rakit(raw), t = hari(at);
    const cap = { uid: p.id, petugas: p.nama, at, ...(foto ? { foto } : {}), ...(luring && kini - at > 6e5 ? { terima: kini } : {}) };
    const alat = () => { const a = D.alat.find((a) => a.id === x.alat); if (!a || a.aktif === false) throw new Tolak("Alat tidak ditemukan atau tidak aktif."); return a; };
    const proyek = () => { if (!D.set.proyek.includes(x.proyek)) throw new Tolak("Proyek tidak ditemukan."); return x.proyek; };
    const wajibFoto = () => { if (D.set.foto && !foto && !it.tanpaFoto) throw new Tolak("Foto wajib dilampirkan."); };
    let d;
    if (kol === "isi") {
      const a = alat(); wajibFoto();
      const { kartu, tanpaKartu, cocok, ...y } = x;
      if (!cocok) throw new Tolak("Cocokkan dulu alat di depan Anda dengan foto yang terdaftar."); let op = null, tk = "";
      if (kartu) { op = D.operator.find((o) => o.kode === kartu && kartuSah(o) && o.alat.includes(a.id)); if (!op && !luring) throw new Tolak("Kartu ini tidak berlaku untuk alat tersebut."); if (!op) tk = "kartu tidak berlaku"; }
      else { if (!tanpaKartu) throw new Tolak("Pindai kartu operator, atau pilih alasan tanpa kartu."); tk = tanpaKartu; }
      if (!op && !x.operator) throw new Tolak("Isi nama operatornya.");
      if (a.meter === "rusak") y.hm = meter(D, a);
      if (!x.liter) throw new Tolak("Isi jumlah liternya.");
      const h = hitung(a, D, t).at(-1), k = x.kupon ? h?.kupon.find((k) => k.id === x.kupon) : null, sk = stok(D, a.proyek).buku;
      const jatah = Math.max(0, Math.min(sk, x.kupon ? k?.sisa ?? 0 : !h || h.kunci ? 0 : h.sisa)), lewat = r1(Math.max(0, x.liter - jatah));
      if (!luring) {
        if (x.liter > sk) throw new Tolak(`Stok tangki menurut catatan tinggal ${nf(sk)} L.`);
        if (lewat) throw new Tolak(h?.kunci && !x.kupon ? `Jatah terkunci. Laporan ${hr(h.kunci)} belum masuk.` : `Melebihi sisa ${nf(jatah)} L. Ajukan lembur atau tambahan lebih dulu.`);
        if (y.hm < meter(D, a)) throw new Tolak(`Meter tidak boleh mundur dari ${nf(meter(D, a))}.`);
      }
      if (a.kapasitas && x.liter > a.kapasitas) throw new Tolak(`Kapasitas tangki alat ini hanya ${nf(a.kapasitas)} L.`);
      d = { ...y, operator: op ? op.nama : x.operator, ...(op ? { kartu: op.id } : {}), ...(tk ? { tanpaKartu: tk } : {}), kupon: k ? x.kupon : "", proyek: a.proyek, tgl: t, ...(lewat ? { lewat } : {}) };
    } else if (kol === "lap") {
      const a = alat(); wajibFoto();
      const L = D.lap.filter((l) => l.alat === a.id).sort((m, n) => (m.tgl < n.tgl ? -1 : 1)).at(-1), awal = L ? +L.hm : +a.hmAwal, min = L ? plus(L.tgl, 1) : a.mulai;
      if (x.tgl < min || x.tgl > t) throw new Tolak(L && x.tgl <= L.tgl ? `Laporan sampai ${hr(L.tgl)} sudah ada.` : "Tanggal laporan tidak sesuai.");
      const pakaiSesi = x.rusak && u(a) === "jam", js = pakaiSesi ? jamSesi(x.sesi) : null; if (js?.salah) throw new Tolak(js.salah);
      const jam = r1(pakaiSesi ? js.jam : x.rusak ? x.jam : x.hm - awal), n = Math.round((Date.parse(x.tgl) - Date.parse(min)) / 864e5) + 1;
      if (jam < 0) throw new Tolak(`Meter lebih kecil dari angka awal ${nf(awal)}.`);
      if (u(a) === "jam" && jam > 24 * n) throw new Tolak("Jam kerja tidak masuk akal, periksa angka meternya.");
      if (jam < norma(a, x.tgl).std && !x.ket) throw new Tolak("Pilih alasan kenapa kurang dari standar.");
      d = { ...x, jam, hm: x.rusak ? r1(awal + jam) : x.hm, sesi: pakaiSesi ? x.sesi : [], proyek: a.proyek };
      kabar = { ke: "logistik", judul: "Salinan laporan kerja", isi: `${a.nama}, ${hr(x.tgl)}: ${nf(jam)} ${u(a)}${pakaiSesi && x.sesi.length ? " (" + teksSesi(x.sesi) + ")" : ""}. Dicatat ${p.nama}` };
    } else if (kol === "masuk") {
      proyek(); wajibFoto(); if (!x.liter) throw new Tolak("Isi liter yang diterima.");
      if (x.ajuan) { const j = D.ajuan.find((j) => j.id === x.ajuan); if (j?.putus?.status !== "setuju" || D.masuk.some((m) => m.ajuan === x.ajuan)) throw new Tolak("Pengajuan itu belum disetujui atau sudah diterima."); }
      d = { ...x, tgl: t };
    } else if (kol === "opname") { proyek(); wajibFoto(); d = { ...x, tgl: t }; }
    else if (kol === "minta") {
      const a = alat(), l = x.jenis === "lembur";
      if (!l && x.jenis !== "tambahan") throw new Tolak("Jenis permintaan tidak dikenali.");
      if (!(l ? x.jam : x.liter)) throw new Tolak("Isi jumlah yang diminta.");
      if (l && u(a) === "jam" && x.jam > 16) throw new Tolak("Lembur paling banyak 16 jam.");
      if (x.tgl < plus(t, -3) || x.tgl > plus(t, 1)) throw new Tolak("Tanggal paling lama 3 hari lalu.");
      d = { ...x, jam: l ? x.jam : 0, liter: l ? 0 : x.liter, proyek: a.proyek };
      kabar = { ke: "setuju", judul: l ? "Permintaan lembur" : "Permintaan tambahan solar", isi: `${a.nama}, ${l ? nf(x.jam) + " " + u(a) : nf(x.liter) + " L"}. ${x.alasan}` };
    } else if (kol === "klar") {
      const pr = proyek(), T = temuan(D, pr, susun(D, pr, t)).find((c) => c.k && c.k === x.kunci);
      if (!T || T.st === "tunggu") throw new Tolak("Temuan ini sudah selesai atau sedang menunggu keputusan.");
      if (x.penjelasan.length < 10) throw new Tolak("Penjelasannya terlalu pendek.");
      d = { ...x, judul: T.j, tgl: t }; kabar = { ke: "setuju", judul: "Klarifikasi baru", isi: T.j };
    } else if (kol === "ajuan") {
      const pr = proyek(), A = susun(D, pr, t);
      if (!syarat(D, pr, A, t, temuan(D, pr, A)).every((s) => s[1])) throw new Tolak("Berkas belum lengkap atau klarifikasi belum disetujui.");
      if (!x.liter || !x.hari) throw new Tolak("Isi jumlah liter dan harinya.");
      d = { ...x, tgl: t, berkas: susunBerkas(D, pr, A, t, x.hari) }; kabar = { ke: "setuju", judul: "Pengajuan stok solar", isi: `${nf(x.liter)} L untuk ${pr}` };
    } else if (kol === "putusan") {
      const r = D.minta.find((m) => m.id === it.id) || D.klar.find((m) => m.id === it.id) || D.ajuan.find((m) => m.id === it.id) || D.operator.find((o) => o.pid === it.id);
      if (!r) throw new Tolak("Permintaan tidak ditemukan.");
      if (!["setuju", "tolak"].includes(x.status)) throw new Tolak("Pilih keputusan.");
      if (r.uid === p.id && p.peran !== "pemilik") throw new Tolak("Tidak bisa memutuskan permintaan sendiri.");
      if (x.status === "tolak" && !x.catatan) throw new Tolak("Tulis alasan penolakan di catatan.");
      if (x.status === "setuju" && !r.kunci && !r.pid && !(r.jenis === "lembur" ? x.jam : x.liter)) throw new Tolak("Isi jumlah yang disetujui.");
      d = { ...x, oleh: p.nama }; kabar = { ke: r.uid, judul: x.status === "setuju" ? "Disetujui" : "Ditolak", isi: (r.pid ? `Kartu operator ${r.nama}` : r.judul || r.alasan || r.rencana || "").slice(0, 120) };
    } else if (kol === "batal") {
      const [k, i] = it.id.split("."); if (!["isi", "lap", "masuk", "opname"].includes(k) || !raw[k][i]) throw new Tolak("Catatan tidak ditemukan.");
      if (k === "lap" && D.lap.some((l) => l.alat === raw[k][i].alat && l.tgl > raw[k][i].tgl)) throw new Tolak("Batalkan dulu laporan yang lebih baru.");
      d = { ...x, oleh: p.nama };
    } else if (kol === "alat") {
      if (ada && p.peran !== "pemilik") throw new Tolak("Hanya pemilik yang bisa mengubah data alat.", 403);
      proyek(); if (D.alat.some((a) => a.id !== it.id && a.seri && a.seri.toLowerCase() === x.seri.toLowerCase())) throw new Tolak("Nomor seri atau plat ini sudah terdaftar di alat lain.");
      if (!foto && !raw.alat[it.id]?.foto) throw new Tolak("Foto alat wajib dilampirkan.");
      if (!x.lph || !x.std) throw new Tolak("Acuan dan standar harus lebih dari 0.");
      if (p.maks_unit && (!raw.alat[it.id] || (x.aktif && raw.alat[it.id].aktif === false)) && D.alat.filter((a) => a.id !== it.id && a.aktif !== false).length >= p.maks_unit) throw new Tolak(`Paket ini untuk ${p.maks_unit} unit aktif. Tambah paketnya di Lainnya, Langganan, atau nonaktifkan unit yang tidak dipakai.`);
      const l = raw.alat[it.id], { lph, std, ...z } = x, n = { mulai: t, lph, std };
      let N = l ? l.norma : [n]; if (l) { const s = norma(l, t); if (s.lph !== lph || s.std !== std) N = [...N.filter((y) => y.mulai !== t), n]; }
      d = { ...z, ...(l?.foto ? { foto: l.foto } : {}), norma: N, mulai: l?.mulai || t, hmAwal: l ? l.hmAwal : x.hmAwal, saldoAwal: l ? l.saldoAwal : x.saldoAwal, satuan: l ? l.satuan : x.satuan === "km" ? "km" : "jam", aktif: l ? x.aktif : true };
      await tulis(q, p.usaha, "log", acak(8), { ...cap, proyek: x.proyek, teks: `Data alat ${x.nama}: acuan ${lph}, standar ${std}, kapasitas ${x.kapasitas} L, ${d.aktif ? "aktif" : "tidak aktif"}` });
    } else if (kol === "operator") {
      proyek(); const l = raw.operator[it.id]; if (!x.alat.length || x.alat.some((i) => !raw.alat[i])) throw new Tolak("Pilih alat yang dipegang operator ini.");
      const { ganti, nik, izin, ...z } = x, kode = l && !ganti ? l.kode : acak(16);
      if (x.alat.some((i) => raw.alat[i].aktif === false || raw.alat[i].proyek !== x.proyek)) throw new Tolak("Alat itu tidak aktif di proyek ini.");
      let id = l ? { nikh: l.nikh, akhir: l.akhir } : null;
      if (nik || !l) {
        if (!nikWajar(nik)) throw new Tolak("NIK tidak wajar. Salin 16 angka dari KTP.");
        if (!izin) throw new Tolak("Pemilik KTP harus setuju datanya disimpan.");
        if (!foto) throw new Tolak("Foto KTP wajib dilampirkan.");
        id = { nikh: await sha(env("SUPABASE_SERVICE_ROLE_KEY") + nik), akhir: nik.slice(-4) }; // NIK utuh tidak disimpan
      }
      const kembar = D.operator.find((o) => o.id !== it.id && o.aktif !== false && o.nikh === id.nikh); if (kembar) throw new Tolak(`KTP ini sudah dipakai kartu ${kembar.nama}.`);
      const ubah = !l || ganti || nik || !!foto || l.nama !== x.nama || JSON.stringify([...l.alat].sort()) !== JSON.stringify([...x.alat].sort()) || (l.aktif === false && x.aktif), versi = (l?.versi || 0) + (ubah ? 1 : 0);
      d = { ...z, ...id, versi, aktif: l ? x.aktif : true, kode, sidik: await sha(kode), ktp: foto || l.ktp };
      cap.foto = undefined;
      if (ubah && d.aktif) { if (p.peran === "pemilik") await tulis(q, p.usaha, "putusan", `${it.id}-${versi}`, { ...cap, status: "setuju", jam: 0, liter: 0, catatan: "", oleh: p.nama }); else kabar = { ke: "setuju", judul: "Kartu operator baru", isi: `${x.nama}, ${x.alat.map((i) => raw.alat[i].nama).join(", ")}` }; }
      await tulis(q, p.usaha, "log", acak(8), { ...cap, proyek: x.proyek, teks: `Kartu operator ${x.nama}: ${x.alat.map((i) => raw.alat[i].nama).join(", ")}${d.aktif ? "" : ", dimatikan"}${ganti ? ", kartu lama diganti" : ""}` });
    } else if (kol === "setelan") {
      const pr = [...new Set((Array.isArray(it.isi?.proyek) ? it.isi.proyek : []).map((s) => String(s).trim().slice(0, 80)).filter(Boolean))].slice(0, 50);
      if (!pr.length) throw new Tolak("Tulis minimal satu proyek.");
      const h = D.set.proyek.find((y) => !pr.includes(y) && D.alat.some((a) => a.proyek === y)); if (h) throw new Tolak(`“${h}” masih punya alat. Pindahkan alatnya dulu.`);
      it.id = "umum"; d = { ...x, proyek: pr };
      await tulis(q, p.usaha, "log", acak(8), { ...cap, proyek: "", teks: `Pengaturan: harga ${x.harga}, batas di atas acuan ${x.toleransi}%, batas selisih ${x.tolStok} L, foto ${x.foto ? "wajib" : "tidak wajib"}` });
    }
    if (bita) await simpanFoto(p.usaha, foto, bita); // hanya setelah semua pemeriksaan lolos
    const { foto: fc, ...c2 } = cap;
    await tulis(q, p.usaha, kol, it.id, { ...d, ...c2, ...(fc ? { foto: fc } : {}) });
  });
  return kabar;
}

/* ---- notifikasi ---- */
async function vapid() {
  let [k] = await sql`select vapid from konfig where id=1`;
  if (!k.vapid) { await sql`update konfig set vapid=${sql.json(webpush.generateVAPIDKeys())} where id=1 and vapid is null`; [k] = await sql`select vapid from konfig where id=1`; }
  return k.vapid;
}
async function kirimKabar(us, k, kecuali) {
  const L = k.ke === "logistik" ? await sql`select l.* from langganan l join pengguna p on p.id=l.pengguna where p.usaha=${us} and p.aktif and p.peran in('logistik','lapangan') and p.id<>${kecuali}` : k.ke === "setuju" ? await sql`select l.* from langganan l join pengguna p on p.id=l.pengguna where p.usaha=${us} and p.aktif and p.peran in('pemilik','penyetuju') and p.id<>${kecuali}` : await sql`select l.* from langganan l join pengguna p on p.id=l.pengguna where p.usaha=${us} and p.aktif and p.id=${k.ke} and p.id<>${kecuali}`;
  if (!L.length) return;
  const v = await vapid(); webpush.setVapidDetails("https://logistikproyek.github.io/", v.publicKey, v.privateKey);
  await Promise.all(L.map((l) => webpush.sendNotification({ endpoint: l.endpoint, keys: l.kunci }, JSON.stringify({ judul: k.judul, isi: k.isi }), { TTL: 86400, urgency: "high", timeout: 8000 }).catch(async (e) => { if ([404, 410].includes(e.statusCode)) await sql`delete from langganan where endpoint=${l.endpoint}`; else console.error("kabar", e.statusCode); })));
}

const AKSI = {
  async masuk(b) {
    const salah = new Tolak("Kode perusahaan, nama, atau PIN salah.", 401);
    const p = lengkap((await sql`${AKUN()} where u.kode=${String(b.usaha || "").trim().toUpperCase()} and lower(p.nama)=lower(${String(b.nama || "").trim()}) and p.aktif`)[0]);
    if (!p) { await sandi(String(b.pin || ""), "x"); throw salah; }
    if (p.kunci_sampai && p.kunci_sampai > new Date()) throw new Tolak("Terlalu banyak salah PIN. Coba lagi 15 menit lagi.", 429);
    // Jatah percobaan dipotong lebih dulu supaya tebakan serentak tetap terhitung.
    const [c] = await sql`update pengguna set gagal=gagal+1,kunci_sampai=case when gagal+1>=5 then now()+interval '15 minutes' else null end where id=${p.id} and gagal<5 returning gagal`;
    if (!c) { await sql`update pengguna set gagal=0 where id=${p.id} and (kunci_sampai is null or kunci_sampai<now())`; throw new Tolak("Coba sekali lagi.", 429); }
    if (!sama(await sandi(String(b.pin || ""), p.garam), p.pin)) throw salah;
    await sql`update pengguna set gagal=0,kunci_sampai=null where id=${p.id}`;
    return bukaSesi(p);
  },
  async awal(b) {
    const n = cekNama(b.nama), g = acak(16), h = await sandi(cekPin(b.pin), g), kode = await sha(String(b.kode || ""));
    // Tautan sekali pakai dari pengelola. Nama pemilik yang sudah ada berarti PIN-nya diganti.
    const id = await sql.begin(async (q) => {
      const [k] = await q`update usaha set kode_awal=null where kode_awal=${kode} and (kode_sampai is null or kode_sampai>now()) returning id`;
      if (!k) throw new Tolak("Tautan ini sudah dipakai atau tidak berlaku.", 403);
      const [a] = await q`select id,peran from pengguna where usaha=${k.id} and lower(nama)=lower(${n})`;
      if (a && a.peran !== "pemilik") throw new Tolak("Nama itu sudah dipakai petugas. Pakai nama lain.");
      if (a) { await q`update pengguna set garam=${g},pin=${h},aktif=true,gagal=0,kunci_sampai=null where id=${a.id}`; await q`delete from sesi where pengguna=${a.id}`; }
      const [x] = a ? [a] : await q`insert into pengguna(usaha,nama,peran,garam,pin) values(${k.id},${n},'pemilik',${g},${h}) returning id`;
      await tulis(q, k.id, "log", acak(8), { uid: x.id, petugas: n, at: Date.now(), proyek: "", teks: a ? `PIN pemilik ${n} diganti lewat tautan pengelola` : `Akun pemilik ${n} dibuat lewat tautan pengelola` });
      return x.id;
    });
    const p = lengkap((await sql`${AKUN()} where p.id=${id}`)[0]);
    return bukaSesi(p);
  },
  async langganan(b, p) { if (p.peran !== "pemilik") throw new Tolak("Khusus pemilik.", 403); return { ...(await ketHabis(p)), sisa: p.masa.sisa, aktif: p.masa.aktif }; },
  async tarik(b, p) {
    const R = await sql`select kol,id,isi,urut from data where usaha=${p.usaha} and urut>${Number(b.sejak) || 0} order by urut limit 4000`;
    return { saya: orang(p), data: R.map((r) => { if (r.kol !== "operator") return [r.kol, r.id, r.isi]; const { kode: _, nikh: __, ktp, ...z } = r.isi; if (["pemilik", "penyetuju"].includes(p.peran)) z.ktp = ktp; return [r.kol, r.id, z]; }), sejak: Number(R.at(-1)?.urut ?? b.sejak ?? 0), lagi: R.length === 4000 };
  },
  async simpan(b, p) { const k = await simpan(p, b); if (k) await kirimKabar(p.usaha, k, p.id).catch((e) => console.error(e)); return { ok: true }; },
  async kartu(b, p) {
    if (!HAK[p.peran].includes("operator")) throw new Tolak("Akun ini tidak berhak mencetak kartu.", 403);
    const D = rakit(await muat(sql, p.usaha)), L = D.operator.filter((o) => kartuSah(o) && o.proyek === b.proyek && (!b.id || o.id === b.id));
    if (!L.length) throw new Tolak("Belum ada kartu yang disetujui.");
    await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: b.proyek, teks: `Mencetak kartu ${L.map((o) => o.nama).join(", ")}`.slice(0, 600) });
    return { kartu: Object.fromEntries(L.map((o) => [o.id, o.kode])) };
  },
  async keluar(b) { await sql`delete from sesi where token=${await sha(String(b.token))}`; return { ok: true }; },
  async ganti_pin(b, p) {
    if (!sama(await sandi(String(b.lama || ""), p.garam), p.pin)) { await sql`update pengguna set gagal=gagal+1,kunci_sampai=case when gagal+1>=5 then now()+interval '15 minutes' end where id=${p.id}`; if (p.gagal >= 4) await sql`delete from sesi where pengguna=${p.id}`; throw new Tolak("PIN lama salah."); }
    const g = acak(16); await sql`update pengguna set garam=${g},pin=${await sandi(cekPin(b.baru), g)},gagal=0,kunci_sampai=null where id=${p.id}`;
    await sql`delete from sesi where pengguna=${p.id} and token<>${await sha(String(b.token))}`; return { ok: true };
  },
  async orang(b, p) { if (p.peran !== "pemilik") throw new Tolak("Khusus pemilik.", 403); return { orang: (await sql`select id,nama,peran,aktif,excel from pengguna where usaha=${p.usaha} order by aktif desc,nama`).map((x) => ({ ...x })) }; },
  async orang_simpan(b, p) {
    if (p.peran !== "pemilik") throw new Tolak("Khusus pemilik.", 403);
    const n = cekNama(b.nama); if (!HAK[b.peran]) throw new Tolak("Pilih tugasnya.");
    if (b.id === p.id && (b.peran !== "pemilik" || b.aktif === false)) throw new Tolak("Tidak bisa mencabut hak akun sendiri.");
    try {
      if (b.id) {
        const [x] = await sql`update pengguna set nama=${n},peran=${b.peran},aktif=${b.aktif !== false},excel=${b.excel === true} where id=${b.id} and usaha=${p.usaha} returning id`; if (!x) throw new Tolak("Akun tidak ditemukan.");
        if (b.pin) { const g = acak(16); await sql`update pengguna set garam=${g},pin=${await sandi(cekPin(b.pin), g)},gagal=0,kunci_sampai=null where id=${b.id} and usaha=${p.usaha}`; }
        if ((b.pin || b.aktif === false) && b.id !== p.id) await sql`delete from sesi where pengguna=${b.id}`;
      } else { const g = acak(16); await sql`insert into pengguna(usaha,nama,peran,excel,garam,pin) values(${p.usaha},${n},${b.peran},${b.excel === true},${g},${await sandi(cekPin(b.pin), g)})`; }
    } catch (e) { if (e.code === "23505") throw new Tolak("Nama itu sudah dipakai."); throw e; }
    await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: "", teks: `Akun ${n}: ${b.peran}${b.aktif === false ? ", dimatikan" : ""}${b.excel === true || b.peran === "pemilik" ? ", boleh unduh Excel" : ""}${b.pin ? ", PIN diatur" : ""}` });
    return { ok: true };
  },
  async asisten(b, p) { if (p.peran !== "pemilik") throw new Tolak("Khusus pemilik.", 403); return { asisten: await sql`select id,nama,oleh,dibuat,terakhir from asisten where usaha=${p.usaha} and not mati order by dibuat` }; },
  async asisten_baru(b, p) {
    if (p.peran !== "pemilik") throw new Tolak("Khusus pemilik.", 403); const n = cekNama(b.nama); if ((await sql`select 1 from asisten where usaha=${p.usaha} and not mati`).length >= 5) throw new Tolak("Paling banyak 5 sambungan. Putuskan yang tidak dipakai.");
    const k = acak(24); await sql`insert into asisten(usaha,nama,kunci,oleh) values(${p.usaha},${n},${await sha(k)},${p.nama})`;
    await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: "", teks: `Sambungan asisten AI ${n} dibuat, hanya bisa membaca` }); return { kunci: k };
  },
  async asisten_putus(b, p) {
    if (p.peran !== "pemilik") throw new Tolak("Khusus pemilik.", 403); if (!/^[0-9a-f-]{36}$/.test(b.id || "")) throw new Tolak("Sambungan tidak ditemukan.");
    const [x] = await sql`update asisten set mati=true where id=${b.id} and usaha=${p.usaha} and not mati returning nama`; if (!x) throw new Tolak("Sambungan tidak ditemukan.");
    await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: "", teks: `Sambungan asisten AI ${x.nama} diputus` }); return { ok: true };
  },
  async kunci_push() { return { kunci: (await vapid()).publicKey }; },
  async langgan(b, p) {
    const s = b.langganan || {}; let h = ""; try { const a = new URL(s.endpoint); h = a.protocol === "https:" ? a.hostname : ""; } catch { /* alamat rusak */ }
    if (!/(^|\.)(googleapis\.com|push\.apple\.com|mozilla\.com|notify\.windows\.com)$/.test(h) || !s.keys?.p256dh || !s.keys?.auth) throw new Tolak("Notifikasi tidak didukung di HP ini.");
    await sql`insert into langganan values(${s.endpoint},${p.id},${sql.json({ p256dh: s.keys.p256dh, auth: s.keys.auth })}) on conflict(endpoint) do update set pengguna=excluded.pengguna,kunci=excluded.kunci`; return { ok: true };
  },
};
// Alamat asisten AI: .../mcp/<kunci>, atau .../mcp dengan kunci di kepala Authorization.
async function asisten(req, kunci) {
  const jn = (b, s = 200) => new Response(b === null ? null : JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  kunci ||= /^Bearer ([0-9a-f]{48})$/i.exec(req.headers.get("authorization") || "")?.[1];
  const [s] = kunci ? await sql`select a.id,a.nama,a.usaha,u.berakhir,u.dihentikan,u.unduh_sampai from asisten a join usaha u on u.id=a.usaha where a.kunci=${await sha(kunci)} and not a.mati` : [];
  if (!s) return jn({ salah: "Sambungan ini tidak berlaku." }, 401); if (req.method !== "POST") return jn({ salah: "Gunakan POST." }, 405);
  const t = await req.text(); if (t.length > 100000) return jn({ salah: "Terlalu besar." }, 413); let m; try { m = JSON.parse(t); } catch { return jn({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Permintaan rusak." } }, 400); }
  const r = await jawabMcp(m, async (n, a) => {
    if (!masa(s, hari(Date.now())).aktif) return "Masa langganan perusahaan ini sudah berakhir, jadi datanya tidak bisa dibaca.";
    const x = jalankan(n, a, await muat(sql, s.usaha)); await sql`update asisten set terakhir=now() where id=${s.id}`;
    await tulis(sql, s.usaha, "log", acak(8), { uid: "", petugas: s.nama, at: Date.now(), proyek: "", teks: `Asisten AI membaca ${DAFTAR.find((d) => d.name === n).title.toLowerCase()}` }); return x;
  });
  return r ? jn(r) : jn(null, 202);
}
const KELOLA = kelola({ sql, sha, acak, sandi, sama, cekNama, Tolak, tulis, tarif });
Deno.serve({ port: Number(env("PORT_UJI")) || 8000 }, async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: kepala });
  const mcp = /\/mcp(?:\/([0-9a-f]{48}))?\/?$/.exec(new URL(req.url).pathname);
  if (mcp) { try { return await asisten(req, mcp[1]); } catch (e) { console.error(e); return jawab({ salah: "Server sedang bermasalah. Coba lagi." }, 500); } }
  if (req.method !== "POST") return jawab({ nama: "Logistik digital" });
  try {
    const t = await req.text(); if (t.length > 2200000) throw new Tolak("Kiriman terlalu besar.", 413);
    const b = JSON.parse(t);
    if (b.aksi === "foto") {
      const p = await siapa(b.token); await jaga(p, b); if (!/^[0-9a-f]{32}$/.test(b.id || "")) throw new Tolak("Foto tidak ditemukan.", 404);
      const [k] = await sql`select isi->>'nama' nama,isi->>'proyek' proyek from data where usaha=${p.usaha} and kol='operator' and isi->>'ktp'=${b.id}`;
      if (k) { if (!["pemilik", "penyetuju"].includes(p.peran)) throw new Tolak("Foto KTP hanya untuk penyetuju.", 403); await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: k.proyek, teks: `Melihat foto KTP ${k.nama}` }); }
      const r = await fetch(`${env("SUPABASE_URL")}/storage/v1/object/foto/${p.usaha}/${b.id}.jpg`, { headers: { Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, apikey: env("SUPABASE_SERVICE_ROLE_KEY") } });
      if (!r.ok) throw new Tolak("Foto tidak ditemukan.", 404);
      return new Response(r.body, { headers: { ...kepala, "Content-Type": "image/jpeg" } });
    }
    if (b.aksi === "excel") {
      const p = await siapa(b.token); await jaga(p, b); if (!bolehExcel(p)) throw new Tolak("Akun ini tidak punya akses Excel. Pakai laporan PDF.", 403);
      const ok = (t) => /^\d{4}-\d\d-\d\d$/.test(t || "") && !isNaN(Date.parse(t)); if (!ok(b.dari) || !ok(b.sampai) || b.dari > b.sampai) throw new Tolak("Periksa tanggalnya.");
      if (Date.parse(b.sampai) - Date.parse(b.dari) > 400 * 864e5) throw new Tolak("Paling lama 400 hari sekali unduh.");
      const raw = await muat(sql, p.usaha); if (!rakit(raw).set.proyek.includes(b.proyek)) throw new Tolak("Proyek tidak ditemukan.");
      const log = (await sql`select isi from data where usaha=${p.usaha} and kol='log'`).map((r) => r.isi), x = await bukuExcel(raw, log, b.proyek, b.dari, b.sampai < hari(Date.now()) ? b.sampai : hari(Date.now()), p.nama);
      await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: b.proyek, teks: `Mengunduh Excel ${b.dari} sampai ${b.sampai}` });
      return new Response(x, { headers: { ...kepala, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
    }
    if (String(b.aksi).startsWith("k_")) return jawab(await KELOLA(b));
    if (!Object.hasOwn(AKSI, b.aksi)) throw new Tolak("Permintaan tidak dikenali.");
    const p = ["masuk", "awal"].includes(b.aksi) ? null : await siapa(b.token); if (p) await jaga(p, b);
    return jawab(await AKSI[b.aksi](b, p));
  } catch (e) {
    if (e instanceof Tolak) return jawab({ salah: e.message, ...e.x }, e.s);
    if (e instanceof SyntaxError) return jawab({ salah: "Permintaan rusak." }, 400);
    console.error(e); return jawab({ salah: "Server sedang bermasalah. Coba lagi." }, 500);
  }
});
