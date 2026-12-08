/*
 * SIPD v2 SKPD
 */
(function () {
	'use strict';
	var rawFetch = window.fetch.bind(window);
	var opener = null;
	window.__sipdRec = { rawFetch: rawFetch, setOpener: function (fn) { opener = fn; } };

	function buildUi() {
		if (document.getElementById('sipd-v2-skpd-host') || !document.documentElement) { return; }
		var host = document.createElement('div');
		host.id = 'sipd-v2-skpd-host';
		host.style.cssText = 'position:fixed;right:14px;bottom:60px;z-index:2147483646;';
		var root = host.attachShadow({ mode: 'open' });
		root.innerHTML = '<style>button{display:flex;align-items:center;gap:7px;font:600 12px/1.2 system-ui,sans-serif;background:#0f766e;color:#fff;border:0;border-radius:999px;padding:8px 12px;cursor:pointer;box-shadow:0 2px 8px #0004}</style>'
			+ '<button id="go" title="Buka SIPD v2 SKPD">SIPD v2 SKPD</button>';
		root.getElementById('go').onclick = function () { if (opener) { opener(); } };
		document.documentElement.appendChild(host);
	}
	if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', buildUi); } else { buildUi(); }
	setInterval(function () { var h = document.getElementById('sipd-v2-skpd-host'); if (!h && document.documentElement) { buildUi(); } }, 3000);
})();
