// Akun super: mengatur perusahaan dan masa langganannya. Tidak pernah membaca isi catatan proyek.
import { hari, plus, PERAN } from "./mesin.js";
import { masa, tambahBulan } from "./langganan.js";
// Harga sebulan untuk n unit: paket termurah yang cukup, kelebihannya dihitung per unit.
export const harga = (h, n) => Math.min(...h.paket.map((p) => p.harga + Math.max(0, n - p.maks) * h.tambah));
// Logo kecil disimpan bersama data perusahaannya, jadi tetap tampil saat tanpa sinyal.
export function cekLogo(d, Tolak) { if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(d || "") || d.length > 200000) throw new Tolak("Logo tidak bisa dipakai. Pilih gambar lain."); return d; }
export function kelola({ sql, sha, acak, sandi, sama, cekNama, Tolak, tulis, tarif }) {
  const t = () => hari(Date.now()), teks = (v, n = 200) => String(v ?? "").trim().slice(0, n);
  const uang = (v) => { const n = Math.round(Number(v)); if (v === "" || v == null || !Number.isFinite(n) || n < 0 || n > 1e10) throw new Tolak("Periksa jumlah uangnya."); return n; };
  const cekSandi = (s) => { s = String(s || ""); if (s.length < 10 || s.length > 100) throw new Tolak("Kata sandi paling sedikit 10 huruf atau angka."); if (/^(.)\1+$/.test(s) || /^(1234567890|password|katasandi)/i.test(s)) throw new Tolak("Kata sandi terlalu mudah ditebak."); return s; };
  const bulat = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 5000) throw new Tolak("Periksa jumlah unitnya."); return n; };
  const catat = (q, us, k, isi) => q`insert into kelola_log(usaha,oleh,teks) values(${us},${k.nama},${isi})`;
  async function buka(k) { const c = acak(32); await sql`insert into sesi_pengelola values(${await sha(c)},${k.id},now()+interval '12 hours')`; await sql`delete from sesi_pengelola where berakhir<now()`; return { token: c, saya: { nama: k.nama } }; }
  async function siapa(c) { const [k] = await sql`select k.* from sesi_pengelola s join pengelola k on k.id=s.pengelola where s.token=${await sha(String(c || ""))} and s.berakhir>now()`; if (!k) throw new Tolak("Sesi berakhir. Masuk lagi.", 401); return k; }
  async function usaha(q, id) { if (!/^[0-9a-f-]{36}$/.test(id || "")) throw new Tolak("Perusahaan tidak ditemukan."); const [u] = await q`select * from usaha where id=${id} for update`; if (!u) throw new Tolak("Perusahaan tidak ditemukan."); return u; }
  const pasangLogo = (q, id, d, k) => tulis(q, id, "logo", "logo", { d: cekLogo(d, Tolak), at: Date.now(), petugas: "Pengelola", uid: "" });
  const tautan = async (q, id) => { const c = acak(16); await q`update usaha set kode_awal=${await sha(c)},kode_sampai=now()+interval '7 days' where id=${id}`; return c; };
  const tautanOrang = async (q, id) => { const c = acak(16); await q`update pengguna set kode_awal=${await sha(c)},kode_sampai=now()+interval '7 days' where id=${id}`; return c; };
  const AKSI = {
    async k_awal(b) {
      const n = cekNama(b.nama), g = acak(16), h = await sandi(cekSandi(b.sandi), g), kode = await sha(String(b.kode || ""));
      return buka(await sql.begin(async (q) => { const [k] = await q`update konfig set kode_awal=null where id=1 and kode_awal=${kode} returning id`; if (!k) throw new Tolak("Tautan ini sudah dipakai atau tidak berlaku.", 403); const [p] = await q`insert into pengelola(nama,garam,sandi) values(${n},${g},${h}) returning *`; return p; }));
    },
    async k_masuk(b) {
      const salah = new Tolak("Nama atau kata sandi salah.", 401), [k] = await sql`select * from pengelola where lower(nama)=lower(${teks(b.nama)})`;
      if (!k) { await sandi(teks(b.sandi), "x"); throw salah; }
      if (k.kunci_sampai && k.kunci_sampai > new Date()) throw new Tolak("Terlalu banyak salah. Coba lagi 15 menit lagi.", 429);
      const [c] = await sql`update pengelola set gagal=gagal+1,kunci_sampai=case when gagal+1>=5 then now()+interval '15 minutes' else null end where id=${k.id} and gagal<5 returning gagal`;
      if (!c) { await sql`update pengelola set gagal=0 where id=${k.id} and (kunci_sampai is null or kunci_sampai<now())`; throw new Tolak("Coba sekali lagi.", 429); }
      if (!sama(await sandi(String(b.sandi || ""), k.garam), k.sandi)) throw salah;
      await sql`update pengelola set gagal=0,kunci_sampai=null where id=${k.id}`; return buka(k);
    },
    async k_keluar(b) { await sql`delete from sesi_pengelola where token=${await sha(String(b.token))}`; return { ok: true }; },
    async k_sandi(b, k) { if (!sama(await sandi(String(b.lama || ""), k.garam), k.sandi)) throw new Tolak("Kata sandi lama salah."); const g = acak(16); await sql`update pengelola set garam=${g},sandi=${await sandi(cekSandi(b.baru), g)} where id=${k.id}`; await sql`delete from sesi_pengelola where pengelola=${k.id} and token<>${await sha(String(b.token))}`; return { ok: true }; },
    async k_semua(b, k) {
      const U = await sql`select u.id,u.kode,u.nama,u.kontak,u.wa,u.email,u.catatan,u.paket,u.berakhir,u.dihentikan,u.unduh_sampai,u.maks_unit,u.dibuat,(select count(*)::int from data d where d.usaha=u.id and d.kol='alat' and d.isi->>'aktif' is distinct from 'false') unit,(u.kode_awal is not null and (u.kode_sampai is null or u.kode_sampai>now())) tautan,(select count(*)::int from pengguna p where p.usaha=u.id and p.aktif) akun,(select count(*)::int from data d where d.usaha=u.id and d.kol not in('log','logo')) jumlah,(select d.isi->>'d' from data d where d.usaha=u.id and d.kol='logo' and d.id='logo') logo,(select max((d.isi->>'at')::numeric)::float8 from data d where d.usaha=u.id) terakhir from usaha u order by u.dibuat`;
      const B = await sql`select id,usaha,tgl,paket,jumlah,lama,dari,sampai,catatan,oleh,batal from bayar order by urut desc limit 2000`, L = await sql`select usaha,oleh,teks,at from kelola_log order by at desc limit 500`;
      return { saya: { nama: k.nama }, hari: t(), tarif: await tarif(), usaha: U.map((u) => ({ ...u, masa: masa(u, t()) })), bayar: B.map((x) => ({ ...x, jumlah: Number(x.jumlah) })), log: L };
    },
    async k_baru(b, k) {
      const nama = teks(b.nama, 80); if (nama.length < 3) throw new Tolak("Isi nama perusahaannya.");
      if (!["trial", "tetap"].includes(b.paket)) throw new Tolak("Pilih cara mulainya.");
      return sql.begin(async (q) => {
        await q`select pg_advisory_xact_lock(7002)`;
        if ((await q`select 1 from usaha where lower(nama)=lower(${nama})`).length) throw new Tolak("Nama perusahaan itu sudah terdaftar.");
        const d = nama.toUpperCase().replace(/^(PT|CV|UD|TB)\b\.?/, "").replace(/[^A-Z0-9]/g, "").slice(0, 8) || "USAHA"; let kode; do kode = d + String(10 + crypto.getRandomValues(new Uint32Array(1))[0] % 90); while ((await q`select 1 from usaha where kode=${kode}`).length);
        const [u] = await q`insert into usaha(kode,nama,kontak,wa,email,paket,berakhir) values(${kode},${nama},${teks(b.kontak, 80)},${teks(b.wa, 30)},${teks(b.email, 100)},${b.paket},${b.paket === "trial" ? plus(t(), 7) : null}) returning id`;
        await catat(q, u.id, k, b.paket === "trial" ? `Didaftarkan, coba gratis 7 hari sampai ${plus(t(), 7)}` : "Didaftarkan tanpa batas waktu"); if (b.logo) await pasangLogo(q, u.id, b.logo, k); return { id: u.id, kode, tautan: await tautan(q, u.id) };
      });
    },
    async k_ubah(b, k) { return sql.begin(async (q) => { const u = await usaha(q, b.id), nama = teks(b.nama, 80); if (nama.length < 3) throw new Tolak("Isi nama perusahaannya."); if ((await q`select 1 from usaha where lower(nama)=lower(${nama}) and id<>${u.id}`).length) throw new Tolak("Nama perusahaan itu sudah terdaftar."); await q`update usaha set nama=${nama},kontak=${teks(b.kontak, 80)},wa=${teks(b.wa, 30)},email=${teks(b.email, 100)},catatan=${teks(b.catatan, 500)} where id=${u.id}`; if (b.logo) await pasangLogo(q, u.id, b.logo, k); await catat(q, u.id, k, b.logo ? "Data dan logo perusahaan diubah" : "Data perusahaan diubah"); return { ok: true }; }); },
    async k_bayar(b, k) {
      const jumlah = uang(b.jumlah), unit = bulat(b.unit), lama = Number(b.lama), th = b.paket === "tahunan"; if (!["bulanan", "tahunan"].includes(b.paket) || !Number.isInteger(lama) || lama < 1 || lama > (th ? 5 : 24)) throw new Tolak("Periksa paket dan lamanya.");
      if (!/^\d{4}-\d\d-\d\d$/.test(b.tgl || "") || b.tgl > t()) throw new Tolak("Periksa tanggal bayarnya.");
      if (!/^[0-9a-f]{32}$/.test(b.kunci || "")) throw new Tolak("Permintaan tidak dikenali.");
      return sql.begin(async (q) => {
        const u = await usaha(q, b.id); const [dobel] = await q`select sampai from bayar where id=${b.kunci}`; if (dobel) return { sampai: dobel.sampai };
        const dari = u.berakhir && u.berakhir >= t() ? plus(u.berakhir, 1) : t(), sampai = tambahBulan(dari, th ? lama * 12 : lama);
        await q`insert into bayar(id,usaha,tgl,paket,jumlah,lama,dari,sampai,catatan,oleh,sebelum) values(${b.kunci},${u.id},${b.tgl},${b.paket},${jumlah},${lama},${dari},${sampai},${teks(b.catatan)},${k.nama},${q.json({ paket: u.paket, berakhir: u.berakhir, maks: u.maks_unit })})`;
        await q`update usaha set paket=${b.paket},berakhir=${sampai},maks_unit=${unit},unduh_sampai=null where id=${u.id}`; await catat(q, u.id, k, `Pembayaran ${b.paket} ${unit} unit Rp ${jumlah.toLocaleString("id-ID")}, aktif sampai ${sampai}`);
        await tulis(q, u.id, "log", acak(8), { uid: "", petugas: "Pengelola", at: Date.now(), proyek: "", teks: `Langganan ${b.paket} aktif sampai ${sampai}` }); return { sampai };
      });
    },
    async k_bayar_batal(b, k) {
      const alasan = teks(b.alasan); if (!alasan) throw new Tolak("Tulis alasannya.");
      return sql.begin(async (q) => {
        const u = await usaha(q, b.usaha), [x] = await q`select * from bayar where usaha=${u.id} and batal is null order by urut desc limit 1`; if (!x || x.id !== b.id) throw new Tolak("Hanya pembayaran terakhir yang bisa dibatalkan.");
        if (x.paket === "tambah_unit") await q`update usaha set maks_unit=${x.sebelum.maks} where id=${u.id}`; else if (x.paket === "tarik_data") await q`update usaha set unduh_sampai=null where id=${u.id}`; else { if (u.berakhir !== x.sampai) throw new Tolak("Tanggalnya sudah diubah setelah pembayaran ini. Atur masa aktifnya langsung."); await q`update usaha set paket=${x.sebelum.paket},berakhir=${x.sebelum.berakhir},maks_unit=${x.sebelum.maks ?? null} where id=${u.id}`; }
        await q`update bayar set batal=${alasan} where id=${x.id}`; await catat(q, u.id, k, `Pembayaran Rp ${Number(x.jumlah).toLocaleString("id-ID")} dibatalkan: ${alasan}`); return { ok: true };
      });
    },
    async k_masa(b, k) {
      const alasan = teks(b.alasan), tg = b.tetap === true ? null : b.berakhir; if (!alasan) throw new Tolak("Tulis alasannya."); if (tg !== null && !/^\d{4}-\d\d-\d\d$/.test(tg || "")) throw new Tolak("Periksa tanggalnya.");
      return sql.begin(async (q) => { const u = await usaha(q, b.id), pk = tg === null ? "tetap" : u.paket === "tetap" ? "bulanan" : u.paket; await q`update usaha set berakhir=${tg},paket=${pk},dihentikan=${b.henti === true} where id=${u.id}`; await catat(q, u.id, k, `${b.henti === true ? "Akses dihentikan. " : ""}Masa aktif ${tg ? "sampai " + tg : "tanpa batas"}: ${alasan}`); return { ok: true }; });
    },
    // Menambah unit di tengah masa aktif: tanggal berakhir tidak berubah.
    async k_unit(b, k) {
      const unit = bulat(b.unit), jumlah = uang(b.jumlah); if (!/^[0-9a-f]{32}$/.test(b.kunci || "")) throw new Tolak("Permintaan tidak dikenali.");
      return sql.begin(async (q) => {
        const u = await usaha(q, b.id); if ((await q`select 1 from bayar where id=${b.kunci}`).length) return { unit: u.maks_unit };
        if (!u.maks_unit || !u.berakhir || !masa(u, t()).aktif) throw new Tolak("Belum ada paket aktif. Pakai Catat pembayaran."); if (unit <= u.maks_unit) throw new Tolak(`Harus lebih dari ${u.maks_unit} unit.`);
        await q`insert into bayar(id,usaha,tgl,paket,jumlah,lama,dari,sampai,catatan,oleh,sebelum) values(${b.kunci},${u.id},${t()},'tambah_unit',${jumlah},1,${t()},${u.berakhir},${`${u.maks_unit} menjadi ${unit} unit`},${k.nama},${q.json({ maks: u.maks_unit })})`;
        await q`update usaha set maks_unit=${unit} where id=${u.id}`; await catat(q, u.id, k, `Unit ditambah dari ${u.maks_unit} menjadi ${unit}, Rp ${jumlah.toLocaleString("id-ID")}`); return { unit };
      });
    },
    async k_tautan(b, k) { return sql.begin(async (q) => { const u = await usaha(q, b.id), c = await tautan(q, u.id); await catat(q, u.id, k, "Tautan pemilik baru dibuat"); await tulis(q, u.id, "log", acak(8), { uid: "", petugas: "Pengelola", at: Date.now(), proyek: "", teks: "Tautan akun pemilik baru dibuat oleh pengelola" }); return { tautan: c, kode: u.kode }; }); },
    async k_orang(b) { return { orang: (await sql`select id,nama,jabatan,peran,aktif,excel,(kode_awal is not null and kode_sampai>now()) tautan,pin='' belum from pengguna where usaha=${String(b.usaha)} order by aktif desc,dibuat`).map((x) => ({ ...x })) }; },
    // Akun baru belum punya PIN. Orangnya membuat sendiri lewat tautan sekali pakai, jadi pengelola tidak pernah tahu PIN siapa pun.
    async k_orang_simpan(b, k) {
      const n = cekNama(b.nama), j = teks(b.jabatan, 60); if (!Object.hasOwn(PERAN, b.peran)) throw new Tolak("Pilih tugasnya.");
      try {
        return await sql.begin(async (q) => {
          const u = await usaha(q, b.usaha); let id = b.id, lama = null;
          if (id) { [lama] = await q`select nama,peran,aktif from pengguna where id=${id} and usaha=${u.id}`; if (!lama) throw new Tolak("Akun tidak ditemukan."); await q`update pengguna set nama=${n},jabatan=${j},peran=${b.peran},excel=${b.excel === true},aktif=${b.aktif !== false} where id=${id}`; if (b.aktif === false) await q`delete from sesi where pengguna=${id}`; }
          else [{ id }] = await q`insert into pengguna(usaha,nama,jabatan,peran,excel,garam,pin) values(${u.id},${n},${j},${b.peran},${b.excel === true},${acak(16)},'') returning id`;
          const t = `Akun ${n}: ${PERAN[b.peran].split(",")[0]}${j ? ", " + j : ""}${b.aktif === false ? ", dimatikan" : ""}${lama && lama.peran !== b.peran ? `, sebelumnya ${PERAN[lama.peran]?.split(",")[0] || lama.peran}` : ""}${b.excel === true ? ", boleh unduh Excel" : ""}`;
          await catat(q, u.id, k, t); await tulis(q, u.id, "log", acak(8), { uid: "", petugas: "Pengelola", at: Date.now(), proyek: "", teks: t }); return { id, ...(lama ? {} : { tautan: await tautanOrang(q, id) }) };
        });
      } catch (e) { if (e.code === "23505") throw new Tolak("Nama itu sudah dipakai di perusahaan ini."); throw e; }
    },
    async k_orang_tautan(b, k) { return sql.begin(async (q) => { const u = await usaha(q, b.usaha), [o] = await q`select id,nama from pengguna where id=${String(b.id)} and usaha=${u.id} and aktif`; if (!o) throw new Tolak("Akun tidak ditemukan atau dimatikan."); const c = await tautanOrang(q, o.id); await catat(q, u.id, k, `Tautan PIN baru untuk ${o.nama}`); await tulis(q, u.id, "log", acak(8), { uid: "", petugas: "Pengelola", at: Date.now(), proyek: "", teks: `Tautan PIN baru untuk ${o.nama} dibuat oleh pengelola` }); return { tautan: c }; }); },
    // Pengelola hanya membuka pintunya. Yang mengunduh tetap pemilik datanya.
    async k_unduh(b, k) {
      return sql.begin(async (q) => {
        const u = await usaha(q, b.id), m = masa(u, t()); if (m.aktif) throw new Tolak("Langganannya masih aktif, pemilik bisa mengunduh sendiri."); const s = plus(t(), 7);
        if (!m.gratis) { const j = uang(b.jumlah); if (!j) throw new Tolak("Lewat 30 hari. Catat dulu biaya penarikan data yang sudah dibayar."); await q`insert into bayar(id,usaha,tgl,paket,jumlah,lama,dari,sampai,catatan,oleh) values(${acak(16)},${u.id},${t()},'tarik_data',${j},1,${t()},${s},${teks(b.catatan)},${k.nama})`; }
        await q`update usaha set unduh_sampai=${s} where id=${u.id}`; await catat(q, u.id, k, `Unduhan data dibuka sampai ${s}${m.gratis ? ", tanpa biaya" : ""}`); return { sampai: s };
      });
    },
    async k_tarif(b, k) { const P = (Array.isArray(b.paket) ? b.paket : []).slice(0, 6).map((p) => ({ nama: teks(p.nama, 30), maks: bulat(p.maks), harga: uang(p.harga) })); if (!P.length || P.some((p, i) => !p.nama || !p.harga || (i && (p.maks <= P[i - 1].maks || p.harga <= P[i - 1].harga)))) throw new Tolak("Urutkan paket dari unit paling sedikit, dengan harga makin naik.");
      const v = { paket: P, tambah: uang(b.tambah), tarik: uang(b.tarik), email: teks(b.email, 100), wa: teks(b.wa, 30).replace(/\D/g, ""), cara: teks(b.cara, 400) }; if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) throw new Tolak("Periksa alamat emailnya."); await sql`update konfig set tarif=${sql.json(v)} where id=1`; await catat(sql, null, k, `Tarif: ${P.map((p) => `${p.nama} ${p.maks} unit ${p.harga}`).join(", ")}, tambahan ${v.tambah}, penarikan data ${v.tarik}`); return { ok: true }; },
  };
  return async (b) => { if (!Object.hasOwn(AKSI, b.aksi)) throw new Tolak("Permintaan tidak dikenali."); return AKSI[b.aksi](b, ["k_awal", "k_masuk"].includes(b.aksi) ? null : await siapa(b.token)); };
}
