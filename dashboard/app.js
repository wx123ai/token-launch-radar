// Token Radar's plain dashboard. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a filterable table, a per-protocol detail view with the model's
// own inputs and the protocol's farm plan, and the live-token peers that price the model.
// No network: every byte it shows is in data.js.
//
// The page carries the model twice over: it recomputes each row's implied value from the
// snapshot figures and the category benchmarks, and it regenerates each farm plan from the same
// rules main.ts uses. The detail view says whether the recomputation matches the board, so the
// page's code and the board's data are visibly the same arithmetic.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var MODEL = DATA.model;
  var state = { q: '', category: 'all', chain: 'all', watchlistOnly: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return 'x' + n.toFixed(4); }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // ---- the model, as the page recomputes it ---------------------------------
  var BENCH = {};
  DATA.benchmarks.forEach(function (b) { BENCH[b.category] = b; });

  function benchmarkOf(row) {
    var entry = BENCH[row.category || 'Other'];
    if (!entry) return { multiple: DATA.global_benchmark, peers: 0 };
    return { multiple: entry.multiple, peers: entry.peers };
  }
  function impliedOf(row) {
    var bench = benchmarkOf(row).multiple;
    var growth = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * MODEL.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? MODEL.unknown_age_days : row.age_days;
    var maturity = MODEL.maturity_floor + (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
    var breadth = 1 + MODEL.breadth_step * Math.min(Math.max((row.chains || []).length - 1, 0), MODEL.breadth_max_chains);
    return {
      implied: Math.max(1, Math.round(row.tvl_usd * bench * growthMult * maturity * breadth)),
      benchmark: bench, growthMult: growthMult, maturityMult: maturity, breadthMult: breadth
    };
  }

  // ---- the farm plan, same rules as main.ts ----------------------------------
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function gasFor(chain) {
    var c = (chain || '').toLowerCase();
    if (c === 'ethereum') return 6;
    if (c === 'bitcoin') return 2;
    return 1;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' as collateral and keep the position open.';
    if (c.indexOf('dex') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s highest-TVL vault on " + chain + ' and keep the shares.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s basis vault on " + chain + ' and keep the position open.';
    if (c.indexOf('payment') >= 0) return 'Route $' + capital + ' of payments through ' + name + ' on ' + chain + ' and keep the receipts.';
    if (c.indexOf('governance') >= 0) return 'Lock $' + capital + " in " + name + "'s incentives program on " + chain + ' and vote once.';
    if (c.indexOf('chain') >= 0) return 'Use ' + name + "'s native app on " + chain + ' with $' + capital + ' of USDC and keep the position open.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function secondActionFor(p, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Borrow a small amount against the position on ' + name + ' and repay it within the week.';
    if (c.indexOf('dex') >= 0) return 'Swap a small amount in ' + name + "'s main pool on " + chain + ' in the opposite direction.';
    if (c.indexOf('yield') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Move a small part of the deposit into a second ' + name + ' vault on ' + chain + '.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Close the hedge on ' + name + ' and open a fresh one half the size.';
    if (c.indexOf('prediction') >= 0) return 'Settle the first position on ' + name + ' and place one more on a different market.';
    if (c.indexOf('governance') >= 0) return 'Vote on a second proposal in ' + name + "'s incentives program.";
    if (c.indexOf('rwa') >= 0 || c.indexOf('stable') >= 0) return 'Redeem a small part of the position on ' + name + ' and deposit it again.';
    return 'Make a second, different action in ' + name + ' on ' + chain + ', such as a swap, a borrow or a vote.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasFor(chain);
    var secondChain = p.chains && p.chains.length > 1 ? p.chains[1] : null;
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'no cost to set up, under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: secondChain === null ? secondActionFor(p, chain) : 'Repeat the same position on ' + secondChain + ' through ' + p.name + ', so the wallet is active on two chains.', cost: 'about $' + gas + ' of gas', time: '10 minutes' },
      { text: 'Do one qualifying action each week, such as a deposit, a borrow, a swap or a vote, and note the date.', cost: 'about $' + gas + ' of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page from its official site and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction hash in a farm log so you can repeat the position or unwind it later.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // ---- state in the hash ------------------------------------------------------
  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watchlist') === '1') state.watchlistOnly = true;
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('tab') === 'live') state.tab = 'live';
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlistOnly) params.set('watchlist', '1');
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.tab === 'live') params.set('tab', 'live');
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // ---- filtering and sorting ---------------------------------------------------
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.watchlistOnly && !r.watchlist) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // ---- static sections ---------------------------------------------------------
  function fillStatic() {
    document.getElementById('top-meta').textContent = '';
    var meta = document.getElementById('top-meta');
    meta.appendChild(el('span', { text: 'Snapshot ' + DATA.as_of }));
    meta.appendChild(el('span', { text: 'DefiLlama protocol index' }));
    meta.appendChild(el('span', { text: DATA.model_version + ' model' }));

    var facts = document.getElementById('facts');
    facts.appendChild(el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })));
    facts.appendChild(el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })));
    facts.appendChild(el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })));
    facts.appendChild(el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) })));

    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var catSel = document.getElementById('category');
    categories.forEach(function (c) {
      catSel.appendChild(el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }));
    });
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var chainSel = document.getElementById('chain');
    chains.forEach(function (c) {
      chainSel.appendChild(el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }));
    });

    document.getElementById('formula').textContent =
      'implied = round( tvl_usd x benchmark(category) x (1 + clamp(change_7d, ' + MODEL.growth_floor + ', ' + MODEL.growth_cap + ') / 100 x ' + MODEL.growth_weight + ') x (' + MODEL.maturity_floor + ' + min(age_days, ' + MODEL.maturity_days + ') / ' + MODEL.maturity_days + ' x ' + MODEL.maturity_range + ') x (1 + ' + MODEL.breadth_step + ' x min(chains - 1, ' + MODEL.breadth_max_chains + ')) )';
    document.getElementById('model-note').textContent =
      'The benchmark is the market talking: each category is priced by the live-token protocols of the same kind in this very snapshot. The global median is x' + DATA.global_benchmark.toFixed(3) + '. The early radar is every rankable pre-token protocol, on the watchlist or below its floor, and the live-token protocols are set aside with their market caps shown. Age is the time since first listing; an unlisted age uses ' + MODEL.unknown_age_days + ' days.';

    var benchBody = document.getElementById('bench-body');
    DATA.benchmarks.forEach(function (b) {
      var peers = b.peers >= MODEL.benchmark_min_peers ? String(b.peers) : b.peers + ' — uses global';
      benchBody.appendChild(el('tr', null,
        el('td', { text: b.category }),
        el('td', { class: 'num', text: 'x' + b.multiple.toFixed(3) }),
        el('td', { class: 'num', text: peers })
      ));
    });
  }

  // ---- board and live tables ---------------------------------------------------
  function boardTable() {
    var list = sortedRows(filteredRows());
    var tbody = document.getElementById('board-body');
    tbody.textContent = '';
    var max = 1;
    DATA.rows.forEach(function (r) { if (r.implied_value_usd > max) max = r.implied_value_usd; });
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-slug': r.slug,
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: r.slug })
        )),
        el('td', { text: r.category || 'Other' }),
        el('td', { text: (r.chains || []).slice(0, 2).join(', ') || '—' }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: r.watchlist ? 'badge watch' : 'badge early', text: r.watchlist ? 'Watchlist' : 'Early' }))
      );
      tbody.appendChild(tr);
    });
    document.getElementById('empty').hidden = list.length > 0;
    document.getElementById('board-table').style.display = list.length > 0 ? '' : 'none';
    document.getElementById('count').textContent = list.length + ' of ' + DATA.board_size + ' rows shown';
  }

  function liveTable() {
    var tbody = document.getElementById('live-body');
    if (tbody.children.length > 0) return;
    DATA.live.forEach(function (r) {
      var ratio = (r.mcap_usd !== null && r.tvl_usd > 0) ? (r.mcap_usd / r.tvl_usd) : null;
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: r.category || 'Other' }))),
        el('td', { text: r.category || 'Other' }),
        el('td', { text: (r.chains || []).slice(0, 2).join(', ') || '—' }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: ratio === null ? 'n/a' : 'x' + ratio.toFixed(2) })
      ));
    });
  }

  // ---- detail dialog -----------------------------------------------------------
  var dialog = document.getElementById('detail');
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) row = r; });
    if (!row) return;
    state.selected = slug;
    writeHash();
    var check = impliedOf(row);
    var matches = check.implied === row.implied_value_usd;
    var bench = benchmarkOf(row);
    dialog.textContent = '';
    var wrap = el('div', { class: 'detail-in' });
    wrap.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'badge ' + (row.watchlist ? 'watch' : 'early'), text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' · ' + (row.watchlist ? 'Watchlist' : 'Early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + ((row.chains || []).join(', ') || 'an unnamed chain') + ' · records no token' })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    var eq = el('div', { class: 'equation' });
    eq.appendChild(el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })));
    eq.appendChild(el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })));
    eq.appendChild(el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })));
    eq.appendChild(el('div', null, el('span', { text: 'Category benchmark' }), el('b', { class: 'num', text: 'x' + bench.multiple.toFixed(3) + (bench.peers >= MODEL.benchmark_min_peers ? ' (' + bench.peers + ' live peers)' : ' (global median)') })));
    eq.appendChild(el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: fmtMult(row.growth_multiplier) })));
    eq.appendChild(el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: fmtMult(row.maturity_multiplier) })));
    eq.appendChild(el('div', null, el('span', { text: 'Breadth multiplier' }), el('b', { class: 'num', text: fmtMult(row.breadth_multiplier) })));
    eq.appendChild(el('div', null, el('span', { text: 'Chains' }), el('b', { class: 'num', text: String((row.chains || []).length) })));
    eq.appendChild(el('div', { class: 'wide' }, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })));
    wrap.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Implied value' }), eq,
      el('p', { class: 'verify' + (matches ? '' : ' bad'), text: matches
        ? 'The page recomputes this row as ' + fmtUsd(check.implied) + ' — the same number the board carries. Model ' + DATA.model_version + '.'
        : 'The page recomputes this row as ' + fmtUsd(check.implied) + ', which differs from the board: the data would be stale.' }),
      el('p', { class: 'sub', text: 'This is an estimate, not a price. It does not predict whether or when a token is issued.' })
    ));
    var steps = farmSteps(row);
    var ol = el('ol', { class: 'steps' });
    steps.forEach(function (s) {
      var at = s.indexOf(' Cost: ');
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : '';
      ol.appendChild(el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail })));
    });
    wrap.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Farm plan — 7 steps' }), ol,
      el('p', { class: 'sub', text: 'Derived from this protocol’s category, chains, TVL and age. Check the protocol’s own pages before you move funds, and never pay to claim an airdrop.' })
    ));
    dialog.appendChild(wrap);
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  // ---- wiring ------------------------------------------------------------------
  function setTab(tab) {
    state.tab = tab;
    document.getElementById('tab-pre').setAttribute('aria-selected', tab === 'pre-token' ? 'true' : 'false');
    document.getElementById('tab-live').setAttribute('aria-selected', tab === 'live' ? 'true' : 'false');
    document.getElementById('board-panel').hidden = tab !== 'pre-token';
    document.getElementById('live-panel').hidden = tab !== 'live';
    document.getElementById('model-panel').hidden = tab !== 'live' ? false : true;
    if (tab === 'live') liveTable();
    writeHash();
    render();
  }

  function render() {
    var q = document.getElementById('q');
    if (q.value !== state.q) q.value = state.q;
    document.getElementById('category').value = state.category;
    document.getElementById('chain').value = state.chain;
    document.getElementById('watchlist-only').checked = state.watchlistOnly;
    document.getElementById('sort').value = state.sort;
    if (state.tab === 'pre-token') boardTable();
    else document.getElementById('count').textContent = DATA.live.length + ' live-token protocols';
  }

  function setSort(key) {
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
    writeHash();
    render();
  }

  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; writeHash(); render(); });
  document.getElementById('category').addEventListener('change', function (e) { state.category = e.target.value; writeHash(); render(); });
  document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; writeHash(); render(); });
  document.getElementById('watchlist-only').addEventListener('change', function (e) { state.watchlistOnly = e.target.checked; writeHash(); render(); });
  document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; state.dir = state.sort === 'name' ? 1 : -1; writeHash(); render(); });
  document.getElementById('tab-pre').addEventListener('click', function () { setTab('pre-token'); });
  document.getElementById('tab-live').addEventListener('click', function () { setTab('live'); });
  document.getElementById('clear-filters').addEventListener('click', function () {
    state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlistOnly = false; writeHash(); render();
  });
  Array.prototype.forEach.call(document.querySelectorAll('th[data-sort]'), function (th) {
    th.style.cursor = 'pointer';
    th.addEventListener('click', function () { setSort(th.getAttribute('data-sort')); });
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });

  readHash();
  fillStatic();
  if (state.tab === 'live') {
    document.getElementById('tab-pre').setAttribute('aria-selected', 'false');
    document.getElementById('tab-live').setAttribute('aria-selected', 'true');
    document.getElementById('board-panel').hidden = true;
    document.getElementById('live-panel').hidden = false;
    document.getElementById('model-panel').hidden = true;
    liveTable();
  }
  render();
  if (state.selected) openDetail(state.selected);

  // Test hook: the page's own model, exposed so a check can recompute a row and compare it
  // with the board. Not part of the page's behaviour.
  window.__RADAR_TEST__ = { farmSteps: farmSteps, impliedOf: impliedOf, benchmarkOf: benchmarkOf };
})();
