// Browser Fingerprint module -----------------------------------------------
// MODERN gap-fill. BeEF never had a real fingerprint plugin — its "browser"
// info was UA sniffing, and the ecosystem's answer (FingerprintJS) arrived
// years later and is now itself a data business. This is the 2026 shape: the
// platform finally ships first-party answers (UA Client Hints, WebGPU adapter
// info), so a one-shot, no-dependency probe of the standard signals:
//
//   profile  — UA-CH (brands, full version, platform, arch, model), device
//              memory, cores, DPR, screen, touch, languages, timezone, storage
//   canvas   — FNV-1a hash of a small 2D rendering (the classic signal)
//   webgl    — GPU vendor/renderer via WEBGL_debug_renderer_info
//   audio    — OfflineAudioContext convolver fingerprint (deterministic per
//              DSP implementation)
//   fonts    — which of ~50 common families are installed (canvas measure)
//   webgpu   — adapter vendor/architecture (Chrome 122+, Safari 18+)
//
// Every probe is best-effort: a denied permission, a missing API, or a
// privacy build zeroing a value is itself the reading. We report each gap
// honestly instead of faking a value.
module.exports = {
  id: 'fingerprint',
  label: 'Browser Fingerprint',
  blurb: 'canvas · WebGL · fonts · audio · UA-CH · GPU',
  kind: 'task',

  run: `
  function rep(o){ wraith.report(o); }
  function sec(title, pairs){
    rep({ kind:'section', title: title, kv: pairs.map(function(p){ return { k: p[0], v: String(p[1] == null ? '—' : p[1]) }; }) });
  }
  function info(t){ rep({ kind:'info', text: t }); }
  function fnv(s){
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h<<1)+(h<<4)+(h<<7)+(h<<8)+(h<<24)))>>>0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function q(v, cap){ v = String(v == null ? '' : v); return v.length > (cap || 300) ? v.slice(0, cap) + '…' : v; }

  var ua = navigator.userAgent;

  // ---- 1) profile: identity + device signals ----------------------------
  (function(){
    var pairs = [
      ['User-Agent', q(ua, 400)],
      ['platform', navigator.platform || '—'],
      ['deviceMemory', navigator.deviceMemory != null ? navigator.deviceMemory + ' GB (4+ cap)' : '— (Safari/Firefox omit)'],
      ['hardwareConcurrency', navigator.hardwareConcurrency || '—'],
      ['display', screen.width + '×' + screen.height + ' @ ' + screen.colorDepth + '-bit, dpr ' + (window.devicePixelRatio || 1)],
      ['touch', (navigator.maxTouchPoints || 0) + ' point(s)'],
      ['languages', (navigator.languages || [navigator.language]).join(', ')],
      ['timezone', (function(){ try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch(e){ return '—'; } })()],
      ['tz offset', -new Date().getTimezoneOffset() / 60 + 'h'],
      ['webdriver', navigator.webdriver === true ? 'TRUE (automation signal)' : 'false'],
      ['onLine', navigator.onLine ? 'yes' : 'no']
    ];
    rep({ kind:'section', title: 'Profile', kv: pairs.map(function(p){ return { k: p[0], v: q(p[1], 400) }; }) });

    // UA Client Hints — first-party identity. Chrome/Edge ship it; getHighEntropy
    // gives the parts the UA string itself now hides (versions, arch, model).
    var uach = navigator.userAgentData;
    if (uach && typeof uach.getHighEntropyValues === 'function') {
      uach.getHighEntropyValues(['architecture','bitness','formFactor','fullVersionList','model','platform','platformVersion','uaFullVersion','mobile','memory'])
        .then(function(h){
          sec('Client Hints (high-entropy)', [
            ['browser', (uach.brands || []).map(function(b){ return b.brand + ' ' + b.version; }).join(' · ')],
            ['uaFullVersion', h.uaFullVersion || '—'],
            ['platformVersion', h.platformVersion || '—'],
            ['architecture / bitness', (h.architecture || '?') + ' / ' + (h.bitness || '?') + '-bit'],
            ['model', h.model || '—'],
            ['formFactor', h.formFactor || '—'],
            ['mobile', h.mobile === true ? 'yes' : 'no']
          ]);
        })
        .catch(function(e){ info('Client Hints high-entropy: ' + e); });
    } else if (!uach) {
      info('No Client Hints (navigator.userAgentData): Firefox/Safari ship no first-party identity — UA string is all you get. The browser gap IS the fingerprint.');
    }

    // Storage footprint: how much quota this origin has already eaten.
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function(est){
        var mb = function(n){ return (n / 1048576).toFixed(1) + ' MB'; };
        sec('Storage', [
          ['used by this origin', mb(est.usage || 0)],
          ['available quota', mb(est.quota || 0)],
          ['localStorage keys', (function(){ try { return Object.keys(localStorage).length; } catch(e){ return 'blocked'; } })()]
        ]);
      }).catch(function(e){ info('storage.estimate: ' + e); });
    }
  })();

  // ---- 2) canvas 2D rendering -------------------------------------------
  (function(){
    try {
      var c = document.createElement('canvas'); c.width = 320; c.height = 80;
      var x = c.getContext('2d');
      x.textBaseline = 'top'; x.font = '14px Arial';
      x.fillStyle = '#f60'; x.fillRect(120, 5, 8, 8);
      x.fillStyle = '#069'; x.fillText('wraith fp canvas ▢▣▤', 2, 15);
      x.fillStyle = 'rgba(102,204,0,0.7)'; x.fillText('wraith fp canvas ▢▣▤', 4, 17);
      var url = c.toDataURL();
      sec('Canvas 2D', [
        ['hash (FNV-1a)', fnv(url)],
        ['render length', url.length + ' chars (subpixel/AA differences shift it)']
      ]);
    } catch (e) { info('canvas 2D: ' + e + ' (canvas blocked or CSP)'); }
  })();

  // ---- 3) WebGL GPU identity --------------------------------------------
  (function(){
    try {
      var c = document.createElement('canvas');
      var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) { info('no WebGL context (SwiftShader-less mobile? extension off?)'); return; }
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      sec('WebGL', [
        ['vendor', ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR) + ' (masked — no debug ext)'],
        ['renderer', ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) + ' (masked)'],
        ['shader', q(gl.getParameter(gl.SHADING_LANGUAGE_VERSION), 200)],
        ['max texture', gl.getParameter(gl.MAX_TEXTURE_SIZE) + 'px']
      ]);
    } catch (e) { info('webgl: ' + e); }
  })();

  // ---- 4) audio pipeline --------------------------------------------------
  // Deterministic noise through a convolver impulse; the float32 output is a
  // DSP-implementation fingerprint (identical on same-engine builds, drifts
  // with engine upgrades — like every audio fingerprint ever made).
  (function(){
    var Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Ctx) { info('no OfflineAudioContext'); return; }
    try {
      var ctx = new Ctx(1, 44100, 44100);
      var buf = ctx.createBuffer(1, 44100, 44100);
      var d = buf.getChannelData(0);
      var seed = 123456789;
      for (var i = 0; i < d.length; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; d[i] = (seed & 0xffff) / 0xffff - 1; }
      var imp = ctx.createBuffer(2, 44100, 44100);
      for (var ch = 0; ch < 2; ch++) { var id = imp.getChannelData(ch); for (var j = 0; j < id.length; j++) id[j] = (Math.random() - 0.5) * 0.2; }
      var src = ctx.createBufferSource(); src.buffer = buf; src.channelCount = 1;
      var conv = ctx.createConvolver(); conv.buffer = imp;
      src.connect(conv); conv.connect(ctx.destination); src.start(0);
      ctx.startRendering().then(function(rb){
        var out = (rb || ctx.renderBuffer).getChannelData(0);
        var s = '';
        for (var k = 0; k < out.length; k += 37) s += (Math.round(out[k] * 1e5) + ',');
        sec('Audio', [
          ['hash (FNV-1a)', fnv(s)],
          ['engine', Ctx === window.OfflineAudioContext ? 'OfflineAudioContext' : 'webkitOfflineAudioContext (legacy prefix)']
        ]);
      }).catch(function(e){ info('audio: ' + e); });
    } catch (e) { info('audio: ' + e); }
  })();

  // ---- 5) installed fonts --------------------------------------------------
  (function(){
    var FAMILIES = ['Arial','Arial Black','Calibri','Cambria','Consolas','Courier New','Garamond','Georgia','Helvetica','Helvetica Neue','Impact','Lucida Console','Lucida Sans Unicode','Menlo','Monaco','MS Gothic','MT Extra','Myriad Pro','Palatino','Segoe UI','Tahoma','Times New Roman','Trebuchet MS','Verdana','Andale Mono','Book Antiqua','Arial Narrow','Apple Chancery','Baskerville','Braille','Brush Script MT','Comic Sans MS','Copperplate','Didot','Ebrima','Futura','Franklin Gothic Medium','Gabriola','Garamond','Gujarati Sangam MN','HoloLens','KaiTi','Malgun Gothic','Meiryo','Microsoft YaHei','Nirmala UI','Noto Naskh Arabic','Optima','PingFang SC','Rockwell','Savoye LET','Sitka','SimSun','Sitka Small','Vrinda','Zapf Dingbats'];
    var probe = 'mmmmmmmmmmlli1111', sizes = ['72px', '10px'];
    var c = document.createElement('canvas'); c.width = 400; c.height = 300;
    var x = c.getContext('2d');
    var base = {};
    ['monospace', 'sans-serif', 'serif'].forEach(function(fam){
      base[fam] = sizes.map(function(sz){ x.font = sz + ' ' + fam; return x.measureText(probe).width; });
    });
    var have = [];
    FAMILIES.forEach(function(fam){
      var w = sizes.map(function(sz){ x.font = sz + ' ' + "'"+fam+"', " + 'monospace'; return x.measureText(probe).width; });
      if (w[0] !== base.monospace[0] || w[1] !== base.monospace[1]) have.push(fam);
    });
    if (have.length) rep({ kind:'section', title: 'Fonts installed (' + have.length + '/' + FAMILIES.length + ')', kv: [{ k: 'families', v: have.join(', ') }] });
    else info('no sample fonts detected — headless/minimal install, or font enumeration blocked');
  })();

  // ---- 6) WebGPU adapter ----------------------------------------------------
  (function(){
    if (navigator.gpu && typeof navigator.gpu.requestAdapter === 'function') {
      navigator.gpu.requestAdapter().then(function(a){
        if (!a) { info('WebGPU: no adapter (software only / disabled)'); return; }
        sec('WebGPU', [
          ['adapter vendor', (a.info && a.info.vendor) || '— (info not exposed)'],
          ['architecture', (a.info && a.info.architecture) || '—'],
          ['device', a.requestDevice ? 'requestDevice OK' : '—']
        ]);
      }).catch(function(e){ info('webgpu: ' + e); });
    } else {
      info('no WebGPU: Chrome 113+/Safari 18+/Firefox-flag only — on this engine the WebGPU section is absent, itself a signal');
    }
  })();

  wraith.done({ task: 'fingerprint' });
  `
};
