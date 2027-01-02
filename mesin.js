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
  const kup=D.minta.filter(k=>k.alat===a.id&&k.putus?.status==='setuju').map(k=>{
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
  return{set:{harga:0,toleransi:10,tolStok:20,foto:true,proyek:[],...raw.setelan.umum},alat:Object.entries(raw.alat).map(([i,d])=>({...d,id:i})).sort((a,b)=>a.nama.localeCompare(b.nama)),isi:ok('isi'),lap:ok('lap'),minta:ok('minta').map(m=>({...m,putus:raw.putusan[m.id]})),masuk:ok('masuk'),opname:ok('opname'),klar:ok('klar').map(m=>({...m,putus:raw.putusan[m.id]})),ajuan:ok('ajuan').map(m=>({...m,putus:raw.putusan[m.id]})),operator:Object.entries(raw.operator||{}).map(([i,d])=>{const pid=i+'-'+(d.versi||1);return{...d,id:i,pid,putus:raw.putusan[pid]}}).sort((a,b)=>a.nama.localeCompare(b.nama))}};
const susun=(D,pr,t)=>D.alat.filter(a=>a.proyek===pr&&a.aktif!==false).map(a=>{const H=hitung(a,D,t);return{a,H,h:H.at(-1),uj:uji(a,D.isi)}}).filter(x=>x.h);
/* Temuan: data yang tidak cocok. Setiap temuan punya kunci tetap, dan baru selesai setelah klarifikasinya disetujui. */
const terakhir=(D,pr)=>D.ajuan.filter(x=>x.proyek===pr&&x.putus?.status==='setuju').sort((a,b)=>b.at-a.at)[0];
function temuan(D,pr,A){const o=[],dari=terakhir(D,pr)?.at||0,dt=dari?hari(dari):'0',tol=+D.set.tolStok,T=(k,j,n,w=0)=>o.push({k,j,n,w}),nm=i=>D.alat.find(a=>a.id===i)?.nama||'?';
  const s=stok(D,pr);
  for(const x of s.opname)if(x.at>dari&&x.selisih!==null&&Math.abs(x.selisih)>tol)T('op-'+x.id,`Ukur tangki ${wk(x.at)} ${x.selisih<0?'kurang':'lebih'} ${nf(Math.abs(x.selisih))} L dari catatan`,x.selisih<0&&D.set.harga?rp(-x.selisih*D.set.harga):`Petugas ${x.petugas}`);
  for(const m of D.masuk)if(m.proyek===pr&&m.at>dari){if(m.surat-m.liter>tol)T('ms-'+m.id,`Kiriman ${m.pemasok} ${hr(m.tgl)} kurang ${nf(m.surat-m.liter)} L dari surat jalan`,`Diterima ${m.petugas}`);if(!m.ajuan&&D.ajuan.some(x=>x.proyek===pr&&x.at<m.at))T('tp-'+m.id,`Solar masuk ${nf(m.liter)} L tanpa pengajuan, ${hr(m.tgl)}`,`Dicatat ${m.petugas}`)}
  for(const{a,H,h,uj}of A){
    for(const x of H)if(x.tgl>=dt&&x.lap){
      if(x.liar>0)T(`lb-${a.id}-${x.tgl}`,`${a.nama} jalan ${nf(x.liar)} ${u(a)} tanpa izin, ${hr(x.tgl)}`,`Setara ${nf(x.liar*x.n.lph)} L, dilaporkan ${x.lap.petugas}`);
      if(x.lap.rusak){if(a.meter!=='rusak')T('mr-'+x.lap.id,`${a.nama} dilaporkan dengan meter rusak, ${hr(x.tgl)}`,`${nf(x.jam)} ${u(a)} diisi manual oleh ${x.lap.petugas}. Kalau meternya memang rusak, tandai di data alat`)}
      else for(const i of D.isi)if(i.alat===a.id&&i.tgl===x.tgl&&i.hm>x.lap.hm+.1)T('hm-'+i.id,`${a.nama}: meter saat isi ${nf(i.hm)}, di laporan ${nf(x.lap.hm)}, ${hr(x.tgl)}`,`Isi oleh ${i.petugas}, lapor oleh ${x.lap.petugas}`)}
    if(uj&&uj.jam>=(a.satuan==='km'?200:16)){const b=(uj.lph/h.n.lph-1)*100,l=D.isi.filter(i=>i.alat===a.id&&i.penuh).sort((x,y)=>y.at-x.at)[0];if(b>D.set.toleransi)T('br-'+l.id,`${a.nama} memakai ${nf(uj.lph,2)} L/${u(a)}, acuan ${nf(h.n.lph,2)}`,`Lebih ${nf(b,0)}%, periksa alat atau kebocoran`)}
    if(h.kunci)T('',`${a.nama}: laporan ${hr(h.kunci)} belum masuk`,'Lengkapi laporannya',1);
  }
  for(const i of D.isi)if(i.proyek===pr&&i.at>dari&&i.lewat>0)T('lw-'+i.id,`${nm(i.alat)} diisi ${nf(i.lewat)} L di atas jatah saat tanpa sinyal, ${wk(i.at)}`,`Diisi ${i.petugas}, diambil ${i.operator}`);
  for(const i of D.isi)if(i.proyek===pr&&i.at>dari&&i.tanpaKartu)T('kt-'+i.id,`${nm(i.alat)} diisi tanpa kartu operator, ${wk(i.at)}`,`Alasan: ${i.tanpaKartu}. Diisi ${i.petugas}, operator ${i.operator}`);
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
const HAK={logistik:['isi','masuk','opname','minta','klar','ajuan','operator'],pengawas:['lap','minta','klar','opname','ajuan'],lapangan:['isi','lap','masuk','opname','minta','klar','ajuan','operator'],penyetuju:['putusan','minta','alat','operator'],pemilik:['isi','lap','masuk','opname','minta','klar','ajuan','putusan','batal','alat','setelan','operator']};
// Jam kerja dari catatan nyala dan mati, misalnya [['07:00','12:00'],['13:00','17:00']]. Lewat tengah malam dihitung ke hari mulai kerja.
function jamSesi(S){const mn=t=>{const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(t||'');return m?m[1]*60+ +m[2]:NaN};let j=0,akhir=-1,geser=0;
  for(const[a,b]of S){let x=mn(a)+geser,y=mn(b)+geser;if(isNaN(x)||isNaN(y))return{jam:0,salah:'Lengkapi jam nyala dan jam mati.'};if(x<akhir){x+=1440;y+=1440;geser=1440}if(y<=x){y+=1440;geser=1440}if(x<akhir)return{jam:0,salah:'Jam nyala bertabrakan dengan baris sebelumnya.'};j+=y-x;akhir=y}
  const awal=S.length?mn(S[0][0]):0;if(akhir-awal>1440)return{jam:0,salah:'Urutan jam nyala dan mati tidak masuk akal.'};return{jam:r1(j/60)}}
const teksSesi=S=>(S||[]).map(([a,b])=>`${a.replace(':','.')}-${b.replace(':','.')}`).join(', ');
const kartuSah=o=>o.aktif!==false&&o.putus?.status==='setuju';
// Periksa bentuk NIK: 16 angka, kode provinsi, tanggal lahir (perempuan +40), dan bulan yang masuk akal.
const nikWajar=n=>{const m=/^(\d\d)\d{4}(\d\d)(\d\d)\d{6}$/.exec(n||'');if(!m)return false;const[p,h,b]=[+m[1],+m[2],+m[3]];return p>=11&&p<=97&&(h>=1&&h<=31||h>=41&&h<=71)&&b>=1&&b<=12&&!/0000$/.test(n)};
const PERAN={logistik:'Logistik, mengisi solar',pengawas:'Pengawas, melapor jam kerja',lapangan:'Lapangan, mengisi dan melapor',penyetuju:'Penyetuju',pemilik:'Pemilik'};
export{pad,iso,hari,plus,r1,jml,norma,hitung,uji,stok,nf,rp,hr,wk,u,rakit,susun,terakhir,temuan,syarat,susunBerkas,meter,HAK,PERAN,jamSesi,teksSesi,kartuSah,nikWajar};
