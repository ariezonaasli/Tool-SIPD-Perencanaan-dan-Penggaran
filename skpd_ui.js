/* SIPD v2 SKPD */
(function () {
	'use strict';
	var V2 = window.SipdV2, REC = window.__sipdRec;
	if (!V2 || !V2.exp || !V2.valid || !V2.skpd || !REC || !REC.setOpener) { return; }
	var host = null, root = null, running = false, skpdList = null, hasil = null;

	var CSS = '.ov{position:fixed;inset:0;background:#0007;display:flex;align-items:center;justify-content:center;font:13px/1.45 system-ui,sans-serif}'
		+ '.md{background:#fff;color:#111827;border-radius:12px;width:min(820px,96vw);max-height:92vh;overflow:auto;padding:16px 18px;box-shadow:0 10px 40px #0005}'
		+ '.hd{display:flex;justify-content:space-between;align-items:center;font-size:15px;margin-bottom:6px}#x{cursor:pointer;padding:2px 8px}'
		+ '.ctx{background:#f3f4f6;border-radius:8px;padding:8px 10px;margin:6px 0 8px;font-size:12px}'
		+ 'button{padding:8px 10px;border:0;border-radius:8px;background:#0f766e;color:#fff;cursor:pointer;font:inherit;width:100%;text-align:center;font-weight:600;margin:6px 0 2px}'
		+ 'button[disabled]{opacity:.45;cursor:not-allowed}button.g{background:#374151}button.r{background:#b91c1c;width:auto;margin-top:6px}'
		+ 'select{width:100%;padding:7px;margin-bottom:6px;border:1px solid #9ca3af;border-radius:8px;font:inherit}small{color:#4b5563;display:block;margin-top:3px}'
		+ '.cd{border:1px solid #d1d5db;border-radius:10px;padding:10px 12px;margin:10px 0}.fl{display:block;font-size:12px;font-weight:600;margin:6px 0 2px}'
		+ 'details{margin:6px 0}summary{cursor:pointer;font-size:12px;color:#374151}'
		+ '.po{max-height:340px;overflow:auto;font:11px/1.4 ui-monospace,monospace;white-space:pre-wrap;word-break:break-word;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;padding:8px;margin:6px 0 0}.po:empty{display:none}'
		+ '.sum{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.bd{border-radius:8px;padding:6px 10px;font-weight:600;font-size:12px;background:#f3f4f6}.bd.m{background:#fee2e2;color:#991b1b}.bd.k{background:#fef3c7;color:#92400e}.bd.o{background:#dcfce7;color:#166534}'
		+ '#bar{height:8px;background:#e5e7eb;border-radius:6px;overflow:hidden;margin-top:10px}#bi{height:8px;width:0;background:#16a34a;transition:width .2s}#msg{margin-top:6px;font-size:12px;white-space:pre-wrap;word-break:break-word}'
		+ 'button.r{background:#b91c1c}';
	var HTML = '<style>' + CSS + '</style><div class="ov"><div class="md">'
		+ '<div class="hd"><b>SIPD v2 SKPD &mdash; Pemeriksa Sumber Dana, Indikator, dan Rekening</b><span id="x">&#10005;</span></div>'
		+ '<div id="usr" style="font-size:13px;font-weight:700;font-style:italic;color:#374151;margin:-4px 0 8px"></div>'
		+ '<select id="mode"><option value="anggaran">Sumber: Penganggaran (RKA / APBD)</option><option value="renja">Sumber: Renja (Perencanaan &gt; Renja / RKPD)</option></select>'
		+ '<div class="ctx" id="ctx">Memuat info sesi&hellip;</div>'
		+ '<div class="cd" id="lic" style="display:none;border-color:#f59e0b;background:#fffbeb"><b>Lisensi belum aktif</b><div id="licmsg" style="font-size:12px;margin:4px 0"></div>'
		+ '<label class="fl">NIP akun yang login: <span id="licnip"></span></label><textarea id="lickey" rows="3" placeholder="Tempel kunci lisensi di sini" style="width:100%;box-sizing:border-box;font:11px ui-monospace,monospace"></textarea>'
		+ '<button id="licgo" style="margin-top:6px">Aktifkan lisensi</button></div>'
		+ '<div class="cd" id="main"><label class="fl">SKPD yang diperiksa</label><select id="sel"><option>(memuat daftar SKPD&hellip;)</option></select>'
		+ '<details><summary>Apa saja yang diperiksa?</summary><small>'
		+ '<b>A. Sumber dana</b>: pagu sub kegiatan, jumlah pagu sumber dana, dan total rincian per sumber dana, ditampilkan per program &rarr; kegiatan &rarr; sub kegiatan &rarr; sumber dana; juga rincian yang memakai sumber dana yang tidak terdaftar.<br>'
		+ '<b>B. Batasan Pagu Indikatif</b>: total pagu SKPD dan total per sumber dana dibandingkan dengan batasan di SIPD.<br>'
		+ '<b>C. Indikator belum diisi</b>: capaian program, hasil dan keluaran kegiatan, indikator sub kegiatan.<br>'
		+ '<b>D. Rekening belanja bernilai 0</b> (volume, harga satuan, atau total), dan sub kegiatan berpagu yang belum punya rincian.<br>'
		+ '<b>E. Pergeseran/perubahan</b> (otomatis aktif bila datanya memuat nilai "sebelum"): pagu sub kegiatan sebelum dan sekarang, serta rincian yang berubah (total, harga, volume) atau baru, dengan selisihnya. Ada di sheet PERGESERAN_SUB dan PERGESERAN_RINCIAN pada Excel; tidak menambah temuan merah/kuning.<br>'
		+ 'Tool ini hanya membaca. Tidak ada yang diubah atau disimpan di SIPD.</small></details>'
		+ '<button id="run">CEK sekarang</button></div>'
		+ '<div class="cd" id="out_card" style="display:none"><div class="sum" id="sum"></div><pre class="po" id="out"></pre><button id="dl" class="g">Unduh hasil lengkap (Excel)</button></div>'
		+ '<div id="bar"><div id="bi"></div></div><div id="msg">Siap.</div><button id="cancel" class="r" disabled>Batal</button>'
		+ '</div></div>';

	function $(id) { return root.getElementById(id); }
	function msg(t) { $('msg').textContent = t; }
	V2.say = function (t) { if (root) { msg(t); } };
	V2.progress = function (d, t, m) { if (!root) { return; } $('bi').style.width = (t ? Math.min(100, Math.round(d * 100 / t)) : 0) + '%'; if (m) { msg(m); } };
	function setBusy(b) { running = b; ['mode', 'sel', 'run', 'dl'].forEach(function (i) { var e = $(i); if (e) { e.disabled = b || (i === 'dl' && !hasil); } }); $('cancel').disabled = !b; }

	async function run() {
		var id = $('sel').value; if (!id || running) { return; }
		V2.cancelled = false; hasil = null; $('out_card').style.display = 'none'; setBusy(true); V2.progress(0, 1, 'Memulai…');
		try {
			hasil = await V2.skpd.run({ skpdId: id }, V2.progress);
			var merah = hasil.findings.filter(function (f) { return f.tingkat === 'MERAH'; }).length;
			$('sum').innerHTML = '<span class="bd ' + (merah ? 'm' : 'o') + '">MERAH ' + merah + '</span><span class="bd ' + (hasil.findings.length - merah ? 'k' : 'o') + '">KUNING ' + (hasil.findings.length - merah) + '</span>'
				+ '<span class="bd">Sub kegiatan ' + hasil.subs.length + '</span>';
			$('out').textContent = V2.skpd.teks(hasil, 8); $('out_card').style.display = 'block';
			$('bi').style.width = '100%'; msg('SELESAI. Periksa ringkasan di atas, lalu unduh Excel untuk daftar lengkap.');
		} catch (e) { msg(e && e.cancelled ? 'Dibatalkan.' : 'GAGAL: ' + (e && e.message ? e.message : e)); console.error('[SIPD v2 SKPD]', e); }
		finally { setBusy(false); }
	}

	var nipLogin = '';
	function tampilLisensi(r) {
		var ok = !!(r && r.ok);
		$('lic').style.display = ok ? 'none' : 'block'; $('main').style.display = ok ? 'block' : 'none';
		$('licmsg').textContent = ok ? '' : (r && r.alasan ? r.alasan : '') + ' Satu lisensi untuk satu pengguna; hubungi pemilik tool untuk mendapatkan kunci.';
		$('licnip').textContent = nipLogin || '(tidak terbaca)';
	}

	async function init() {
		$('ctx').textContent = 'Memuat info sesi…'; $('sel').innerHTML = '<option>(memuat daftar SKPD…)</option>';
		try {
			var c = await V2.exp.loadCtx();
			$('usr').textContent = c.nama ? c.nama + (c.nip ? ' • ' + c.nip : '') : '';
			nipLogin = c.nip || '';
			var lr = V2.lic ? await V2.lic.cek(nipLogin) : { ok: false, alasan: 'Modul lisensi tidak ada.' };
			tampilLisensi(lr);
			$('ctx').textContent = (c.daerah || '?') + ' • Tahun ' + (c.tahun || '?') + ' • ' + (c.subTahap && c.subTahap !== c.tahap ? c.subTahap : (c.tahap || 'jadwal tidak diketahui')) + (c.terkunci ? ' (' + c.terkunci + ')' : '') + (c.role ? ' • ' + c.role : '');
		} catch (e) { $('ctx').textContent = 'Info sesi gagal dimuat: ' + e.message; }
		try {
			skpdList = await V2.exp.listSkpd();
			$('sel').innerHTML = skpdList.map(function (s) {
				return '<option value="' + String(s.id_skpd).replace(/"/g, '') + '">' + String(s.kode_skpd).replace(/</g, '') + ' — ' + String(s.nama_skpd).replace(/</g, '') + ' (' + s.jumlah_sub_kegiatan + ' sub kegiatan)</option>';
			}).join('') || '<option value="">(tidak ada SKPD terbaca)</option>';
		} catch (e) { $('sel').innerHTML = '<option value="">(gagal memuat daftar SKPD)</option>'; msg('Daftar SKPD gagal dimuat: ' + e.message); }
		$('dl').disabled = true;
	}

	function open() {
		if (host) { return; }
		host = document.createElement('div');
		host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
		root = host.attachShadow({ mode: 'open' });
		root.innerHTML = HTML;
		document.documentElement.appendChild(host);
		$('x').onclick = function () { if (running && !confirm('Proses sedang berjalan. Batalkan dan tutup?')) { return; } V2.cancelled = true; host.remove(); host = null; root = null; };
		$('cancel').onclick = function () { V2.cancelled = true; msg('Membatalkan…'); };
		$('run').onclick = run;
		$('licgo').onclick = async function () { var r = await V2.lic.aktifkan($('lickey').value, nipLogin); tampilLisensi(r); if (r.ok) { msg('Lisensi aktif untuk ' + (r.data.nama || nipLogin) + '.'); } };
		$('dl').onclick = function () { if (hasil) { try { var f = V2.skpd.saveExcel(hasil); msg('Excel diunduh: ' + f); } catch (e) { msg('Gagal membuat Excel: ' + e.message); } } };
		V2.mode = V2.detectMode(); $('mode').value = V2.mode;
		$('mode').onchange = function () { V2.mode = $('mode').value; hasil = null; $('out_card').style.display = 'none'; init(); };
		init();
	}
	REC.setOpener(open);
})();
