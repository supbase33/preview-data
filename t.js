/* ==========================================================================
   PRIVATE — Colibri Systems internal. Do not copy, share or post this script
   or the key below outside the agency. The key unlocks the email preview map.
   ==========================================================================
   Email Preview links on opportunity trigger fields.
   Read-only: reads field labels, adds a link. One small GET for the encrypted
   link map, only on opportunity/contact pages. No writes, nothing sent anywhere.
   Resync = update map.enc at MAP_URL. This script does not change for a resync. */
(function () {
  'use strict';
  if (window.COLIBRI_PREVIEW) return;

  var MAP_URL = 'https://raw.githubusercontent.com/supbase33/preview-data/main/map.enc';
  var KEY = '__CS_KEY__';                        // PRIVATE. Do not share.
  var MAX_AGE = 10 * 60 * 1000;                  // re-read the map at most every 10 minutes
  var ROUTE = /\/(opportunities|contacts\/detail)/;
  var LABEL_SEL = '.hr-form-item-label__text';   // verified 2026-12-06 on the opportunity edit dialog
  var ITEM_SEL = '.hr-form-item';
  var SELECT_SEL = '.hr-select';                 // present only on dropdown fields
  var MARK = 'data-cs-preview';
  var ID_RE = /^[a-f0-9]{24}$/, TOKEN_RE = /^[a-f0-9-]{36}$/;

  var MAP = null, GENERATED = '', loadedAt = 0, loading = false;
  var obs = null, timer = null;

  function locationId() {
    var m = location.pathname.match(/\/location\/([A-Za-z0-9]+)/);
    return m && m[1];
  }

  function keyFor(text) {
    var m = String(text).trim().match(/^(?:([A-Za-z]{2,5})\s+)?(\d+(?:\.\d+)+)\b/);
    if (!m) return null;
    return (m[1] ? m[1].toUpperCase() + ' ' : '') + m[2];
  }

  // The URL is always built here from a fixed prefix; the map only supplies an ID and a token.
  function urlFor(loc, id, token) {
    return 'https://firebasestorage.googleapis.com/v0/b/highlevel-backend.appspot.com/o/' +
      'location%2F' + loc + '%2Femails%2F' + id + '%2Findex.html?alt=media&token=' + token;
  }

  function bytes(b64) {
    var bin = atob(String(b64).replace(/\s+/g, ''));
    var a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }

  function load() {
    if (loading || (MAP && Date.now() - loadedAt < MAX_AGE)) return;
    if (!window.crypto || !crypto.subtle) return;
    loading = true;
    fetch(MAP_URL, { credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw 0; return r.text(); })
      .then(function (t) {
        var raw = bytes(t);
        return crypto.subtle.importKey('raw', bytes(KEY), 'AES-GCM', false, ['decrypt'])
          .then(function (k) {
            return crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, k, raw.slice(12));
          });
      })
      .then(function (buf) {
        var d = JSON.parse(new TextDecoder().decode(buf));
        loading = false;
        if (!d || typeof d.locations !== 'object' || !d.locations) return;
        MAP = d.locations; GENERATED = String(d.generated || ''); loadedAt = Date.now();
        queue();
      })
      .catch(function () { loading = false; });
  }

  function scan() {
    try {
      if (!MAP || !ROUTE.test(location.pathname)) return;
      var loc = locationId(); if (!loc) return;
      var table = MAP[loc];
      if (!table) { stop(); return; }                               // this sub-account has no map

      var labels = document.querySelectorAll(LABEL_SEL);
      for (var i = 0; i < labels.length; i++) {
        var el = labels[i];
        var host = el.parentElement; if (!host) continue;
        if (host.querySelector('[' + MARK + '-wrap]')) continue;    // links already there
        var txt = (el.textContent || '').trim();
        var item = el.closest(ITEM_SEL); if (!item) continue;
        var sel = item.querySelector(SELECT_SEL); if (!sel) continue;  // dropdowns only

        // 1) Exact match on the custom field ID (the dropdown's element id).
        // 2) Fallback: number prefix + the word "Send" in the label.
        var key = sel.id || '';
        var hits = key ? table[key] : null;
        if (!Array.isArray(hits)) {
          if (!/\bsend\b/i.test(txt)) continue;
          key = keyFor(txt); if (!key) continue;
          hits = table[key]; if (!Array.isArray(hits)) continue;
        }

        // Links sit in one wrapper pushed to the right edge of the label row,
        // each line-height matched to the label text so they centre with it.
        var lh = getComputedStyle(el).lineHeight;
        if (!/px$/.test(lh)) lh = '18px';
        var wrap = document.createElement('span');
        wrap.setAttribute(MARK + '-wrap', key);
        wrap.style.cssText = 'margin-left:auto;padding-left:12px;display:inline-flex;' +
          'align-items:center;gap:12px;flex:none;height:' + lh + ';';

        for (var j = 0; j < hits.length; j++) {
          var h = hits[j];
          if (!Array.isArray(h) || !ID_RE.test(h[2]) || !TOKEN_RE.test(h[3])) continue;
          var a = document.createElement('a');
          a.setAttribute(MARK, key);
          a.href = urlFor(loc, h[2], h[3]);
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = h[0] ? 'Preview: ' + String(h[0]) : 'Preview';
          a.title = String(h[1] || '') + ' (link as of ' + GENERATED +
            '. If it fails to open, the template was edited since; ask for a resync.)';
          a.style.cssText = 'font-size:11px;font-weight:600;color:#D8538E;line-height:' + lh + ';' +
            'text-decoration:none;cursor:pointer;white-space:nowrap;';
          a.addEventListener('click', function (e) { e.stopPropagation(); });
          wrap.appendChild(a);
        }
        if (wrap.firstChild) host.appendChild(wrap);
      }
    } catch (e) { /* fail silent */ }
  }

  function queue() { clearTimeout(timer); timer = setTimeout(scan, 300); }
  function stop() { if (obs) { obs.disconnect(); obs = null; } clearTimeout(timer); }

  function sync() {
    try {
      var on = ROUTE.test(location.pathname) && !!locationId();
      if (!on) { stop(); return; }
      load();
      if (!obs && document.body) {
        obs = new MutationObserver(queue);
        obs.observe(document.body, { childList: true, subtree: true });
        queue();
      }
    } catch (e) { /* fail silent */ }
  }

  ['pushState', 'replaceState'].forEach(function (fn) {
    var orig = history[fn];
    history[fn] = function () {
      var r = orig.apply(this, arguments);
      try { sync(); } catch (e) {}
      return r;
    };
  });
  window.addEventListener('popstate', sync);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', sync);
  } else { sync(); }

  window.COLIBRI_PREVIEW = {
    generated: function () { return GENERATED; },
    rescan: scan,
    debug: function () {
      var found = [];
      document.querySelectorAll(LABEL_SEL).forEach(function (el) {
        var txt = (el.textContent || '').trim(), k = keyFor(txt), item = el.closest(ITEM_SEL);
        if (k) found.push({ key: k, send: /\bsend\b/i.test(txt), dropdown: !!(item && item.querySelector(SELECT_SEL)), text: txt.slice(0, 70) });
      });
      console.table(found);
      return { mapLoaded: !!MAP, generated: GENERATED, fields: found };
    }
  };
})();
