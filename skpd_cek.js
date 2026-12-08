/*
 * SIPD v2 SKPD
 */
(function () {
	'use strict';
	var V2 = window.SipdV2;
	if (!V2 || !V2.exp || !V2.exp.util || !V2.valid) { return; }
	var U = V2.exp.util, VL = V2.valid;
	var SK = V2.skpd = {};
	SK.DELAY = 100;

	function isRenja() { return V2.mode === 'renja'; }
	function qp() { return isRenja() ? { tahap: 'renja' } : {}; }
	function num(v) { if (v == null || v === '') { return NaN; } return Number(String(v).trim()); }
	function c(v) { var n = num(v); return isFinite(n) ? Math.round(n * 100) : 0; }
	function rp(cc) { return 'Rp' + (cc / 100).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
	function kosong(v) { return v == null || String(v).trim() === '' || String(v).trim() === '-'; }
	function sama(a, b) { return Math.abs(a - b) <= 100; } // toleransi Rp1 (dalam sen)

	SK.RULES = {
		// kode: [tingkat, nama, keterangan]
		S01: ['MERAH', 'DANA_KOSONG', 'sub kegiatan berpagu tetapi tidak punya sumber dana'],
		S02: ['MERAH', 'PAGU_VS_DANA', 'pagu sub kegiatan tidak sama dengan jumlah pagu sumber dananya'],
		S03: ['MERAH', 'RINCIAN_LEBIH_DANA', 'total rincian pada suatu sumber dana melebihi pagu sumber dana itu'],
		S04: ['KUNING', 'RINCIAN_KURANG_DANA', 'total rincian pada suatu sumber dana kurang dari pagu sumber dana itu (belum teralokasi)'],
		S05: ['MERAH', 'DANA_TAK_TERDAFTAR', 'rincian memakai sumber dana yang tidak terdaftar pada sub kegiatan'],
		S06: ['MERAH', 'PAGU_VS_RINCIAN', 'pagu sub kegiatan tidak sama dengan total rincian'],
		B01: ['MERAH', 'MELEBIHI_BATAS_SKPD', 'total pagu SKPD melebihi batasan pagu indikatif'],
		B02: ['KUNING', 'BATAS_SKPD_BELUM_TERPAKAI', 'total pagu SKPD kurang dari batasan pagu indikatif (masih ada sisa)'],
		B03: ['MERAH', 'MELEBIHI_BATAS_DANA', 'total rincian pada suatu sumber dana melebihi batasan pagu sumber dana itu'],
		B04: ['KUNING', 'BATAS_DANA_SISA', 'batasan pagu sumber dana belum terpakai penuh'],
		B05: ['MERAH', 'DANA_TANPA_BATAS', 'SKPD memakai sumber dana yang tidak ada pada batasan pagu indikatif'],
		B06: ['KUNING', 'BATASAN_BELUM_DIATUR', 'batasan pagu indikatif SKPD belum diatur (Rp0 atau kosong) di SIPD, sehingga kroscek tidak bisa dilakukan'],
		I01: ['MERAH', 'INDIKATOR_SUB_KOSONG', 'indikator sub kegiatan (tolak ukur/target/satuan) belum lengkap'],
		I02: ['MERAH', 'HASIL_KEGIATAN_KOSONG', 'hasil kegiatan (tolak ukur/target) belum lengkap'],
		I03: ['MERAH', 'KELUARAN_KEGIATAN_KOSONG', 'kegiatan tidak punya keluaran yang tolak ukur dan targetnya terisi'],
		I04: ['KUNING', 'KELUARAN_TIDAK_LENGKAP', 'ada baris keluaran kegiatan yang tolak ukur atau targetnya belum terisi'],
		I05: ['MERAH', 'CAPAIAN_PROGRAM_KOSONG', 'program tidak punya capaian yang tolak ukur dan targetnya terisi'],
		N01: ['MERAH', 'REKENING_NOL', 'rekening belanja (rincian) bernilai 0 (volume, harga satuan, atau total)'],
		N02: ['MERAH', 'SUB_TANPA_RINCIAN', 'sub kegiatan berpagu tetapi belum punya rincian belanja']
	};

	function namaDana(map, id, kode) { return map[id] || (kode ? String(kode) : 'ID dana ' + id); }

	/**
	 * opts: { skpdId: id SKPD induk (wajib) }
	 * Hasil: { ts, tahun, skpd{id,nama,kode}, ctx, subs[], baris{sumberDana[],rekapProgram[],rekapKegiatan[],batasan[]}, findings[], indikator[], nol[], batasanNote, gagal[] }
	 */
	SK.run = async function (opts, onProgress) {
		opts = opts || {}; onProgress = onProgress || function () { };
		if (!V2.lic || !V2.lic.sah()) { throw new Error('Lisensi belum aktif. Masukkan kunci lisensi pada panel.'); }
		if (!opts.skpdId) { throw new Error('Pilih SKPD dulu.'); }
		var sid = String(opts.skpdId);
		var data = await VL.load(onProgress, function (s) { return String(s.id) === sid || String(s.indukId) === sid; });
		var subs = data.subs, gagal = data.gagal.slice();
		var induk = data.skpds.filter(function (s) { return String(s.id) === sid; })[0] || data.skpds[0] || { id: sid, nama: '', kode: '' };
		var ctx = {}; try { ctx = await V2.exp.loadCtx(); } catch (e) { if (e.cancelled || e.fatal) { throw e; } }

		// ---------- tarik per sub kegiatan: form + rincian (paralel kecil)
		var forms = [], rinci = [], n = 0;
		await V2.pool(subs, 3, async function (s, i) {
			try { forms[i] = await V2.get('/belanja/sub-kegiatan/' + s.idSubBl + '/form', qp()); }
			catch (e) { if (e.cancelled || e.fatal) { throw e; } forms[i] = null; gagal.push(s.kodeSubGiat + ' (form): ' + e.message); }
			try { rinci[i] = (await V2.paged('/belanja/sub-kegiatan/' + s.idSubBl + '/rincian', qp())).items; }
			catch (e) { if (e.cancelled || e.fatal) { throw e; } rinci[i] = null; gagal.push(s.kodeSubGiat + ' (rincian): ' + e.message); }
			n++; onProgress(n, subs.length, 'Membaca sub kegiatan ' + n + '/' + subs.length + '…');
			await V2.sleep(SK.DELAY);
		});

		// ---------- kinerja tingkat kegiatan dan program: satu pembacaan per kegiatan
		var giatMap = {}, giatOrder = [];
		subs.forEach(function (s, i) { var k = s.idGiat + '|' + s.idProgram; if (!giatMap[k]) { giatMap[k] = { idx: i, s: s }; giatOrder.push(k); } });
		var kegData = {}, m = 0;
		await V2.pool(giatOrder, 3, async function (k) {
			var g = giatMap[k];
			try { kegData[k] = await V2.get('/belanja/sub-kegiatan/' + g.s.idSubBl + '/kegiatan', qp()); }
			catch (e) { if (e.cancelled || e.fatal) { throw e; } kegData[k] = null; gagal.push(g.s.namaGiat + ' (kinerja kegiatan): ' + e.message); }
			m++; onProgress(m, giatOrder.length, 'Membaca kinerja kegiatan ' + m + '/' + giatOrder.length + '…');
			await V2.sleep(SK.DELAY);
		});

		// ---------- batasan pagu indikatif
		var batas = { skpd: null, dana: null, totalBatas: null, catatan: [] };
		try {
			onProgress(0, 1, 'Membaca batasan pagu indikatif…');
			var sk = await V2.get('/belanja/perangkat-daerah/' + induk.id, qp());
			if (sk && sk.batasan_pagu != null) { batas.totalBatas = c(sk.batasan_pagu); batas.skpd = { batasan: c(sk.batasan_pagu), pagu: c(sk.pagu != null ? sk.pagu : sk.pagu_indikatif), totalRincian: c(sk.total_rincian) }; }
		} catch (e) { if (e.cancelled || e.fatal) { throw e; } batas.catatan.push('ringkasan SKPD gagal dibaca: ' + e.message); }
		if (isRenja()) { batas.catatan.push('mode Renja: batasan pagu dibaca dengan jalur yang sama seperti Penganggaran (belum terbukti untuk Renja)'); }
		try {
			var bl = (await V2.paged('/batasan-pagu/perangkat-daerah', {})).items.filter(function (x) { return String(x.id_skpd) === String(induk.id); })[0];
			if (bl) { batas.pagu = { pagu: c(bl.pagu_indikatif), terpakai: c(bl.terpakai) }; if (batas.totalBatas == null) { batas.totalBatas = c(bl.pagu_indikatif); } }
			var bd = (await V2.paged('/batasan-pagu/perangkat-daerah/' + induk.id + '/sumber-dana', {})).items;
			batas.dana = bd.map(function (d) { return { id: d.id_dana, kode: d.kode_dana, pagu: c(d.pagu), terpakai: c(d.terpakai) }; });
		} catch (e) { if (e.cancelled || e.fatal) { throw e; } batas.catatan.push('batasan pagu per sumber dana gagal dibaca: ' + e.message); }

		// ---------- analisis
		var findings = [], indikator = [], nol = [], danaNama = {};
		forms.forEach(function (f) { if (f) { (f.sumber_dana || []).forEach(function (d) { if (d.id_dana != null && d.nama) { danaNama[d.id_dana] = d.nama; } }); } });
		(batas.dana || []).forEach(function (d) { if (!danaNama[d.id] && d.kode) { danaNama[d.id] = String(d.kode); } });

		function add(kode, s, detail, extra) {
			var r = SK.RULES[kode];
			findings.push(Object.assign({ kode: kode, tingkat: r[0], aturan: r[1], program: s ? s.namaProgram : '', kegiatan: s ? s.namaGiat : '', sub: s ? s.namaSubGiat : '', kodeSub: s ? s.kodeSubGiat : '', idSubBl: s ? s.idSubBl : null, detail: detail }, extra || {}));
		}

		var sumberDana = [], danaPakaiSkpd = {}, danaAlokSkpd = {};
		subs.forEach(function (s, i) {
			var f = forms[i], list = rinci[i], pagu = s.pagu;
			var sd = f ? (f.sumber_dana || []) : null;
			var rincianPerDana = {}, totalRincian = 0;
			(list || []).forEach(function (r) {
				var t = c(r.total_harga); totalRincian += t;
				var k = r.id_dana == null ? '0' : String(r.id_dana);
				rincianPerDana[k] = (rincianPerDana[k] || 0) + t;
			});
			// --- A. sumber dana
			if (sd) {
				if (!sd.length && pagu > 0) { add('S01', s, 'pagu ' + rp(pagu) + ', sumber dana kosong'); }
				var sumDana = sd.reduce(function (a, d) { return a + c(d.pagu_dana); }, 0);
				if (sd.length && !sama(sumDana, pagu)) { add('S02', s, 'pagu ' + rp(pagu) + ', jumlah pagu sumber dana ' + rp(sumDana) + ' (selisih ' + rp(pagu - sumDana) + ')'); }
				var terdaftar = {};
				sd.forEach(function (d) {
					var k = String(d.id_dana), paguDana = c(d.pagu_dana), pakai = rincianPerDana[k] || 0, nama = namaDana(danaNama, d.id_dana, d.nama);
					terdaftar[k] = true;
					var st = sama(pakai, paguDana) ? 'SESUAI' : (pakai > paguDana ? 'RINCIAN LEBIH' : 'RINCIAN KURANG');
					sumberDana.push({ s: s, dana: nama, idDana: d.id_dana, paguDana: paguDana, rincian: pakai, selisih: paguDana - pakai, status: st });
					if (st === 'RINCIAN LEBIH') { add('S03', s, nama + ': rincian ' + rp(pakai) + ' > pagu dana ' + rp(paguDana) + ' (lebih ' + rp(pakai - paguDana) + ')', { dana: nama }); }
					if (st === 'RINCIAN KURANG') { add('S04', s, nama + ': rincian ' + rp(pakai) + ' < pagu dana ' + rp(paguDana) + ' (kurang ' + rp(paguDana - pakai) + ')', { dana: nama }); }
					danaAlokSkpd[k] = (danaAlokSkpd[k] || 0) + paguDana;
				});
				Object.keys(rincianPerDana).forEach(function (k) {
					if (!terdaftar[k] && rincianPerDana[k] !== 0) {
						var nama = namaDana(danaNama, k, null);
						sumberDana.push({ s: s, dana: nama + ' (tidak terdaftar)', idDana: k, paguDana: 0, rincian: rincianPerDana[k], selisih: -rincianPerDana[k], status: 'TIDAK TERDAFTAR' });
						add('S05', s, nama + ': rincian ' + rp(rincianPerDana[k]) + ' memakai sumber dana yang tidak terdaftar pada sub kegiatan', { dana: nama });
					}
				});
				if (!sd.length) { sumberDana.push({ s: s, dana: '(tidak ada sumber dana)', idDana: '', paguDana: 0, rincian: totalRincian, selisih: -totalRincian, status: 'TANPA SUMBER DANA' }); }
			}
			Object.keys(rincianPerDana).forEach(function (k) { danaPakaiSkpd[k] = (danaPakaiSkpd[k] || 0) + rincianPerDana[k]; });
			if (list && !sama(pagu, totalRincian)) { add('S06', s, 'pagu ' + rp(pagu) + ', total rincian ' + rp(totalRincian) + ' (selisih ' + rp(pagu - totalRincian) + ')'); }

			// --- C. indikator tingkat sub kegiatan
			if (f) {
				var ind = f.indikator || {}, miss = [];
				if (kosong(ind.tolak_ukur)) { miss.push('tolak ukur'); }
				if (kosong(ind.target)) { miss.push('target'); }
				if (kosong(ind.satuan)) { miss.push('satuan'); }
				if (miss.length) { add('I01', s, 'belum diisi: ' + miss.join(', ')); indikator.push({ tingkat: 'SUB KEGIATAN', program: s.namaProgram, kegiatan: s.namaGiat, sub: s.namaSubGiat, kosong: miss.join(', ') }); }
			}

			// --- D. rekening belanja bernilai nol, dan sub kegiatan tanpa rincian
			if (list) {
				if (!list.length && pagu > 0) { add('N02', s, 'pagu ' + rp(pagu) + ', jumlah rincian 0'); }
				list.forEach(function (r) {
					var vols = (r.volume || []).filter(function (v) { return v && !kosong(v.vol); });
					var h = c(r.harga_satuan), t = c(r.total_harga), prod = vols.reduce(function (a, v) { return a * (num(v.vol) || 0); }, 1);
					var ket = [];
					if (t === 0) { ket.push('total 0'); }
					if (h === 0) { ket.push('harga satuan 0'); }
					if (vols.length && prod === 0) { ket.push('volume 0'); }
					if (ket.length) {
						var vtxt = vols.map(function (v) { return v.vol + ' ' + (v.satuan || ''); }).join(' x ');
						add('N01', s, (r.nama_akun || r.kode_akun) + (r.nama_standar_harga ? ' - ' + r.nama_standar_harga : '') + ': ' + ket.join(', '));
						nol.push({ s: s, kelompok: r.kelompok || '', kodeAkun: r.kode_akun, namaAkun: r.nama_akun || '', uraian: r.nama_standar_harga || r.keterangan || '', spek: r.spek || '', volume: vtxt, harga: h, total: t, ket: ket.join(', ') });
					}
				});
			}
		});

		// --- C. indikator tingkat kegiatan dan program
		var progOk = {}, progS = {};
		giatOrder.forEach(function (k) {
			var g = giatMap[k], s = g.s, kd = kegData[k];
			progS[s.idProgram] = progS[s.idProgram] || s;
			if (!kd) { return; }
			var hasil = kd.hasil || {};
			if (kosong(hasil.tolak_ukur) || kosong(hasil.target)) {
				var mh = []; if (kosong(hasil.tolak_ukur)) { mh.push('tolak ukur'); } if (kosong(hasil.target)) { mh.push('target'); }
				add('I02', s, 'hasil kegiatan belum diisi: ' + mh.join(', '));
				indikator.push({ tingkat: 'KEGIATAN (HASIL)', program: s.namaProgram, kegiatan: s.namaGiat, sub: '', kosong: mh.join(', ') });
			}
			var kel = kd.keluaran || [], valid = kel.filter(function (x) { return !kosong(x.tolak_ukur) && !kosong(x.target); });
			if (!valid.length) { add('I03', s, 'tidak ada keluaran dengan tolak ukur dan target terisi (' + kel.length + ' baris)'); indikator.push({ tingkat: 'KEGIATAN (KELUARAN)', program: s.namaProgram, kegiatan: s.namaGiat, sub: '', kosong: 'semua keluaran kosong' }); }
			else {
				kel.filter(function (x) { return kosong(x.tolak_ukur) !== kosong(x.target); }).forEach(function (x) {
					var mk = kosong(x.tolak_ukur) ? 'tolak ukur' : 'target';
					add('I04', s, 'baris keluaran "' + (x.tolak_ukur || '(tanpa tolak ukur)') + '": ' + mk + ' belum diisi');
					indikator.push({ tingkat: 'KEGIATAN (KELUARAN)', program: s.namaProgram, kegiatan: s.namaGiat, sub: '', kosong: mk + ' pada keluaran "' + (x.tolak_ukur || '') + '"' });
				});
			}
			var cap = (kd.capaian || []).filter(function (x) { return !kosong(x.tolak_ukur) && !kosong(x.target); });
			if (cap.length) { progOk[s.idProgram] = true; } else if (progOk[s.idProgram] !== true) { progOk[s.idProgram] = false; }
		});
		Object.keys(progOk).forEach(function (pid) {
			if (progOk[pid] === false) { var s = progS[pid]; add('I05', s, 'capaian program belum diisi (tolak ukur/target)'); indikator.push({ tingkat: 'PROGRAM (CAPAIAN)', program: s.namaProgram, kegiatan: '', sub: '', kosong: 'capaian program kosong' }); }
		});

		// --- rekap per sub kegiatan (satu baris per sub kegiatan)
		var SUBKODE = { S01: 1, S02: 1, S03: 1, S04: 1, S05: 1, S06: 1, I01: 1, N01: 1, N02: 1 };
		var subRekap = subs.map(function (s, i) {
			var f = forms[i], list = rinci[i], sd = f ? (f.sumber_dana || []) : null, perDana = {}, tr = 0;
			(list || []).forEach(function (r) { var t = c(r.total_harga); tr += t; var k = r.id_dana == null ? '0' : String(r.id_dana); perDana[k] = (perDana[k] || 0) + t; });
			var teksDana = sd ? sd.map(function (d) { return namaDana(danaNama, d.id_dana, d.nama) + ': pagu ' + rp(c(d.pagu_dana)) + ', rincian ' + rp(perDana[String(d.id_dana)] || 0); }).join('; ') : '(form tidak terbaca)';
			var ind = f ? (f.indikator || {}) : null;
			var temu = findings.filter(function (x) { return x.idSubBl === s.idSubBl && SUBKODE[x.kode]; });
			var merah = temu.filter(function (x) { return x.tingkat === 'MERAH'; }).length;
			return { s: s, pagu: s.pagu, sumDana: sd ? sd.reduce(function (a, d) { return a + c(d.pagu_dana); }, 0) : null, totalRincian: list ? tr : null, jumlahRincian: list ? list.length : null,
				nol: nol.filter(function (x) { return x.s === s; }).length, danaTeks: teksDana,
				indikator: ind ? ((kosong(ind.tolak_ukur) || kosong(ind.target) || kosong(ind.satuan)) ? 'BELUM LENGKAP' : 'LENGKAP') : 'TIDAK TERBACA',
				merah: merah, kuning: temu.length - merah, status: merah ? 'PERIKSA' : (temu.length ? 'CEK' : 'OK') };
		});

		// --- B. batasan pagu
		var batasanBaris = [], totalPagu = subs.reduce(function (a, s) { return a + s.pagu; }, 0), totalRincian = subs.reduce(function (a, s) { return a + s.total; }, 0);
		var skpdS = { namaProgram: '', namaGiat: '', namaSubGiat: '', kodeSubGiat: '' };
		var tanpaBatas = !(batas.totalBatas > 0) && !(batas.dana && batas.dana.some(function (d) { return d.pagu > 0; }));
		if (tanpaBatas && (batas.totalBatas != null || batas.dana)) { add('B06', skpdS, 'batasan pagu indikatif SKPD Rp0/kosong di SIPD; total pagu sub kegiatan ' + rp(totalPagu) + ' tidak bisa dikroscek. Atur Batasan Pagu Indikatif (menu Pengaturan) lalu cek ulang.'); }
		if (batas.totalBatas != null) {
			var st = tanpaBatas ? 'BATASAN BELUM DIATUR' : sama(totalPagu, batas.totalBatas) ? 'SESUAI' : (totalPagu > batas.totalBatas ? 'MELEBIHI' : 'KURANG DARI BATAS');
			batasanBaris.push({ jenis: 'TOTAL SKPD', nama: induk.nama, batasan: batas.totalBatas, alokasi: totalPagu, rincian: totalRincian, selisih: batas.totalBatas - totalPagu, terpakaiSipd: batas.pagu ? batas.pagu.terpakai : null, status: st });
			if (st === 'MELEBIHI' && !tanpaBatas) { add('B01', skpdS, 'total pagu sub kegiatan ' + rp(totalPagu) + ' > batasan ' + rp(batas.totalBatas) + ' (lebih ' + rp(totalPagu - batas.totalBatas) + ')'); }
			if (st === 'KURANG DARI BATAS' && !tanpaBatas) { add('B02', skpdS, 'total pagu sub kegiatan ' + rp(totalPagu) + ' < batasan ' + rp(batas.totalBatas) + ' (sisa ' + rp(batas.totalBatas - totalPagu) + ')'); }
		}
		if (batas.dana) {
			var dicatat = {};
			batas.dana.forEach(function (d) {
				var k = String(d.id); dicatat[k] = true;
				var alok = danaAlokSkpd[k] || 0, pakai = danaPakaiSkpd[k] || 0, nama = namaDana(danaNama, d.id, d.kode);
				var st2 = tanpaBatas ? 'BATASAN BELUM DIATUR' : sama(pakai, d.pagu) ? 'SESUAI' : (pakai > d.pagu ? 'MELEBIHI' : 'BELUM TERPAKAI PENUH');
				batasanBaris.push({ jenis: 'SUMBER DANA', nama: nama, batasan: d.pagu, alokasi: alok, rincian: pakai, selisih: d.pagu - pakai, terpakaiSipd: d.terpakai, status: st2 });
				if (st2 === 'MELEBIHI') { add('B03', skpdS, nama + ': rincian ' + rp(pakai) + ' > batasan ' + rp(d.pagu) + ' (lebih ' + rp(pakai - d.pagu) + ')', { dana: nama }); }
				if (st2 === 'BELUM TERPAKAI PENUH') { add('B04', skpdS, nama + ': batasan ' + rp(d.pagu) + ', terpakai oleh rincian ' + rp(pakai) + ' (sisa ' + rp(d.pagu - pakai) + ')', { dana: nama }); }
			});
			Object.keys(danaPakaiSkpd).forEach(function (k) {
				if (!dicatat[k] && danaPakaiSkpd[k] !== 0) {
					var nama = namaDana(danaNama, k, null);
					batasanBaris.push({ jenis: 'SUMBER DANA', nama: nama + (tanpaBatas ? '' : ' (tanpa batasan)'), batasan: 0, alokasi: danaAlokSkpd[k] || 0, rincian: danaPakaiSkpd[k], selisih: -danaPakaiSkpd[k], terpakaiSipd: null, status: tanpaBatas ? 'BATASAN BELUM DIATUR' : 'TANPA BATASAN' });
					if (!tanpaBatas) { add('B05', skpdS, nama + ': rincian ' + rp(danaPakaiSkpd[k]) + ', tetapi tidak ada batasan pagu untuk sumber dana ini', { dana: nama }); }
				}
			});
		}

		// --- rekap per program dan per kegiatan menurut sumber dana
		function rekap(keyFn, labelFn) {
			var mp = {}, order = [];
			sumberDana.forEach(function (r) {
				var k = keyFn(r) + '||' + r.dana;
				if (!mp[k]) { mp[k] = Object.assign(labelFn(r), { dana: r.dana, paguDana: 0, rincian: 0 }); order.push(k); }
				mp[k].paguDana += r.paguDana; mp[k].rincian += r.rincian;
			});
			return order.map(function (k) { var x = mp[k]; x.selisih = x.paguDana - x.rincian; return x; });
		}
		var rekapProgram = rekap(function (r) { return r.s.idProgram; }, function (r) { return { program: r.s.namaProgram }; });
		var rekapKegiatan = rekap(function (r) { return r.s.idProgram + '|' + r.s.idGiat; }, function (r) { return { program: r.s.namaProgram, kegiatan: r.s.namaGiat }; });

		// --- PERGESERAN / PERUBAHAN: bandingkan nilai sebelum (pagu_sebelum, rincian.sebelum) dengan nilai sekarang.
		// Hanya dibaca dari data yang sudah ditarik; aktif bila ada rincian yang memuat objek "sebelum".
		var perg = { aktif: false, skpdSebelum: induk.paguSebelum != null ? induk.paguSebelum : null, subs: [], rincian: [] };
		rinci.forEach(function (list) { (list || []).forEach(function (r) { if (r && r.sebelum && typeof r.sebelum === 'object') { perg.aktif = true; } }); });
		if (perg.aktif) {
			subs.forEach(function (s, i) {
				var list = rinci[i]; if (!list) { return; }
				var sumSebelum = 0, adaSebelum = false, berubah = 0;
				list.forEach(function (r) {
					var sb = r.sebelum && typeof r.sebelum === 'object' ? r.sebelum : null;
					var tS = sb ? c(sb.total_harga) : 0, tN = c(r.total_harga), hS = sb ? c(sb.harga_satuan) : 0, hN = c(r.harga_satuan);
					var kS = sb && sb.koefisien != null ? String(sb.koefisien).trim() : '', kN = r.koefisien != null ? String(r.koefisien).trim() : '';
					if (sb) { adaSebelum = true; sumSebelum += tS; }
					var status = !sb ? 'BARU (tanpa pembanding)' : (tS === 0 && tN > 0 ? 'BARU (sebelum Rp0)' : (!sama(tS, tN) ? 'BERUBAH TOTAL' : (!sama(hS, hN) ? 'BERUBAH HARGA' : (kS !== kN ? 'BERUBAH VOLUME' : ''))));
					if (!status) { return; }
					berubah++;
					perg.rincian.push({ s: s, kodeAkun: r.kode_akun, namaAkun: r.nama_akun || '', uraian: r.nama_standar_harga || r.keterangan || '', idDana: r.id_dana, dana: namaDana(danaNama, r.id_dana, null),
						kSebelum: kS, kSekarang: kN, hSebelum: hS, hSekarang: hN, tSebelum: tS, tSekarang: tN, selisih: tN - tS, status: status });
				});
				var pS = s.paguSebelum;
				var dihapus = pS != null && adaSebelum && sumSebelum < pS && !sama(sumSebelum, pS);
				if (berubah || (pS != null && !sama(pS, s.pagu)) || dihapus) {
					perg.subs.push({ s: s, paguSebelum: pS, pagu: s.pagu, selisih: pS == null ? null : s.pagu - pS, sumSebelumRincian: adaSebelum ? sumSebelum : null, rincianBerubah: berubah,
						catatan: dihapus ? 'jumlah "sebelum" rincian ' + rp(sumSebelum) + ' kurang dari pagu sebelum ' + rp(pS) + ': kemungkinan ada rincian yang dihapus' : '' });
				}
			});
		}

		var byRule = {};
		findings.forEach(function (f) { byRule[f.kode] = (byRule[f.kode] || 0) + 1; });
		return { ts: Date.now(), mode: isRenja() ? 'renja' : 'anggaran', tahun: ctx.tahun, ctx: ctx, skpd: { id: induk.id, nama: induk.nama, kode: induk.kode }, subs: subs, jumlahUnit: data.skpds.length,
			totalPagu: totalPagu, totalRincian: totalRincian, subRekap: subRekap, sumberDana: sumberDana, rekapProgram: rekapProgram, rekapKegiatan: rekapKegiatan, batasanBaris: batasanBaris, batasan: batas,
			findings: findings, byRule: byRule, indikator: indikator, nol: nol, gagal: gagal, pergeseran: perg };
	};

	SK.teks = function (res, maks) {
		maks = maks || 6;
		var L = [], merah = res.findings.filter(function (f) { return f.tingkat === 'MERAH'; }).length;
		L.push((res.mode === 'renja' ? '[RENJA] ' : '[PENGANGGARAN] ') + res.skpd.nama + ' | sub kegiatan ' + res.subs.length + ' | total pagu ' + rp(res.totalPagu) + ' | total rincian ' + rp(res.totalRincian));
		L.push('TEMUAN: MERAH ' + merah + ' | KUNING ' + (res.findings.length - merah));
		var grup = [['A. SUMBER DANA', ['S01', 'S02', 'S03', 'S04', 'S05', 'S06']], ['B. BATASAN PAGU INDIKATIF', ['B01', 'B02', 'B03', 'B04', 'B05', 'B06']], ['C. INDIKATOR BELUM DIISI', ['I01', 'I02', 'I03', 'I04', 'I05']], ['D. REKENING NOL', ['N01', 'N02']]];
		grup.forEach(function (g) {
			var jml = g[1].reduce(function (a, k) { return a + (res.byRule[k] || 0); }, 0);
			L.push(''); L.push(g[0] + ': ' + (jml ? jml + ' temuan' : 'tidak ada temuan'));
			g[1].forEach(function (k) {
				if (!res.byRule[k]) { return; }
				L.push('  ' + k + ' ' + SK.RULES[k][1] + ' (' + res.byRule[k] + '): ' + SK.RULES[k][2]);
				res.findings.filter(function (f) { return f.kode === k; }).slice(0, maks).forEach(function (f) { L.push('     - ' + (f.sub ? f.sub + ': ' : '') + f.detail); });
				if (res.byRule[k] > maks) { L.push('     … dan ' + (res.byRule[k] - maks) + ' lagi (lihat Excel)'); }
			});
		});
		if (res.pergeseran && res.pergeseran.aktif) {
			var pg = res.pergeseran, sel = pg.rincian.reduce(function (a, x) { return a + x.selisih; }, 0);
			L.push(''); L.push('E. PERGESERAN/PERUBAHAN: ' + pg.subs.length + ' sub kegiatan bergeser, ' + pg.rincian.length + ' rincian berubah, selisih rincian ' + rp(sel) + (pg.skpdSebelum != null ? ' | pagu SKPD sebelum ' + rp(pg.skpdSebelum) + ', sekarang ' + rp(res.totalPagu) : '') + ' (detail di Excel: PERGESERAN_SUB, PERGESERAN_RINCIAN)');
		}
		if (res.batasan.catatan.length) { L.push(''); L.push('CATATAN BATASAN PAGU: ' + res.batasan.catatan.join(' | ')); }
		if (res.gagal.length) { L.push(''); L.push('GAGAL DIBACA (' + res.gagal.length + '): ' + res.gagal.slice(0, 5).join(' | ')); }
		return L.join('\n');
	};

	SK.saveExcel = function (res) {
		var wb = U.newWb(), merah = res.findings.filter(function (f) { return f.tingkat === 'MERAH'; }).length, r2 = function (cc) { return Math.round(cc) / 100; };
		U.addSheet(wb, 'RINGKASAN', U.kvSheet([
			['SUMBER DATA', res.mode === 'renja' ? 'Renja (Perencanaan > Renja / RKPD)' : 'Penganggaran (RKA / APBD)'], ['SKPD', res.skpd.nama], ['TAHUN', res.tahun], ['TAHAP / JADWAL', (res.ctx.tahap || '') + (res.ctx.subTahap && res.ctx.subTahap !== res.ctx.tahap ? ' | ' + res.ctx.subTahap : '') + (res.ctx.terkunci ? ' (' + res.ctx.terkunci + ')' : '')],
			['WAKTU TARIK', new Date(res.ts).toLocaleString('id-ID')], ['JUMLAH UNIT', res.jumlahUnit], ['SUB KEGIATAN', res.subs.length],
			['TOTAL PAGU SUB KEGIATAN', r2(res.totalPagu)], ['TOTAL RINCIAN', r2(res.totalRincian)],
			['BATASAN PAGU INDIKATIF', res.batasan.totalBatas == null ? 'tidak terbaca' : r2(res.batasan.totalBatas)],
			['TEMUAN MERAH', merah], ['TEMUAN KUNING', res.findings.length - merah],
			['CATATAN', 'Hasil pemeriksaan otomatis hanya membantu. Tool ini hanya membaca dan tidak mengubah apa pun di SIPD.']
		].concat(res.gagal.length ? [['GAGAL DIBACA', res.gagal.join(' | ')]] : []).concat(res.batasan.catatan.length ? [['CATATAN BATASAN PAGU', res.batasan.catatan.join(' | ')]] : [])));
		var aturan = Object.keys(SK.RULES).map(function (k) { return [k, SK.RULES[k][0], SK.RULES[k][1], SK.RULES[k][2], res.byRule[k] || 0]; });
		U.addSheet(wb, 'ATURAN', U.makeSheet(['KODE', 'TINGKAT', 'NAMA', 'KETERANGAN', 'JUMLAH'], aturan, { JUMLAH: 1 }, [8, 10, 26, 80, 10]));
		(function () {
			var rows = res.subRekap.map(function (r, i) { return [i + 1, r.s.namaProgram, r.s.namaGiat, r.s.kodeSubGiat, r.s.namaSubGiat, r.s.namaSkpd, r2(r.pagu), r.sumDana == null ? '' : r2(r.sumDana), r.totalRincian == null ? '' : r2(r.totalRincian), r.totalRincian == null ? '' : r2(r.pagu - r.totalRincian), r.jumlahRincian == null ? '' : r.jumlahRincian, r.nol, r.danaTeks, r.indikator, r.merah, r.kuning, r.status]; });
			var sum = function (k) { return res.subRekap.reduce(function (a, r) { return a + (r[k] || 0); }, 0); };
			rows.push(['', 'TOTAL', '', '', '', '', r2(sum('pagu')), r2(sum('sumDana')), r2(sum('totalRincian')), r2(sum('pagu') - sum('totalRincian')), sum('jumlahRincian'), sum('nol'), '', '', sum('merah'), sum('kuning'), '']);
			U.addSheet(wb, 'REKAP_SUB_KEGIATAN', U.makeSheet(['NO', 'PROGRAM', 'KEGIATAN', 'KODE_SUB_KEGIATAN', 'SUB_KEGIATAN', 'UNIT', 'PAGU_SUB_KEGIATAN', 'JUMLAH_PAGU_SUMBER_DANA', 'TOTAL_RINCIAN', 'SELISIH_PAGU_RINCIAN', 'JUMLAH_RINCIAN', 'REKENING_NOL', 'SUMBER_DANA', 'INDIKATOR_SUB', 'TEMUAN_MERAH', 'TEMUAN_KUNING', 'STATUS'],
				rows, { NO: 1, PAGU_SUB_KEGIATAN: 1, JUMLAH_PAGU_SUMBER_DANA: 1, TOTAL_RINCIAN: 1, SELISIH_PAGU_RINCIAN: 1, JUMLAH_RINCIAN: 1, REKENING_NOL: 1, TEMUAN_MERAH: 1, TEMUAN_KUNING: 1 }, [5, 40, 40, 20, 46, 30, 20, 22, 20, 20, 12, 12, 90, 16, 10, 10, 10]));
		})();
		U.addSheet(wb, 'SUMBER_DANA', U.makeSheet(['PROGRAM', 'KEGIATAN', 'SUB_KEGIATAN', 'UNIT', 'SUMBER_DANA', 'PAGU_SUMBER_DANA', 'TOTAL_RINCIAN', 'SELISIH', 'STATUS'],
			res.sumberDana.map(function (r) { return [r.s.namaProgram, r.s.namaGiat, r.s.namaSubGiat, r.s.namaSkpd, r.dana, r2(r.paguDana), r2(r.rincian), r2(r.selisih), r.status]; }),
			{ PAGU_SUMBER_DANA: 1, TOTAL_RINCIAN: 1, SELISIH: 1 }, [40, 40, 46, 30, 36, 20, 20, 18, 20]));
		U.addSheet(wb, 'REKAP_PROGRAM', U.makeSheet(['PROGRAM', 'SUMBER_DANA', 'PAGU_SUMBER_DANA', 'TOTAL_RINCIAN', 'SELISIH'],
			res.rekapProgram.map(function (r) { return [r.program, r.dana, r2(r.paguDana), r2(r.rincian), r2(r.selisih)]; }), { PAGU_SUMBER_DANA: 1, TOTAL_RINCIAN: 1, SELISIH: 1 }, [50, 40, 20, 20, 18]));
		U.addSheet(wb, 'REKAP_KEGIATAN', U.makeSheet(['PROGRAM', 'KEGIATAN', 'SUMBER_DANA', 'PAGU_SUMBER_DANA', 'TOTAL_RINCIAN', 'SELISIH'],
			res.rekapKegiatan.map(function (r) { return [r.program, r.kegiatan, r.dana, r2(r.paguDana), r2(r.rincian), r2(r.selisih)]; }), { PAGU_SUMBER_DANA: 1, TOTAL_RINCIAN: 1, SELISIH: 1 }, [40, 46, 40, 20, 20, 18]));
		U.addSheet(wb, 'BATASAN_PAGU', U.makeSheet(['JENIS', 'NAMA', 'BATASAN_PAGU', 'ALOKASI_PAGU_SUB', 'TOTAL_RINCIAN', 'SISA_BATASAN', 'TERPAKAI_MENURUT_SIPD', 'STATUS'],
			res.batasanBaris.map(function (r) { return [r.jenis, r.nama, r2(r.batasan), r2(r.alokasi), r2(r.rincian), r2(r.selisih), r.terpakaiSipd == null ? '' : r2(r.terpakaiSipd), r.status]; }),
			{ BATASAN_PAGU: 1, ALOKASI_PAGU_SUB: 1, TOTAL_RINCIAN: 1, SISA_BATASAN: 1, TERPAKAI_MENURUT_SIPD: 1 }, [16, 44, 20, 20, 20, 20, 22, 24]));
		U.addSheet(wb, 'INDIKATOR_KOSONG', U.makeSheet(['TINGKAT', 'PROGRAM', 'KEGIATAN', 'SUB_KEGIATAN', 'YANG_BELUM_DIISI'],
			res.indikator.map(function (r) { return [r.tingkat, r.program, r.kegiatan, r.sub, r.kosong]; }), {}, [24, 44, 44, 46, 50]));
		U.addSheet(wb, 'REKENING_NOL', U.makeSheet(['PROGRAM', 'KEGIATAN', 'SUB_KEGIATAN', 'KELOMPOK', 'KODE_REKENING', 'NAMA_REKENING', 'URAIAN', 'SPESIFIKASI', 'VOLUME', 'HARGA_SATUAN', 'TOTAL', 'KETERANGAN'],
			res.nol.map(function (r) { return [r.s.namaProgram, r.s.namaGiat, r.s.namaSubGiat, r.kelompok, r.kodeAkun, r.namaAkun, r.uraian, r.spek, r.volume, r2(r.harga), r2(r.total), r.ket]; }),
			{ HARGA_SATUAN: 1, TOTAL: 1 }, [36, 36, 40, 30, 22, 40, 36, 24, 20, 16, 16, 24]));
		if (res.pergeseran && res.pergeseran.aktif) {
			var pg = res.pergeseran, nz = function (v) { return v == null ? '' : r2(v); };
			U.addSheet(wb, 'PERGESERAN_SUB', U.makeSheet(['PROGRAM', 'KEGIATAN', 'KODE_SUB_KEGIATAN', 'SUB_KEGIATAN', 'PAGU_SEBELUM', 'PAGU_SEKARANG', 'SELISIH', 'JUMLAH_SEBELUM_RINCIAN', 'RINCIAN_BERUBAH', 'CATATAN'],
				pg.subs.map(function (x) { return [x.s.namaProgram, x.s.namaGiat, x.s.kodeSubGiat, x.s.namaSubGiat, nz(x.paguSebelum), r2(x.pagu), nz(x.selisih), nz(x.sumSebelumRincian), x.rincianBerubah, x.catatan]; }),
				{ PAGU_SEBELUM: 1, PAGU_SEKARANG: 1, SELISIH: 1, JUMLAH_SEBELUM_RINCIAN: 1, RINCIAN_BERUBAH: 1 }, [40, 40, 20, 46, 20, 20, 18, 22, 14, 70]));
			U.addSheet(wb, 'PERGESERAN_RINCIAN', U.makeSheet(['PROGRAM', 'KEGIATAN', 'SUB_KEGIATAN', 'KODE_REKENING', 'NAMA_REKENING', 'URAIAN', 'SUMBER_DANA', 'KOEFISIEN_SEBELUM', 'KOEFISIEN_SEKARANG', 'HARGA_SEBELUM', 'HARGA_SEKARANG', 'TOTAL_SEBELUM', 'TOTAL_SEKARANG', 'SELISIH', 'STATUS'],
				pg.rincian.map(function (x) { return [x.s.namaProgram, x.s.namaGiat, x.s.namaSubGiat, x.kodeAkun, x.namaAkun, x.uraian, x.dana, x.kSebelum, x.kSekarang, r2(x.hSebelum), r2(x.hSekarang), r2(x.tSebelum), r2(x.tSekarang), r2(x.selisih), x.status]; }),
				{ HARGA_SEBELUM: 1, HARGA_SEKARANG: 1, TOTAL_SEBELUM: 1, TOTAL_SEKARANG: 1, SELISIH: 1 }, [36, 36, 40, 22, 36, 36, 30, 18, 18, 16, 16, 18, 18, 18, 24]));
		}
		var order = { MERAH: 0, KUNING: 1 };
		var fs = res.findings.slice().sort(function (a, b) { return order[a.tingkat] - order[b.tingkat] || a.kode.localeCompare(b.kode); });
		U.addSheet(wb, 'TEMUAN', U.makeSheet(['TINGKAT', 'KODE', 'ATURAN', 'PROGRAM', 'KEGIATAN', 'SUB_KEGIATAN', 'SUMBER_DANA', 'DETAIL'],
			fs.map(function (f) { return [f.tingkat, f.kode, f.aturan, f.program, f.kegiatan, f.sub, f.dana || '', f.detail]; }), {}, [9, 7, 26, 40, 40, 46, 30, 90]));
		var nama = (res.mode === 'renja' ? 'CEK_RENJA_' : 'CEK_SKPD_') + String(res.skpd.kode || res.skpd.id).replace(/[^A-Za-z0-9]+/g, '_') + '_' + U.stamp() + '.xlsx';
		U.saveWb(wb, nama);
		return nama;
	};
})();
