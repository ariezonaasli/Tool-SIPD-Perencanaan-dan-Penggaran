/*
 * SIPD v2 Tools
 */
(function () {
	'use strict';
	var V2 = window.SipdV2;
	if (!V2 || !V2.exp || !V2.exp.util) { return; }
	var U = V2.exp.util;
	var VL = V2.valid = {};
	var B = '/belanja/perangkat-daerah';
	// Mode Renja (Perencanaan > Renja / RKPD): endpoint /belanja/... yang sama + ?tahap=renja (pola sama dengan v2_export.js).
	// Field angka Renja BELUM terbukti sama persis dengan Penganggaran, jadi pagu memakai cadangan pagu_indikatif.
	function isRenja() { return V2.mode === 'renja'; }
	function qp(extra) {
		var o = isRenja() ? { tahap: 'renja' } : {};
		Object.keys(extra || {}).forEach(function (k) { o[k] = extra[k]; });
		return o;
	}
	function paguOf(o) { return o.pagu != null ? o.pagu : o.pagu_indikatif; }
	function c(v) { return Math.round((Number(v) || 0) * 100); }
	function rp(cc) { return 'Rp' + (cc / 100).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

	// ------------------------------------------------------- level 1: SKPD + unit (1 panggilan berpaging)
	async function loadSkpdList(onProgress) {
		var items = (await V2.paged(B, isRenja() ? qp() : { kind: 'budget' }, function (n, t) { onProgress(0, 1, 'Membaca daftar SKPD (' + n + (t ? '/' + t : '') + ')…'); })).items;
		var out = [], seen = {};
		function add(o, induk, indukId) {
			var key = String(o.id_skpd || o.id_sub_skpd);
			if (seen[key]) { return; }
			seen[key] = 1;
			out.push({
				id: o.id_skpd || o.id_sub_skpd, kode: o.kode_skpd, nama: o.nama_skpd, induk: induk || '', indukId: indukId || null,
				pagu: c(paguOf(o)), total: c(o.total_rincian), paguSebelum: o.pagu_sebelum != null ? c(o.pagu_sebelum) : null,
				rincianTerbuka: o.rincian_terbuka || 0, subTerbuka: o.sub_kegiatan_terbuka || 0, jumlahSub: o.jumlah_sub_kegiatan || 0
			});
		}
		items.forEach(function (o) { add(o, null, null); (o.unit || []).forEach(function (u) { add(u, o.nama_skpd, o.id_skpd); }); });
		return out;
	}

	// ------------------------------------------------------- level 2-4: program/kegiatan/sub kegiatan per entitas
	async function loadSubKegiatan(id) { return (await V2.paged(B + '/' + id + '/sub-kegiatan', qp())).items; }

	/** Muat seluruh hierarki. Baca saja; banyak request (satu per SKPD/unit), bisa beberapa menit untuk daerah besar. */
	VL.load = async function (onProgress, filter) {
		onProgress = onProgress || function () { };
		var skpds = await loadSkpdList(onProgress);
		if (filter) { skpds = skpds.filter(filter); }
		var subs = [], n = 0, gagal = [];
		await V2.pool(skpds, 4, async function (s) {
			var list;
			try { list = await loadSubKegiatan(s.id); }
			catch (e) { if (e.cancelled || e.fatal) { throw e; } gagal.push(s.nama + ': ' + e.message); list = []; }
			list.forEach(function (x) {
				var pagu = c(paguOf(x)), total = c(x.total_rincian);
				subs.push({
					idSkpd: s.id, indukId: s.indukId, kodeSkpd: s.kode, namaSkpd: s.nama, induk: s.induk,
					idProgram: x.id_program, kodeProgram: x.kode_program, namaProgram: x.nama_program,
					idGiat: x.id_giat, kodeGiat: x.kode_giat, namaGiat: x.nama_giat,
					idSubBl: x.id_sub_bl, kodeSubGiat: x.kode_sub_giat, namaSubGiat: x.nama_sub_giat,
					pagu: pagu, total: total, selisih: pagu - total, status: pagu === total ? 'OK' : 'BEDA', paguSebelum: x.pagu_sebelum != null ? c(x.pagu_sebelum) : null,
					kunciBl: x.kunci_bl, kunciRinci: x.kunci_bl_rinci, version: x.version
				});
			});
			n++; onProgress(n, skpds.length, 'Membaca sub kegiatan SKPD ' + n + '/' + skpds.length + '…');
		});
		return { ts: Date.now(), mode: isRenja() ? 'renja' : 'anggaran', skpds: skpds, subs: subs, gagal: gagal };
	};

	function groupBy(arr, keyFn) {
		var m = {}, order = [];
		arr.forEach(function (x) { var k = keyFn(x); if (!m[k]) { m[k] = []; order.push(k); } m[k].push(x); });
		return order.map(function (k) { return m[k]; });
	}
	function agg(group, extra) {
		var r = group[0], pagu = group.reduce(function (a, x) { return a + x.pagu; }, 0), total = group.reduce(function (a, x) { return a + x.total; }, 0);
		var beda = group.filter(function (x) { return x.status === 'BEDA'; }).length;
		return Object.assign({ jumlah: group.length, beda: beda, pagu: pagu, total: total, selisih: pagu - total }, extra(r));
	}
	VL.summaryProgram = function (subs) {
		return groupBy(subs, function (x) { return x.idSkpd + '|' + x.idProgram; }).map(function (g) {
			return agg(g, function (r) { return { namaSkpd: r.namaSkpd, kodeProgram: r.kodeProgram, namaProgram: r.namaProgram }; });
		});
	};
	VL.summaryKegiatan = function (subs) {
		return groupBy(subs, function (x) { return x.idSkpd + '|' + x.idGiat; }).map(function (g) {
			return agg(g, function (r) { return { namaSkpd: r.namaSkpd, namaProgram: r.namaProgram, kodeGiat: r.kodeGiat, namaGiat: r.namaGiat }; });
		});
	};

	// ------------------------------------------------------- opsional: rincian per sumber dana, HANYA untuk sub BEDA
	var danaMaster = null;
	async function loadDanaMaster() {
		if (!danaMaster) { danaMaster = {}; (await V2.paged('/referensi/sumber-dana', { induk: '*' })).items.forEach(function (d) { danaMaster[d.id_dana] = d; }); }
		return danaMaster;
	}
	/** Untuk tiap sub kegiatan BEDA: jumlah rincian per sumber dana (bukan "pagu per dana" resmi, hanya total rincian tercatat per dana). */
	VL.drill = async function (subsBeda, onProgress) {
		onProgress = onProgress || function () { };
		var dm = await loadDanaMaster(), out = [], n = 0;
		await V2.pool(subsBeda, 3, async function (s) {
			var row = { sub: s, perDana: [], error: null };
			try {
				var items = (await V2.paged('/belanja/sub-kegiatan/' + s.idSubBl + '/rincian', qp())).items;
				var per = {};
				items.forEach(function (r) {
					var k = r.id_dana;
					if (!per[k]) { per[k] = { idDana: k, kode: (dm[k] && dm[k].kode_dana) || '', nama: (dm[k] && (dm[k].nama_dana || dm[k].nama)) || '', total: 0, baris: 0 }; }
					per[k].total += Number(r.total_harga) || 0; per[k].baris++;
				});
				row.perDana = Object.keys(per).map(function (k) { return per[k]; });
			} catch (e) { row.error = String(e.message || e); }
			out.push(row);
			n++; onProgress(n, subsBeda.length, 'Rincian per sumber dana ' + n + '/' + subsBeda.length + '…');
		});
		return out;
	};

	// ------------------------------------------------------- laporan Excel
	VL.saveReport = function (data, drillRows) {
		var subs = data.subs, wb = U.newWb();
		var bedaSub = subs.filter(function (x) { return x.status === 'BEDA'; });
		U.addSheet(wb, 'INFO', U.kvSheet([
			['SUMBER DATA', data.mode === 'renja' ? 'Renja (Perencanaan > Renja / RKPD)' : 'Penganggaran (RKA / APBD)'],
			['WAKTU', new Date(data.ts).toLocaleString('id-ID')],
			['SKPD/UNIT', data.skpds.length], ['SUB KEGIATAN', subs.length], ['SUB KEGIATAN BEDA PAGU', bedaSub.length],
			['SKPD GAGAL DIBACA', data.gagal.length], ['CATATAN', 'BEDA = pagu sub kegiatan ≠ total rincian (belum divalidasi). Tool ini tidak memvalidasi, hanya melaporkan.']
		].concat(data.gagal.length ? [['DETAIL GAGAL', data.gagal.join(' | ')]] : [])));
		U.addSheet(wb, 'SKPD', U.makeSheet(['ID_SKPD', 'KODE_SKPD', 'NAMA_SKPD', 'UNIT_DARI', 'PAGU', 'TOTAL_RINCIAN', 'SELISIH', 'RINCIAN_TERBUKA', 'SUB_KEGIATAN_TERBUKA', 'JUMLAH_SUB_KEGIATAN'],
			data.skpds.map(function (s) { return [s.id, s.kode, s.nama, s.induk, s.pagu / 100, s.total / 100, (s.pagu - s.total) / 100, s.rincianTerbuka, s.subTerbuka, s.jumlahSub]; }),
			{ ID_SKPD: 1, PAGU: 1, TOTAL_RINCIAN: 1, SELISIH: 1, RINCIAN_TERBUKA: 1, SUB_KEGIATAN_TERBUKA: 1, JUMLAH_SUB_KEGIATAN: 1 }, [9, 24, 40, 24, 20, 20, 18, 10, 12, 10]));
		U.addSheet(wb, 'PROGRAM', U.makeSheet(['NAMA_SKPD', 'KODE_PROGRAM', 'NAMA_PROGRAM', 'JUMLAH_SUB', 'SUB_BEDA', 'PAGU', 'TOTAL_RINCIAN', 'SELISIH'],
			VL.summaryProgram(subs).map(function (p) { return [p.namaSkpd, p.kodeProgram, p.namaProgram, p.jumlah, p.beda, p.pagu / 100, p.total / 100, p.selisih / 100]; }),
			{ JUMLAH_SUB: 1, SUB_BEDA: 1, PAGU: 1, TOTAL_RINCIAN: 1, SELISIH: 1 }, [40, 14, 50, 10, 9, 20, 20, 18]));
		U.addSheet(wb, 'KEGIATAN', U.makeSheet(['NAMA_SKPD', 'NAMA_PROGRAM', 'KODE_KEGIATAN', 'NAMA_KEGIATAN', 'JUMLAH_SUB', 'SUB_BEDA', 'PAGU', 'TOTAL_RINCIAN', 'SELISIH'],
			VL.summaryKegiatan(subs).map(function (k) { return [k.namaSkpd, k.namaProgram, k.kodeGiat, k.namaGiat, k.jumlah, k.beda, k.pagu / 100, k.total / 100, k.selisih / 100]; }),
			{ JUMLAH_SUB: 1, SUB_BEDA: 1, PAGU: 1, TOTAL_RINCIAN: 1, SELISIH: 1 }, [40, 50, 16, 50, 10, 9, 20, 20, 18]));
		U.addSheet(wb, 'SUB_KEGIATAN', U.makeSheet(['NAMA_SKPD', 'NAMA_PROGRAM', 'NAMA_KEGIATAN', 'KODE_SUB_KEGIATAN', 'NAMA_SUB_KEGIATAN', 'STATUS', 'PAGU', 'TOTAL_RINCIAN', 'SELISIH', 'KUNCI_BL', 'KUNCI_BL_RINCI'],
			subs.map(function (s) { return [s.namaSkpd, s.namaProgram, s.namaGiat, s.kodeSubGiat, s.namaSubGiat, s.status, s.pagu / 100, s.total / 100, s.selisih / 100, s.kunciBl, s.kunciRinci]; }),
			{ PAGU: 1, TOTAL_RINCIAN: 1, SELISIH: 1, KUNCI_BL: 1, KUNCI_BL_RINCI: 1 }, [40, 44, 44, 20, 46, 8, 20, 20, 18, 9, 11]));
		if (drillRows && drillRows.length) {
			var rows = [];
			drillRows.forEach(function (d) {
				if (d.error) { rows.push([d.sub.namaSkpd, d.sub.kodeSubGiat, d.sub.namaSubGiat, '', '', '', '', 'GAGAL: ' + d.error]); return; }
				if (!d.perDana.length) { rows.push([d.sub.namaSkpd, d.sub.kodeSubGiat, d.sub.namaSubGiat, '', '', '', '', '(tidak ada rincian)']); return; }
				d.perDana.forEach(function (p) { rows.push([d.sub.namaSkpd, d.sub.kodeSubGiat, d.sub.namaSubGiat, p.idDana, p.kode, p.nama, p.baris, p.total]); });
			});
			U.addSheet(wb, 'RINCIAN_PER_DANA', U.makeSheet(['NAMA_SKPD', 'KODE_SUB_KEGIATAN', 'NAMA_SUB_KEGIATAN', 'ID_DANA', 'KODE_DANA', 'NAMA_DANA', 'JUMLAH_BARIS', 'TOTAL_RINCIAN_DANA'],
				rows.map(function (r) { return typeof r[7] === 'number' ? r : r.slice(0, 6).concat(['', r[7]]); }),
				{ ID_DANA: 1, JUMLAH_BARIS: 1, TOTAL_RINCIAN_DANA: 1 }, [40, 20, 46, 9, 20, 40, 11, 20]));
		}
		U.saveWb(wb, (data.mode === 'renja' ? 'CEK_VALIDASI_RENJA_' : 'CEK_VALIDASI_PAGU_') + U.stamp() + '.xlsx');
	};
})();
