// Aturan hitung yang dipakai bersama oleh HP dan server.
// Alur bertingkat: rencana harian, barcode aktif, nomor PO, dan persetujuan dua tingkat.
const ALUR=true;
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
  const kup=D.minta.filter(k=>k.alat===a.id&&k.jenis!=='pindah'&&['setuju','batal'].includes(k.putus?.status)).map(k=>{
    const bt=k.putus.status==='batal',n=norma(a,k.tgl),L=k.jenis==='tambahan'?+k.putus.liter:k.putus.jam*n.lph,amb=my.filter(x=>x.kupon===k.id),d=jml(amb,x=>x.liter),l=lap[k.tgl];
    const eff=bt?d:k.jenis==='lembur'&&l?Math.max(d,Math.min(L,Math.max(0,l.jam-n.std)*n.lph)):L;
    const tp=hari(k.putus.at);
    return{id:k.id,jenis:k.jenis,tgl:k.tgl,jam:bt?r1(d/n.lph):+k.putus.jam||0,eff:r1(eff),sisa:r1(eff-d),amb,sampai:plus(tp>k.tgl?tp:k.tgl,1)}});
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
  const pt=i=>{const p=raw.putusan[i],b=raw.batal['putusan.'+i];return p?.status==='naik'?{naik:p}:{putus:p&&b?{...p,status:'batal',batal:b}:p}};
  const cek={};for(const c of Object.values(raw.periksa||{}))for(const i of c.lap)cek[i]=c;
  return{set:{harga:0,toleransi:10,tolStok:20,foto:true,naikP:2,naikB:24,batas:20,koefA:1,koefB:1.05,koefC:1.1,koefD:1.2,proyek:[],...raw.setelan.umum},masalah:Object.entries(raw.masalah||{}).map(([i,d])=>({...d,id:i,tanggap:Object.entries(raw.tanggap||{}).filter(([,t])=>t.masalah===i).map(([j,t])=>({...t,id:j})).sort((x,y)=>x.at-y.at)})).sort((a,b)=>b.at-a.at),eos:Object.entries(raw.eos||{}).map(([i,d])=>({...d,id:i,input:raw.eosok?.[i]})).sort((a,b)=>b.at-a.at),rencana:raw.rencana?ok('rencana').map(m=>({...m,...pt(m.id)})):[],aktif:raw.aktif?ok('aktif'):[],alat:Object.entries(raw.alat).map(([i,d])=>{const x={...d,id:i};if(d.perlu){const q=pt('alat-'+i);if(q.putus?.status!=='setuju')Object.assign(x,q,{aktif:false,belum:true,pid:'alat-'+i})}return x}).sort((a,b)=>a.nama.localeCompare(b.nama)),isi:ok('isi'),lap:ok('lap').map(l=>cek[l.id]?{...l,cek:cek[l.id]}:l),minta:ok('minta').map(m=>({...m,...pt(m.id)})),masuk:ok('masuk'),opname:ok('opname'),klar:ok('klar').map(m=>({...m,...pt(m.id)})),ajuan:ok('ajuan').map(m=>({...m,...pt(m.id)})),operator:Object.entries(raw.operator||{}).map(([i,d])=>{const pid=i+'-'+(d.versi||1);return{...d,id:i,pid,...pt(pid)}}).sort((a,b)=>a.nama.localeCompare(b.nama))}};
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
    for(const x of H)if(x.tgl>=dt&&x.lap?.cek?.status==='janggal')T('jg-'+x.lap.id,`${a.nama}: jam kerja ${hr(x.tgl)} ditandai janggal`,`${x.lap.cek.petugas}: ${x.lap.cek.catatan}`);
    for(const k of mulaiKerja(D,a))if(k.tgl>=dt&&k.lebih>.5)T('mm-'+k.id,`${a.nama}: meter naik ${nf(k.lebih)} ${u(a)} di luar laporan, sebelum ${wk(k.at)}`,`Dicatat ${k.petugas} saat mulai kerja`);
    if(h.kunci)T('',`${a.nama}: laporan ${hr(h.kunci)} belum masuk`,'Lengkapi laporannya',1);
  }
  for(const i of D.isi)if(i.proyek===pr&&i.at>dari&&i.lewat>0)T('lw-'+i.id,`${nm(i.alat)} diisi ${nf(i.lewat)} L di atas jatah saat tanpa sinyal, ${wk(i.at)}`,`Diisi ${i.petugas}, diambil ${i.operator}`);
  for(const i of D.isi)if(i.proyek===pr&&i.at>dari&&i.tanpaKartu)T('kt-'+i.id,`${nm(i.alat)} diisi tanpa kartu operator, ${wk(i.at)}`,`Alasan: ${i.tanpaKartu}. Diisi ${i.petugas}, operator ${i.operator}`);
  for(const[k,o]of Object.entries(ganda))if(o.A.length>1&&o.jam>o.batas+.5)T('dj-'+k,`${o.n} tercatat kerja ${nf(o.jam)} jam di ${o.A.length} alat, ${hr(o.t)}`,`${o.A.join(' dan ')}. Satu orang hanya bisa menjalankan satu alat pada satu waktu`);
  for(const i of D.isi)if(i.proyek===pr&&i.at>dari&&i.opGanda)T('og-'+i.id,`${i.operator} mengambil solar ${nm(i.alat)} saat masih memegang ${nm(i.opGanda)}, ${wk(i.at)}`,`Dicatat tanpa sinyal oleh ${i.petugas}`);
  for(const i of D.isi)if(i.proyek===pr&&i.at>dari&&(i.tanpaAktif||i.tanpaRencana))T('ta-'+i.id,`${nm(i.alat)} diisi ${[i.tanpaRencana&&'sebelum rencana disetujui',i.tanpaAktif&&'tanpa barcode aktif'].filter(Boolean).join(' dan ')}, ${wk(i.at)}`,`Dicatat tanpa sinyal oleh ${i.petugas}`);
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
const meter=(D,a)=>Math.max(+a.hmAwal||0,...D.lap.filter(x=>x.alat===a.id).map(x=>+x.hm),...D.isi.filter(x=>x.alat===a.id).map(x=>+x.hm),...D.aktif.filter(x=>x.alat===a.id).map(x=>+x.hm));
/* Mulai kerja: catatan pertama Supervisor tiap hari. Lebihnya adalah jam meter yang bergerak tanpa laporan. */
function mulaiKerja(D,a){if(a.meter==='rusak')return[];const o={};for(const k of D.aktif)if(k.alat===a.id&&(!o[k.tgl]||k.at<o[k.tgl].at))o[k.tgl]=k;const L=D.lap.filter(l=>l.alat===a.id);return Object.values(o).map(k=>{const s=L.filter(l=>l.tgl<k.tgl).sort((x,y)=>x.tgl<y.tgl?-1:1).at(-1);return{...k,lebih:r1(k.hm-(s?+s.hm:+a.hmAwal||0))}})}
// Angka meter yang menjadi awal jam kerja satu hari.
const meterAwal=(D,a,t,L)=>{const d=L?+L.hm:+a.hmAwal||0,k=mulaiKerja(D,a).find(k=>k.tgl===t);return k&&k.hm>d?+k.hm:d};
// Barcode aktif: diaktifkan Supervisor hari itu dan belum dipakai mengisi.
const barcode=(D,i,t)=>{const k=D.aktif.filter(k=>k.alat===i&&k.tgl===t).sort((x,y)=>y.at-x.at)[0];return k&&!D.isi.some(x=>x.aktif===k.id)?k:null};
const rencanaAlat=(D,i,t)=>{const L=D.rencana.filter(r=>r.tgl===t&&r.daftar.some(x=>x.id===i)).sort((x,y)=>y.at-x.at);return L.find(r=>r.putus?.status==='setuju')||L[0]||null};
// Siapa boleh mencatat apa. Pengisi solar dan pelapor jam kerja sengaja dipisah.
const HAK={logistik:['rencana','isi','masuk','opname','klar','ajuan','masalah','tanggap'],pengawas:['aktif','lap','minta','klar','masalah','tanggap'],kelola:['alat','operator','periksa','masalah','tanggap','eos','eosok'],penyetuju:['putusan','alat','operator','masalah','tanggap'],pm:['putusan','batal','setelan','masalah','tanggap'],pantau:['masalah','tanggap'],pemilik:['putusan','masalah','tanggap']};
/* Di mana satu permintaan sekarang: 2 Site Manager, 3 Project Manager, 4 Master. Naik sendiri kalau lewat batas waktu. */
const batasJam=(m,S)=>m.daftar?1:m.jenis&&!m.norma?+S.naikP||2:+S.naikB||24;
function posisi(m,S,kini){const b=batasJam(m,S)*36e5;let lv=2,sejak=m.at,sebab='';
  if(m.naik){lv=3;sejak=m.naik.at;sebab=m.naik.rekom?'Sudah disetujui Site Manager':'Diteruskan Site Manager'}else if(m.bos){lv=3;sebab='Diminta oleh Site Manager'}else if(kini-m.at>=b){lv=3;sejak=m.at+b;sebab='Lewat batas waktu di Site Manager'}
  if(lv===3&&kini-sejak>=b){lv=4;sejak+=b;sebab='Tidak dijawab Project Manager'}return{lv,sejak,sebab,batas:sejak+b}}
// Kosong berarti boleh memutuskan. Selain itu isinya penjelasan kenapa belum boleh.
function wenang(peran,m,S,kini,id){const p=posisi(m,S,kini);if(!ALUR)return m.uid===id&&peran!=='pemilik'?'Tidak bisa memutuskan permintaan sendiri.':'';
  if(m.uid===id)return'Tidak bisa memutuskan permintaan sendiri.';
  if(peran==='penyetuju')return m.naik||m.bos?'Keputusannya di Project Manager.':'';
  if(peran==='pm')return p.lv>=3?'':'Permintaan ini masih di Site Manager.';
  return p.lv===4?'':`Permintaan ini masih di ${JENJANG[p.lv]}.`}
// Pembelian dan tambahan di atas batas perlu persetujuan akhir Project Manager.
function perluPM(D,m,x){if(!ALUR)return false;if(m.berkas)return true;if(!['lembur','tambahan'].includes(m.jenis))return false;const a=D.alat.find(a=>a.id===m.alat),n=norma(a,m.tgl);return(m.jenis==='lembur'?x.jam*n.lph:x.liter)>n.lph*n.std*(+D.set.batas||20)/100+.05}
const wajibCatatan=m=>ALUR&&(!!m.berkas||['lembur','tambahan','pindah'].includes(m.jenis)&&!m.norma);
const judulMinta=m=>m.daftar?`Rencana BBM ${hr(m.tgl)}, ${m.daftar.length} alat`:m.norma?`Alat baru ${m.nama}`:m.pid?`Kartu operator ${m.nama}`:m.berkas?`Pembelian BBM ${nf(m.liter)} L`:m.judul||m.alasan||'';
const menungguPutus=D=>[...D.rencana,...D.minta,...D.klar,...D.ajuan,...D.operator.filter(o=>o.aktif!==false),...D.alat.filter(a=>a.belum)].filter(m=>!m.putus);
const STATUS={setuju:'Disetujui',tolak:'Ditolak',batal:'Dibatalkan',naik:'Diteruskan'};

/* Operator hanya bisa menjalankan satu alat pada satu waktu.
   Alat pertama yang diisi hari itu menjadi alat aktifnya. Pindah alat perlu izin, dan alat baru hanya mendapat sisa jam kerjanya. */
const kunciOp=n=>String(n||'').trim().toLowerCase().replace(/\s+/g,' ');
const cariOp=(D,n)=>{const L=D.operator.filter(o=>o.aktif!==false&&kunciOp(o.nama)===kunciOp(n));return L.length===1?L[0]:null};
function kerjaOp(D,op,t){const sama=x=>op.id?x.kartu===op.id||x.opId===op.id||(!x.kartu&&!x.opId&&kunciOp(x.operator)===kunciOp(op.nama)):kunciOp(x.operator)===kunciOp(op.nama);
  const E=[...[...D.isi,...D.aktif].filter(x=>x.tgl===t&&sama(x)).map(x=>({at:x.at,alat:x.alat})),...(op.id?D.minta.filter(m=>m.jenis==='pindah'&&m.tgl===t&&m.op===op.id&&m.putus?.status==='setuju').map(m=>({at:m.putus.at,alat:m.alat,p:m})):[])].sort((a,b)=>a.at-b.at);
  let aktif=null,p=null;for(const e of E)if(e.p){aktif=e.alat;p=e.p}else aktif??=e.alat;
  return{aktif,p,pakai:p?+p.pakai||0:0}}
// Hasil: kunci = alat lain yang masih dipegang, sisa = batas liter bila datang dari izin pindah.
function cekOp(D,op,a,t){const k=kerjaOp(D,op,t);if(k.aktif&&k.aktif!==a.id)return{kunci:k.aktif,sisa:0};
  if(k.p&&k.p.alat===a.id)return{kunci:null,sisa:r1(Math.max(0,k.p.putus.jam*norma(a,t).lph-jml(D.isi.filter(x=>x.tgl===t&&x.alat===a.id&&x.at>k.p.putus.at&&!x.kupon&&(x.kartu===op.id||x.opId===op.id)),x=>x.liter)))};
  return{kunci:null,sisa:Infinity}}
/* Masalah naik bertahap kalau tidak ditangani: 1 Supervisor, 2 Site Manager, 3 Project Manager, 4 Master. */
const JENIS=['Hujan','Alat rusak','Perawatan alat','Solar','Material','Tenaga kerja','Keselamatan','Lokasi atau warga','Lainnya'],TINGKAT={catatan:'Hanya dicatat',biasa:'Biasa',penting:'Penting',darurat:'Darurat'},JENJANG=['','Supervisor','Site Manager','Project Manager','Master'],PUNCAK=JENJANG.length-1,TAHAP={pantau:0,logistik:0,kelola:0,pengawas:1,penyetuju:2,pm:3,pemilik:4};
const tahapAwal=(tingkat,peran)=>tingkat==='darurat'?3:peran==='pantau'?2:Math.min(PUNCAK,(TAHAP[peran]||0)+1);
function eskalasi(m,S,kini){const batas=(m.tingkat==='darurat'?1:m.tingkat==='penting'?+S.naikP||2:+S.naikB||24)*36e5,o={lv:m.lv||1,tutup:null,pegang:'',naik:[],batas:0,lewat:false};let jam=m.at;
  if(m.tingkat==='catatan'){o.tutup=m.tanggap.find(t=>t.aksi==='tutup')||(m.sampai?{at:m.at,petugas:m.petugas,sampai:m.sampai}:null);return o}
  const maju=s=>{while(o.lv<PUNCAK&&s>=jam+batas){jam+=batas;o.lv++;o.naik.push({lv:o.lv,at:jam})}};
  for(const t of m.tanggap){maju(t.at);if(t.aksi==='tutup'){o.tutup=t;return o}if(t.aksi==='naik'&&o.lv<PUNCAK)o.lv++;if(t.aksi==='tangani')o.pegang=t.petugas;if(t.aksi!=='catat'||t.th!==0)jam=t.at}
  maju(kini);o.batas=jam+batas;o.lewat=o.lv===PUNCAK&&kini>=o.batas;if(o.lewat)o.naik.push({lv:PUNCAK+1,at:o.batas});return o}
/* Rekap sebab: semua kejadian di luar kebiasaan beserta alasannya. */
function sebab(D,pr,dari,sampai,log=[],batal={}){const L=[],nm=i=>D.alat.find(a=>a.id===i)?.nama||'?',di=x=>x.proyek===pr&&(x.tgl||hari(x.at))>=dari&&(x.tgl||hari(x.at))<=sampai,T=(x,j,apa,alasan,z={})=>L.push({at:x.at,tgl:x.tgl||hari(x.at),j,apa,alasan:alasan||'Tidak ditulis',siapa:x.petugas||x.oleh||'',foto:lampiran(x),...z});
  for(const x of D.lap.filter(di)){const a=D.alat.find(a=>a.id===x.alat);if(!a)continue;const n=norma(a,x.tgl),k=r1(n.std-x.jam);if(k>0)T(x,'Jam kerja kurang',`${a.nama} kurang ${nf(k)} ${u(a)}`,x.ket+(x.dari?`, ${titik(x.dari)} sampai ${titik(x.sampai)}`:''),{hilang:u(a)==='jam'&&x.ket!=='Libur'?k:0,pokok:x.ket||'Tidak ditulis'})}
  for(const m of D.minta.filter(di)){T(m,m.jenis==='lembur'?'Lembur':m.jenis==='pindah'?'Pindah alat':'Tambahan solar',m.jenis==='pindah'?`${m.operator} pindah dari ${nm(m.dari)} ke ${nm(m.alat)}`:`${nm(m.alat)} ${m.jenis==='lembur'?nf(m.jam)+' jam':nf(m.liter)+' L'}`,m.alasan)}
  for(const x of D.isi.filter(di))if(x.tanpaKartu)T(x,'Isi tanpa kartu',`${nm(x.alat)} ${nf(x.liter)} L, operator ${x.operator}`,x.tanpaKartu);
  for(const x of D.klar.filter(di))T(x,'Selisih data',x.judul,x.penjelasan);
  for(const[L2,f]of[[D.minta,m=>m.jenis==='pindah'?'pindah alat':m.jenis+' '+nm(m.alat)],[D.klar,m=>m.judul],[D.ajuan,m=>`pembelian BBM ${nf(m.liter)} L`],[D.rencana,judulMinta],[D.alat.filter(a=>a.belum).map(a=>({...a,tgl:a.putus&&hari(a.putus.at)})),judulMinta],[D.operator.map(o=>({...o,tgl:o.putus&&hari(o.putus.at)})),o=>'kartu '+o.nama]])for(const m of L2)if(m.putus?.catatan&&di({...m,tgl:hari(m.putus.at)}))T({...m.putus,proyek:pr,petugas:m.putus.oleh},m.putus.status==='setuju'?'Disetujui dengan catatan':m.putus.status==='batal'?'Izin dibatalkan':'Permintaan ditolak',f(m),m.putus.batal?.alasan||m.putus.catatan);
  for(const m of D.masalah.filter(di)){const e=m.tanggap.find(t=>t.aksi==='tutup');T(m,'Masalah: '+m.jenis,m.uraian,e?.penyebab||(m.tingkat==='catatan'?m.jenis:'Belum diketahui, masih terbuka'))}
  for(const[i,b]of Object.entries(batal)){const[k,j]=i.split('.'),x=b.z||null;if(x&&di({...x,tgl:hari(b.at)}))T({...b,petugas:b.oleh},'Catatan dibatalkan',`${{isi:'Pengisian',lap:'Laporan kerja',masuk:'Solar masuk',opname:'Ukur tangki',putusan:'Izin'}[k]||k} ${wk(x.at)}`,b.alasan)}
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
const PERAN={pemilik:'Master, memantau dan keputusan terakhir',pm:'Project Manager',penyetuju:'Site Manager',pengawas:'Supervisor',logistik:'Logistik',kelola:'Adm. Alat Berat',pantau:'Pemantau, hanya melihat'};
/* Laporan siap unduh: dipakai sama oleh layar, PDF, dan Excel. Jenis kolom: t teks, n angka, r rupiah, p persen, d tanggal. */
const LAPORAN={jam:'Jam kerja alat',bbm:'Realisasi BBM',stok:'Pembelian dan kontrol stok',luar:'Tindakan di luar normal'};
function periode(k,t){if(k==='minggu'){const d=new Date(t+'T12:00:00'),a=plus(t,-((d.getDay()+6)%7));return[a,plus(a,6)]}const a=t.slice(0,8)+'01';return[a,plus(plus(a,31).slice(0,8)+'01',-1)]}
function luarNormal(D,raw,pr,dari,sampai){const L=[],tol=+D.set.tolStok,nm=i=>D.alat.find(a=>a.id===i)?.nama||'',di=(t)=>t>=dari&&t<=sampai,K=k=>D.klar.filter(c=>c.kunci===k).sort((a,b)=>b.at-a.at)[0],pts=p=>p?`${STATUS[p.status]} ${p.status==='batal'?p.batal.oleh:p.oleh}`:'Menunggu',cat=p=>p?[p.dari?.catatan,p.catatan,p.batal?.alasan].filter(Boolean).join('. '):'',
  T=(x,tgl,alat,apa,jml,alasan,minta,p)=>di(tgl)&&L.push({at:x.at,tgl,alat,apa,jml,alasan:alasan||'',minta:minta||'',putus:p===undefined?'':pts(p),catatan:cat(p)}),
  S=(x,tgl,alat,apa,jml,kunci,siapa)=>{const c=K(kunci);T(x,tgl,alat,apa,jml,c?.penjelasan||'Belum dijelaskan',c?.petugas||siapa,c?c.putus:null)};
  for(const m of D.minta)if(m.proyek===pr)T(m,m.tgl,nm(m.alat),m.jenis==='lembur'?'Lembur':m.jenis==='pindah'?`Operator ${m.operator} pindah alat`:'Tambahan BBM',m.jenis==='tambahan'?nf(m.liter)+' L':nf(m.jam)+' jam',m.alasan,m.petugas,m.putus||null);
  for(const i of D.isi)if(i.proyek===pr){if(i.tanpaKartu)S(i,i.tgl,nm(i.alat),'Isi tanpa kartu: '+i.tanpaKartu,nf(i.liter)+' L','kt-'+i.id,i.petugas);if(i.lewat)S(i,i.tgl,nm(i.alat),'Isi di atas jatah',nf(i.lewat)+' L','lw-'+i.id,i.petugas);if(i.tanpaAktif||i.tanpaRencana)S(i,i.tgl,nm(i.alat),'Isi tanpa barcode aktif atau rencana',nf(i.liter)+' L','ta-'+i.id,i.petugas)}
  for(const{a,H}of susun(D,pr,sampai<hari(Date.now())?sampai:hari(Date.now())))for(const x of H)if(x.lap){if(x.liar>0)S(x.lap,x.tgl,a.nama,'Jam kerja tanpa izin',nf(x.liar)+' '+u(a),`lb-${a.id}-${x.tgl}`,x.lap.petugas);if(x.lap.cek?.status==='janggal')S(x.lap,x.tgl,a.nama,'Jam kerja janggal: '+x.lap.cek.catatan,nf(x.jam)+' '+u(a),'jg-'+x.lap.id,x.lap.petugas)}
  for(const a of D.alat)if(a.proyek===pr)for(const k of mulaiKerja(D,a))if(k.lebih>.5)S(k,k.tgl,a.nama,'Meter bergerak di luar laporan',nf(k.lebih)+' '+u(a),'mm-'+k.id,k.petugas);
  for(const m of D.masuk)if(m.proyek===pr){if(m.surat-m.liter>tol)S(m,m.tgl,'','Kiriman kurang dari surat jalan '+m.nodo,nf(m.surat-m.liter)+' L','ms-'+m.id,m.petugas);if(m.platDatang)S(m,m.tgl,'',`Plat ${m.platDatang} beda dengan surat jalan ${m.plat}`,nf(m.liter)+' L','pl-'+m.id,m.petugas);if(!m.ajuan&&D.ajuan.some(x=>x.proyek===pr&&x.at<m.at))S(m,m.tgl,'','BBM masuk tanpa pengajuan',nf(m.liter)+' L','tp-'+m.id,m.petugas)}
  for(const o of stok(D,pr).opname)if(o.selisih!==null&&Math.abs(o.selisih)>tol)S(o,o.tgl,'','Selisih ukur tangki',nf(o.selisih)+' L','op-'+o.id,o.petugas);
  for(const[i,b]of Object.entries(raw.batal)){const[k,j]=i.split('.'),z=raw[k]?.[j];if(k!=='putusan'&&z?.proyek===pr)T(b,hari(b.at),nm(z.alat),`Catatan ${{isi:'pengisian',lap:'jam kerja',masuk:'BBM masuk',opname:'ukur tangki'}[k]||k} dibatalkan`,z.liter?nf(z.liter)+' L':z.jam?nf(z.jam)+' jam':'',b.alasan,b.oleh)}
  for(const b of D.ajuan)if(b.proyek===pr&&b.putus?.status==='batal')T(b,hari(b.putus.batal.at),'','Pembelian BBM dibatalkan',nf(b.liter)+' L',b.rencana,b.petugas,b.putus);
  for(const n of Object.values(raw.naik||{}))if(n.izin&&n.proyek===pr)T(n,hari(n.at),'',`Terlambat diputuskan, naik ke ${JENJANG[n.lv]}`,'',n.judul,'Otomatis');
  return L.sort((a,b)=>a.tgl<b.tgl?-1:a.tgl>b.tgl?1:a.at-b.at)}
function laporan(D,raw,pr,jenis,dari,sampai){const kini=hari(Date.now()),s=sampai<kini?sampai:kini,A=s<dari?[]:susun(D,pr,s).map(x=>({...x,R:x.H.filter(h=>h.tgl>=dari)})),di=x=>x.proyek===pr&&x.tgl>=dari&&x.tgl<=s,nm=i=>D.alat.find(a=>a.id===i)?.nama||'?',B=[],T=(nama,kolom,baris,total=[])=>B.push({nama,kolom,baris,total}),H=[];for(let t=dari;t<=s;t=plus(t,1))H.push(t);
  if(jenis==='jam'){
    T('Rekap per alat',[['Alat','t'],['Nomor','t'],['Hari lapor','n'],['Jam kerja','n'],['Jam standar','n'],['Lembur berizin','n'],['Tanpa izin','n'],['Jam hilang','n'],['Hilang karena rusak','n'],['Siap kerja','p'],['Sudah diperiksa','n']],A.map(({a,R})=>{const L=R.filter(h=>h.lap),K=L.filter(h=>h.lap.ket!=='Libur'),st=jml(K,h=>h.n.std),rs=jml(K.filter(h=>h.lap.ket==='Alat rusak'),h=>Math.max(0,h.n.std-h.jam));return[a.nama,a.seri||'',L.length,r1(jml(L,h=>h.jam)),r1(st),r1(jml(L,h=>Math.min(h.izin,Math.max(0,h.jam-h.n.std)))),r1(jml(L,h=>h.liar)),r1(jml(K,h=>Math.max(0,h.n.std-h.jam))),r1(rs),st?1-rs/st:null,L.filter(h=>h.lap.cek).length]}),[3,4,5,6,7,8]);
    T('Jam hilang menurut sebab',[['Sebab','t'],['Jam','n'],['Kali','n']],sebab(D,pr,dari,s).hilang.map(x=>[x.nama,x.jam,x.kali]),[1]);
    T('Catatan harian',[['Tanggal','d'],['Alat','t'],['Operator','t'],['Jam kerja','n'],['Meter akhir','n'],['Lembur berizin','n'],['Sebab kurang','t'],['Dilaporkan','t'],['Diperiksa','t']],A.flatMap(({a,R})=>R.filter(h=>h.lap).map(h=>[h.tgl,a.nama,h.lap.operator,h.jam,+h.lap.hm,h.izin,(h.lap.ket||'')+(h.lap.dari?` ${titik(h.lap.dari)}-${titik(h.lap.sampai)}`:''),h.lap.petugas,h.lap.cek?`${h.lap.cek.status==='ok'?'Sesuai':'Janggal'}, ${h.lap.cek.petugas}`:'Belum'])).sort((x,y)=>x[0]<y[0]?-1:x[0]>y[0]?1:0),[3])}
  if(jenis==='bbm'){const ijin=a=>jml(D.rencana.filter(r=>di(r)&&r.putus?.status==='setuju'),r=>r.daftar.find(x=>x.id===a.id)?.liter)+jml(D.minta.filter(m=>di(m)&&m.alat===a.id&&m.jenis!=='pindah'&&m.putus?.status==='setuju'),m=>m.jenis==='tambahan'?m.putus.liter:m.putus.jam*norma(a,m.tgl).lph);
    T('Rekap per alat',[['Alat','t'],['Nomor','t'],['Disetujui (L)','n'],['Terpakai (L)','n'],['Sisa izin (L)','n'],['Jam kerja','n'],['Terpakai per jam','n'],['Acuan','n'],['Wajar untuk usianya','n'],['Penilaian','t'],['Nilai (Rp)','r']],A.map(({a,R,h,uj})=>{const p=performa(D,a,h.n.lph,uj,s),L=r1(jml(R,x=>x.masuk)),J=r1(jml(R,x=>x.jam)),z=r1(ijin(a));return[a.nama,a.seri||'',z,L,r1(z-L),J,J?Math.round(L/J*100)/100:null,h.n.lph,Math.round(p.wajar*100)/100,NILAI[p.nilai],L*(+D.set.harga||0)]}),[2,3,4,5,10]);
    T('Pengisian',[['Tanggal','d'],['Alat','t'],['Liter','n'],['Jenis','t'],['Meter','n'],['Operator','t'],['Diisi','t'],['Kartu','t']],D.isi.filter(di).sort((x,y)=>x.at-y.at).map(x=>[x.tgl,nm(x.alat),+x.liter,x.kupon?'Lembur atau tambahan':'Normal',+x.hm,x.operator,x.petugas,x.kartu?'Dipindai':'Tanpa kartu']),[2])}
  if(jenis==='stok'){const M=D.masuk.filter(m=>m.proyek===pr),J=D.ajuan.filter(x=>di(x)||M.some(m=>m.ajuan===x.id&&di(m))).sort((x,y)=>x.at-y.at),b=(x,m)=>{const p=x?.putus||x?.naik;return[x?.tgl||null,x?.petugas||'Tanpa pengajuan',x?+x.liter:null,p?.dari?.oleh||(x?.naik?.oleh)||(p?.oleh||''),x?.putus?`${STATUS[x.putus.status]} ${x.putus.oleh}`:x?'Menunggu':'',x?.putus?.status==='setuju'?+x.putus.liter:null,m?.po||'',m?.pemasok||'',m?.nodo||'',m?.tgl||null,m?+m.surat:null,m?+m.liter:null,m?r1(m.liter-m.surat):null]};
    T('Pembelian',[['Diajukan','d'],['Oleh','t'],['Diminta (L)','n'],['Site Manager','t'],['Keputusan akhir','t'],['Disetujui (L)','n'],['Nomor PO','t'],['Pemasok','t'],['Surat jalan','t'],['Diterima','d'],['Di surat (L)','n'],['Hasil ukur (L)','n'],['Selisih (L)','n']],[...J.map(x=>b(x,M.find(m=>m.ajuan===x.id))),...M.filter(m=>!m.ajuan&&di(m)).map(m=>b(null,m))],[2,5,10,11,12]);
    const saat=t=>{const f=L=>L.filter(x=>hari(x.at)<=t);return stok({masuk:f(D.masuk),isi:f(D.isi),opname:f(D.opname)},pr)};
    T('Kontrol stok harian',[['Tanggal','d'],['Stok awal (L)','n'],['Masuk (L)','n'],['Keluar (L)','n'],['Stok akhir (L)','n'],['Hasil ukur (L)','n'],['Selisih ukur (L)','n']],H.map(t=>{const z=saat(t),o=z.opname.find(x=>x.tgl===t),d=x=>x.proyek===pr&&hari(x.at)===t;return[t,saat(plus(t,-1)).buku,r1(jml(D.masuk.filter(d),x=>x.liter)),r1(jml(D.isi.filter(d),x=>x.liter)),z.buku,o?+o.liter:null,o?.selisih??null]}),[2,3])}
  if(jenis==='luar')T('Tindakan di luar normal',[['Tanggal','d'],['Alat','t'],['Kejadian','t'],['Jumlah','t'],['Alasan','t'],['Diajukan atau dicatat','t'],['Diputuskan','t'],['Catatan','t']],luarNormal(D,raw,pr,dari,s).map(x=>[x.tgl,x.alat,x.apa,x.jml,x.alasan,x.minta,x.putus,x.catatan]));
  return{judul:LAPORAN[jenis],dari,sampai,bagian:B}}
// Teks tetap untuk membandingkan dua ringkasan, urutan kuncinya diabaikan.
const tetap=x=>Array.isArray(x)?'['+x.map(tetap).join()+']':x&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>k+':'+tetap(x[k])).join()+'}':JSON.stringify(x??null);
export{ALUR,posisi,wenang,perluPM,wajibCatatan,judulMinta,menungguPutus,STATUS,mulaiKerja,meterAwal,barcode,rencanaAlat,PUNCAK,LAPORAN,periode,laporan,NILAI,performa,KELAS,kelasAlat,tetap,kunciOp,cariOp,kerjaOp,cekOp,JENIS,TINGKAT,JENJANG,TAHAP,tahapAwal,eskalasi,sebab,titik,lampiran,platRapi,ringkasHari,pad,iso,hari,plus,r1,jml,norma,hitung,uji,stok,nf,rp,hr,wk,u,rakit,susun,terakhir,temuan,syarat,susunBerkas,meter,HAK,PERAN,jamSesi,teksSesi,kartuSah,nikWajar};
