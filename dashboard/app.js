// Launch Radar dashboard. Reads window.RADAR (written beside this folder by main.ts) and renders three
// views from the URL hash: the board (#/ with filters in the query), one protocol (#/p/<slug>) and the
// method (#/method), plus the protocols whose token already trades (#/live). No network, no framework.
(function () {
  'use strict';
  var D = window.RADAR;
  var app = document.getElementById('app');
  var tabs = document.getElementById('tabs');
  if (!D) {
    app.textContent = 'data.js did not load: the board has nothing to show.';
    return;
  }
  var rows = D.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var maxValue = rows[0].implied_value_usd;
  var totalValue = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);

  // ---- helpers ----------------------------------------------------------------------------------
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'text') n.textContent = props[k];
      else if (k === 'cls') n.className = props[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), props[k]);
      else if (props[k] !== null && props[k] !== undefined) n.setAttribute(k, props[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function usd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  }
  function pct(n) { return n === null ? 'n/a' : (n > 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function pctClass(n) { return n === null ? 'na' : n > 0.5 ? 'up' : n < -0.5 ? 'down' : 'na'; }
  function age(d) {
    if (d === null) return 'unknown';
    if (d < 60) return d + ' d';
    if (d < 700) return Math.round(d / 30) + ' mo';
    return (d / 365).toFixed(1) + ' y';
  }
  function mult(x) { return '×' + x.toFixed(2); }
  function uniq(list) { return list.filter(function (v, i) { return v && list.indexOf(v) === i; }).sort(); }
  var cats = uniq(rows.map(function (r) { return r.category || 'Uncategorised'; }));
  var chainCount = {};
  rows.forEach(function (r) { r.chains.forEach(function (c) { chainCount[c] = (chainCount[c] || 0) + 1; }); });
  var chains = Object.keys(chainCount).sort(function (a, b) { return chainCount[b] - chainCount[a] || (a < b ? -1 : 1); });

  // ---- routing ----------------------------------------------------------------------------------
  var DEFAULTS = { q: '', cat: '', chain: '', scope: '', conf: '', trend: '', min: '0', sort: 'rank', dir: 'asc' };
  function parseHash() {
    var h = window.location.hash.replace(/^#/, '') || '/';
    var qi = h.indexOf('?');
    var path = qi < 0 ? h : h.slice(0, qi);
    var query = {};
    Object.keys(DEFAULTS).forEach(function (k) { query[k] = DEFAULTS[k]; });
    if (qi >= 0) h.slice(qi + 1).split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (p[0] in DEFAULTS) query[p[0]] = decodeURIComponent((p[1] || '').replace(/\+/g, ' '));
    });
    return { path: path, query: query };
  }
  function queryString(q) {
    var parts = [];
    Object.keys(DEFAULTS).forEach(function (k) { if (q[k] !== DEFAULTS[k]) parts.push(k + '=' + encodeURIComponent(q[k])); });
    return parts.length ? '?' + parts.join('&') : '';
  }
  function setTabs(path) {
    tabs.textContent = '';
    [['/', 'Radar'], ['/live', 'Already trading'], ['/method', 'Method']].forEach(function (t) {
      var on = t[0] === '/' ? (path === '/' || path.indexOf('/p/') === 0) : path === t[0];
      tabs.appendChild(el('a', { href: '#' + t[0], text: t[1], 'aria-current': on ? 'page' : null }));
    });
  }
  function route() {
    var r = parseHash();
    setTabs(r.path);
    app.textContent = '';
    if (r.path.indexOf('/p/') === 0 && bySlug[r.path.slice(3)]) detailView(bySlug[r.path.slice(3)]);
    else if (r.path === '/live') liveView();
    else if (r.path === '/method') methodView();
    else boardView(r.query);
  }

  // ---- board ------------------------------------------------------------------------------------
  var COLS = [
    ['rank', '#', 'num'], ['name', 'Protocol', ''], ['category', 'Category', ''], ['tvl_usd', 'TVL', 'num'],
    ['change_7d', '7d TVL', 'num'], ['age_days', 'No token for', 'num'], ['implied_value_usd', 'Implied value', 'num'], ['confidence', 'Confidence', ''],
  ];
  var CONF_RANK = { high: 3, medium: 2, low: 1 };
  function keep(r, q) {
    if (q.q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q.q.toLowerCase()) < 0) return false;
    if (q.cat && (r.category || 'Uncategorised') !== q.cat) return false;
    if (q.chain && r.chains.indexOf(q.chain) < 0) return false;
    if (q.scope === 'watch' && !r.on_watchlist) return false;
    if (q.scope === 'below' && r.on_watchlist) return false;
    if (q.conf && r.confidence !== q.conf) return false;
    if (q.trend === 'up' && !(r.change_7d !== null && r.change_7d > 0)) return false;
    if (q.trend === 'down' && !(r.change_7d !== null && r.change_7d < 0)) return false;
    if (r.tvl_usd < Number(q.min)) return false;
    return true;
  }
  function sortRows(list, q) {
    var k = q.sort, d = q.dir === 'asc' ? 1 : -1;
    return list.slice().sort(function (a, b) {
      var x = a[k], y = b[k];
      if (k === 'confidence') { x = CONF_RANK[x]; y = CONF_RANK[y]; }
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      if (typeof x === 'string') return d * (x < y ? -1 : x > y ? 1 : 0);
      return d * (x - y) || a.rank - b.rank;
    });
  }
  function select(label, key, options, value, onchange) {
    var s = el('select', { 'aria-label': label, onchange: onchange }, options.map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
    s.value = value;
    return el('label', null, [label, s]);
  }

  function boardView(q) {
    var watchCovered = rows.filter(function (r) { return r.on_watchlist; }).length;
    app.appendChild(el('div', { cls: 'stats' }, [
      stat(rows.length, 'protocols ranked, all with no token recorded'),
      stat(watchCovered + ' / ' + D.watchlist_size, 'of the snapshot watchlist covered'),
      stat(usd(totalValue), 'summed implied value of the board'),
      stat(D.live_total, 'protocols with a trading token, set aside (see Already trading)'),
    ]));
    var qIn = el('input', { type: 'search', value: q.q, placeholder: 'name, slug or category', 'aria-label': 'Search', oninput: function () { q.q = qIn.value; apply(); } });
    var minOpts = [['0', 'any'], ['5000000', '≥ $5M'], ['25000000', '≥ $25M'], ['50000000', '≥ $50M'], ['100000000', '≥ $100M'], ['500000000', '≥ $500M']];
    var bar = el('div', { cls: 'filters', role: 'search' }, [
      el('label', null, ['Search', qIn]),
      select('Category', 'cat', [['', 'all']].concat(cats.map(function (c) { return [c, c]; })), q.cat, function (e) { q.cat = e.target.value; apply(); }),
      select('Chain', 'chain', [['', 'all']].concat(chains.slice(0, 40).map(function (c) { return [c, c + ' (' + chainCount[c] + ')']; })), q.chain, function (e) { q.chain = e.target.value; apply(); }),
      select('Scope', 'scope', [['', 'all rows'], ['watch', 'watchlist (≥ $50M)'], ['below', 'below the floor']], q.scope, function (e) { q.scope = e.target.value; apply(); }),
      select('Confidence', 'conf', [['', 'any'], ['high', 'high'], ['medium', 'medium'], ['low', 'low']], q.conf, function (e) { q.conf = e.target.value; apply(); }),
      select('7d TVL', 'trend', [['', 'any'], ['up', 'growing'], ['down', 'shrinking']], q.trend, function (e) { q.trend = e.target.value; apply(); }),
      select('Min TVL', 'min', minOpts, q.min, function (e) { q.min = e.target.value; apply(); }),
      el('button', { cls: 'btn', type: 'button', text: 'Reset', onclick: function () { window.location.hash = '#/'; } }),
    ]);
    app.appendChild(bar);
    var count = el('p', { cls: 'count', role: 'status' });
    app.appendChild(count);
    var wrap = el('div', { cls: 'tablewrap' });
    app.appendChild(wrap);

    function apply() {
      history.replaceState(null, '', '#/' + queryString(q));
      draw();
    }
    function draw() {
      var list = sortRows(rows.filter(function (r) { return keep(r, q); }), q);
      count.textContent = 'Showing ' + list.length + ' of ' + rows.length + ' protocols, sorted by ' + colName(q.sort) + (q.dir === 'asc' ? ' ascending' : ' descending') + '. Click a row for its value build-up and farm plan.';
      wrap.textContent = '';
      if (!list.length) { wrap.appendChild(el('p', { cls: 'empty', text: 'No protocol matches these filters. Reset them or widen the minimum TVL.' })); return; }
      var head = el('tr', null, COLS.map(function (c) {
        var th = el('th', { scope: 'col', cls: c[2], 'aria-sort': q.sort === c[0] ? (q.dir === 'asc' ? 'ascending' : 'descending') : null });
        th.appendChild(el('button', {
          type: 'button', text: c[1] + (q.sort === c[0] ? (q.dir === 'asc' ? ' ▲' : ' ▼') : ''),
          onclick: function () {
            if (q.sort === c[0]) q.dir = q.dir === 'asc' ? 'desc' : 'asc';
            else { q.sort = c[0]; q.dir = c[0] === 'name' || c[0] === 'category' || c[0] === 'rank' ? 'asc' : 'desc'; }
            apply();
          },
        }));
        return th;
      }));
      var body = el('tbody', null, list.slice(0, 250).map(function (r) {
        var tr = el('tr', { onclick: function () { window.location.hash = '#/p/' + r.slug; } }, [
          el('td', { cls: 'num', text: String(r.rank) }),
          el('td', { cls: 'name' }, [el('a', { href: '#/p/' + r.slug, text: r.name }), el('span', { cls: 'tag' + (r.on_watchlist ? ' w' : ''), text: r.on_watchlist ? 'watchlist' : 'below floor' })]),
          el('td', { text: r.category || 'Uncategorised' }),
          el('td', { cls: 'num', text: usd(r.tvl_usd) }),
          el('td', { cls: 'num ' + pctClass(r.change_7d), text: pct(r.change_7d) }),
          el('td', { cls: 'num', text: age(r.age_days) }),
          el('td', { cls: 'num' }, [usd(r.implied_value_usd), el('span', { cls: 'bar' }, [el('i', { style: 'width:' + Math.max(2, Math.round(100 * Math.sqrt(r.implied_value_usd / maxValue))) + '%' })])]),
          el('td', null, [el('span', { cls: 'conf ' + r.confidence, text: r.confidence })]),
        ]);
        return tr;
      }));
      wrap.appendChild(el('table', null, [el('caption', { cls: 'count', text: 'Pre-token protocols ranked by implied value' }), el('thead', null, [head]), body]));
    }
    draw();
  }
  function colName(k) { for (var i = 0; i < COLS.length; i++) if (COLS[i][0] === k) return COLS[i][1].toLowerCase(); return k; }
  function stat(value, label) { return el('div', { cls: 'stat' }, [el('b', { text: String(value) }), el('span', { text: label })]); }

  // ---- one protocol -----------------------------------------------------------------------------
  function detailView(r) {
    app.appendChild(el('p', { cls: 'crumb' }, [el('a', { href: '#/', text: '← back to the board' })]));
    var d = el('div', { cls: 'detail' });
    app.appendChild(d);
    d.appendChild(el('div', { cls: 'card hero' }, [
      el('div', null, [
        el('h2', { text: '#' + r.rank + '  ' + r.name }),
        el('div', { cls: 'chips' }, [
          chip(r.category || 'Uncategorised'), chip(r.on_watchlist ? 'on the watchlist' : 'below the $50M floor'), chip('TVL ' + usd(r.tvl_usd)),
          chip('7d ' + pct(r.change_7d)), chip('no token for ' + age(r.age_days)), chip(r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ': ' + r.chains.slice(0, 4).join(', ') + (r.chains.length > 4 ? '…' : '')),
        ]),
      ]),
      el('div', { cls: 'big' }, [usd(r.implied_value_usd), el('small', { text: 'implied value, ' + r.confidence + ' confidence' })]),
    ]));

    var stages = [
      ['Total value locked', null, r.tvl_usd, 'TVL as DefiLlama records it'],
      ['Peer multiple', r.multiple, null, r.peers + ' peer' + (r.peers === 1 ? '' : 's') + ' in ' + (r.category || 'Uncategorised')],
      ['Seven-day growth', r.growth_mult, null, pct(r.change_7d) + ' TVL in 7 days'],
      ['Time without a token', r.tenure_mult, null, age(r.age_days) + ' tracked'],
      ['Chain reach', r.reach_mult, null, r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's')],
    ];
    var run = r.tvl_usd, vals = [run];
    stages.slice(1).forEach(function (s) { run = run * s[1]; vals.push(run); });
    vals.push(r.implied_value_usd);
    var top = Math.max.apply(null, vals);
    var card = el('div', { cls: 'card' }, [el('h3', { text: 'Value build-up' })]);
    var build = el('div', { cls: 'build' });
    stages.forEach(function (s, i) {
      build.appendChild(el('div', { cls: 'step' }, [
        el('span', null, [s[1] === null ? s[0] : mult(s[1]) + '  ' + s[0], el('br'), el('em', { text: s[3] })]),
        el('span', { cls: 'track' }, [el('i', { style: 'width:' + Math.max(1, Math.round(100 * vals[i] / top)) + '%' })]),
        el('b', { text: usd(vals[i]) }),
      ]));
    });
    build.appendChild(el('div', { cls: 'step final' }, [
      el('span', null, ['= Implied value', el('br'), el('em', { text: 'rounded to whole dollars' })]),
      el('span', { cls: 'track' }, [el('i', { style: 'width:' + Math.max(1, Math.round(100 * r.implied_value_usd / top)) + '%' })]),
      el('b', { text: usd(r.implied_value_usd) }),
    ]));
    card.appendChild(build);
    var peers = D.live.filter(function (p) { return (p.category || 'Uncategorised') === (r.category || 'Uncategorised'); }).slice(0, 4);
    card.appendChild(el('p', { cls: 'note', text: peers.length
      ? 'Peers whose token already trades, market cap over TVL: ' + peers.map(function (p) { return p.name + ' ' + p.ratio.toFixed(2); }).join(', ') + '. The model uses the category median (' + r.peers + ' peer' + (r.peers === 1 ? '' : 's') + '), pulled toward the all-category median of ' + D.global_ratio.toFixed(2) + ' when peers are few.'
      : 'None of the 40 largest trading-token protocols shares this category' + (r.peers ? ' (' + r.peers + ' smaller peer' + (r.peers === 1 ? ' exists' : 's exist') + ')' : ' and no smaller peer exists') + ', so the multiple leans on the all-category median of ' + D.global_ratio.toFixed(2) + '. Treat the value as a rough size, not a price.' }));
    d.appendChild(card);

    var plan = el('div', { cls: 'card' }, [el('h3', { text: 'How to farm it' })]);
    plan.appendChild(el('div', { cls: 'plan-sum' }, [
      sum('~' + (r.farm_cost_usd >= 10 ? '$' + Math.round(r.farm_cost_usd) : '$' + r.farm_cost_usd.toFixed(2)), 'gas, whole plan'), sum(r.farm_hours + ' h', 'your time'), sum(r.farm_weeks + ' wk', 'horizon'), sum(r.farm_chain, 'cheapest chain'),
    ]));
    plan.appendChild(el('ol', { cls: 'plan' }, r.farm_steps.map(function (s) { return el('li', { text: s }); })));
    d.appendChild(plan);

    var i = rows.indexOf(r);
    var pager = el('div', { cls: 'pager' }, [
      i > 0 ? el('a', { href: '#/p/' + rows[i - 1].slug, text: '← #' + rows[i - 1].rank + ' ' + rows[i - 1].name }) : el('span'),
      i < rows.length - 1 ? el('a', { href: '#/p/' + rows[i + 1].slug, text: '#' + rows[i + 1].rank + ' ' + rows[i + 1].name + ' →' }) : el('span'),
    ]);
    app.appendChild(pager);
  }
  function chip(t) { return el('span', { cls: 'chip', text: t }); }
  function sum(b, label) { return el('div', null, [el('b', { text: b }), label]); }

  // ---- protocols that already trade --------------------------------------------------------------
  function liveView() {
    app.appendChild(el('h2', { text: 'Token already trades: set aside, not ranked' }));
    app.appendChild(el('p', { cls: 'note', text: D.live_total + ' of the ' + D.protocols_total + ' protocols record a token; they are not launches to come, so they stay off the board and instead price it: each category\'s median market cap over TVL below sets the peer multiple. The ' + D.live.length + ' largest by TVL are listed. A further ' + D.set_aside.derivative + ' pre-token entries are bridges, staking or exchange products and wrapped or versioned forks, also set aside.' }));
    var head = el('tr', null, [['Protocol', ''], ['Category', ''], ['Symbol', ''], ['TVL', 'num'], ['Market cap', 'num'], ['Cap / TVL', 'num']].map(function (c) { return el('th', { scope: 'col', cls: c[1], text: c[0] }); }));
    var body = el('tbody', null, D.live.map(function (p) {
      return el('tr', null, [el('td', { text: p.name }), el('td', { text: p.category || 'Uncategorised' }), el('td', { text: p.symbol || 'n/a' }), el('td', { cls: 'num', text: usd(p.tvl_usd) }), el('td', { cls: 'num', text: usd(p.mcap_usd) }), el('td', { cls: 'num', text: p.ratio.toFixed(2) })]);
    }));
    app.appendChild(el('div', { cls: 'tablewrap' }, [el('table', null, [el('thead', null, [head]), body])]));
  }

  // ---- method -----------------------------------------------------------------------------------
  function methodView() {
    var c = D.constants;
    var m = el('div', { cls: 'card method' });
    m.appendChild(el('h2', { text: 'How the implied value is built' }));
    m.appendChild(el('p', { text: 'Every number comes from the snapshot DefiLlama data of ' + D.as_of + ' (' + D.protocols_total + ' protocols), not from a list of names. A protocol is ranked when it records no token (no CoinGecko id, no symbol, no market cap) and is not a bridge, liquid-staking, exchange or wrapped product or a versioned fork. The watchlist of ' + D.watchlist_size + ' is always covered; the other rows are the largest pre-token protocols below its $50M floor.' }));
    m.appendChild(el('div', { cls: 'formula', text: 'implied value = TVL × peer multiple × growth × tenure × reach' }));
    m.appendChild(el('ul', null, [
      el('li', null, [el('b', { text: 'Peer multiple. ' }), 'The median market cap over TVL of protocols in the same category whose token already trades, shrunk in log space toward the all-category median of ' + D.global_ratio.toFixed(2) + ' (' + D.global_peers + ' peers) with weight ' + c.shrink_k + ', so a category with one outlier peer does not set the price.']),
      el('li', null, [el('b', { text: 'Growth. ' }), '1 + ' + c.growth_span + ' × tanh(7d change / ' + c.growth_scale + '): between ' + (1 - c.growth_span) + ' and ' + (1 + c.growth_span) + '; 1 when the change is not reported.']),
      el('li', null, [el('b', { text: 'Tenure. ' }), 'From ' + c.tenure_min + ' to ' + c.tenure_max + ' on a log curve of days since DefiLlama listed it, full at ' + c.tenure_full_days + ' days; ' + c.tenure_min + ' when the listing date is missing. Time without a token is read as stored-up user demand.']),
      el('li', null, [el('b', { text: 'Reach. ' }), '+' + (c.reach_step * 100) + '% per extra chain, up to ' + c.reach_cap_chains + ' chains: more chains mean more eligible wallets.']),
      el('li', null, [el('b', { text: 'Confidence. ' }), 'high with at least 8 peers and both growth and age known, medium with at least 4 peers, otherwise low.']),
    ]));
    m.appendChild(el('p', { cls: 'note', text: 'What it is not: a forecast that a token will launch, or when. It asks what a token could be worth if the protocol\'s record stayed as it is.' }));
    app.appendChild(m);
    var head = el('tr', null, [['Category', ''], ['Peers', 'num'], ['Median cap/TVL', 'num'], ['Used', 'num']].map(function (x) { return el('th', { scope: 'col', cls: x[1], text: x[0] }); }));
    var body = el('tbody', null, D.multiples.slice(0, 14).map(function (x) {
      return el('tr', null, [el('td', { text: x.category }), el('td', { cls: 'num', text: String(x.peers) }), el('td', { cls: 'num', text: x.median_ratio === null ? 'n/a' : x.median_ratio.toFixed(2) }), el('td', { cls: 'num', text: x.used_ratio.toFixed(2) })]);
    }));
    app.appendChild(el('h2', { text: 'Peer multiples by category' }));
    app.appendChild(el('div', { cls: 'tablewrap' }, [el('table', null, [el('thead', null, [head]), body])]));
  }

  document.getElementById('sub').textContent = 'Snapshot of ' + D.as_of + ': ' + rows.length + ' protocols that record no token, ranked by what a launch could be worth, each with a farm plan. Model ' + D.model + '.';
  window.addEventListener('hashchange', route);
  route();
  app.removeAttribute('aria-busy');
})();
