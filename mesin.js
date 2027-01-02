// Aturan hitung yang dipakai bersama oleh HP dan server.
const pad=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
// Semua tanggal memakai waktu Indonesia barat, di HP maupun di server.
const hari=at=>new Date(at+252e5).toISOString().slice(0,10);
const plus=(t,n)=>{const d=new Date(t+'T12:00:00');d.setDate(d.getDate()+n);return iso(d)};
const r1=x=>Math.round(x*10)/10;
const jml=(a,f)=>a.reduce((s,x)=>s+(+f(x)||0),0);
// Acuan (liter/jam dan jam standar) bisa berubah; riwayat lama tetap memakai acuan lama.
const norma=(a,t)=>{let n=a.norma[0];for(const x of a.norma)if(x.mulai<=t)n=x;return n};
/* Aturan kuota:
   kuota normal = jam standar x L/jam - sisa solar di tangki alat (perhitungan)
   sisa hari ini = sisa kemarin + solar masuk - jam kerja yang diakui x L/jam
   jam diakui = paling banyak jam standar + lembur yang disetujui */
function hitung(a,D,akhir){
  const my=D.isi.filter(x=>x.alat===a.id),lap={},isi={};
  D.lap.filter(x=>x.alat===a.id).sort((x,y)=>x.at-y.at).forEach(x=>lap[x.tgl]=x);
  my.forEach(x=>(isi[x.tgl]??=[]).push(x));
  const kup=D.minta.filter(k=>k.alat===a.id&&k.jenis!=='pindah'&&k.putus?.status==='setuju').map(k=>{
    const n=norma(a,k.tgl),L=k.jenis==='tambahan'?+k.putus.liter:k.putus.jam*n.lph,amb=my.filter(x=>x.kupon===k.id),d=jml(amb,x=>x.liter),l=lap[k.tgl];
    const eff=k.jenis==='lembur'&&l?Math.max(d,Math.min(L,Math.max(0,l.jam-n.std)*n.lph)):L;
    const tp=hari(k.putus.at);
    return{id:k.id,jenis:k.jenis,tgl:k.tgl,jam:+k.putus.jam||0,eff:r1(eff),sisa:r1(eff-d),amb,sampai:plus(tp>k.tgl?tp:k.tgl,1)}});
  let s=+a.saldoAwal||0,pend=null;const H=[];
  for(let t=a.mulai;t<=akhir;t=plus(t,1)){
    const n=norma(a,t),std=n.lph*n.std,l=lap[t],I=isi[t]||[],kem=plus(t,-1);
    const kunci=l?null:pend||(t>a.mulai&&!lap[kem]?kem:null);
    const kuota=r1(Math.max(0,std-Math.max(0,s)));
    const rutin=jml(I.filter(x=>!x.kupon),x=>x.liter),masuk=jml(I,x=>x.liter);
    const izin=jml(kup.filter(k=>k.jenis==='lembur'&&k.tgl===t),k=>k.jam);
    const jam=l?+l.jam:0,akui=Math.min(jam,n.std+izin),s0=s;
    s=s+masuk-akui*n.lph;
    // Lembur berizin yang solarnya belum diambil boleh jadi kekurangan sampai kuponnya habis masa.
    const lantai=-jml(kup.filter(k=>k.jenis==='lembur'&&k.tgl<=t&&t<k.sampai),k=>Math.max(0,k.eff-jml(k.amb.filter(x=>x.tgl<=t),x=>x.liter)));
    s=r1(Math.max(s,lantai));
    if(l)pend=null;else if(I.length)pend=pend||t;
    H.push({tgl:t,std:r1(std),n,saldo:s0,kuota,rutin:r1(rutin),sisa:r1(Math.max(0,kuota-rutin)),masuk:r1(masuk),lap:l,jam,izin,liar:l?r1(Math.max(0,jam-n.std-izin)):0,akhir:s,kunci,kupon:kup.filter(k=>k.tgl<=t&&t<=k.sampai&&k.sisa>0)});
  }
  return H;
}
// Konsumsi nyata: dari tangki penuh ke tangki penuh berikutnya.
function uji(a,isi){
  const I=isi.filter(x=>x.alat===a.id).sort((x,y)=>x.at-y.at),P=I.filter(x=>x.penuh).slice(-6);
  if(P.length<2)return null;const p=P[0],q=P.at(-1),h=q.hm-p.hm;
  return h>0?{lph:jml(I.filter(x=>x.at>p.at&&x.at<=q.at),x=>x.liter)/h,jam:h,kali:P.length-1}:null;
}
function stok(D,pr){
  const E=[...D.masuk.map(x=>({...x,k:'masuk'})),...D.isi.map(x=>({...x,k:'isi'})),...D.opname.map(x=>({...x,k:'opname'}))].filter(x=>x.proyek===pr).sort((a,b)=>a.at-b.at);
  let b=0,ada=false,pk=0;const O=[];
  for(const e of E){if(e.k==='masuk')b+=+e.liter;else if(e.k==='isi')b-=+e.liter;else{O.push({...e,buku:r1(b),selisih:ada?r1(e.liter-b):null});b=+e.liter;ada=true}pk=Math.max(pk,b)}
  return{puncak:pk,buku:r1(b),opname:O.reverse()};
}
const nf=(x,d=1)=>(+x||0).toLocaleString('id-ID',{maximumFractionDigits:d}),rp=x=>'Rp '+nf(Math.round(x),0);
const hr=t=>new Date(t+'T12:00:00').toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short'}),wk=a=>new Date(a).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const u=a=>a.satuan==='km'?'km':'jam';
const rakit=raw=>{const ok=k=>Object.entries(raw[k]).filter(([i])=>!raw.batal[k+'.'+i]).map(([i,d])=>({...d,id:i}));
  const pt=i=>{const p=raw.putusan[i];return p?.status==='naik'?{naik:p}:{putus:p}};
  return{set:{harga:0,toleransi:10,tolStok:20,foto:true,naikP:2,naikB:24,koefA:1,koefB:1.05,koefC:1.1,koefD:1.2,proyek:[],...raw.setelan.umum},masalah:Object.entries(raw.masalah||{}).map(([i,d])=>({...d,id:i,tanggap:Object.entries(raw.tanggap||{}).filter(([,t])=>t.masalah===i).map(([j,t])=>({...t,id:j})).sort((x,y)=>x.at-y.at)})).sort((a,b)=>b.at-a.at),eos:Object.entries(raw.eos||{}).map(([i,d])=>({...d,id:i,input:raw.eosok?.[i]})).sort((a,b)=>b.at-a.at),alat:Object.entries(raw.alat).map(([i,d])=>({...d,id:i})).sort((a,b)=>a.nama.localeCompare(b.nama)),isi:ok('isi'),lap:ok('lap'),minta:ok('minta').map(m=>({...m,...pt(m.id)})),masuk:ok('masuk'),opname:ok('opname'),klar:ok('klar').map(m=>({...m,...pt(m.id)})),ajuan:ok('ajuan').map(m=>({...m,...pt(m.id)})),operator:Object.entries(raw.operator||{}).map(([i,d])=>{const pid=i+'-'+(d.versi||1);return{...d,id:i,pid,...pt(pid)}}).sort((a,b)=>a.nama.localeCompare(b.nama))}};
const susun=(D,pr,t)=>D.alat.filter(a=>a.proyek===pr&&a.aktif!==false).map(a=>{const H=hitung(a,D,t);return{a,H,h:H.at(-1),uj:uji(a,D.isi)}}).filter(x=>x.h);
/* Temuan: data yang tidak cocok. Setiap temuan punya kunci tetap, dan baru selesai setelah klarifikasinya disetujui. */
const terakhir=(D,pr)=>D.ajuan.filter(x=>x.proyek===pr&&x.putus?.status==='setuju').sort((a,b)=>b.at-a.at)[0];
function temuan(D,pr,A){const o=[],dari=terakhir(D,pr)?.at||0,dt=dari?hari(dari):'0',tol=+D.set.tolStok,T=(k,j,n,w=0)=>o.push({k,j,n,w}),nm=i=>D.alat.find(a=>a.id===i)?.nama||'?';
  const s=stok(D,pr);
  for(const x of s.opname)if(x.at>dari&&x.selisih!==null&&Math.abs(x.selisih)>tol)T('op-'+x.id,`Ukur tangki ${wk(x.at)} ${x.selisih<0?'kurang':'lebih'} ${nf(Math.abs(x.selisih))} L dari catatan`,x.selisih<0&&D.set.harga?rp(-x.selisih*D.set.harga):`Petugas ${x.petugas}`);
  for(const m of D.masuk)if(m.proyek===pr&&m.at>dari){if(m.surat-m.liter>tol)T('ms-'+m.id,`Kiriman ${m.pemasok} ${hr(m.tgl)} kurang ${nf(m.surat-m.liter)} L dari surat jalan`,`Diterima ${m.petugas}`);if(!m.ajuan&&D.ajuan.some(x=>x.proyek===pr&&x.at<m.at))T('tp-'+m.id,`Solar masuk ${nf(m.liter)} L tanpa pengajuan, ${hr(m.tgl)}`,`Dicatat ${m.petugas}`)}
  const ganda={};
  for(const{a,H,h,uj}of A){
    for(const x of H)if(x.tgl>=dt&&x.lap){
      if(x.liar>0)T(`lb-${a.id}-${x.tgl}`,`${a.nama} jalan ${nf(x.liar)} ${u(a)} tanpa izin, ${hr(x.tgl)}`,`Setara ${nf(x.liar*x.n.lph)} L, dilaporkan ${x.lap.petugas}`);
      if(x.lap.rusak){if(a.meter!=='rusak')T('mr-'+x.lap.id,`${a.nama} dilaporkan dengan meter rusak, ${hr(x.tgl)}`,`${nf(x.jam)} ${u(a)} diisi manual oleh ${x.lap.petugas}. Kalau meternya memang rusak, tandai di data alat`)}
      else for(const i of D.isi)if(i.alat===a.id&&i.tgl===x.tgl&&i.hm>x.lap.hm+.1)T('hm-'+i.id,`${a.nama}: meter saat isi ${nf(i.hm)}, di laporan ${nf(x.lap.hm)}, ${hr(x.tgl)}`,`Isi oleh ${i.petugas}, lapor oleh ${x.lap.petugas}`)}
    const pf=performa(D,a,h.n.lph,uj);if(pf.nilai==='boros'){const b=pf.beda,l=D.isi.filter(i=>i.alat===a.id&&i.penuh).sort((x,y)=>y.at-x.at)[0];T('br-'+l.id,`${a.nama} memakai ${nf(uj.lph,2)} L/${u(a)}, wajarnya ${nf(pf.wajar,2)}${pf.kelas?` untuk kelas usia ${pf.kelas}`:''}`,`Lebih ${nf(b,0)}%, periksa alat atau kebocoran`)}
    for(const x of H)if(x.tgl>=dt&&x.lap?.operator&&x.jam>0){const k=kunciOp(x.lap.operator)+x.tgl,o=ganda[k]??={n:x.lap.operator,t:x.tgl,jam:0,batas:0,A:[]};o.jam+=u(a)==='jam'?x.jam:0;o.batas=Math.max(o.batas,x.n.std)+x.izin;o.A.push(a.nama)}
    if(h.kunci)T('',`${a.nama}: laporan ${hr(h.kunci)} belum masuk`,'Lengkapi laporannya',1);
  }
  for(const i of D.isi)if(i.proyek===pr&&i.at>dari&&i.lewat>0)T('lw-'+i.id,`${nm(i.alat)} diisi ${nf(i.lewat)} L di atas jatah saat tanpa sinyal, ${wk(i.at)}`,`Diisi ${i.petugas}, diambil ${i.operator}`);
  for(const i of D.isi)if(i.proyek===pr&&i.at>dari&&i.tanpaKartu)T('kt-'+i.id,`${nm(i.alat)} diisi tanpa kartu operator, ${wk(i.at)}`,`Alasan: ${i.tanpaKartu}. Diisi ${i.petugas}, operator ${i.operator}`);
  for(const[k,o]of Object.entries(ganda))if(o.A.length>1&&o.jam>o.batas+.5)T('dj-'+k,`${o.n} tercatat kerja ${nf(o.jam)} jam di ${o.A.length} alat, ${hr(o.t)}`,`${o.A.join(' dan ')}. Satu orang hanya bisa menjalankan satu alat pada satu waktu`);
  for(const i of D.isi)if(i.proyek===pr&&i.at>dari&&i.opGanda)T('og-'+i.id,`${i.operator} mengambil solar ${nm(i.alat)} saat masih memegang ${nm(i.opGanda)}, ${wk(i.at)}`,`Dicatat tanpa sinyal oleh ${i.petugas}`);
  for(const m of D.masuk)if(m.proyek===pr&&m.at>dari&&m.platDatang)T('pl-'+m.id,`Plat kendaraan ${m.platDatang} tidak sama dengan surat jalan ${m.plat}, ${hr(m.tgl)}`,`Pemasok ${m.pemasok}, diterima ${m.petugas}`);
  for(const[n,L]of[['Pengisian',D.isi],['Solar masuk',D.masuk]])for(const x of L)if(x.proyek===pr&&x.at>dari&&x.v===2){const c=n==='Pengisian'?x.cap:x.bukti?.find(b=>b.k==='kendaraan')?.c;if(c&&(!c.lg||c.basi))T('fl-'+x.id,`${n}${x.alat?' '+nm(x.alat):''}: foto ${c.basi?'bukan dari saat kejadian':'tidak diambil dari kamera aplikasi'}, ${wk(x.at)}`,`Dicatat ${x.petugas}. Periksa fotonya`);if(!D.set.foto&&!x.foto)T('ft-'+x.id,`${n}${x.alat?' '+nm(x.alat):''} tanpa foto, ${wk(x.at)}`,`Dicatat ${x.petugas}`)}
  if(D.set.foto)for(const[n,L]of[['Pengisian',D.isi],['Laporan kerja',D.lap],['Solar masuk',D.masuk],['Ukur tangki',D.opname]])for(const x of L)if(x.proyek===pr&&x.at>dari&&!x.foto)T('ft-'+x.id,`${n}${x.alat?' '+nm(x.alat):''} tanpa foto, ${wk(x.at)}`,`Dicatat ${x.petugas}`);
  if(s.buku<0)T('','Stok menurut catatan di bawah nol','Ada solar masuk yang belum dicatat',1);
  return o.map(x=>{const K=D.klar.filter(c=>x.k&&c.kunci===x.k&&c.proyek===pr).sort((a,b)=>b.at-a.at)[0];return{...x,c:K,st:!K?'buka':!K.putus?'tunggu':K.putus.status==='setuju'?'beres':'tolak'}}).filter(x=>x.st!=='beres')}
/* Berkas yang wajib lengkap sebelum minta stok lagi */
function syarat(D,pr,A,t,o){const op=D.opname.filter(x=>x.proyek===pr&&x.tgl===t),bl=A.filter(x=>x.h.kunci),ms=D.masuk.filter(m=>m.proyek===pr).sort((a,b)=>b.at-a.at)[0],ks=o.filter(x=>!x.w),gt=D.ajuan.some(x=>x.proyek===pr&&!x.putus);
  return[['Hasil ukur tangki hari ini',op.length,op.length?nf(op.at(-1).liter)+' L':'ukur tangki dulu'],['Laporan jam kerja semua alat',!bl.length,bl.length?bl.map(x=>x.a.nama).join(', ')+' belum lapor':'lengkap sampai kemarin'],['Rekap pengisian per alat',1,'disusun otomatis dari catatan'],['Bukti terima kiriman terakhir',1,ms?`${ms.pemasok}, ${nf(ms.liter)} L`:'belum pernah ada kiriman'],['Klarifikasi perbedaan data',!ks.length,ks.length?ks.length+' belum selesai':'tidak ada'],['Pengajuan sebelumnya sudah diputuskan',!gt,gt?'masih menunggu':'selesai']]}
function susunBerkas(D,pr,A,t,jmlHari){const L=terakhir(D,pr),dr=L?L.tgl:'0',s=stok(D,pr),op=s.opname[0],per=jml(A,x=>x.h.std);
  return{butuh:Math.max(0,Math.ceil(per*jmlHari-s.buku)),stok:s.buku,ukur:op?{liter:op.liter,selisih:op.selisih??0,petugas:op.petugas,at:op.at}:null,sejak:dr,
    alat:A.map(x=>{const R=x.H.filter(h=>h.tgl>=dr);return{nama:x.a.nama,satuan:u(x.a),liter:jml(R,h=>h.masuk),jam:jml(R,h=>h.jam),acuan:x.h.n.lph,nyata:x.uj?r1(x.uj.lph):0,liar:jml(R,h=>h.liar)}}),
    masuk:D.masuk.filter(m=>m.proyek===pr&&m.tgl>=dr).slice(-20).map(m=>({tgl:m.tgl,pemasok:m.pemasok,nodo:m.nodo,surat:m.surat,liter:m.liter,petugas:m.petugas})),
    klar:D.klar.filter(c=>c.proyek===pr&&c.putus?.status==='setuju'&&c.at>(L?.at||0)).slice(-40).map(c=>({judul:c.judul,penjelasan:c.penjelasan,petugas:c.petugas,oleh:c.putus.oleh}))}}
const meter=(D,a)=>Math.max(+a.hmAwal||0,...D.lap.filter(x=>x.alat===a.id).map(x=>+x.hm),...D.isi.filter(x=>x.alat===a.id).map(x=>+x.hm));
// Siapa boleh mencatat apa. Pengisi solar dan pelapor jam kerja sengaja dipisah.
const HAK={logistik:['isi','masuk','opname','minta','klar','ajuan','operator','masalah','tanggap','eos'],pengawas:['lap','minta','klar','opname','ajuan','masalah','tanggap','eos'],lapangan:['isi','lap','masuk','opname','minta','klar','ajuan','operator','masalah','tanggap','eos'],penyetuju:['putusan','batal','minta','alat','operator','masalah','tanggap','eosok'],kelola:['alat','setelan','operator','masalah','tanggap'],pantau:['masalah','tanggap','eosok'],
  pemilik:['putusan','masalah','tanggap']};
/* Pemilik hanya memutuskan yang tidak bisa diputuskan penyetuju: yang diteruskan, yang diminta penyetuju sendiri, atau yang dibiarkan lewat batas waktu. */
const kePemilik=(m,S,kini)=>m.naik?'Diteruskan penyetuju':m.bos?'Diminta oleh penyetuju':kini-m.at>=(m.jenis?+S.naikP||2:+S.naikB||24)*36e5?'Lewat batas waktu di penyetuju':'';

/* Operator hanya bisa menjalankan satu alat pada satu waktu.
   Alat pertama yang diisi hari itu menjadi alat aktifnya. Pindah alat perlu izin, dan alat baru hanya mendapat sisa jam kerjanya. */
const kunciOp=n=>String(n||'').trim().toLowerCase().replace(/\s+/g,' ');
const cariOp=(D,n)=>{const L=D.operator.filter(o=>o.aktif!==false&&kunciOp(o.nama)===kunciOp(n));return L.length===1?L[0]:null};
function kerjaOp(D,op,t){const sama=x=>op.id?x.kartu===op.id||x.opId===op.id||(!x.kartu&&!x.opId&&kunciOp(x.operator)===kunciOp(op.nama)):kunciOp(x.operator)===kunciOp(op.nama);
  const E=[...D.isi.filter(x=>x.tgl===t&&sama(x)).map(x=>({at:x.at,alat:x.alat})),...(op.id?D.minta.filter(m=>m.jenis==='pindah'&&m.tgl===t&&m.op===op.id&&m.putus?.status==='setuju').map(m=>({at:m.putus.at,alat:m.alat,p:m})):[])].sort((a,b)=>a.at-b.at);
  let aktif=null,p=null;for(const e of E)if(e.p){aktif=e.alat;p=e.p}else aktif??=e.alat;
  return{aktif,p,pakai:p?+p.pakai||0:0}}
// Hasil: kunci = alat lain yang masih dipegang, sisa = batas liter bila datang dari izin pindah.
function cekOp(D,op,a,t){const k=kerjaOp(D,op,t);if(k.aktif&&k.aktif!==a.id)return{kunci:k.aktif,sisa:0};
  if(k.p&&k.p.alat===a.id)return{kunci:null,sisa:r1(Math.max(0,k.p.putus.jam*norma(a,t).lph-jml(D.isi.filter(x=>x.tgl===t&&x.alat===a.id&&x.at>k.p.putus.at&&!x.kupon&&(x.kartu===op.id||x.opId===op.id)),x=>x.liter)))};
  return{kunci:null,sisa:Infinity}}
/* Masalah naik bertahap kalau tidak ditangani: 1 pengawas, 2 penyetuju, 3 pemilik. */
const JENIS=['Hujan','Alat rusak','Solar','Material','Tenaga kerja','Keselamatan','Lokasi atau warga','Lainnya'],TINGKAT={catatan:'Hanya dicatat',biasa:'Biasa',penting:'Penting',darurat:'Darurat'},JENJANG=['','Pengawas','Penyetuju','Pemilik'],TAHAP={pantau:0,logistik:0,kelola:0,pengawas:1,lapangan:1,penyetuju:2,pemilik:3};
const tahapAwal=(tingkat,peran)=>tingkat==='darurat'?3:peran==='pantau'?2:Math.min(3,(TAHAP[peran]||0)+1);
function eskalasi(m,S,kini){const batas=(m.tingkat==='darurat'?1:m.tingkat==='penting'?+S.naikP||2:+S.naikB||24)*36e5,o={lv:m.lv||1,tutup:null,pegang:'',naik:[],batas:0,lewat:false};let jam=m.at;
  if(m.tingkat==='catatan'){o.tutup=m.tanggap.find(t=>t.aksi==='tutup')||(m.sampai?{at:m.at,petugas:m.petugas,sampai:m.sampai}:null);return o}
  const maju=s=>{while(o.lv<3&&s>=jam+batas){jam+=batas;o.lv++;o.naik.push({lv:o.lv,at:jam})}};
  for(const t of m.tanggap){maju(t.at);if(t.aksi==='tutup'){o.tutup=t;return o}if(t.aksi==='naik'&&o.lv<3)o.lv++;if(t.aksi==='tangani')o.pegang=t.petugas;if(t.aksi!=='catat'||t.th!==0)jam=t.at}
  maju(kini);o.batas=jam+batas;o.lewat=o.lv===3&&kini>=o.batas;if(o.lewat)o.naik.push({lv:4,at:o.batas});return o}
/* Rekap sebab: semua kejadian di luar kebiasaan beserta alasannya. */
function sebab(D,pr,dari,sampai,log=[],batal={}){const L=[],nm=i=>D.alat.find(a=>a.id===i)?.nama||'?',di=x=>x.proyek===pr&&(x.tgl||hari(x.at))>=dari&&(x.tgl||hari(x.at))<=sampai,T=(x,j,apa,alasan,z={})=>L.push({at:x.at,tgl:x.tgl||hari(x.at),j,apa,alasan:alasan||'Tidak ditulis',siapa:x.petugas||x.oleh||'',foto:lampiran(x),...z});
  for(const x of D.lap.filter(di)){const a=D.alat.find(a=>a.id===x.alat);if(!a)continue;const n=norma(a,x.tgl),k=r1(n.std-x.jam);if(k>0)T(x,'Jam kerja kurang',`${a.nama} kurang ${nf(k)} ${u(a)}`,x.ket+(x.dari?`, ${titik(x.dari)} sampai ${titik(x.sampai)}`:''),{hilang:u(a)==='jam'&&x.ket!=='Libur'?k:0,pokok:x.ket||'Tidak ditulis'})}
  for(const m of D.minta.filter(di)){T(m,m.jenis==='lembur'?'Lembur':m.jenis==='pindah'?'Pindah alat':'Tambahan solar',m.jenis==='pindah'?`${m.operator} pindah dari ${nm(m.dari)} ke ${nm(m.alat)}`:`${nm(m.alat)} ${m.jenis==='lembur'?nf(m.jam)+' jam':nf(m.liter)+' L'}`,m.alasan)}
  for(const x of D.isi.filter(di))if(x.tanpaKartu)T(x,'Isi tanpa kartu',`${nm(x.alat)} ${nf(x.liter)} L, operator ${x.operator}`,x.tanpaKartu);
  for(const x of D.klar.filter(di))T(x,'Selisih data',x.judul,x.penjelasan);
  for(const[L2,f]of[[D.minta,m=>m.jenis==='pindah'?'pindah alat':m.jenis+' '+nm(m.alat)],[D.klar,m=>m.judul],[D.ajuan,m=>`pengajuan stok ${nf(m.liter)} L`],[D.operator.map(o=>({...o,tgl:o.putus&&hari(o.putus.at)})),o=>'kartu '+o.nama]])for(const m of L2)if(m.putus?.catatan&&di({...m,tgl:hari(m.putus.at)}))T({...m.putus,proyek:pr,petugas:m.putus.oleh},m.putus.status==='setuju'?'Disetujui dengan catatan':'Permintaan ditolak',f(m),m.putus.catatan);
  for(const m of D.masalah.filter(di)){const e=m.tanggap.find(t=>t.aksi==='tutup');T(m,'Masalah: '+m.jenis,m.uraian,e?.penyebab||(m.tingkat==='catatan'?m.jenis:'Belum diketahui, masih terbuka'))}
  for(const[i,b]of Object.entries(batal)){const[k,j]=i.split('.'),x=b.z||null;if(x&&di({...x,tgl:hari(b.at)}))T({...b,petugas:b.oleh},'Catatan dibatalkan',`${{isi:'Pengisian',lap:'Laporan kerja',masuk:'Solar masuk',opname:'Ukur tangki'}[k]||k} ${wk(x.at)}`,b.alasan)}
  for(const x of log)if(x.alasan&&(!x.proyek||x.proyek===pr)&&di({...x,proyek:pr}))T(x,'Data diubah',x.teks,x.alasan);
  const H={};for(const x of L)if(x.hilang){const h=H[x.pokok]??={nama:x.pokok,jam:0,kali:0};h.jam=r1(h.jam+x.hilang);h.kali++}
  const K={};for(const x of L){const k=x.j.startsWith('Masalah')?'Masalah':x.j;K[k]=(K[k]||0)+1}
  return{hilang:Object.values(H).sort((a,b)=>b.jam-a.jam),jumlah:Object.entries(K).sort((a,b)=>b[1]-a[1]),daftar:L.sort((a,b)=>b.at-a.at)}}
// Kelas usia alat. Kalau tahun pembuatannya diketahui, kelasnya naik sendiri setiap tahun.
const KELAS={A:'Prima, 0-3 tahun',B:'Menengah, 4-7 tahun',C:'Tua, 8-12 tahun',D:'Sangat tua, di atas 12 tahun'};
const kelasAlat=(a,t=hari(Date.now()))=>{if(!a.tahun)return a.kelas||'';const n=Math.max(0,+t.slice(0,4)-a.tahun);return n<=3?'A':n<=7?'B':n<=12?'C':'D'};
/* Penilaian boros atau wajar. Koefisien usia hanya untuk menilai, tidak pernah mengubah kuota. */
const NILAI={hemat:'Hemat',wajar:'Wajar',boros:'Boros',belum:'Belum bisa dinilai'};
function performa(D,a,lph,uj,t){const kelas=kelasAlat(a,t),koef=kelas?+D.set['koef'+kelas]||1:1,wajar=lph*koef;if(!uj||uj.jam<(a.satuan==='km'?200:16))return{kelas,koef,wajar,nyata:uj?uj.lph:null,jam:uj?uj.jam:0,beda:null,nilai:'belum'};
  const beda=(uj.lph/wajar-1)*100;return{kelas,koef,wajar,nyata:uj.lph,jam:uj.jam,beda,nilai:beda>+D.set.toleransi?'boros':beda<-5?'hemat':'wajar'}}
const titik=j=>String(j||'').replace(':','.');
const lampiran=x=>[x.foto,...(x.bukti||[]).map(b=>b.id)].filter(Boolean);
const platRapi=p=>String(p||'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^([A-Z]{1,2})(\d{1,4})([A-Z]{0,3})$/,'$1 $2 $3').trim();
/* Ringkasan satu hari untuk EOS. */
function ringkasHari(D,pr,t){const A=susun(D,pr,t),di=x=>x.proyek===pr&&(x.tgl||hari(x.at))===t,lalu=L=>L.filter(x=>hari(x.at)<=t),s=stok({masuk:lalu(D.masuk),isi:lalu(D.isi),opname:lalu(D.opname)},pr),op=s.opname.filter(x=>x.tgl===t)[0],M=D.masuk.filter(di);
  return{solar:{masuk:r1(jml(M,x=>x.liter)),keluar:r1(jml(D.isi.filter(di),x=>x.liter)),stok:s.buku,ukur:op?op.liter:null,selisih:op?.selisih??null,harga:+D.set.harga||0},
    alat:A.map(({a,h})=>({nama:a.nama,jenis:a.jenis,seri:a.seri||'',usia:kelasAlat(a,t),operator:h.lap?.operator||'',satuan:u(a),liter:h.masuk,kerja:h.jam,standar:h.n.std,lembur:h.izin,tanpaIzin:h.liar,meter:h.lap?.hm??null,acuan:h.n.lph,sebab:h.lap?.ket||'',dari:h.lap?.dari||'',sampai:h.lap?.sampai||'',pelapor:h.lap?.petugas||''})),
    masuk:M.map(x=>({pemasok:x.pemasok,nodo:x.nodo,plat:x.platDatang||x.plat||'',surat:x.surat,liter:x.liter,penerima:x.petugas})),
    masalah:D.masalah.filter(di).map(m=>({jenis:m.jenis,tingkat:TINGKAT[m.tingkat],uraian:m.uraian,dari:m.dari||'',sampai:m.sampai||m.tanggap.find(t=>t.sampai)?.sampai||'',status:eskalasi(m,D.set,Date.now()).tutup?'Selesai':'Terbuka',pelapor:m.petugas})),
    belum:temuan(D,pr,A).map(x=>x.j),belumLapor:A.filter(x=>!x.h.lap).map(x=>x.a.nama)}}
// Jam kerja dari catatan nyala dan mati, misalnya [['07:00','12:00'],['13:00','17:00']]. Lewat tengah malam dihitung ke hari mulai kerja.
function jamSesi(S){const mn=t=>{const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(t||'');return m?m[1]*60+ +m[2]:NaN};let j=0,akhir=-1,geser=0;
  for(const[a,b]of S){let x=mn(a)+geser,y=mn(b)+geser;if(isNaN(x)||isNaN(y))return{jam:0,salah:'Lengkapi jam nyala dan jam mati.'};if(x<akhir){x+=1440;y+=1440;geser=1440}if(y<=x){y+=1440;geser=1440}if(x<akhir)return{jam:0,salah:'Jam nyala bertabrakan dengan baris sebelumnya.'};j+=y-x;akhir=y}
  const awal=S.length?mn(S[0][0]):0;if(akhir-awal>1440)return{jam:0,salah:'Urutan jam nyala dan mati tidak masuk akal.'};return{jam:r1(j/60)}}
const teksSesi=S=>(S||[]).map(([a,b])=>`${a.replace(':','.')}-${b.replace(':','.')}`).join(', ');
const kartuSah=o=>o.aktif!==false&&o.putus?.status==='setuju';
// Periksa bentuk NIK: 16 angka, kode provinsi, tanggal lahir (perempuan +40), dan bulan yang masuk akal.
const nikWajar=n=>{const m=/^(\d\d)\d{4}(\d\d)(\d\d)\d{6}$/.exec(n||'');if(!m)return false;const[p,h,b]=[+m[1],+m[2],+m[3]];return p>=11&&p<=97&&(h>=1&&h<=31||h>=41&&h<=71)&&b>=1&&b<=12&&!/0000$/.test(n)};
const PERAN={logistik:'Logistik, mengisi solar',pengawas:'Pengawas, melapor jam kerja',lapangan:'Lapangan, mengisi dan melapor',penyetuju:'Penyetuju',kelola:'Pengelola, mendaftarkan alat dan petugas',pantau:'Pemantau, hanya melihat',pemilik:'Pemilik, memantau dan memutuskan yang diteruskan'};
// Teks tetap untuk membandingkan dua ringkasan, urutan kuncinya diabaikan.
const tetap=x=>Array.isArray(x)?'['+x.map(tetap).join()+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>k+':'+tetap(x[k])).join()+'}':JSON.stringify(x??null);
export{kePemilik,NILAI,performa,KELAS,kelasAlat,tetap,kunciOp,cariOp,kerjaOp,cekOp,JENIS,TINGKAT,JENJANG,TAHAP,tahapAwal,eskalasi,sebab,titik,lampiran,platRapi,ringkasHari,pad,iso,hari,plus,r1,jml,norma,hitung,uji,stok,nf,rp,hr,wk,u,rakit,susun,terakhir,temuan,syarat,susunBerkas,meter,HAK,PERAN,jamSesi,teksSesi,kartuSah,nikWajar};
