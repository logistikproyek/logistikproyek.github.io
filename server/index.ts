// @ts-nocheck
import postgres from "npm:postgres@3.4.5";
import webpush from "npm:web-push@3.6.7";
import { rakit, susun, temuan, syarat, susunBerkas, stok, norma, hitung, hari, plus, r1, nf, hr, u, meter, HAK, jamSesi, teksSesi, kartuSah, nikWajar, KELAS, kelasAlat, tetap, cariOp, kunciOp, kerjaOp, cekOp, JENIS, TINGKAT, JENJANG, TAHAP, ALUR, PERAN, posisi, wenang, perluPM, wajibCatatan, judulMinta, menungguPutus, meterAwal, barcode, rencanaAlat, PUNCAK, LAPORAN, periode, laporan, tahapAwal, eskalasi, platRapi, ringkasHari } from "./mesin.js";

import { bukuEos, bukuExcel, bukuLaporan } from "./excel.js";
import { masa } from "./langganan.js";
import { cekLogo, kelola } from "./kelola.js";
import { DAFTAR, jalankan, jawabMcp } from "./asisten.js";

const env = (k) => Deno.env.get(k);
const sql = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 3, idle_timeout: 20 });
const kepala = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store" };
const jawab = (b, s = 200) => new Response(JSON.stringify({ ...b, kini: Date.now() }), { status: s, headers: { ...kepala, "Content-Type": "application/json" } });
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
const orang = (p) => ({ id: p.id, nama: p.nama, jabatan: p.jabatan || "", peran: p.peran, excel: bolehExcel(p), usaha: p.usaha_nama, kode: p.usaha_kode, langganan: { paket: p.paket, berakhir: p.berakhir, sisa: p.masa.sisa } });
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
  lap: { alat: "t", tgl: "d", hm: "n", jam: "n", rusak: "b", ket: "t?", operator: "t", sesi: "s", dari: "j?", sampai: "j?", masalah: "t?" },
  rencana: { proyek: "t", catatan: "t?" },
  aktif: { alat: "t", kartu: "t?", tanpaKartu: "t?", operator: "t?", hm: "n" },
  periksa: { proyek: "t", lap: "l", status: "t", catatan: "t?" },
  masuk: { proyek: "t", po: "t?", ajuan: "t?", pemasok: "t", nodo: "t", surat: "n", liter: "n", plat: "t", platDatang: "t?" },
  opname: { proyek: "t", liter: "n" },
  minta: { alat: "t", tgl: "d", jenis: "t", jam: "n", liter: "n", alasan: "t", dari: "t?", op: "t?", hmDari: "n", jamAwal: "n" },
  klar: { proyek: "t", kunci: "t", penjelasan: "t" },
  ajuan: { proyek: "t", liter: "n", hari: "n", rencana: "t" },
  putusan: { status: "t", jam: "n", liter: "n", catatan: "t?" },
  batal: { alasan: "t" },
  alat: { nama: "t", jenis: "t", proyek: "t", satuan: "t", kapasitas: "n", operator: "t?", lph: "n", std: "n", hmAwal: "n", saldoAwal: "n", aktif: "b", meter: "t?", tipe: "t?", seri: "t", tahun: "n", kelas: "t?", alasan: "t?" },
  operator: { nama: "t", nik: "t?", izin: "b", proyek: "t", alat: "l", aktif: "b", ganti: "b", alasan: "t?" },
  setelan: { harga: "n", toleransi: "n", tolStok: "n", foto: "b", naikP: "n", naikB: "n", batas: "n", koefA: "n", koefB: "n", koefC: "n", koefD: "n", alasan: "t?" },
  masalah: { proyek: "t", jenis: "t", tingkat: "t", alat: "l", tgl: "d", dari: "j?", sampai: "j?", uraian: "t" },
  tanggap: { masalah: "t", aksi: "t", isi: "t", penyebab: "t?", pj: "t?", sampai: "j?" },
  eos: { proyek: "t", tgl: "d", alasan: "t?" },
  eosok: { catatan: "t?" },
};
function saring(kol, x) {
  const o = {};
  for (const [k, j] of Object.entries(BENTUK[kol])) {
    const v = x?.[k];
    if (j === "l") o[k] = [...new Set((Array.isArray(v) ? v : []).map(String))].slice(0, 30);
    else if (j === "s") o[k] = (Array.isArray(v) ? v : []).slice(0, 10).map((p) => [String(p?.[0] ?? "").slice(0, 5), String(p?.[1] ?? "").slice(0, 5)]);
    else if (j === "b") o[k] = v === true;
    else if (j === "n") { const n = Number(v ?? 0); if (!Number.isFinite(n) || n < 0 || n > 1e7) throw new Tolak("Ada angka yang tidak wajar."); o[k] = Math.round(n * 100) / 100; }
    else if (j === "j?") { const s = String(v ?? "").trim(); if (s && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw new Tolak("Jam tidak dikenali."); o[k] = s; }
    else if (j === "d") { if (!/^\d{4}-\d\d-\d\d$/.test(v || "")) throw new Tolak("Tanggal tidak dikenali."); o[k] = v; }
    else { const s = String(v ?? "").trim().slice(0, 600); if (!s && !j.endsWith("?")) throw new Tolak("Ada isian yang masih kosong."); o[k] = s; }
  }
  return o;
}
const KOL = ["setelan", "alat", "isi", "lap", "minta", "putusan", "masuk", "opname", "batal", "klar", "ajuan", "log", "operator", "masalah", "tanggap", "naik", "eos", "eosok", "logo", "rencana", "aktif", "periksa"];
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
function bacaPdf(b64) {
  const m = /^data:application\/pdf;base64,([A-Za-z0-9+/=]+)$/.exec(b64 || "");
  if (!m) throw new Tolak("Berkas tidak dikenali. Pakai foto atau PDF.");
  const b = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  if (b.length > 3000000) throw new Tolak("PDF paling besar 3 MB."); if (String.fromCharCode(...b.slice(0, 5)) !== "%PDF-") throw new Tolak("PDF ini rusak.");
  return b;
}
// Satu lampiran: foto dari kamera atau PDF, dengan cap waktu dan lokasi dari HP yang dicocokkan dengan jam server.
function bacaBukti(d, c, acuan, pdf) {
  const jp = String(d).startsWith("data:application/pdf"); if (jp && !pdf) throw new Tolak("Bagian ini harus foto langsung, bukan PDF.");
  const o = { b: jp ? bacaPdf(d) : bacaFoto(d), id: acak(16) + (jp ? ".pdf" : "") }; if (jp || !c) return o;
  const at = Number(c.at) || 0, l = Array.isArray(c.lok) && c.lok.length === 3 && c.lok.every((n) => Number.isFinite(n)) ? c.lok : null;
  o.c = { at, lg: c.lg === true, ls: c.ls === true, ...(l && Math.abs(l[0]) <= 90 && Math.abs(l[1]) <= 180 ? { lok: [Math.round(l[0] * 1e5) / 1e5, Math.round(l[1] * 1e5) / 1e5, Math.round(l[2])] } : {}), ...(Math.abs(acuan - at) > 18e5 ? { basi: true } : {}) };
  return o;
}
const SLOT = { kendaraan: false, sebab: true, tambahan: true };
async function simpanFoto(us, id, b) {
  const r = await fetch(`${env("SUPABASE_URL")}/storage/v1/object/foto/${us}/${id}${id.endsWith(".pdf") ? "" : ".jpg"}`, { method: "POST", headers: { Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, apikey: env("SUPABASE_SERVICE_ROLE_KEY"), "Content-Type": id.endsWith(".pdf") ? "application/pdf" : "image/jpeg" }, body: b });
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
  const utama = it.foto ? bacaBukti(it.foto, it.cap, at, ["masuk", "klar", "ajuan", "minta", "masalah", "tanggap"].includes(kol)) : null, foto = utama?.id || "";
  const lain = (Array.isArray(it.bukti) ? it.bukti : []).slice(0, 4).filter((b) => b && Object.hasOwn(SLOT, b.k) && b.d).map((b) => ({ k: b.k, ...bacaBukti(b.d, b.c, at, SLOT[b.k]) })), ada2 = (k) => lain.some((b) => b.k === k);
  let kabar = null;
  await sql.begin(async (q) => {
    await q`select pg_advisory_xact_lock(7001,hashtext(${p.usaha}))`;
    const [ada] = await q`select isi from data where usaha=${p.usaha} and kol=${kol} and id=${it.id}`;
    if (foto.endsWith(".pdf") && ["alat", "operator"].includes(kol)) throw new Tolak("Bagian ini harus foto.");
    if (ada && !["alat", "setelan", "operator"].includes(kol) && !(kol === "putusan" && ada.isi.status === "naik")) { if (ada.isi.uid === p.id) return; throw new Tolak("Catatan ini sudah ada."); }
    const raw = await muat(q, p.usaha), D = rakit(raw), t = hari(at);
    const cap = { uid: p.id, petugas: p.nama, at, v: 2, ...(foto ? { foto } : {}), ...(utama?.c ? { cap: utama.c } : {}), ...(lain.length ? { bukti: lain.map(({ k, id, c }) => ({ k, id, ...(c ? { c } : {}) })) } : {}), ...(luring && kini - at > 6e5 ? { terima: kini } : {}) };
    const alat = () => { const a = D.alat.find((a) => a.id === x.alat); if (!a || a.aktif === false) throw new Tolak("Alat tidak ditemukan atau tidak aktif."); return a; };
    const proyek = () => { if (!D.set.proyek.includes(x.proyek)) throw new Tolak("Proyek tidak ditemukan."); return x.proyek; };
    const wajibFoto = () => { if (D.set.foto && !foto && !it.tanpaFoto) throw new Tolak("Foto wajib dilampirkan."); };
    let d;
    if (kol === "isi") {
      const a = alat(); if (!foto && !it.tanpaFoto) throw new Tolak("Ambil dulu foto saat pengisian.");
      const { kartu, tanpaKartu, cocok, ...y } = x;
      if (!cocok) throw new Tolak("Cocokkan dulu alat di depan Anda dengan foto yang terdaftar."); let op = null, tk = "";
      if (kartu) { op = D.operator.find((o) => o.kode === kartu && kartuSah(o) && o.alat.includes(a.id)); if (!op && !luring) throw new Tolak("Kartu ini tidak berlaku untuk alat tersebut."); if (!op) tk = "kartu tidak berlaku"; }
      else { if (!tanpaKartu) throw new Tolak("Pindai kartu operator, atau pilih alasan tanpa kartu."); tk = tanpaKartu; }
      if (!op && !x.operator) throw new Tolak("Isi nama operatornya.");
      // Satu operator hanya bisa menjalankan satu alat. Jalur tanpa kartu ikut diperiksa lewat namanya.
      const orangnya = op || cariOp(D, x.operator) || { nama: x.operator }, cek = cekOp(D, orangnya, a, t), lain2 = cek.kunci && D.alat.find((z) => z.id === cek.kunci)?.nama;
      if (cek.kunci && !luring) throw new Tolak(`${orangnya.nama} masih memegang ${lain2} hari ini. Ajukan izin pindah alat dulu.`);
      if (!cek.kunci && !x.kupon && x.liter > cek.sisa && !luring) throw new Tolak(`Sisa jam ${orangnya.nama} hanya cukup untuk ${nf(cek.sisa)} L di alat ini.`);
      if (a.meter === "rusak") y.hm = meter(D, a);
      let ak = null, rc = null;
      if (ALUR) {
        rc = x.kupon || rencanaAlat(D, a.id, t)?.putus?.status === "setuju"; ak = barcode(D, a.id, t);
        if (!luring) {
          if (!rc) throw new Tolak(`BBM ${a.nama} hari ini belum disetujui Site Manager.`, 403);
          if (!ak) throw new Tolak(`Barcode ${a.nama} belum diaktifkan Supervisor.`, 403);
          const beda = ak.kartu || ak.opId; if (beda && orangnya.id && beda !== orangnya.id) throw new Tolak(`Barcode ini diaktifkan untuk ${ak.operator}, bukan ${orangnya.nama}.`);
        }
      }
      if (!x.liter) throw new Tolak("Isi jumlah liternya.");
      const h = hitung(a, D, t).at(-1), k = x.kupon ? h?.kupon.find((k) => k.id === x.kupon) : null, sk = stok(D, a.proyek).buku;
      const jatah = Math.max(0, Math.min(sk, x.kupon ? k?.sisa ?? 0 : !h || h.kunci ? 0 : h.sisa)), lewat = r1(Math.max(0, x.liter - jatah));
      if (!luring) {
        if (x.liter > sk) throw new Tolak(`Stok tangki menurut catatan tinggal ${nf(sk)} L.`);
        if (lewat) throw new Tolak(h?.kunci && !x.kupon ? `Jatah terkunci. Laporan ${hr(h.kunci)} belum masuk.` : `Melebihi sisa ${nf(jatah)} L. Ajukan lembur atau tambahan lebih dulu.`);
        if (y.hm < meter(D, a)) throw new Tolak(`Meter tidak boleh mundur dari ${nf(meter(D, a))}.`);
      }
      if (a.kapasitas && x.liter > a.kapasitas) throw new Tolak(`Kapasitas tangki alat ini hanya ${nf(a.kapasitas)} L.`);
      d = { ...y, operator: op ? op.nama : x.operator, ...(op ? { kartu: op.id } : orangnya.id ? { opId: orangnya.id } : {}), ...(cek.kunci ? { opGanda: cek.kunci } : {}), ...(tk ? { tanpaKartu: tk } : {}), kupon: k ? x.kupon : "", proyek: a.proyek, tgl: t, ...(lewat ? { lewat } : {}), ...(ak ? { aktif: ak.id } : ALUR ? { tanpaAktif: true } : {}), ...(ALUR && !rc ? { tanpaRencana: true } : {}) };
    } else if (kol === "rencana") {
      // Daftarnya disusun server dari jatah hari ini, jadi jumlahnya tidak bisa diketik sendiri.
      const pr = proyek(), sudah = new Set(D.rencana.filter((r) => r.tgl === t && r.proyek === pr && !["tolak", "batal"].includes(r.putus?.status)).flatMap((r) => r.daftar.map((z) => z.id)));
      const daftar = susun(D, pr, t).filter(({ a, h }) => !h.kunci && h.sisa > 0 && !sudah.has(a.id)).map(({ a, h }) => ({ id: a.id, liter: h.sisa }));
      if (!daftar.length) throw new Tolak(sudah.size ? "Semua alat yang jatahnya terbuka sudah masuk rencana hari ini." : "Belum ada alat yang jatahnya terbuka. Tunggu laporan jam kerja kemarin.");
      const liter = r1(daftar.reduce((s, z) => s + z.liter, 0)); d = { ...x, tgl: t, daftar, liter }; kabar = { ke: "setuju", judul: "Rencana BBM hari ini", isi: `${pr}: ${daftar.length} alat, ${nf(liter)} L` };
    } else if (kol === "aktif") {
      const a = alat(), lama = barcode(D, a.id, t); if (!foto && !it.tanpaFoto) throw new Tolak("Ambil dulu foto meter alatnya.");
      const op = x.kartu ? D.operator.find((o) => o.kode === x.kartu && kartuSah(o) && o.alat.includes(a.id)) : null; if (x.kartu && !op && !luring) throw new Tolak("Kartu ini tidak berlaku untuk alat tersebut.");
      if (!x.kartu && !x.tanpaKartu) throw new Tolak("Pindai kartu operator, atau pilih alasan tanpa kartu."); if (!op && !x.operator) throw new Tolak("Isi nama operatornya.");
      const o = op || cariOp(D, x.operator) || { nama: x.operator }, cek = cekOp(D, o, a, t); if (cek.kunci && !luring) throw new Tolak(`${o.nama} masih memegang ${D.alat.find((z) => z.id === cek.kunci)?.nama} hari ini. Ajukan izin pindah alat dulu.`);
      if (lama && kunciOp(lama.operator) === kunciOp(o.nama)) throw new Tolak("Barcode alat ini sudah aktif dan belum dipakai.");
      if (a.meter === "rusak") x.hm = meter(D, a); else if (x.hm < meter(D, a) && !luring) throw new Tolak(`Meter tidak boleh mundur dari ${nf(meter(D, a))}.`);
      if (D.lap.some((l) => l.alat === a.id && l.tgl >= t) && !D.minta.some((m) => m.alat === a.id && m.jenis !== "pindah" && m.putus?.status === "setuju" && plus(m.tgl, 1) >= t)) throw new Tolak("Alat ini sudah dilaporkan selesai hari ini.");
      d = { alat: a.id, proyek: a.proyek, tgl: t, hm: x.hm, operator: o.nama, ...(op ? { kartu: op.id } : o.id ? { opId: o.id } : {}), ...(op ? {} : { tanpaKartu: x.tanpaKartu || "kartu tidak berlaku" }) };
      kabar = { ke: "logistik", judul: "Barcode aktif", isi: `${a.nama}, operator ${o.nama}. Siap diisi.` };
    } else if (kol === "periksa") {
      const pr = proyek(), L = x.lap.map((i) => D.lap.find((l) => l.id === i && l.proyek === pr)); if (!L.length || L.some((l) => !l)) throw new Tolak("Laporan tidak ditemukan."); if (L.some((l) => l.cek)) throw new Tolak("Laporan ini sudah diperiksa.");
      if (!["ok", "janggal"].includes(x.status)) throw new Tolak("Pilih hasil pemeriksaannya."); if (L.some((l) => l.uid === p.id)) throw new Tolak("Tidak bisa memeriksa laporan sendiri.");
      if (x.status === "janggal") { if (L.length > 1) throw new Tolak("Tandai satu per satu."); if (x.catatan.length < 5) throw new Tolak("Tulis apa yang janggal."); kabar = { ke: L[0].uid, judul: "Laporan jam kerja perlu dijelaskan", isi: `${D.alat.find((a) => a.id === L[0].alat)?.nama}, ${hr(L[0].tgl)}: ${x.catatan}` }; }
      d = { ...x, tgl: t };
    } else if (kol === "lap") {
      const a = alat(); wajibFoto();
      const L = D.lap.filter((l) => l.alat === a.id).sort((m, n) => (m.tgl < n.tgl ? -1 : 1)).at(-1), awal = ALUR ? meterAwal(D, a, x.tgl, L) : L ? +L.hm : +a.hmAwal, min = L ? plus(L.tgl, 1) : a.mulai;
      if (x.tgl < min || x.tgl > t) throw new Tolak(L && x.tgl <= L.tgl ? `Laporan sampai ${hr(L.tgl)} sudah ada.` : "Tanggal laporan tidak sesuai.");
      const pakaiSesi = x.rusak && u(a) === "jam", js = pakaiSesi ? jamSesi(x.sesi) : null; if (js?.salah) throw new Tolak(js.salah);
      const jam = r1(pakaiSesi ? js.jam : x.rusak ? x.jam : x.hm - awal), n = Math.round((Date.parse(x.tgl) - Date.parse(min)) / 864e5) + 1;
      if (jam < 0) throw new Tolak(`Meter lebih kecil dari angka awal ${nf(awal)}.`);
      if (u(a) === "jam" && jam > 24 * n) throw new Tolak("Jam kerja tidak masuk akal, periksa angka meternya.");
      if (jam < norma(a, x.tgl).std) {
        if (!x.ket) throw new Tolak("Pilih alasan kenapa kurang dari standar.");
        if (x.ket !== "Libur") {
          const m = x.masalah ? D.masalah.find((m) => m.id === x.masalah && m.proyek === a.proyek) : null; if (x.masalah && !m) throw new Tolak("Kejadian itu tidak ditemukan.");
          if (!x.dari || !x.sampai) throw new Tolak("Isi dari jam berapa sampai jam berapa."); if (x.dari === x.sampai) throw new Tolak("Jam mulai dan selesai tidak boleh sama.");
          if (!m && !ada2("sebab") && !it.tanpaFoto) throw new Tolak("Lampirkan bukti kenapa jam kerjanya kurang.");
        } else { x.dari = x.sampai = ""; }
      } else { x.dari = x.sampai = x.masalah = ""; }
      d = { ...x, jam, hm: x.rusak ? r1(awal + jam) : x.hm, sesi: pakaiSesi ? x.sesi : [], proyek: a.proyek };
      kabar = { ke: "logistik", judul: "Salinan laporan kerja", isi: `${a.nama}, ${hr(x.tgl)}: ${nf(jam)} ${u(a)}${pakaiSesi && x.sesi.length ? " (" + teksSesi(x.sesi) + ")" : ""}. Dicatat ${p.nama}` };
    } else if (kol === "masuk") {
      proyek(); if (!x.liter) throw new Tolak("Isi liter yang diterima.");
      if (!it.tanpaFoto && !foto) throw new Tolak("Lampirkan surat jalannya."); if (!it.tanpaFoto && !ada2("kendaraan")) throw new Tolak("Ambil foto kendaraan dengan plat yang terlihat.");
      x.plat = platRapi(x.plat); x.platDatang = platRapi(x.platDatang); if (!x.plat) throw new Tolak("Isi nomor plat di surat jalan."); if (x.platDatang === x.plat) x.platDatang = "";
      if (ALUR && !x.po) throw new Tolak("Isi nomor PO dari bagian pembelian.");
      if (x.ajuan) { const j = D.ajuan.find((j) => j.id === x.ajuan); if (j?.putus?.status !== "setuju" || D.masuk.some((m) => m.ajuan === x.ajuan)) throw new Tolak("Pengajuan itu belum disetujui atau sudah diterima."); }
      d = { ...x, tgl: t };
    } else if (kol === "opname") { proyek(); wajibFoto(); d = { ...x, tgl: t }; }
    else if (kol === "minta") {
      const a = alat(), l = x.jenis === "lembur";
      if (x.jenis === "pindah") {
        const o = D.operator.find((o) => o.id === x.op); if (!o || !kartuSah(o) || !o.alat.includes(a.id)) throw new Tolak("Kartu operator ini tidak berlaku untuk alat tujuan.");
        const k = kerjaOp(D, o, t), A = D.alat.find((z) => z.id === k.aktif); if (!A || A.id === a.id) throw new Tolak(`${o.nama} tidak sedang memegang alat lain hari ini.`);
        if (D.minta.some((m) => m.jenis === "pindah" && m.op === o.id && m.tgl === t && !m.putus)) throw new Tolak("Permintaan pindah sebelumnya belum diputuskan.");
        const L = D.lap.filter((l) => l.alat === A.id).sort((m, n) => (m.tgl < n.tgl ? -1 : 1)).at(-1), awal = L ? +L.hm : +A.hmAwal, n = norma(A, t), rs = A.meter === "rusak" || u(A) === "km";
        if (!rs && x.hmDari < meter(D, A)) throw new Tolak(`Meter ${A.nama} tidak boleh mundur dari ${nf(meter(D, A))}.`);
        const jamAwal = r1(rs ? x.jamAwal : x.hmDari - awal), pakai = r1(k.pakai + jamAwal), sisa = r1(Math.max(0, n.std - pakai)); if (jamAwal > 24) throw new Tolak("Jam kerja tidak masuk akal, periksa angka meternya.");
        if (!sisa) throw new Tolak(`Jam kerja ${o.nama} hari ini sudah habis.`); if (!x.jam || x.jam > sisa) throw new Tolak(`Sisa jam ${o.nama} hari ini ${nf(sisa)} jam.`);
        d = { ...x, tgl: t, liter: 0, dari: A.id, operator: o.nama, jamAwal, pakai, proyek: a.proyek };
        kabar = { ke: "setuju", judul: "Operator pindah alat", isi: `${o.nama}, ${A.nama} ke ${a.nama}, ${nf(x.jam)} jam. ${x.alasan}` };
      } else {
      if (!l && x.jenis !== "tambahan") throw new Tolak("Jenis permintaan tidak dikenali.");
      if (!(l ? x.jam : x.liter)) throw new Tolak("Isi jumlah yang diminta.");
      if (l && u(a) === "jam" && x.jam > 16) throw new Tolak("Lembur paling banyak 16 jam.");
      if (x.tgl < plus(t, -3) || x.tgl > plus(t, 1)) throw new Tolak("Tanggal paling lama 3 hari lalu.");
      d = { alat: x.alat, tgl: x.tgl, jenis: x.jenis, alasan: x.alasan, jam: l ? x.jam : 0, liter: l ? 0 : x.liter, proyek: a.proyek };
      kabar = { ke: "setuju", judul: l ? "Permintaan lembur" : "Permintaan tambahan solar", isi: `${a.nama}, ${l ? nf(x.jam) + " " + u(a) : nf(x.liter) + " L"}. ${x.alasan}` }; }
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
      const r = menungguPutus(D).find((m) => (m.pid || m.id) === it.id);
      if (!r || r.putus) throw new Tolak("Permintaan tidak ditemukan.");
      if (!["setuju", "tolak", "naik"].includes(x.status)) throw new Tolak("Pilih keputusan.");
      if (x.status === "naik" && p.peran !== "penyetuju") throw new Tolak("Pilih setujui atau tolak.");
      const tahan = wenang(p.peran, r, D.set, at, p.id); if (tahan) throw new Tolak(tahan, 403);
      if (x.status === "naik" && !x.catatan) throw new Tolak("Tulis kenapa perlu diputuskan Project Manager.");
      if (x.status === "tolak" && !x.catatan) throw new Tolak("Tulis alasan penolakan di catatan.");
      if (x.status === "setuju" && wajibCatatan(r) && !x.catatan) throw new Tolak("Di luar pemakaian normal. Tulis catatan atau perintahnya.");
      if (x.status === "setuju" && !r.kunci && !r.pid && !r.daftar) {
        const q = ["lembur", "pindah"].includes(r.jenis) ? "jam" : "liter"; if (!x[q]) throw new Tolak("Isi jumlah yang disetujui.");
        if (r.jenis === "pindah" && x.jam > r.jam) throw new Tolak(`Paling banyak ${nf(r.jam)} jam, sesuai sisa jam kerjanya.`);
        if (x[q] !== r[q] && !x.catatan) throw new Tolak("Jumlahnya diubah. Tulis alasannya di catatan.");
      }
      const jd = judulMinta(r).slice(0, 120), akhir = x.status === "setuju" && p.peran === "penyetuju" && perluPM(D, r, x);
      d = { ...x, oleh: p.nama, ...(r.naik ? { dari: { oleh: r.naik.oleh, at: r.naik.at, catatan: r.naik.catatan } } : {}) };
      if (x.status === "naik" || akhir) {
        if (akhir) d.rekom = { jam: x.jam, liter: x.liter }; d.status = "naik"; d.jam = d.liter = 0; kabar = { ke: "pm", judul: akhir ? "Perlu persetujuan akhir" : "Perlu keputusan Project Manager", isi: `${jd}. ${x.catatan}`.slice(0, 160) };
        await tulis(q, p.usaha, "log", acak(8), { ...cap, proyek: r.proyek || "", teks: `${akhir ? "Disetujui Site Manager, menunggu Project Manager" : "Diteruskan ke Project Manager"}: ${jd}. Catatan: ${x.catatan}` });
      }
      else kabar = { ke: r.uid, judul: x.status === "setuju" ? "Disetujui" : "Ditolak", isi: jd };
    } else if (kol === "batal") {
      const [k, i] = it.id.split("."); if (!["isi", "lap", "masuk", "opname", ...(ALUR ? ["putusan"] : [])].includes(k) || !raw[k][i]) throw new Tolak("Catatan tidak ditemukan.");
      if (k === "putusan") {
        const P = raw.putusan[i]; if (P.status !== "setuju") throw new Tolak("Hanya izin yang sudah disetujui yang bisa dibatalkan."); if (D.masuk.some((m) => m.ajuan === i)) throw new Tolak("BBM pembelian ini sudah diterima.");
        const r = D.alat.find((a) => "alat-" + a.id === i) || D.operator.find((o) => o.pid === i) || [...D.rencana, ...D.minta, ...D.klar, ...D.ajuan].find((m) => m.id === i); if (!r) throw new Tolak("Izin ini sudah diganti dengan yang lebih baru."); kabar = { ke: r.uid, judul: "Izin dibatalkan Project Manager", isi: `${judulMinta(r)}. ${x.alasan}`.slice(0, 160) }; x.proyek = r.proyek;
      }
      if (k === "lap" && D.lap.some((l) => l.alat === raw[k][i].alat && l.tgl > raw[k][i].tgl)) throw new Tolak("Batalkan dulu laporan yang lebih baru.");
      d = { ...x, oleh: p.nama };
    } else if (kol === "alat") {
      if (ada && !["kelola", "penyetuju"].includes(p.peran)) throw new Tolak("Hanya Adm. Alat Berat yang bisa mengubah data alat.", 403);
      if (ada && !x.alasan) throw new Tolak("Tulis alasan perubahannya."); const alasan = x.alasan; delete x.alasan;
      proyek(); if (D.alat.some((a) => a.id !== it.id && a.seri && a.seri.toLowerCase() === x.seri.toLowerCase())) throw new Tolak("Nomor seri atau plat ini sudah terdaftar di alat lain.");
      if (!foto && !raw.alat[it.id]?.foto) throw new Tolak("Foto alat wajib dilampirkan.");
      const th = Number(t.slice(0, 4)); if (x.tahun && (!Number.isInteger(x.tahun) || x.tahun < 1960 || x.tahun > th + 1)) throw new Tolak("Tahun pembuatan tidak wajar.");
      if (!x.tahun && !Object.hasOwn(KELAS, x.kelas)) throw new Tolak("Isi tahun pembuatan atau pilih kelas usianya."); x.kelas = kelasAlat(x, t);
      if (!x.lph || !x.std) throw new Tolak("Acuan dan standar harus lebih dari 0.");
      if (p.maks_unit && (!raw.alat[it.id] || (x.aktif && raw.alat[it.id].aktif === false)) && Object.entries(raw.alat).filter(([i, a]) => i !== it.id && a.aktif !== false).length >= p.maks_unit) throw new Tolak(`Paket ini untuk ${p.maks_unit} unit aktif. Tambah paketnya di Lainnya, Langganan, atau nonaktifkan unit yang tidak dipakai.`);
      const l = raw.alat[it.id], { lph, std, ...z } = x, n = { mulai: t, lph, std };
      if (ALUR && l && p.peran === "kelola" && !D.alat.find((a) => a.id === it.id).belum) { const s = norma(l, t); if (s.lph !== lph || s.std !== std || l.kapasitas !== x.kapasitas) throw new Tolak("Acuan, standar, dan kapasitas alat yang sudah disetujui hanya bisa diubah Site Manager.", 403); }
      let N = l ? l.norma : [n]; if (l) { const s = norma(l, t); if (s.lph !== lph || s.std !== std) N = [...N.filter((y) => y.mulai !== t), n]; }
      d = { ...z, ...(l?.foto ? { foto: l.foto } : {}), norma: N, mulai: l?.mulai || t, hmAwal: l ? l.hmAwal : x.hmAwal, saldoAwal: l ? l.saldoAwal : x.saldoAwal, satuan: l ? l.satuan : x.satuan === "km" ? "km" : "jam", aktif: l ? x.aktif : true, ...(l ? { ...(l.perlu ? { perlu: true } : {}), ...(l.bos ? { bos: true } : {}) } : ALUR ? { perlu: true } : {}) };
      if (ALUR && !l) kabar = { ke: "setuju", judul: "Alat baru perlu disetujui", isi: `${x.nama}, ${x.seri}, acuan ${nf(lph, 2)} L` };
      await tulis(q, p.usaha, "log", acak(8), { ...cap, ...(ada ? { alasan } : {}), proyek: x.proyek, teks: `Data alat ${x.nama}: acuan ${lph}, standar ${std}, kapasitas ${x.kapasitas} L, kelas usia ${x.kelas}, ${d.aktif ? "aktif" : "tidak aktif"}` });
    } else if (kol === "operator") {
      proyek(); const l = raw.operator[it.id]; if (!x.alat.length || x.alat.some((i) => !raw.alat[i])) throw new Tolak("Pilih alat yang dipegang operator ini.");
      if (l && !x.alasan) throw new Tolak("Tulis alasan perubahannya.");
      const { ganti, nik, izin, alasan, ...z } = x, kode = l && !ganti ? l.kode : acak(16);
      if (x.alat.some((i) => D.alat.find((a) => a.id === i).aktif === false || raw.alat[i].proyek !== x.proyek)) throw new Tolak("Alat itu tidak aktif di proyek ini.");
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
      if (ubah && d.aktif) kabar = { ke: "setuju", judul: "Kartu operator baru", isi: `${x.nama}, ${x.alat.map((i) => raw.alat[i].nama).join(", ")}` };
      await tulis(q, p.usaha, "log", acak(8), { ...cap, ...(l ? { alasan } : {}), proyek: x.proyek, teks: `Kartu operator ${x.nama}: ${x.alat.map((i) => raw.alat[i].nama).join(", ")}${d.aktif ? "" : ", dimatikan"}${ganti ? ", kartu lama diganti" : ""}` });
    } else if (kol === "setelan") {
      const pr = [...new Set((Array.isArray(it.isi?.proyek) ? it.isi.proyek : []).map((s) => String(s).trim().slice(0, 80)).filter(Boolean))].slice(0, 50);
      if (!pr.length) throw new Tolak("Tulis minimal satu proyek.");
      const h = D.set.proyek.find((y) => !pr.includes(y) && D.alat.some((a) => a.proyek === y)); if (h) throw new Tolak(`“${h}” masih punya alat. Pindahkan alatnya dulu.`);
      const lama = raw.setelan.umum; if (lama && !x.alasan) throw new Tolak("Tulis alasan perubahannya."); const { alasan, ...z } = x; z.naikP = Math.min(24, z.naikP || 2); z.naikB = Math.min(168, z.naikB || 24); z.batas = Math.min(100, z.batas || lama?.batas || 20);
      for (const [k, n] of [["koefA", 1], ["koefB", 1.05], ["koefC", 1.1], ["koefD", 1.2]]) { z[k] = z[k] || lama?.[k] || n; if (z[k] < 0.8 || z[k] > 2) throw new Tolak("Koefisien usia antara 0,8 dan 2."); }
      it.id = "umum"; d = { ...z, proyek: pr };
      await tulis(q, p.usaha, "log", acak(8), { ...cap, ...(lama ? { alasan } : {}), proyek: "", teks: `Pengaturan: harga ${x.harga}, batas di atas acuan ${x.toleransi}%, batas selisih ${x.tolStok} L, foto ${x.foto ? "wajib" : "tidak wajib"}, masalah naik setelah ${z.naikP} jam kalau penting dan ${z.naikB} jam kalau biasa, batas Site Manager ${z.batas}%, koefisien usia A ${z.koefA}, B ${z.koefB}, C ${z.koefC}, D ${z.koefD}` });
    } else if (kol === "masalah") {
      proyek(); if (!JENIS.includes(x.jenis) || !Object.hasOwn(TINGKAT, x.tingkat)) throw new Tolak("Pilih jenis dan tingkatnya.");
      if (x.alat.some((i) => raw.alat[i]?.proyek !== x.proyek)) throw new Tolak("Alat itu bukan di proyek ini."); if (x.tgl > t || x.tgl < plus(t, -3)) throw new Tolak("Tanggal paling lama 3 hari lalu.");
      if (x.uraian.length < 5) throw new Tolak("Ceritakan kejadiannya lebih jelas."); if (!foto && x.tingkat !== "darurat" && !it.tanpaFoto) throw new Tolak("Lampirkan foto atau PDF sebagai bukti.");
      const lv = tahapAwal(x.tingkat, p.peran); d = { ...x, lv }; if (x.tingkat !== "catatan") kabar = { ke: "tahap", lv, darurat: x.tingkat === "darurat", judul: `${x.tingkat === "darurat" ? "DARURAT: " : "Masalah baru: "}${x.jenis}`, isi: x.uraian.slice(0, 140) };
    } else if (kol === "tanggap") {
      const m = D.masalah.find((m) => m.id === x.masalah); if (!m) throw new Tolak("Masalah tidak ditemukan."); const e = eskalasi(m, D.set, at), th = TAHAP[p.peran];
      if (e.tutup) throw new Tolak("Masalah ini sudah ditutup."); if (!["tangani", "naik", "catat", "tutup"].includes(x.aksi)) throw new Tolak("Pilih tindakannya.");
      if (x.aksi === "tangani" && th < 1) throw new Tolak("Yang menangani adalah Supervisor atau atasannya."); if (x.aksi === "naik" && e.lv >= PUNCAK) throw new Tolak("Masalah ini sudah di tangan Master.");
      if (x.aksi === "tutup") {
        if (m.tingkat === "catatan") { if (!x.sampai) throw new Tolak("Isi jam selesainya."); if (m.uid !== p.id && th < 1) throw new Tolak("Hanya pelapor atau Supervisor yang bisa menyelesaikan.", 403); }
        else { if (th < e.lv) throw new Tolak(`Hanya ${JENJANG[e.lv]}${e.lv < PUNCAK ? " atau atasannya" : ""} yang bisa menutup.`, 403); if (m.uid === p.id && p.peran !== "pemilik") throw new Tolak("Laporan sendiri harus ditutup orang lain."); if (x.penyebab.length < 5 || !x.pj) throw new Tolak("Isi penyebab dan penanggung jawabnya."); }
      }
      d = { ...x, th, tgl: t, proyek: m.proyek, ...(x.aksi === "naik" ? { lv: e.lv + 1 } : {}) };
      kabar = x.aksi === "naik" ? { ke: "tahap", lv: e.lv + 1, judul: `Masalah dinaikkan: ${m.jenis}`, isi: x.isi.slice(0, 140) } : { ke: m.uid, judul: { tangani: "Masalah sedang ditangani", catat: "Kabar masalah", tutup: "Masalah selesai" }[x.aksi], isi: x.isi.slice(0, 140) };
    } else if (kol === "eos") {
      const pr = proyek(); if (x.tgl > t) throw new Tolak("Tanggalnya belum lewat."); const L = D.eos.filter((e) => e.proyek === pr && e.tgl === x.tgl), R = ringkasHari(D, pr, x.tgl);
      if (!R.alat.length) throw new Tolak("Belum ada alat di tanggal itu."); if (R.belumLapor.length) throw new Tolak(`Belum lapor jam kerja: ${R.belumLapor.join(", ")}.`); delete R.belumLapor;
      if (L.length) { if (tetap(L[0].hasil) === tetap(R)) throw new Tolak("Data tanggal ini sudah terkirim dan tidak ada perubahan."); if (!x.alasan) throw new Tolak("Tanggal ini sudah pernah dikirim. Tulis kenapa dikirim ulang."); }
      d = { proyek: pr, tgl: x.tgl, alasan: x.alasan, versi: L.length + 1, hasil: R }; kabar = { ke: "setuju", office: true, judul: "Data harian siap diinput ke EOS", isi: `${pr}, ${hr(x.tgl)}${L.length ? `, kiriman ke-${L.length + 1}` : ""}` };
    } else if (kol === "eosok") {
      const e = D.eos.find((e) => e.id === it.id); if (!e) throw new Tolak("Kiriman tidak ditemukan."); if (!bolehExcel(p)) throw new Tolak("Akun ini tidak menginput EOS.", 403);
      d = { ...x, proyek: e.proyek }; kabar = { ke: e.uid, judul: "Sudah masuk EOS", isi: `${e.proyek}, ${hr(e.tgl)}` };
    }
    if (p.peran === "penyetuju" && (["minta", "operator"].includes(kol) || kol === "alat" && !ada)) { d.bos = true; if (kabar?.ke === "setuju") kabar.bos = true; } // tidak boleh memutuskan permintaannya sendiri
    for (const f of [utama, ...lain]) if (f) await simpanFoto(p.usaha, f.id, f.b); // hanya setelah semua pemeriksaan lolos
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
  const peran = { logistik: ["logistik"], pm: ["pm"], pemilik: ["pemilik"], setuju: k.office ? ["kelola", "pantau"] : k.bos ? ["pm"] : ["penyetuju"], tahap: k.darurat ? ["penyetuju", "pm", "pemilik", "pantau"] : k.lv >= 4 ? ["pemilik", "pantau"] : k.lv === 3 ? ["pm"] : k.lv === 2 ? ["penyetuju"] : ["pengawas"] }[k.ke];
  const L = await sql`select l.* from langganan l join pengguna p on p.id=l.pengguna where p.usaha=${us} and p.aktif and ${peran ? sql`p.peran = any(${peran})` : sql`p.id=${k.ke}`} and p.id<>${kecuali}`;
  if (!L.length) return;
  const v = await vapid(); webpush.setVapidDetails("https://logistikproyek.github.io/", v.publicKey, v.privateKey);
  await Promise.all(L.map((l) => webpush.sendNotification({ endpoint: l.endpoint, keys: l.kunci }, JSON.stringify({ judul: k.judul, isi: k.isi }), { TTL: 86400, urgency: "high", timeout: 8000 }).catch(async (e) => { if ([404, 410].includes(e.statusCode)) await sql`delete from langganan where endpoint=${l.endpoint}`; else console.error("kabar", e.statusCode); })));
}

// Masalah yang melewati batas waktu naik sendiri. Dipanggil pengatur waktu basis data, dan ikut diperiksa saat ada yang memakai aplikasi.
let terakhirDetak = 0;
async function detak() {
  if (Date.now() - terakhirDetak < 6e4) return 0; terakhirDetak = Date.now(); let n = 0;
  const T = {}; for (const r of await sql`select d.usaha,d.kol,d.id,d.isi from data d join usaha u on u.id=d.usaha where not u.dihentikan and d.kol in('masalah','tanggap','setelan') and exists(select 1 from data m where m.usaha=d.usaha and m.kol='masalah' and m.isi->>'tingkat'<>'catatan')`) ((T[r.usaha] ??= { masalah: {}, tanggap: {}, setelan: {} })[r.kol])[r.id] = r.isi;
  for (const [us, R] of Object.entries(T)) {
    const D = rakit({ ...Object.fromEntries(KOL.map((k) => [k, {}])), ...R });
    for (const m of D.masalah) { const e = eskalasi(m, D.set, Date.now()); if (e.tutup) continue;
      for (const s of e.naik) { const [x] = await sql`insert into data(usaha,kol,id,isi) values(${us},'naik',${m.id + "-" + s.lv},${sql.json({ masalah: m.id, proyek: m.proyek, lv: s.lv, at: s.at, petugas: "Otomatis", uid: "" })}) on conflict do nothing returning id`;
        if (x && Date.now() - s.at < 864e5) { n++; await kirimKabar(us, { ke: "tahap", lv: s.lv, judul: s.lv > PUNCAK ? `Belum selesai lewat batas waktu: ${m.jenis}` : `Masalah naik ke ${JENJANG[s.lv]}: ${m.jenis}`, isi: m.uraian.slice(0, 140) }, "00000000-0000-0000-0000-000000000000").catch((e) => console.error(e)); } } }
  }
  // Permintaan yang tidak diputuskan sampai batas waktu naik ke tingkat berikutnya. Dikabarkan sekali untuk tiap tingkat.
  const TG = {}; for (const r of await sql`select d.usaha,d.kol,d.id,d.isi from data d join usaha u on u.id=d.usaha where not u.dihentikan and (d.kol in('setelan','putusan','batal') or (d.kol in('rencana','minta','klar','ajuan','operator','alat') and (d.isi->>'at')::bigint > ${Date.now() - 8 * 864e5}))`) ((TG[r.usaha] ??= {})[r.kol] ??= {})[r.id] = r.isi;
  for (const [us, R] of Object.entries(TG)) {
    const D = rakit({ ...Object.fromEntries(KOL.map((k) => [k, {}])), ...R });
    for (const m of menungguPutus(D)) { const s = posisi(m, D.set, Date.now()); if (!(s.lv === 4 || s.lv === 3 && s.sebab.startsWith("Lewat"))) continue;
      const i = m.pid || m.id, judul = judulMinta(m), [x] = await sql`insert into data(usaha,kol,id,isi) values(${us},'naik',${`izin-${i}-${s.lv}`},${sql.json({ izin: i, proyek: m.proyek, lv: s.lv, at: s.sejak, petugas: "Otomatis", uid: "", judul })}) on conflict do nothing returning id`;
      if (x) { n++; await kirimKabar(us, { ke: s.lv === 4 ? "pemilik" : "pm", judul: `Belum diputuskan ${JENJANG[s.lv - 1]}`, isi: judul.slice(0, 140) }, "00000000-0000-0000-0000-000000000000").catch((e) => console.error(e)); } }
  }
  return n;
}
// PIN lama diperiksa sebelum akun sendiri diubah. Salah lima kali, akun terkunci 15 menit.
async function cocokPin(p, pin) {
  if (sama(await sandi(String(pin || ""), p.garam), p.pin)) return;
  await sql`update pengguna set gagal=gagal+1,kunci_sampai=case when gagal+1>=5 then now()+interval '15 minutes' end where id=${p.id}`; if (p.gagal >= 4) await sql`delete from sesi where pengguna=${p.id}`; throw new Tolak("PIN lama salah.");
}
const KUNCI = ["penyetuju", "kelola", "pemilik"], LIHAT_KTP = ["pemilik", "pm", "penyetuju"]; // akun yang hanya boleh diatur pemilik
const AKSI = {
  async logo(b, p) {
    if (p.peran !== "pemilik") throw new Tolak("Khusus Master.", 403);
    await tulis(sql, p.usaha, "logo", "logo", { d: cekLogo(b.logo, Tolak), at: Date.now(), petugas: p.nama, uid: p.id }); await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: "", teks: "Logo perusahaan diganti" }); return { ok: true };
  },
  async detak() { return { ok: true, naik: await detak() }; },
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
  // Isi tautan sekali pakai: untuk siapa, tanpa memakainya.
  async awal_cek(b) {
    const k = await sha(String(b.kode || "")), [o] = await sql`select p.nama,p.jabatan,p.peran,u.nama usaha,u.kode from pengguna p join usaha u on u.id=p.usaha where p.kode_awal=${k} and p.kode_sampai>now() and p.aktif`; if (o) return { untuk: { ...o } };
    if ((await sql`select 1 from usaha where kode_awal=${k} and (kode_sampai is null or kode_sampai>now())`).length) return { untuk: null }; throw new Tolak("Tautan ini sudah dipakai atau tidak berlaku. Minta tautan baru.", 403);
  },
  async awal(b) {
    const ko = await sha(String(b.kode || "")), [o] = await sql`select id from pengguna where kode_awal=${ko}`;
    if (o) {
      const g = acak(16), h = await sandi(cekPin(b.pin), g), nb = cekNama(b.nama);
      try { await sql.begin(async (q) => {
        const [k] = await q`update pengguna set kode_awal=null,kode_sampai=null,garam=${g},pin=${h},gagal=0,kunci_sampai=null where id=${o.id} and kode_awal=${ko} and kode_sampai>now() and aktif returning usaha,nama,(select count(*)::int from pengguna z where z.usaha=pengguna.usaha and z.id<>pengguna.id and lower(z.nama)=lower(${nb})) kembar`; if (!k) throw new Tolak("Tautan ini sudah dipakai atau tidak berlaku. Minta tautan baru.", 403);
        if (k.kembar) throw new Tolak("Nama itu sudah dipakai orang lain. Tambahkan nama belakang Anda."); await q`update pengguna set nama=${nb} where id=${o.id}`;
        await q`delete from sesi where pengguna=${o.id}`; await tulis(q, k.usaha, "log", acak(8), { uid: o.id, petugas: nb, at: Date.now(), proyek: "", teks: `${nb} mengaktifkan akun ${k.nama} lewat tautan sekali pakai` });
      }); } catch (e) { if (e.code === "23505") throw new Tolak("Nama itu sudah dipakai orang lain. Tambahkan nama belakang Anda."); throw e; }
      return bukaSesi(lengkap((await sql`${AKUN()} where p.id=${o.id}`)[0]));
    }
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
  async langganan(b, p) { if (p.peran !== "pemilik") throw new Tolak("Khusus Master.", 403); return { ...(await ketHabis(p)), sisa: p.masa.sisa, aktif: p.masa.aktif }; },
  async tarik(b, p) {
    if (Date.now() - terakhirDetak > 6e5) await detak().catch((e) => console.error("detak", e));
    const R = await sql`select kol,id,isi,urut from data where usaha=${p.usaha} and urut>${Number(b.sejak) || 0} order by urut limit 4000`;
    return { saya: orang(p), data: R.map((r) => { if (r.kol !== "operator") return [r.kol, r.id, r.isi]; const { kode: _, nikh: __, ktp, ...z } = r.isi; if (LIHAT_KTP.includes(p.peran)) z.ktp = ktp; return [r.kol, r.id, z]; }), sejak: Number(R.at(-1)?.urut ?? b.sejak ?? 0), lagi: R.length === 4000 };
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
    await cocokPin(p, b.lama);
    const g = acak(16); await sql`update pengguna set garam=${g},pin=${await sandi(cekPin(b.baru), g)},gagal=0,kunci_sampai=null where id=${p.id}`;
    await sql`delete from sesi where pengguna=${p.id} and token<>${await sha(String(b.token))}`; return { ok: true };
  },
  async akun_simpan(b, p) {
    // Setiap orang mengurus datanya sendiri. Nama lama dan barunya tercatat, tugasnya tidak berubah.
    const n = cekNama(b.nama), j = String(b.jabatan || "").trim().slice(0, 60); await cocokPin(p, b.pin);
    try { await sql`update pengguna set nama=${n},jabatan=${j},gagal=0 where id=${p.id}`; } catch (e) { if (e.code === "23505") throw new Tolak("Nama itu sudah dipakai."); throw e; }
    await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: n, at: Date.now(), proyek: "", teks: `Data akun ${PERAN[p.peran]?.split(",")[0] || p.peran} diubah: nama ${p.nama} menjadi ${n}, jabatan ${j || "kosong"}` });
    return { saya: orang({ ...p, nama: n, jabatan: j }) };
  },
  async orang(b, p) { if (!["pemilik", "pm", "kelola"].includes(p.peran)) throw new Tolak("Khusus pimpinan.", 403); return { orang: (await sql`select id,nama,peran,aktif,excel,jabatan from pengguna where usaha=${p.usaha} order by aktif desc,nama`).map((x) => ({ ...x })) }; },
  async orang_simpan(b, p) {
    if (ALUR) throw new Tolak("Akun disiapkan oleh pengelola aplikasi.", 403);
    if (!["pemilik", "kelola"].includes(p.peran)) throw new Tolak("Khusus pemilik dan pengelola.", 403);
    const n = cekNama(b.nama); if (!HAK[b.peran]) throw new Tolak("Pilih tugasnya.");
    if (b.id === p.id && (b.peran !== "pemilik" || b.aktif === false)) throw new Tolak("Tidak bisa mencabut hak akun sendiri.");
    const jb = String(b.jabatan || "").trim().slice(0, 60);
    if (p.peran === "kelola") {
      const [l] = b.id ? await sql`select peran,excel from pengguna where id=${b.id} and usaha=${p.usaha}` : []; if (KUNCI.includes(b.peran) || KUNCI.includes(l?.peran)) throw new Tolak("Akun penyetuju, pengelola, dan pemilik hanya bisa diatur pemilik.", 403);
      if (b.excel === true && !l?.excel) throw new Tolak("Izin unduh Excel hanya bisa diberikan pemilik.", 403);
    }
    try {
      if (b.id) {
        const [x] = await sql`update pengguna set nama=${n},jabatan=${jb},peran=${b.peran},aktif=${b.aktif !== false},excel=${b.excel === true} where id=${b.id} and usaha=${p.usaha} returning id`; if (!x) throw new Tolak("Akun tidak ditemukan.");
        if (b.pin) { const g = acak(16); await sql`update pengguna set garam=${g},pin=${await sandi(cekPin(b.pin), g)},gagal=0,kunci_sampai=null where id=${b.id} and usaha=${p.usaha}`; }
        if ((b.pin || b.aktif === false) && b.id !== p.id) await sql`delete from sesi where pengguna=${b.id}`;
      } else { const g = acak(16); await sql`insert into pengguna(usaha,nama,jabatan,peran,excel,garam,pin) values(${p.usaha},${n},${jb},${b.peran},${b.excel === true},${g},${await sandi(cekPin(b.pin), g)})`; }
    } catch (e) { if (e.code === "23505") throw new Tolak("Nama itu sudah dipakai."); throw e; }
    await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: "", teks: `Akun ${n}: ${b.peran}${b.aktif === false ? ", dimatikan" : ""}${b.excel === true || b.peran === "pemilik" ? ", boleh unduh Excel" : ""}${b.pin ? ", PIN diatur" : ""}` });
    return { ok: true };
  },
  async asisten(b, p) { if (p.peran !== "pemilik") throw new Tolak("Khusus Master.", 403); return { asisten: await sql`select id,nama,oleh,dibuat,terakhir from asisten where usaha=${p.usaha} and not mati order by dibuat` }; },
  async asisten_baru(b, p) {
    if (p.peran !== "pemilik") throw new Tolak("Khusus Master.", 403); const n = cekNama(b.nama); if ((await sql`select 1 from asisten where usaha=${p.usaha} and not mati`).length >= 5) throw new Tolak("Paling banyak 5 sambungan. Putuskan yang tidak dipakai.");
    const k = acak(24); await sql`insert into asisten(usaha,nama,kunci,oleh) values(${p.usaha},${n},${await sha(k)},${p.nama})`;
    await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: "", teks: `Sambungan asisten AI ${n} dibuat, hanya bisa membaca` }); return { kunci: k };
  },
  async asisten_putus(b, p) {
    if (p.peran !== "pemilik") throw new Tolak("Khusus Master.", 403); if (!/^[0-9a-f-]{36}$/.test(b.id || "")) throw new Tolak("Sambungan tidak ditemukan.");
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
    const t = await req.text(); if (t.length > 9000000) throw new Tolak("Kiriman terlalu besar.", 413);
    const b = JSON.parse(t);
    if (b.aksi === "foto") {
      const p = await siapa(b.token); await jaga(p, b); if (!/^[0-9a-f]{32}(\.pdf)?$/.test(b.id || "")) throw new Tolak("Foto tidak ditemukan.", 404);
      const [k] = await sql`select isi->>'nama' nama,isi->>'proyek' proyek from data where usaha=${p.usaha} and kol='operator' and isi->>'ktp'=${b.id}`;
      if (k) { if (!LIHAT_KTP.includes(p.peran)) throw new Tolak("Foto KTP hanya untuk Site Manager dan atasannya.", 403); await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: k.proyek, teks: `Melihat foto KTP ${k.nama}` }); }
      const r = await fetch(`${env("SUPABASE_URL")}/storage/v1/object/foto/${p.usaha}/${b.id}${b.id.endsWith(".pdf") ? "" : ".jpg"}`, { headers: { Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, apikey: env("SUPABASE_SERVICE_ROLE_KEY") } });
      if (!r.ok) throw new Tolak("Foto tidak ditemukan.", 404);
      return new Response(r.body, { headers: { ...kepala, "Content-Type": b.id.endsWith(".pdf") ? "application/pdf" : "image/jpeg" } });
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
    if (b.aksi === "laporan") {
      const p = await siapa(b.token); await jaga(p, b); if (!bolehExcel(p)) throw new Tolak("Akun ini tidak punya akses Excel. Pakai PDF.", 403);
      if (!Object.hasOwn(LAPORAN, b.jenis) || !["minggu", "bulan"].includes(b.periode) || !/^\d{4}-\d\d-\d\d$/.test(b.tgl || "") || isNaN(Date.parse(b.tgl))) throw new Tolak("Pilih laporan dan periodenya.");
      const raw = await muat(sql, p.usaha), D = rakit(raw); if (!D.set.proyek.includes(b.proyek)) throw new Tolak("Proyek tidak ditemukan."); const [d, s] = periode(b.periode, b.tgl), L = laporan(D, raw, b.proyek, b.jenis, d, s), x = await bukuLaporan(L, b.proyek, p.nama);
      await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: b.proyek, teks: `Mengunduh laporan ${L.judul.toLowerCase()} ${d} sampai ${s}` });
      return new Response(x, { headers: { ...kepala, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
    }
    if (b.aksi === "eos_excel") {
      const p = await siapa(b.token); await jaga(p, b); if (!bolehExcel(p)) throw new Tolak("Akun ini tidak punya akses Excel. Pakai PDF.", 403);
      const [e] = await sql`select isi from data where usaha=${p.usaha} and kol='eos' and id=${String(b.id || "")}`; if (!e) throw new Tolak("Kiriman tidak ditemukan.", 404);
      const x = await bukuEos(e.isi, p.nama); await tulis(sql, p.usaha, "log", acak(8), { uid: p.id, petugas: p.nama, at: Date.now(), proyek: e.isi.proyek, teks: `Mengunduh data EOS ${e.isi.tgl} kiriman ke-${e.isi.versi}` });
      return new Response(x, { headers: { ...kepala, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
    }
    if (String(b.aksi).startsWith("k_")) return jawab(await KELOLA(b));
    if (!Object.hasOwn(AKSI, b.aksi)) throw new Tolak("Permintaan tidak dikenali.");
    const p = ["masuk", "awal", "awal_cek", "detak"].includes(b.aksi) ? null : await siapa(b.token); if (p) await jaga(p, b);
    return jawab(await AKSI[b.aksi](b, p));
  } catch (e) {
    if (e instanceof Tolak) return jawab({ salah: e.message, ...e.x }, e.s);
    if (e instanceof SyntaxError) return jawab({ salah: "Permintaan rusak." }, 400);
    console.error(e); return jawab({ salah: "Server sedang bermasalah. Coba lagi." }, 500);
  }
});
