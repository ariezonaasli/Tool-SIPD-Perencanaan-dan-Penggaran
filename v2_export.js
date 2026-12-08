/*
 * SIPD v2 Tools
 */
(function () {
	'use strict';
	var V2 = window.SipdV2, REC = window.__sipdRec;
	if (!V2 || !REC) { return; }
	var XLSX_ = function () { return window.XLSX; };
	var EXP = V2.exp = {};
	V2.conc = 3; // jumlah request rincian paralel

	// Mode sumber data: 'anggaran' (Penganggaran/RKA) atau 'renja' (Perencanaan > Renja/RKPD).
	// Renja memakai endpoint /belanja/... yang sama dengan tambahan ?tahap=renja dan jadwal /rkpd/jadwal/aktif.
	V2.mode = 'anggaran';
	V2.detectMode = function () { return /\/perencanaan\/renja\//.test(location.pathname) ? 'renja' : 'anggaran'; };
	function isRenja() { return V2.mode === 'renja'; }
	function qp(extra) {
		var o = {};
		if (isRenja()) { o.tahap = 'renja'; }
		Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; });
		return o;
	}
	function pfx() { return isRenja() ? 'RENJA' : 'RKA'; }
	function modeLabel() { return isRenja() ? 'Renja (Perencanaan > Renja / RKPD)' : 'Penganggaran (RKA / APBD)'; }

	// ------------------------------------------------------------------ util
	function cleanText(v) {
		if (v === null || typeof v === 'undefined') { return ''; }
		var s = (typeof v === 'object') ? JSON.stringify(v) : String(v);
		s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/\u00A0/g, ' ').trim();
		return s.length > 32000 ? s.substring(0, 32000) : s;
	}
	function toNum(v) {
		if (typeof v === 'number') { return isFinite(v) ? v : ''; }
		if (v === null || typeof v === 'undefined') { return ''; }
		var s = String(v).trim();
		if (s === '') { return ''; }
		return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s;
	}
	function r2(x) { return Math.round(x * 100) / 100; }
	function stamp() { return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19); }
	function slug(s) { return cleanText(s).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40); }

	function makeSheet(header, rows, numMap, widths) {
		var X = XLSX_(), ws = {}, all = [header].concat(rows);
		for (var r = 0; r < all.length; r++) {
			for (var c = 0; c < header.length; c++) {
				var v = all[r][c];
				if (v === null || typeof v === 'undefined' || v === '') { continue; }
				var ref = X.utils.encode_cell({ r: r, c: c });
				if (r > 0 && numMap && numMap[header[c]]) {
					v = toNum(v);
					if (typeof v === 'number') { ws[ref] = { v: v, t: 'n' }; continue; }
				} else if (r > 0 && typeof v === 'number' && isFinite(v)) { ws[ref] = { v: v, t: 'n' }; continue; }
				var s = cleanText(v);
				if (s !== '') { ws[ref] = { v: s, t: 's' }; }
			}
		}
		ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(all.length - 1, 0), c: Math.max(header.length - 1, 0) } });
		if (widths) { ws['!cols'] = widths.map(function (w) { return { wch: w }; }); }
		return ws;
	}
	function kvSheet(pairs) { return makeSheet(['KETERANGAN', 'NILAI'], pairs, {}, [34, 90]); }
	function newWb() { return { SheetNames: [], Sheets: {} }; }
	function addSheet(wb, name, ws) { wb.SheetNames.push(name); wb.Sheets[name] = ws; }

	function objectsSheet(items) {
		var keys = [], seen = {};
		items.forEach(function (o) {
			Object.keys(o).forEach(function (k) {
				if (!seen[k]) { seen[k] = 1; keys.push(k); }
			});
		});
		var num = {};
		keys.forEach(function (k) { if (/^id($|_)|^total|pagu|^harga|^jumlah|^nilai|^is_/i.test(k)) { num[k] = 1; } });
		var rows = items.map(function (o) { return keys.map(function (k) { return o[k]; }); });
		return makeSheet(keys, rows, num, keys.map(function () { return 18; }));
	}

	function toBytes(wb) {
		var bin = XLSX_().write(wb, { bookType: 'xlsx', type: 'binary' });
		var buf = new Uint8Array(bin.length);
		for (var i = 0; i < bin.length; i++) { buf[i] = bin.charCodeAt(i) & 0xFF; }
		return buf;
	}
	var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

	V2.saveFile = function (name, blob) {
		var a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = name;
		document.body.appendChild(a);
		a.click();
		setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
	};
	function saveWb(wb, name) { V2.saveFile(name, new Blob([toBytes(wb)], { type: XLSX_MIME })); }

	V2.progress = function () { };
	V2.say = function () { };

	// -------------------------------------------------------------- konteks
	async function loadCtx() {
		var ctx = { tahun: '', daerah: '', tahap: '', terkunci: '', dana: {} };
		try {
			var me = await V2.get('/auth/me');
			var a = me && me.data && me.data.assignment || {};
			ctx.tahun = a.tahun || ''; ctx.daerah = a.nama_daerah || ''; ctx.role = a.role_name || '';
				var u = me && me.data && me.data.user || {}; ctx.nama = u.nama || ''; ctx.nip = u.nip || '';
		} catch (e) { if (e.fatal || e.cancelled) { throw e; } }
		try {
			var jd = await V2.get(isRenja() ? '/rkpd/jadwal/aktif' : '/jadwal/aktif');
			var j = (jd && (jd.jadwal || (jd.nama_tahap ? jd : null))) || {}; // /jadwal/aktif dibungkus 'jadwal'; /rkpd/jadwal/aktif datar
			ctx.tahap = j.nama_tahap || ''; ctx.subTahap = j.nama_sub_tahap || ''; ctx.terkunci = j.is_locked ? 'terkunci' : 'terbuka';
		} catch (e) { if (e.fatal || e.cancelled) { throw e; } }
		return ctx;
	}
	EXP.loadCtx = loadCtx;
	EXP.util = { makeSheet: makeSheet, kvSheet: kvSheet, newWb: newWb, addSheet: addSheet, saveWb: saveWb, stamp: stamp, r2: r2, cleanText: cleanText };

	async function loadDana(ctx) {
		try {
			V2.say('Memuat referensi sumber dana…');
			var r = await V2.paged('/referensi/sumber-dana', { induk: '*' });
			r.items.forEach(function (d) { ctx.dana[d.id_dana] = (d.kode_dana + ' ' + d.nama_dana).trim(); });
		} catch (e) { if (e.fatal || e.cancelled) { throw e; } }
	}

	// ---------------------------------------------------------- sheet RKA
	var HEAD_RINCIAN = [
		'NO', 'TAHUN', 'TAHAP', 'KODE_SKPD', 'NAMA_SKPD', 'KODE_SUB_SKPD', 'NAMA_SUB_SKPD',
		'KODE_SUB_GIAT', 'NAMA_SUB_GIAT', 'ID_SUB_BL', 'ID_RINCI_SUB_BL',
		'ID_SUBS_SUB_BL', 'PAKET', 'ID_KET_SUB_BL', 'KETERANGAN',
		'ID_AKUN', 'KODE_AKUN', 'NAMA_AKUN',
		'ID_STANDAR_HARGA', 'KODE_STANDAR_HARGA', 'NAMA_KOMPONEN', 'SPEK', 'LOKUS_AKUN',
		'KOEFISIEN', 'VOL_1', 'SAT_1', 'VOL_2', 'SAT_2', 'VOL_3', 'SAT_3', 'VOL_4', 'SAT_4',
		'HARGA_SATUAN', 'PAJAK', 'TOTAL_HARGA', 'TOTAL_PAJAK', 'ID_DANA', 'NAMA_DANA',
		'HARGA_SATUAN_MURNI', 'KOEFISIEN_MURNI', 'TOTAL_HARGA_MURNI', 'IS_LOCKED', 'PENERIMA_BANTUAN',
		'JENIS_BL', 'PENERIMA', 'DIUBAH_OLEH', 'DIUBAH_PADA', 'VERSION', 'ID_BIDANG_URUSAN', 'KODE_BIDANG_URUSAN'
	];
	var NUM_RINCIAN = {
		NO: 1, TAHUN: 1, ID_SUB_BL: 1, ID_RINCI_SUB_BL: 1, ID_SUBS_SUB_BL: 1, ID_KET_SUB_BL: 1, ID_AKUN: 1,
		ID_STANDAR_HARGA: 1, VOL_1: 1, VOL_2: 1, VOL_3: 1, VOL_4: 1, HARGA_SATUAN: 1, PAJAK: 1,
		TOTAL_HARGA: 1, TOTAL_PAJAK: 1, ID_DANA: 1, HARGA_SATUAN_MURNI: 1, TOTAL_HARGA_MURNI: 1, IS_LOCKED: 1, ID_BIDANG_URUSAN: 1
	};
	var WIDTH_RINCIAN = [5, 7, 24, 12, 30, 14, 30, 16, 40, 10, 12, 12, 30, 12, 30, 9, 20, 30, 10, 18, 40, 30, 24,
		14, 8, 10, 8, 10, 8, 10, 8, 10, 14, 8, 16, 14, 9, 28, 16, 14, 16, 8, 32, 14, 24, 22, 18, 12, 12, 14];
	var HEAD_SUB = ['NO', 'KODE_SKPD', 'NAMA_SKPD', 'KODE_SUB_SKPD', 'NAMA_SUB_SKPD', 'KODE_SUB_GIAT', 'NAMA_SUB_GIAT', 'ID_SUB_BL',
		'PAGU', 'RINCIAN_DI_SIPD', 'JML_BARIS_RINCIAN', 'TOTAL_DIEKSPOR', 'SELISIH', 'STATUS', 'PESAN'];
	var NUM_SUB = { NO: 1, ID_SUB_BL: 1, PAGU: 1, RINCIAN_DI_SIPD: 1, JML_BARIS_RINCIAN: 1, TOTAL_DIEKSPOR: 1, SELISIH: 1 };
	var WIDTH_SUB = [5, 12, 30, 14, 30, 16, 45, 10, 16, 16, 10, 16, 14, 14, 40];

	function volCols(v) {
		var o = [];
		for (var i = 0; i < 4; i++) {
			var x = v && v[i];
			o.push(x ? toNum(x.vol) : '', x ? x.satuan : '');
		}
		return o;
	}
	function rowRincian(no, sub, ctx, r) {
		var sb = r.sebelum || {};
		var pen = r.penerima_bantuan;
		var cols = [
			no, ctx.tahun, ctx.tahap, sub.kode_skpd, sub.nama_skpd, sub.kode_sub_skpd, sub.nama_sub_skpd,
			sub.kode_sub_giat, sub.nama_sub_giat, sub.id_sub_bl, r.id_rinci_sub_bl,
			r.id_subs_sub_bl, r.kelompok, r.id_ket_sub_bl, r.keterangan,
			r.id_akun, r.kode_akun, r.nama_akun,
			r.id_standar_harga, r.kode_standar_harga, r.nama_standar_harga, r.spek, r.lokus_akun_teks || ''
		];
		cols.push(r.koefisien);
		cols = cols.concat(volCols(r.volume));
		cols.push(r.harga_satuan, r.pajak, r.total_harga, '', r.id_dana, ctx.dana[r.id_dana] || '',
			sb.harga_satuan, sb.koefisien, sb.total_harga, sub.kunci_bl_rinci,
			(pen && typeof pen === 'object') ? JSON.stringify(pen) : pen,
			r.jenis_bl, (r.penerima && typeof r.penerima === 'object') ? JSON.stringify(r.penerima) : r.penerima,
			r.user_updated, [r.updated_date, r.updated_time].filter(Boolean).join(' '), r.version, r.id_bidang_urusan, r.kode_bidang_urusan);
		return cols;
	}

	function newState() { return { subRows: [], rincianRows: [], unitRows: null, expectedSubs: null, dup: 0, subs: 0, done: 0, gagal: 0 }; }

	var HEAD_UNIT = ['NO', 'KODE_SKPD', 'ID_SUB_SKPD', 'NAMA_SUB_SKPD', 'JML_SUB_DI_SIPD', 'JML_SUB_DITARIK', 'TOTAL_RINCIAN_SIPD', 'TOTAL_DIEKSPOR', 'SELISIH', 'STATUS', 'PESAN'];
	var NUM_UNIT = { NO: 1, ID_SUB_SKPD: 1, JML_SUB_DI_SIPD: 1, JML_SUB_DITARIK: 1, TOTAL_RINCIAN_SIPD: 1, TOTAL_DIEKSPOR: 1, SELISIH: 1 };
	var WIDTH_UNIT = [5, 24, 12, 40, 14, 14, 18, 18, 14, 16, 50];

	/** rekonsiliasi per unit/sub unit: jumlah sub kegiatan & total rincian hasil tarik vs angka di daftar SIPD */
	function unitReport(units, subs, results) {
		var agg = {}, known = {}, rows = [];
		subs.forEach(function (sub, i) {
			var a = agg[sub.__unit] || (agg[sub.__unit] = { n: 0, sum: 0 });
			a.n++;
			var res = results[i];
			if (res) { res.rows.forEach(function (r) { var t = Number(r.total_harga); if (isFinite(t)) { a.sum += t; } }); }
		});
		units.forEach(function (u) {
			var k = String(u.id_sub_skpd != null ? u.id_sub_skpd : u.id_skpd); known[k] = 1;
			var a = agg[k] || { n: 0, sum: 0 };
			var exp = Number(u.jumlah_sub_kegiatan), tot = Number(u.total_rincian);
			var ds = r2((isFinite(tot) ? tot : 0) - a.sum);
			var st = u.__err ? 'GAGAL BACA' : ((isFinite(exp) && exp !== a.n) ? 'BEDA JUMLAH' : (Math.abs(ds) >= 0.5 ? 'BEDA TOTAL' : 'OK'));
			rows.push([rows.length + 1, u.kode_skpd, k, u.nama_skpd, isFinite(exp) ? exp : '', a.n, isFinite(tot) ? tot : '', r2(a.sum), ds, st, u.__pesan || '']);
		});
		Object.keys(agg).forEach(function (k) {
			if (!known[k]) { rows.push([rows.length + 1, '', k, '(unit tidak ada di daftar SKPD)', '', agg[k].n, '', r2(agg[k].sum), '', 'TIDAK DIKENAL']); }
		});
		return rows;
	}

	/** satu sub kegiatan -> isi state */
	async function pullSub(sub, ctx, st) {
		var res = { sub: sub, rows: [], err: null };
		try {
			var r = await V2.paged('/belanja/sub-kegiatan/' + sub.id_sub_bl + '/rincian', qp());
			res.rows = r.items; res.total = r.total;
		} catch (e) { if (e.cancelled || e.fatal) { throw e; } res.err = e.message; }
		return res;
	}
	function commit(sub, res, ctx, st) {
		var sum = 0, n = 0;
		res.rows.forEach(function (r) {
			var t = Number(r.total_harga); if (isFinite(t)) { sum += t; }
			st.rincianRows.push(rowRincian(st.rincianRows.length + 1, sub, ctx, r)); n++;
		});
		var sipd = Number(sub.total_rincian), selisih = r2((isFinite(sipd) ? sipd : 0) - sum);
		var status = res.err ? 'GAGAL' : (Math.abs(selisih) < 0.5 ? 'OK' : 'BEDA');
		if (res.err) { st.gagal++; }
		st.subRows.push([st.subRows.length + 1, sub.kode_skpd, sub.nama_skpd, sub.kode_sub_skpd, sub.nama_sub_skpd,
			sub.kode_sub_giat, sub.nama_sub_giat, sub.id_sub_bl, sub.pagu, sub.total_rincian, n, r2(sum), selisih, status, res.err || '']);
	}

	function buildRkaWb(ctx, st, cakupan, startedAt) {
		var wb = newWb();
		var sumAll = 0; st.rincianRows.forEach(function (r) { var t = Number(r[34]); if (isFinite(t)) { sumAll += t; } });
		addSheet(wb, 'INFO', kvSheet([
			['SUMBER', 'SIPD versi 2 (sipd.kemendagri.go.id) - ditarik dengan SIPD v2 Tools, hanya baca'], ['SUMBER DATA', modeLabel()],
			['DAERAH', ctx.daerah], ['TAHUN', ctx.tahun], ['TAHAP / JADWAL', (ctx.tahap || '') + (ctx.terkunci ? ' (' + ctx.terkunci + ')' : '')],
			['CAKUPAN', cakupan], ['WAKTU TARIK', startedAt], ['JUMLAH SUB KEGIATAN', st.subRows.length],
			['JUMLAH BARIS RINCIAN', st.rincianRows.length], ['TOTAL RINCIAN DIEKSPOR', r2(sumAll)],
			['SUB KEGIATAN GAGAL', st.gagal], ['JUMLAH REQUEST', V2.requests],
			['JML SUB KEGIATAN DI SIPD (SKPD)', st.expectedSubs == null ? '-' : st.expectedSubs],
			['JML UNIT / SUB UNIT', st.unitRows ? st.unitRows.length : '-'],
			['UNIT BERMASALAH (lihat sheet UNIT)', st.unitRows ? st.unitRows.filter(function (x) { return x[9] !== 'OK'; }).length : '-'],
			['SUB KEGIATAN TERBACA DOBEL ANTAR UNIT', st.dup],
			['CATATAN 1', 'Sheet RINCIAN: satu baris per rincian belanja; urutan kolom sama dengan ekspor versi 1, kolom baru versi 2 ada di ujung kanan. Kolom ID_* adalah kunci, jangan diubah.'],
			['CATATAN 2', 'Sheet SUB_KEGIATAN: STATUS membandingkan total rincian hasil tarik dengan angka rincian di daftar SIPD. BEDA/GAGAL perlu dicek.'],
			['CATATAN 3', 'KODE_GIAT/KODE_SUB_GIAT diambil dari daftar sub kegiatan SKPD. File ini data anggaran daerah: simpan sesuai ketentuan pemda.']
		]));
		addSheet(wb, 'SUB_KEGIATAN', makeSheet(HEAD_SUB, st.subRows, NUM_SUB, WIDTH_SUB));
		if (st.unitRows) { addSheet(wb, 'UNIT', makeSheet(HEAD_UNIT, st.unitRows, NUM_UNIT, WIDTH_UNIT)); }
		addSheet(wb, 'RINCIAN', makeSheet(HEAD_RINCIAN, st.rincianRows, NUM_RINCIAN, WIDTH_RINCIAN));
		return wb;
	}

	/** SKPD (item dari /belanja/perangkat-daerah) -> daftar sub kegiatan semua unitnya */
	async function listSubsOfSkpd(skpd) {
		var hasUnit = !!(skpd.unit && skpd.unit.length);
		var units = hasUnit ? skpd.unit : [{ id_skpd: skpd.id_skpd, id_sub_skpd: skpd.id_skpd, kode_skpd: skpd.kode_skpd,
			nama_skpd: skpd.nama_skpd, jumlah_sub_kegiatan: skpd.jumlah_sub_kegiatan, total_rincian: skpd.total_rincian }];
		var seen = {}, subs = [], dup = 0;
		for (var i = 0; i < units.length; i++) {
			var u = units[i], uid = u.id_sub_skpd != null ? u.id_sub_skpd : u.id_skpd;
			V2.say('Daftar sub kegiatan: ' + skpd.nama_skpd + ' (unit ' + (i + 1) + '/' + units.length + ')');
			if (Number(u.jumlah_sub_kegiatan) === 0) { u.__pesan = 'dilewati: 0 sub kegiatan di SIPD'; continue; }
			var r;
			try {
				// Pola dari rekaman halaman SIPD: path memakai id_skpd (induk), sub unit lewat ?id_sub_skpd=
				// (mis. /belanja/perangkat-daerah/8051/sub-kegiatan?id_sub_skpd=20208). SKPD tanpa unit: tanpa parameter.
				var par = hasUnit ? qp({ id_sub_skpd: uid }) : qp();
				r = await V2.paged('/belanja/perangkat-daerah/' + (u.id_skpd != null ? u.id_skpd : skpd.id_skpd) + '/sub-kegiatan', par);
			} catch (e) {
				if (e.cancelled || e.fatal) { throw e; }
				u.__err = true; u.__pesan = e.message; // unit ini gagal dibaca; lanjut ke unit lain, dilaporkan di sheet UNIT
				console.warn('[SIPD v2 Tools] gagal baca unit', uid, u.nama_skpd, e.message);
				continue;
			}
			r.items.forEach(function (s) {
				if (seen[s.id_sub_bl]) { dup++; return; }
				seen[s.id_sub_bl] = 1;
				s.__unit = String(s.id_sub_skpd != null ? s.id_sub_skpd : uid); // pakai id_sub_skpd milik sub kegiatan bila ada
				subs.push(s);
			});
		}
		return { subs: subs, units: units, dup: dup };
	}

	async function buildSkpd(skpd, ctx, label) {
		var started = new Date().toLocaleString('id-ID');
		var L = await listSubsOfSkpd(skpd), subs = L.subs;
		var st = newState(); st.subs = subs.length; st.expectedSubs = skpd.jumlah_sub_kegiatan; st.dup = L.dup;
		var results = new Array(subs.length), done = 0;
		await V2.pool(subs, V2.conc, async function (sub, i) {
			results[i] = await pullSub(sub, ctx, st);
			done++; V2.progress(done, subs.length, (label || skpd.nama_skpd) + ' - sub kegiatan ' + done + '/' + subs.length);
			await V2.sleep(V2.DELAY);
		});
		subs.forEach(function (sub, i) { if (results[i]) { commit(sub, results[i], ctx, st); } });
		st.unitRows = unitReport(L.units, subs, results);
		return { wb: buildRkaWb(ctx, st, 'SKPD: ' + skpd.kode_skpd + ' ' + skpd.nama_skpd, started), st: st };
	}

	function getSkpdList() {
		return V2.paged('/belanja/perangkat-daerah', isRenja() ? { tahap: 'renja' } : { kind: 'budget' }).then(function (r) { return r.items; });
	}
	EXP.listSkpd = getSkpdList;

	// ------------------------------------------------------- alur ekspor
	/** 1) satu sub kegiatan (id_sub_bl dari URL halaman rincian) */
	EXP.single = async function (idSubBl) {
		var ctx = await loadCtx(); await loadDana(ctx);
		V2.say('Membaca sub kegiatan ' + idSubBl + '…');
		var d = await V2.get('/belanja/sub-kegiatan/' + idSubBl, qp());
		var sub = d;
		try {
			var lst = await V2.paged('/belanja/perangkat-daerah/' + d.id_skpd + '/sub-kegiatan', d.id_sub_skpd ? qp({ id_sub_skpd: d.id_sub_skpd }) : qp());
			var f = lst.items.filter(function (s) { return String(s.id_sub_bl) === String(idSubBl); })[0];
			if (f) { sub = f; }
		} catch (e) { if (e.cancelled || e.fatal) { throw e; } }
		var st = newState(); st.subs = 1;
		var started = new Date().toLocaleString('id-ID');
		V2.progress(0, 1, 'Mengambil rincian…');
		var res = await pullSub(sub, ctx, st);
		commit(sub, res, ctx, st);
		V2.progress(1, 1, 'Selesai');
		var wb = buildRkaWb(ctx, st, 'Sub kegiatan: ' + (sub.kode_sub_giat || '') + ' ' + (sub.nama_sub_giat || ''), started);
		var name = pfx() + '_' + ctx.tahun + '_' + String(sub.kode_sub_skpd || '').replace(/\./g, '_') + '_' + idSubBl + '_' + stamp() + '.xlsx';
		saveWb(wb, name);
		return { file: name, sub: st.subRows.length, rincian: st.rincianRows.length, gagal: st.gagal };
	};

	/** 2) satu SKPD (item dari listSkpd) */
	EXP.skpd = async function (skpd) {
		var ctx = await loadCtx(); await loadDana(ctx);
		var r = await buildSkpd(skpd, ctx);
		var name = pfx() + '_' + ctx.tahun + '_' + String(skpd.kode_skpd).replace(/\./g, '_') + '_' + slug(skpd.nama_skpd) + '_' + stamp() + '.xlsx';
		saveWb(r.wb, name);
		return { file: name, sub: r.st.subRows.length, rincian: r.st.rincianRows.length, gagal: r.st.gagal };
	};

	/** 3) semua SKPD -> ZIP berisi satu xlsx per SKPD + RINGKASAN.xlsx */
	EXP.all = async function () {
		var ctx = await loadCtx(); await loadDana(ctx);
		var list = (await getSkpdList()).filter(function (s) { return s.jumlah_sub_kegiatan > 0; });
		var totalSub = list.reduce(function (a, s) { return a + (s.jumlah_sub_kegiatan || 0); }, 0);
		var zip = new window.JSZip(), sumRows = [], doneSub = 0;
		for (var i = 0; i < list.length; i++) {
			if (V2.cancelled) { throw V2.cancelErr(); }
			var s = list[i], r;
			var base = doneSub;
			V2.progress(base, totalSub, '[' + (i + 1) + '/' + list.length + '] ' + s.nama_skpd);
			var oldProg = V2.progress;
			V2.progress = function (d, t, m) { oldProg(base + d, totalSub, '[' + (i + 1) + '/' + list.length + '] ' + m); };
			try { r = await buildSkpd(s, ctx); } finally { V2.progress = oldProg; }
			doneSub += r.st.subs;
			var fn = pfx() + '_' + ctx.tahun + '_' + String(s.kode_skpd).replace(/\./g, '_') + '_' + slug(s.nama_skpd) + '.xlsx';
			zip.file(fn, toBytes(r.wb), { binary: true });
			var tot = 0; r.st.rincianRows.forEach(function (x) { var t = Number(x[34]); if (isFinite(t)) { tot += t; } });
			sumRows.push([sumRows.length + 1, s.kode_skpd, s.nama_skpd, r.st.subs, r.st.rincianRows.length, r2(tot), r2(Number(s.total_rincian) || 0), r.st.gagal,
					s.jumlah_sub_kegiatan, r.st.unitRows.length, r.st.unitRows.filter(function (x) { return x[9] !== 'OK'; }).length, fn]);
			r = null;
		}
		var wb = newWb();
		addSheet(wb, 'RINGKASAN', makeSheet(['NO', 'KODE_SKPD', 'NAMA_SKPD', 'JML_SUB_KEGIATAN', 'JML_BARIS_RINCIAN', 'TOTAL_DIEKSPOR', 'TOTAL_RINCIAN_SIPD', 'SUB_GAGAL', 'JML_SUB_DI_SIPD', 'JML_UNIT', 'UNIT_BERMASALAH', 'FILE'],
			sumRows, { NO: 1, JML_SUB_KEGIATAN: 1, JML_BARIS_RINCIAN: 1, TOTAL_DIEKSPOR: 1, TOTAL_RINCIAN_SIPD: 1, SUB_GAGAL: 1, JML_SUB_DI_SIPD: 1, JML_UNIT: 1, UNIT_BERMASALAH: 1 },
			[5, 22, 40, 12, 12, 18, 18, 10, 12, 10, 12, 60]));
		zip.file('RINGKASAN.xlsx', toBytes(wb), { binary: true });
		var u8 = zip.generateAsync ? await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }) : zip.generate({ type: 'uint8array', compression: 'DEFLATE' });
		var blob = new Blob([u8], { type: 'application/zip' });
		var name = pfx() + '_' + ctx.tahun + '_SEMUA_SKPD_' + stamp() + '.zip';
		V2.saveFile(name, blob);
		return { file: name, skpd: list.length, sub: doneSub };
	};

	/** 4) pendapatan + pembiayaan (rekening per SKPD) */
	EXP.pendapatanPembiayaan = async function () {
		if (isRenja()) { throw new Error('Pendapatan & Pembiayaan untuk mode Renja belum direkam. Pakai mode Penganggaran.'); }
		var ctx = await loadCtx();
		var groups = [
			['PENDAPATAN', '/pendapatan/perangkat-daerah'],
			['PEMBIAYAAN_PENERIMAAN', '/pembiayaan/penerimaan/perangkat-daerah'],
			['PEMBIAYAAN_PENGELUARAN', '/pembiayaan/pengeluaran/perangkat-daerah']
		];
		var HEAD = ['NO', 'KODE_SKPD', 'NAMA_SKPD', 'ID_SKPD', 'ID', 'ID_AKUN', 'KODE_AKUN', 'NAMA_AKUN', 'URAIAN', 'KETERANGAN', 'TOTAL', 'TOTAL_SEBELUM'];
		var NUM = { NO: 1, ID_SKPD: 1, ID: 1, ID_AKUN: 1, TOTAL: 1, TOTAL_SEBELUM: 1 };
		var wb = newWb(), info = [['DAERAH', ctx.daerah], ['TAHUN', ctx.tahun], ['TAHAP / JADWAL', (ctx.tahap || '') + (ctx.terkunci ? ' (' + ctx.terkunci + ')' : '')], ['WAKTU TARIK', new Date().toLocaleString('id-ID')]];
		addSheet(wb, 'INFO', kvSheet(info));
		var gi = 0;
		for (gi = 0; gi < groups.length; gi++) {
			var g = groups[gi];
			V2.say(g[0] + ': daftar SKPD…');
			var skpds = (await V2.paged(g[1], {})).items.filter(function (s) { return s.jumlah_rekening > 0; });
			var rows = [], total = 0;
			for (var i = 0; i < skpds.length; i++) {
				V2.progress(i, skpds.length, g[0] + ' - ' + skpds[i].nama_skpd + ' (' + (i + 1) + '/' + skpds.length + ')');
				var rek = (await V2.paged(g[1] + '/' + skpds[i].id_skpd + '/rekening', {})).items;
				rek.forEach(function (x) {
					var t = Number(x.total); if (isFinite(t)) { total += t; }
					rows.push([rows.length + 1, skpds[i].kode_skpd, skpds[i].nama_skpd, skpds[i].id_skpd, x.id, x.id_akun, x.kode_akun, x.nama_akun, x.uraian, x.keterangan, x.total, x.total_sebelum]);
				});
				await V2.sleep(V2.DELAY);
			}
			addSheet(wb, g[0], makeSheet(HEAD, rows, NUM, [5, 22, 36, 9, 9, 9, 22, 40, 40, 40, 18, 18]));
			info.push(['TOTAL ' + g[0], r2(total)], ['BARIS ' + g[0], rows.length]);
		}
		wb.Sheets.INFO = kvSheet(info);
		var name = 'PENDAPATAN_PEMBIAYAAN_' + ctx.tahun + '_' + stamp() + '.xlsx';
		saveWb(wb, name);
		return { file: name };
	};

	/** 5) master: entri dari V2.registry (keys = daftar key terpilih; kosong = semua yang berlaku di mode ini) */
	EXP.master = async function (keys) {
		var ctx = await loadCtx();
		var defs = V2.registry.list().filter(function (d) {
			if (d.mode && d.mode !== V2.mode) { return false; }
			return !keys || !keys.length || keys.indexOf(d.key) > -1;
		});
		if (!defs.length) { throw new Error('Tidak ada data master yang dipilih.'); }
		var wb = newWb(), info = [['DAERAH', ctx.daerah], ['TAHUN', ctx.tahun], ['WAKTU TARIK', new Date().toLocaleString('id-ID')]];
		addSheet(wb, 'INFO', kvSheet(info));
		var ok = 0, gagal = 0;
		for (var i = 0; i < defs.length; i++) {
			var d = defs[i], r;
			try {
				r = await V2.paged(d.path, d.params, function (n, t) { V2.progress(n, t || n, d.label + ': ' + n + (t ? '/' + t : '')); });
			} catch (e) {
				if (e.cancelled || e.fatal) { throw e; }
				gagal++; info.push(['GAGAL ' + d.key, e.message + ' (path ' + d.path + ')']);
				continue;
			}
			var items = r.items;
			if (d.columns) {
				items = items.map(function (o) { var x = {}; d.columns.forEach(function (c) { x[c] = o[c]; }); return x; });
			}
			addSheet(wb, d.sheet, objectsSheet(items));
			ok++;
			info.push(['BARIS ' + d.key, items.length], ['TOTAL DI SIPD ' + d.key, r.total == null ? '' : r.total],
				['PATH ' + d.key, d.path + (d.verified ? '' : '  (BELUM TERVERIFIKASI)')]);
			await V2.sleep(V2.DELAY);
		}
		wb.Sheets.INFO = kvSheet(info);
		if (!ok) { throw new Error('Semua master gagal ditarik. Lihat konsol (F12) untuk rinciannya.'); }
		var name = 'MASTER_SIPD_V2_' + ctx.tahun + '_' + stamp() + '.xlsx';
		saveWb(wb, name);
		return { file: name, sheet: ok, gagal: gagal };
	};
})();
