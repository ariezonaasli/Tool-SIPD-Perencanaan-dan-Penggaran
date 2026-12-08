/*
 * SIPD v2 Tools
 */
(function () {
	'use strict';
	var REC = window.__sipdRec;
	if (!REC || !REC.rawFetch) { console.warn('SIPD v2 Tools: recorder belum siap'); return; }
	var V2 = window.SipdV2 = window.SipdV2 || {};
	var raw = REC.rawFetch;
	var BASE = location.origin + '/penganggaran/v1';
	var TOK = { value: null, t: 0 };

	V2.DELAY = 120;       // jeda antar halaman data (ms)
	V2.cancelled = false;
	V2.requests = 0;
	V2._limit = 100;

	function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
	V2.sleep = sleep;

	function httpError(status, msg) { var e = new Error(msg); e.status = status; return e; }
	function cancelErr() { var e = new Error('Dibatalkan'); e.cancelled = true; return e; }
	V2.cancelErr = cancelErr;

	function hdr(h, name) {
		try {
			if (!h) { return null; }
			if (typeof Headers !== 'undefined' && h instanceof Headers) { return h.get(name); }
			if (Array.isArray(h)) {
				for (var i = 0; i < h.length; i++) { if (String(h[i][0]).toLowerCase() === name) { return h[i][1]; } }
				return null;
			}
			for (var k in h) { if (k.toLowerCase() === name) { return h[k]; } }
		} catch (e) { }
		return null;
	}
	function setTok(v) { TOK.value = v; TOK.t = Date.now(); }

	// tangkap token dari request halaman sendiri (dibungkus DI ATAS hook recorder)
	var prevFetch = window.fetch;
	window.fetch = function (input, init) {
		var url = '';
		try {
			var isReq = (typeof Request !== 'undefined' && input instanceof Request);
			url = isReq ? input.url : String(input && input.url ? input.url : input);
			var a = hdr((init && init.headers) || (isReq ? input.headers : null), 'authorization');
			if (a && /^Bearer\s+/i.test(a)) { setTok(String(a).replace(/^Bearer\s+/i, '').trim()); }
		} catch (e) { }
		var p = prevFetch.apply(this, arguments);
		try {
			if (/\/penganggaran\/v1\/auth\/refresh/.test(url)) {
				p.then(function (r) { return r.clone().json(); }).then(function (j) {
					if (j && j.data && j.data.access_token) { setTok(j.data.access_token); }
				}).catch(function () { });
			}
		} catch (e) { }
		return p;
	};

	function assignmentId() {
		var srcs = [['sessionStorage', 'sipd-pp.sesi-tab'], ['localStorage', 'sipd-pp.sesi']];
		for (var i = 0; i < srcs.length; i++) {
			try {
				var o = JSON.parse(window[srcs[i][0]].getItem(srcs[i][1]) || 'null');
				if (o && o.assignmentId) { return o.assignmentId; }
			} catch (e) { }
		}
		return null;
	}

	var refreshing = null;
	function refreshToken() {
		if (refreshing) { return refreshing; }
		refreshing = (async function () {
			var id = assignmentId();
			if (!id) { var ne = new Error('Data sesi (assignment) tidak ditemukan. Muat ulang halaman SIPD lalu coba lagi.'); ne.fatal = true; throw ne; }
			var res = await raw(BASE + '/auth/refresh', {
				method: 'POST', credentials: 'include',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ assignment_id: id })
			});
			if (!res.ok) { var re = httpError(res.status, 'Perpanjang sesi gagal (HTTP ' + res.status + '). Muat ulang halaman / login ulang SIPD.'); re.fatal = true; throw re; }
			var j = await res.json();
			var t = j && j.data && j.data.access_token;
			if (!t) { throw new Error('Respons perpanjang sesi tidak berisi token.'); }
			setTok(t);
			return t;
		})();
		var done = function () { refreshing = null; };
		refreshing.then(done, done);
		return refreshing;
	}
	V2.refreshToken = refreshToken;
	function getToken() { return TOK.value ? Promise.resolve(TOK.value) : refreshToken(); }

	function qs(params) {
		var u = new URLSearchParams();
		Object.keys(params || {}).forEach(function (k) {
			if (params[k] !== null && typeof params[k] !== 'undefined') { u.set(k, params[k]); }
		});
		var s = u.toString();
		return s ? '?' + s : '';
	}

	/** GET JSON. Coba ulang untuk gangguan jaringan/5xx/429; 401 -> perpanjang sesi lalu ulang. */
	V2.get = async function (path, params) {
		var url = BASE + path + qs(params);
		var lastErr = null, refreshed = false;
		for (var attempt = 0; attempt < 4; attempt++) {
			if (V2.cancelled) { throw cancelErr(); }
			var tok = await getToken();
			var res;
			try {
				V2.requests++;
				res = await raw(url, { method: 'GET', credentials: 'include', headers: { authorization: 'Bearer ' + tok, accept: 'application/json' } });
			} catch (e) { lastErr = e; await sleep(800 * (attempt + 1)); continue; }
			if (res.status === 401) {
				if (refreshed) { var fe = httpError(401, 'Sesi SIPD ditolak (401). Muat ulang halaman / login ulang.'); fe.fatal = true; throw fe; }
				refreshed = true; TOK.value = null; await refreshToken(); continue;
			}
			if (res.status === 429 || res.status >= 500) { lastErr = httpError(res.status, 'HTTP ' + res.status); await sleep(1500 * (attempt + 1)); continue; }
			if (!res.ok) { throw httpError(res.status, 'HTTP ' + res.status + ' pada ' + path); }
			return await res.json();
		}
		throw lastErr || new Error('Gagal membaca ' + path);
	};

	/** Ambil semua halaman ({items, meta:{total}}). */
	V2.paged = async function (path, params, onPage) {
		var limit = V2._limit, page = 1, total = null, all = [];
		for (;;) {
			if (V2.cancelled) { throw cancelErr(); }
			var p = {}; Object.keys(params || {}).forEach(function (k) { p[k] = params[k]; });
			p.page = page; p.limit = limit;
			var j;
			try { j = await V2.get(path, p); }
			catch (e) {
				if (page === 1 && limit > 25 && (e.status === 400 || e.status === 422)) { limit = V2._limit = 25; continue; }
				throw e;
			}
			var items = (j && j.items) || [];
			for (var i = 0; i < items.length; i++) { all.push(items[i]); }
			if (j && j.meta && j.meta.total != null) { total = j.meta.total; }
			if (onPage) { onPage(all.length, total); }
			if (!items.length) { break; }
			if (total != null ? all.length >= total : items.length < limit) { break; }
			page++;
			await sleep(V2.DELAY);
		}
		return { items: all, total: total };
	};

	/** Jalankan worker untuk setiap item dengan paralelisme terbatas. */
	V2.pool = async function (list, n, worker) {
		var idx = 0, fatal = null;
		async function run() {
			while (idx < list.length && !fatal) {
				if (V2.cancelled) { return; }
				var my = idx++;
				try { await worker(list[my], my); }
				catch (e) { if (e && (e.cancelled || e.fatal)) { fatal = e; return; } throw e; }
			}
		}
		var ws = [];
		for (var i = 0; i < Math.min(n, list.length); i++) { ws.push(run()); }
		await Promise.all(ws);
		if (fatal) { throw fatal; }
	};

	/**
	 * Kirim request TULIS (POST/PUT/DELETE) - HANYA dipakai modul input (v2_import.js), tidak pernah otomatis.
	 * TIDAK ada retry otomatis (retry bisa menggandakan data). Satu-satunya pengulangan: 401 (belum diproses)
	 * -> perpanjang sesi lalu kirim sekali lagi dengan Idempotency-Key yang sama.
	 * Hasil: {ok, status, json, text, ambiguous}. ambiguous=true bila jaringan putus / 5xx / 408 / 429:
	 * tidak pasti apakah data sudah masuk, pemanggil WAJIB memeriksa ulang sebelum mengirim lagi.
	 */
	V2.send = async function (method, path, body, opts) {
		opts = opts || {};
		var url = BASE + path + qs(opts.params), refreshed = false;
		for (;;) {
			if (V2.cancelled) { throw cancelErr(); }
			var tok = await getToken();
			var headers = { authorization: 'Bearer ' + tok, accept: 'application/json', 'content-type': 'application/json' };
			if (opts.idempotencyKey) { headers['idempotency-key'] = opts.idempotencyKey; }
			if (opts.headers) { Object.keys(opts.headers).forEach(function (k) { headers[k] = opts.headers[k]; }); }
			var res;
			V2.requests++;
			try {
				res = await raw(url, { method: method, credentials: 'include', headers: headers, body: body == null ? undefined : JSON.stringify(body) });
			} catch (e) { return { ok: false, status: 0, ambiguous: true, text: String(e && e.message || e) }; }
			if (res.status === 401 && !refreshed) { refreshed = true; TOK.value = null; await refreshToken(); continue; }
			var text = '', json = null;
			try { text = await res.text(); json = JSON.parse(text); } catch (e) { }
			return { ok: res.ok, status: res.status, json: json, text: text, ambiguous: res.status >= 500 || res.status === 408 || res.status === 429 };
		}
	};

	V2.tokenKnown = function () { return !!TOK.value; };
})();
