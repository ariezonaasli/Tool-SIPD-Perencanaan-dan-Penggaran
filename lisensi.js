/*
 * SIPD v2 SKPD - lisensi
 * Satu lisensi untuk satu pengguna (diikat ke NIP akun SIPD yang login). Kunci diterbitkan pemilik
 * dengan tanda tangan digital (ECDSA P-256); di sini hanya kunci publik, jadi kunci lisensi tidak bisa dipalsukan
 * tanpa kunci privat pemilik. Pemeriksaan dilakukan lokal, tidak ada data yang dikirim ke luar.
 */
(function () {
	'use strict';
	var V2 = window.SipdV2;
	if (!V2) { return; }
	var TOOL = 'sipd-v2-skpd', SIMPAN = 'sipdv2skpd.lisensi';
	var PUB = { kty: 'EC', crv: 'P-256', x: 'NyE1Wk8Ghvj2UyZqauQc1YpLTUHXtf7dw7g5FlrmFNc', y: 'MlU_SELXbw0BrCHVMUxbUqThVSDuL8S86AV1f8lvFlM', ext: true };
	var L = V2.lic = {}, sahNip = null;

	function b64u(s) {
		s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) { s += '='; }
		var bin = atob(s), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) { u[i] = bin.charCodeAt(i); } return u;
	}
	function digits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }

	L.ambil = function () { try { return localStorage.getItem(SIMPAN) || ''; } catch (e) { return ''; } };
	L.hapus = function () { try { localStorage.removeItem(SIMPAN); } catch (e) { } sahNip = null; };

	/** Periksa kunci untuk NIP yang sedang login. Hasil: { ok, alasan, data } */
	L.periksa = async function (kunci, nip) {
		try {
			var p = String(kunci || '').trim().split('.');
			if (p.length !== 2 || !p[0] || !p[1]) { return { ok: false, alasan: 'Format kunci lisensi tidak dikenal.' }; }
			var data = b64u(p[0]), sig = b64u(p[1]);
			var pk = await crypto.subtle.importKey('jwk', PUB, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
			if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pk, sig, data))) { return { ok: false, alasan: 'Kunci lisensi tidak sah.' }; }
			var d = JSON.parse(new TextDecoder().decode(data));
			if (d.tool !== TOOL) { return { ok: false, alasan: 'Kunci ini untuk tool lain (' + d.tool + ').' }; }
			if (!digits(nip)) { return { ok: false, alasan: 'NIP akun yang login tidak terbaca.' }; }
			if (digits(d.nip) !== digits(nip)) { return { ok: false, alasan: 'Lisensi ini terdaftar untuk ' + (d.nama || 'NIP ' + d.nip) + ', bukan untuk akun yang sedang login.' }; }
			if (d.exp && new Date(d.exp + 'T23:59:59') < new Date()) { return { ok: false, alasan: 'Lisensi berakhir pada ' + d.exp + '.' }; }
			return { ok: true, data: d };
		} catch (e) { return { ok: false, alasan: 'Kunci lisensi gagal diperiksa: ' + (e && e.message ? e.message : e) }; }
	};

	/** Periksa kunci yang tersimpan; bila sah, tandai NIP ini aktif. */
	L.cek = async function (nip) {
		var r = await L.periksa(L.ambil(), nip);
		sahNip = r.ok ? digits(nip) : null;
		if (!L.ambil()) { r.alasan = 'Belum ada lisensi.'; }
		return r;
	};
	L.aktifkan = async function (kunci, nip) {
		var r = await L.periksa(kunci, nip);
		if (r.ok) { try { localStorage.setItem(SIMPAN, String(kunci).trim()); } catch (e) { } sahNip = digits(nip); }
		return r;
	};
	L.sah = function () { return !!sahNip; };
})();
