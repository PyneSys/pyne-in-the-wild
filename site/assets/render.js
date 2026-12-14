/* Pyne in the Wild — shared row renderer (single source of truth).

   The script-table row + detail HTML is produced here and used both by app.js in
   the browser (hydration) and by tools/prerender.mjs at build time (static
   pages). Given the report data D, create(D) returns the formatters and the row
   renderer bound to it; the HTML strings are byte-identical in both environments,
   so hydration adopts the prerendered rows without a re-render or a flash.

   Loads as a plain <script> in the browser (defines window.WildRender) and as a
   CommonJS module under Node (module.exports); no build step or bundler. */
(function () {
  'use strict';

  // Script names, authors, licenses, symbols, failure reasons and the source link
  // are TradingView's text, not ours, and every one of them lands in the page as
  // markup. They are escaped here, in the one renderer the browser and
  // tools/prerender.mjs both run, so the static and the hydrated HTML escape
  // identically and neither can be talked into executing a crafted title.
  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

  // The only shape the manifest's source link may take. Anything else — a
  // javascript: URL smuggled in through the feed — drops the link entirely
  // rather than rendering an href nobody vetted.
  const TV_SCRIPT_URL = /^https:\/\/(?:www\.)?tradingview\.com\/script\/[\w-]+\/?$/;
  const isTvScriptUrl = (u) => TV_SCRIPT_URL.test(String(u == null ? '' : u));
  const tvScriptUrl = (u) => (isTvScriptUrl(u) ? esc(u) : '');

  // A TradingView timeframe string for display: minutes as "30 min", and the
  // letter resolutions with their implicit multiplier spelled out ("D" -> "1D").
  const tfText = (tf) => {
    const t = String(tf == null ? '' : tf);
    if (/^\d+$/.test(t)) return `${t} min`;
    return /^[DWM]$/.test(t) ? `1${t}` : t;
  };

  // Every script has its own static page at /scripts/<slug> (tools/prerender.mjs).
  // The slug is the name made URL-safe plus TradingView's short script id, which is
  // stable across renames and unique where two scripts share a name. A script with
  // no usable source link falls back to its source hash, which is unique too.
  const ORIGIN = 'https://wild.pynesys.io';
  const TV_SCRIPT_ID = /\/script\/([\w-]+)\/?$/;
  function scriptSlug(s) {
    const name = String(s.name == null ? '' : s.name)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/, '');
    const m = isTvScriptUrl(s.tv_url) ? TV_SCRIPT_ID.exec(s.tv_url) : null;
    const key = m ? m[1] : String(s.sha256 || '').slice(0, 12);
    return name ? `${name}-${key}` : key;
  }
  // Root-relative for links, so the same href works from the root page, from
  // /scripts/page-N and from a script page itself, and on a preview deploy too;
  // absolute for canonical, og:url, JSON-LD and the sitemap.
  const scriptPath = (s) => `/scripts/${scriptSlug(s)}`;
  const scriptUrl = (s) => `${ORIGIN}${scriptPath(s)}`;

  function create(D) {
    const fmt = (n) => n.toLocaleString('en-US');
    const pct = (x, digits = 2) => {
      let s = (x * 100).toFixed(digits);
      if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
      return s + '%';
    };

    const badge = {
      verified: ['status-verified', 'Verified'],
      divergent: ['status-divergent', 'Divergent'],
      repaint: ['status-repaint', 'Lookahead'],
      data_limited: ['status-data_limited', 'Data-limited'],
      tv_bug: ['status-tv_bug', 'TradingView bug'],
      runs: ['status-runs', 'Runs'],
      failed: ['status-failed', 'Failed'],
    };

    const statusDesc = {
      verified: "Verified: the output matched TradingView's reference bar by bar and trade by trade.",
      divergent: "Divergent: compared with TradingView's reference, but the output differs beyond tolerance. Shown as measured, not rounded up to verified.",
      repaint: "Lookahead (measured): the script's output depends on data its bars could not have had. With TradingView's future leaks restored its output changes (or TradingView's output leads it by a whole higher-timeframe period), so its TradingView reference is a lookahead result too. Kept out of the accuracy score; the entry shows what was measured.",
      data_limited: "Data-limited: the script needs a data source this comparison does not have (tick-level order flow via request.footprint). It runs with the missing feed as na, so it cannot match TradingView here. Excluded from the accuracy score.",
      tv_bug: "TradingView bug (measured): TradingView skips a line of this script that PyneCore runs, a write to an array, map, matrix or object that TradingView wrongly takes for unused. Run without that line, PyneCore's output equals TradingView's exactly. Excluded from the accuracy score.",
      runs: 'Runs: compiled and ran on real market data without errors, but there was no comparable TradingView reference to check it against.',
      failed: 'Failed: the script did not compile or run.',
    };

    // Numerical fidelity: not WHETHER the outputs agree but HOW CLOSELY, on the
    // only scale a double has. "Matches TradingView" is a claim people are
    // entitled to disbelieve; "27,613 bars, the same double every time" is one
    // they can check.
    // It is the top of the Verified rung, not a second dimension — a tier is only
    // ever measured for a script that already matched — so it rides under the
    // status badge in the same cell instead of in a column of its own.
    // Only the two tiers that SAY something beyond the status badge. A script that
    // merely agrees within the published band gets no tier line: "it matches within
    // tolerance" is exactly what the Verified status already means, and repeating
    // it under the badge would be noise dressed as information.
    const fidelity = {
      exact: ['fid-exact', 'bit-exact'],
      libm: ['fid-libm', 'libm'],
    };

    const fidelityDesc = {
      exact:
        'Bit-exact: on every compared bar PyneCore produced the same IEEE-754 double ' +
        'as TradingView, all 64 bits of it.',
      libm:
        'libm: the values differ only in the last bits of the mantissa, and the ' +
        'script calls a transcendental function (log, exp, pow or a trig function). ' +
        'IEEE-754 requires + - * / and sqrt to be correctly rounded but says nothing ' +
        'about these, so CPython\'s C library and TradingView\'s JVM can both be ' +
        'correct and still end up a few representable values apart.',
    };

    // The worst gap between a PyneCore and a TradingView plotted value, in the form
    // a reader can hold. Relative error where it is defined (reference above the
    // series noise floor); on a one-sided near-zero bar — a 0/1 flag TradingView
    // plots as 0 where PyneCore plots a full unit — the relative form is undefined,
    // so the absolute gap is named instead. Never the lattice distance, which on
    // such a bar walks the whole exponent range and reads as ~4.6e18 doubles.
    const SUP = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
      '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
    const sci = (x) => {
      const [m, e] = x.toExponential(1).split('e');
      return `${m} × 10${String(Number(e)).replace(/[-\d]/g, (c) => SUP[c])}`;
    };
    const worstGap = (s) => {
      if (!s.plot) return null;
      const mr = s.plot.max_rel;
      if (mr != null && mr > 0) {
        const sig = Math.max(0, Math.floor(-Math.log10(mr)));
        if (sig === 0) return { text: 'a different value', detail: 'on at least one bar' };
        return { text: `${sci(mr)} relative`, detail: `~${sig} significant figures` };
      }
      const ma = s.plot.max_abs;
      if (ma != null && ma > 0) {
        return { text: `${ma.toExponential(2)} absolute`, detail: 'reference near zero' };
      }
      return null;
    };

    // A tier speaks about the values that were COMPARED, and a bar where one
    // side plots a value while the other plots na never reaches the value
    // comparison at all. So a script can be bit-exact on every compared bar and
    // still not agree with TradingView. The tier is printed right under the match
    // figure, so it is gated on THAT figure: "bit-exact" next to anything below
    // 100 % is a contradiction the reader has no way to resolve. This holds for a
    // repainting reference too — the realigned agreement is stated on the row's
    // detail panel, under the badge that already explains the raw figure.
    const fullyAgrees = (s) => {
      const m = s.plot && s.plot.match_pct;
      return m == null || m >= 1;
    };

    const fidelitySub = (s) => {
      const f = fidelity[s.fidelity];
      if (!f || !fullyAgrees(s)) return '';
      const wg = worstGap(s);
      const gap = wg ? ` Worst gap: ${wg.text} (${wg.detail}).` : '';
      const via = s.transcendentals && s.transcendentals.length
        ? ` Via ${esc(s.transcendentals.join(', '))}.`
        : '';
      return `<span class="fid-sub ${f[0]}" title="${fidelityDesc[s.fidelity]}${gap}${via}">${f[1]}</span>`;
    };

    // The status cell: the verdict, plus the tier it was reached at when one was
    // measured. Two lines, one column — the tier can never contradict the badge
    // above it, so a reader has one thing to read, not two to reconcile.
    const statusCell = (s) => {
      const [badgeCls, badgeText] = badge[s.level];
      return (
        `<span class="status-stack">` +
          `<span class="status-badge ${badgeCls}" title="${statusDesc[s.level]}">${badgeText}</span>` +
          fidelitySub(s) +
        `</span>`
      );
    };

    // Informational tag, orthogonal to the status. Shown ONLY where individual
    // trades were actually dropped: ta.crossover / ta.crossunder decide a
    // direction with a raw > between two floats, and where every series those
    // comparisons read agrees with TradingView below the instrument's mintick,
    // the two sides can land on opposite sides of a difference the market cannot
    // quote. Those trades are excluded from both sides; the measured figures stay
    // on the row's detail panel.
    const subTickTag = (s) =>
      s.sub_tick
        ? `<span class="row-tag tag-sub_tick" title="${esc(s.sub_tick.reason)}">` +
          `${s.sub_tick.trades} excluded</span>`
        : '';

    const kindShort = { indicator: 'IND', strategy: 'STR' };
    const kindDesc = {
      indicator: 'Indicator: a plotting script, verified plot by plot.',
      strategy: 'Strategy: a backtest, verified trade by trade.',
    };

    // The Pine language version the author wrote the script in. It rides beside the
    // type chip because it says what was put under test: a pre-v6 script is
    // converted to v6 by PyneComp's own converter and then measured against
    // TradingView running the ORIGINAL source, so its row verifies the conversion
    // as well as the runtime.
    const pineVersionDesc = (v) =>
      v >= 6
        ? 'Written in Pine v6 and compiled as is.'
        : `Written in Pine v${v}. PyneComp converted it to v6 before compiling, ` +
          `while TradingView ran the original v${v} source, so this row also ` +
          'verifies the conversion.';

    const pineVersionChip = (s) =>
      s.pine_version == null
        ? ''
        : `<span class="pine-chip${s.pine_version >= 6 ? '' : ' pine-converted'}"` +
          ` title="${pineVersionDesc(s.pine_version)}">v${s.pine_version}</span>`;

    const fmtDate = (iso) => (iso ? esc(String(iso).slice(0, 16).replace('T', ' ')) : '—');

    const dash = '<span class="muted">—</span>';
    const matchClass = (num) => (num == null ? '' : num >= 1 ? ' full' : ' partial');

    // Honest headline %: a value strictly below a true 1.0 must never round up to
    // "100%" — that would overclaim a perfect match. Clamp it just under the
    // rounding boundary so it reads "99.99%" and agrees with the amber "partial"
    // colour; an exact 1.0 still reads "100%".
    const matchPct = (num, digits = 2) =>
      pct(num != null && num < 1 ? Math.min(num, 1 - 10 ** -(digits + 2)) : num, digits);

    // Trade match: whole-trade agreement vs TradingView (entry AND exit paired,
    // surplus Pyne trades penalised), for strategies with trades. NOT the one-sided
    // entry recall, which reads 100% even when Pyne takes trades TV never did.
    // Where sub-tick decisions were excluded the headline is the adjusted figure —
    // that is what excluding them means — and the measured one is spelled out in
    // the detail panel next to it.
    function tradeMatchNum(s) {
      if (!s.trades || !(s.trades.tv > 0)) return null;
      return s.trades.trade_match_pct_adj != null
        ? s.trades.trade_match_pct_adj
        : s.trades.trade_match_pct;
    }

    function tradeMatch(s) {
      const num = tradeMatchNum(s);
      return num == null ? { num: null, text: dash } : { num, text: matchPct(num, 2) };
    }

    function netProfitOk(s) {
      return s.trades.net_profit_match_adj != null
        ? s.trades.net_profit_match_adj
        : s.trades.net_profit_match;
    }

    function netProfitRatio(s) {
      const t = s.trades;
      const adjusted = t.net_profit_match_adj != null;
      const tv = adjusted ? t.tv_net_profit_adj : t.tv_net_profit;
      const pc = adjusted ? t.pc_net_profit_adj : t.pc_net_profit;
      if (!Number.isFinite(tv) || !Number.isFinite(pc) || tv === 0) return null;
      return pc / tv;
    }

    function netProfitRatioText(s) {
      const ratio = netProfitRatio(s);
      if (ratio == null) return dash;
      return `${(ratio * 100).toFixed(3)}%`;
    }

    // Plot match: per-bar plot agreement vs TradingView, for any script that plots.
    function plotMatch(s) {
      if (s.plot && s.plot.match_pct != null) {
        return { num: s.plot.match_pct, text: matchPct(s.plot.match_pct, 2) };
      }
      return { num: null, text: dash };
    }

    function countLabel(n, singular, plural) {
      return `${fmt(n)} ${n === 1 ? singular : plural}`;
    }

    function plotCountSub(s) {
      if (!s.plot || s.plot.cols == null) return '';
      return `<span class="match-sub">${countLabel(s.plot.cols, 'plot', 'plots')}</span>`;
    }

    function tradesCountSub(s) {
      if (!s.trades) return '';
      const t = s.trades;
      // The counts stay as measured; only the "these disagree" styling is dropped
      // when the whole difference is trades excluded as sub-tick decisions.
      const mism = t.pc !== t.tv && !t.excluded ? ' mismatch' : '';
      const label = `${fmt(t.tv)} TradingView trades, ${fmt(t.pc)} Pyne trades`;
      return (
        `<span class="match-sub" aria-label="${label}">` +
          `${fmt(t.tv)} / <span class="pc${mism}">${fmt(t.pc)}</span>` +
        `</span>`
      );
    }

    function matchCell(match, sub = '') {
      return (
        `<div class="match-stack">` +
          `<span class="match-value${matchClass(match.num)}">${match.text}</span>` +
          sub +
        `</div>`
      );
    }

    function netCell(s) {
      if (!s.trades || s.trades.tv === 0) return '<span class="muted">—</span>';
      const verdict = netProfitOk(s)
        ? '<span class="net-ok" role="img" aria-label="Net profit matches">&#10003;</span>'
        : '<span class="net-bad" role="img" aria-label="Net profit differs">&#10007;</span>';
      return (
        '<span class="net-stack">' +
          verdict +
          `<span class="match-sub">${netProfitRatioText(s)}</span>` +
        '</span>'
      );
    }

    function facts(rows) {
      return (
        '<ul class="sc-facts">' +
        rows.map(([k, v, cls]) => `<li><span>${k}</span><span class="v${cls ? ' ' + cls : ''}">${v}</span></li>`).join('') +
        '</ul>'
      );
    }

    function detailBody(s, withSource = true) {
      let html = '';
      if (s.level === 'failed') {
        html += `<p class="sc-fail">${esc(s.fail_reason)}</p>`;
      }
      if (s.plot && s.plot.match_pct != null) {
        html +=
          `<div class="match-bar-row"><div class="match-bar-head">` +
          `<span>Plot match vs TradingView</span><span class="pct">${matchPct(s.plot.match_pct, 1)}</span></div>` +
          `<div class="match-bar"><div class="match-bar-fill" data-width="${s.plot.match_pct * 100}"></div></div></div>`;
      }
      if (s.repaint && s.repaint.proven && s.repaint.channel === 'tv_leak') {
        const la = s.repaint.lookahead_plot_match_pct;
        html +=
          `<p class="sc-repaint">Lookahead on TradingView's side, measured. The script does not ask ` +
          `for lookahead, yet its TradingView reference carries each higher-timeframe period's ` +
          `final value from the first bar of that period on. The script was run once more with its ` +
          `higher-timeframe requests read that way: that run matches the reference ` +
          `${la != null ? matchPct(la, 2) : dash}, while PyneCore's own run, which waits for the ` +
          `period to close, does not. Kept out of the accuracy score.</p>`;
      } else if (s.repaint && s.repaint.proven) {
        const r = s.repaint;
        const what = r.channel === 'trades' ? 'trades' : 'plots';
        const la = r.channel === 'trades' ? r.lookahead_trade_match_pct : r.lookahead_plot_match_pct;
        const restored = la != null
          ? ` With the future leaks restored on the PyneCore side as well, its ${what} match TradingView ` +
            `${matchPct(la, 2)}.`
          : '';
        html +=
          `<p class="sc-repaint">Lookahead, measured. The script was run once with PyneCore's own ` +
          `rules and once with TradingView's future leaks restored (an open higher-timeframe period ` +
          `read as if it had closed, or a body re-running mid-bar that is handed the completed bar). ` +
          `Its ${what} differ between the two runs, so its results depend on data its bars could ` +
          `not have had, and its TradingView reference is a lookahead result too.${restored} Kept ` +
          `out of the accuracy score.</p>`;
      } else if (s.repaint && s.repaint.shift != null) {
        const rm = s.repaint.match_pct != null ? pct(s.repaint.match_pct, 2) : dash;
        html +=
          `<p class="sc-repaint">Higher-timeframe lookahead. TradingView's output leads this run ` +
          `by ${s.repaint.shift} bars, about one full period of the timeframe its ` +
          `<code>request.security</code> call asks for. Realigned by that lead, the two match ${rm}. ` +
          `This looks like TradingView reading a bar that had not closed yet, but a lag on the ` +
          `PyneCore side would leave the same trace, and the shift alone cannot tell the two apart. ` +
          `So this entry is kept out of the accuracy score and treated as open.</p>`;
      }
      if (s.data_limited) {
        html +=
          `<p class="sc-data_limited">Data-limited. This script calls ` +
          `<code>request.footprint()</code>, which needs tick-level order-flow data (buy/sell ` +
          `aggressor) that TradingView derives from bid/ask ticks. This comparison runs on frozen ` +
          `OHLCV bars without such a feed, so the footprint is <code>na</code> and the script falls ` +
          `back to price action. It runs, but it cannot match TradingView here, so it is excluded ` +
          `from the accuracy score.</p>`;
      }
      if (s.tv_bug) {
        html +=
          `<p class="sc-tv_bug">TradingView bug. TradingView skips a line of this script: a ` +
          `write to an array, map, matrix or object that it wrongly takes for unused, because ` +
          `the value is read again only later in a loop or through another name. PyneCore runs ` +
          `the line, as the script says. Run a second time without that line, PyneCore's ` +
          `output equals TradingView's exactly, so the difference is TradingView's. The entry ` +
          `is excluded from the accuracy score.</p>`;
      }
      if (s.sub_tick) {
        html +=
          `<p class="sc-sub_tick">Sub-tick decisions excluded. The direction here depends on ` +
          `<code>ta.crossover</code> / <code>ta.crossunder</code>, a raw <code>&gt;</code> ` +
          `between two floats. ${esc(s.sub_tick.reason)}. The comparison has no tolerance, and the ` +
          `difference it turned on is smaller than the instrument can quote, so there is nothing to ` +
          `reconcile. Those trades are removed from both sides' trade count and net profit. Every ` +
          `measured figure is still listed below, unchanged. The adjusted profit is not either ` +
          `engine's own result; it is the net over the trades still compared.</p>`;
      }

      const acc = [];
      if (s.trades) {
        const t = s.trades;
        if (t.tv === 0) {
          acc.push(['Trades in window', '0 (none on this symbol)', '']);
        } else {
          const verMin = D.verification_threshold != null ? D.verification_threshold : 0.99;
          acc.push(['Trades compared', `${fmt(t.tv)} TV / ${fmt(t.pc)} Pyne`,
            t.pc === t.tv || t.excluded ? 'good' : 'bad']);
          if (t.excluded) acc.push(['Sub-tick decisions excluded', countLabel(t.excluded, 'trade', 'trades'), '']);
          // What the engines measured comes first, always; the adjusted figure only
          // ever sits beside it, never in place of it.
          acc.push([t.excluded ? 'Whole-trade match, measured' : 'Whole-trade match',
            matchPct(t.trade_match_pct, 2),
            t.trade_match_pct >= verMin && !t.excluded ? 'good' : '']);
          if (t.excluded) {
            acc.push(['Whole-trade match, after exclusions', matchPct(t.trade_match_pct_adj, 2),
              t.trade_match_pct_adj >= verMin ? 'good' : 'bad']);
          }
          acc.push(['Entry timing match', pct(t.entry_match_pct, 2), t.entry_match_pct === 1 ? 'good' : '']);
          acc.push(['Exit timing match', pct(t.exit_match_pct, 2), t.exit_match_pct === 1 ? 'good' : '']);
          if (t.extra_entries > 0) {
            acc.push(['Extra Pyne entries', String(t.extra_entries), t.excluded ? '' : 'bad']);
          }
          acc.push([
            t.excluded ? 'Net profit, measured (TV / Pyne)' : 'Net profit (TV / Pyne)',
            `${fmt(Math.round(t.tv_net_profit))} / ${fmt(Math.round(t.pc_net_profit))}`,
            t.net_profit_match && !t.excluded ? 'good' : '',
          ]);
          if (t.excluded) {
            acc.push([
              'Net profit, after exclusions',
              `${fmt(Math.round(t.tv_net_profit_adj))} / ${fmt(Math.round(t.pc_net_profit_adj))}`,
              t.net_profit_match_adj ? 'good' : 'bad',
            ]);
          }
        }
      }
      if (s.plot) {
        if (s.plot.cols != null) acc.push(['Plots compared', String(s.plot.cols), '']);
        // The lattice figures, spelled out. These are what the fidelity badge is
        // derived from, so the badge is never something a reader has to take on
        // trust — the numbers behind it sit right here.
        if (s.plot.bars_numeric) {
          acc.push(['Plotted values compared', fmt(s.plot.bars_numeric), '']);
        }
        if (s.plot.exact_pct != null) {
          acc.push(['Identical to the bit', matchPct(s.plot.exact_pct, 3),
            s.plot.exact_pct === 1 ? 'good' : '']);
        }
        if (s.plot.exact_pct === 1) {
          acc.push(['Worst gap', 'same double', 'good']);
        } else {
          const wg = worstGap(s);
          if (wg) acc.push(['Worst gap', `${wg.text} (${wg.detail})`, '']);
        }
        // Split out on purpose: a value that is off and a bar one side plots while
        // the other does not fail for unrelated reasons, and a single percentage
        // cannot say which happened.
        if (s.plot.na_struct_mismatch) {
          acc.push(['Bars plotted by one side only', fmt(s.plot.na_struct_mismatch), 'bad']);
          if (s.plot.num_match_pct != null) {
            acc.push(['Match on values alone', matchPct(s.plot.num_match_pct, 3),
              s.plot.num_match_pct === 1 ? 'good' : '']);
          }
        }
        if (s.transcendentals && s.transcendentals.length) {
          acc.push(['Transcendentals on the path', esc(s.transcendentals.join(', ')), '']);
        }
        if (s.plot.pearson_min != null) acc.push(['Pearson correlation (min)', s.plot.pearson_min.toFixed(6), 'good']);
        if (s.plot.worst_col) acc.push(['Worst-matching plot', esc(s.plot.worst_col), '']);
      }
      if (!acc.length && !s.trades && s.level === 'runs') {
        acc.push(['Reference output', 'no comparable plots exported', '']);
      }

      const run = [];
      if (s.bars != null) run.push(['Bars executed', fmt(s.bars), '']);
      // request.security feeds are extra bars PyneCore loads and resamples on top of
      // the chart series; surfaced here so a high run time / ms-per-bar (which is
      // measured per chart bar) reads in context rather than looking unexplained.
      const secBars = ((s.data && s.data.security) || []).reduce((sum, c) => sum + (c.bars || 0), 0);
      if (secBars > 0) {
        run.push(['Secondary-feed bars', fmt(secBars), '']);
        if (s.bars != null) run.push(['Total bars processed', fmt(s.bars + secBars), '']);
      }
      if (s.run_sec != null) run.push(['Run time', `${s.run_sec.toFixed(2)} s CPU`, '']);
      if (s.ms_per_bar != null) run.push(['Per-bar time', `${s.ms_per_bar.toFixed(2)} ms/bar CPU (per chart bar)`, '']);

      const win = [];
      if (s.data) {
        win.push(['Symbol', esc(s.data.symbol), '']);
        win.push(['Timeframe', esc(tfText(s.data.timeframe)), '']);
        win.push(['From', fmtDate(s.data.from), '']);
        win.push(['To', fmtDate(s.data.to), '']);
        if (s.data.bars != null) win.push(['Bars', s.data.bars.toLocaleString(), '']);
        // Secondary request.security feeds, each over the same window (depth-matched
        // to the TV reference) — shown by timeframe and bar count.
        (s.data.security || []).forEach(c => {
          const cross = c.symbol && c.symbol !== s.data.symbol;
          const label = cross ? `Security ${esc(c.symbol)} @ ${esc(tfText(c.timeframe))}`
                              : `Security @ ${esc(tfText(c.timeframe))}`;
          win.push([label, c.bars != null ? `${c.bars.toLocaleString()} bars` : '', '']);
        });
      }

      // Inputs measured instead of the script's defaults: at its defaults the script
      // places no orders, so both engines ran it with these settings changed.
      const settings = Object.entries(s.inputs || {}).map(([title, value]) =>
        [esc(title), esc(JSON.stringify(value)), '']);

      const cols = [];
      if (acc.length) cols.push(`<div class="detail-block"><h4>Accuracy</h4>${facts(acc)}</div>`);
      if (run.length) cols.push(`<div class="detail-block"><h4>Run</h4>${facts(run)}</div>`);
      if (win.length) cols.push(`<div class="detail-block"><h4>Data window</h4>${facts(win)}</div>`);
      if (settings.length) {
        cols.push(
          `<div class="detail-block"><h4>Changed settings</h4>${facts(settings)}` +
          `<p class="detail-note">Measured with these inputs instead of the script's ` +
          `defaults, on TradingView and PyneCore alike.</p></div>`);
      }
      if (withSource) cols.push(sourceBlock(s));

      return html + `<div class="detail-cols">${cols.join('')}</div>`;
    }

    // What belongs to the script, not to one of its tests: the source it was
    // compiled from and where to find it.
    function sourceBlock(s) {
      // "Version" alone is ambiguous now that two of them matter: the Pine language
      // the script is written in, and the author's own revision number.
      const src = [];
      if (s.pine_version != null) {
        src.push(['Pine version', s.pine_version >= 6
          ? `v${s.pine_version}`
          : `v${s.pine_version}, converted to v6 by PyneComp`, '']);
      }
      src.push(['Script revision', `v${esc(s.version)}`, '']);
      src.push(['License', s.license && s.license !== 'none' ? esc(s.license) : 'unspecified', '']);

      const tvUrl = tvScriptUrl(s.tv_url);
      return (
        `<div class="detail-block"><h4>Source</h4>${facts(src)}` +
        `<p class="detail-sha"><span class="sha-label">SHA-256</span><code>${esc(s.sha256)}</code></p>` +
        (tvUrl
          ? `<a class="detail-link" href="${tvUrl}" target="_blank" rel="noopener">` +
            `View on TradingView <span aria-hidden="true">&#8599;</span></a>`
          : '') +
        `<a class="detail-link detail-permalink" href="${scriptPath(s)}">` +
          `Permalink: ${esc(s.name)}</a>` +
        `</div>`
      );
    }

    // A script entry carries its identity and a list of tests, one per symbol and
    // timeframe it was measured on. Its row speaks for all of them, so it shows the
    // weakest one, figures and all: a script is only as verified as its worst
    // test. `pick` narrows that to the tests of the market the table is filtered to.
    const LEVEL_WORST = ['verified', 'repaint', 'tv_bug', 'data_limited', 'runs', 'divergent', 'failed'];
    const FIDELITY_WORST = ['exact', 'libm', 'band'];
    const weakness = (t) => [
      LEVEL_WORST.indexOf(t.level),
      -(t.plot && t.plot.match_pct != null ? t.plot.match_pct : 1),
      -(t.trades && t.trades.trade_match_pct != null ? t.trades.trade_match_pct : 1),
      FIDELITY_WORST.indexOf(t.fidelity),
    ];
    const weaker = (a, b) => {
      const wa = weakness(a);
      const wb = weakness(b);
      for (let i = 0; i < wa.length; i++) if (wa[i] !== wb[i]) return wb[i] > wa[i] ? b : a;
      return a;
    };
    const testView = (s, t) => ({ ...s, ...t });
    function rowView(s, pick) {
      const all = s.tests || [];
      const tests = typeof pick === 'function' ? all.filter(pick) : all;
      return tests.length ? testView(s, tests.reduce(weaker)) : s;
    }

    const shortSymbol = (symbol) => String(symbol == null ? '' : symbol).split(':').pop();
    const testChip = (t, dim) =>
      `<span class="test-chip tc-${t.level}${dim ? ' tc-dim' : ''}"` +
      ` title="${esc(t.symbol)}, ${esc(tfText(t.timeframe))}: ${badge[t.level][1]}">` +
      `${esc(shortSymbol(t.symbol))}<span class="tc-tf">${esc(tfText(t.timeframe))}</span></span>`;
    const testsCell = (s, pick) =>
      `<div class="test-chips">` +
      (s.tests || []).map((t) => testChip(t, typeof pick === 'function' && !pick(t))).join('') +
      `</div>`;

    // The detail panel of a table row. One test: its accuracy, run and data window
    // next to the source. Several: one tab per test, the source once below them.
    function detailFor(s) {
      const tests = s.tests || [];
      if (tests.length < 2) return detailBody(tests.length ? testView(s, tests[0]) : s);
      return (
        `<div class="test-tabs" role="tablist">` +
        tests.map((t, i) =>
          `<button type="button" role="tab" class="test-tab${i ? '' : ' active'}" data-test="${i}">` +
          `${testChip(t, false)}</button>`).join('') +
        `</div>` +
        tests.map((t, i) =>
          `<div class="test-panel${i ? '' : ' active'}" data-test="${i}">` +
          `${detailBody(testView(s, t), false)}</div>`).join('') +
        `<div class="detail-cols detail-shared">${sourceBlock(s)}</div>`
      );
    }

    function renderRow(full, pick) {
      const s = rowView(full, pick);
      const pm = plotMatch(s);
      const tm = tradeMatch(s);
      const lic = s.license && s.license !== 'none' ? ` &middot; ${esc(s.license)}` : '';
      const bars = s.bars != null ? fmt(s.bars) : dash;
      return (
        `<tr class="script-row level-${s.level}">` +
          `<td class="cell-name">` +
            `<span class="row-title">${esc(s.name)}</span>` +
            `<span class="row-meta">` +
              `<span class="row-author">by ${esc(s.author)}${lic}</span>` +
              subTickTag(s) +
              `<span class="row-likes" aria-label="${fmt(s.likes)} likes"><svg class="ic-thumb" viewBox="0 0 24 24" aria-hidden="true"><path d="M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"/></svg> ${fmt(s.likes)}</span>` +
            `</span>` +
          `</td>` +
          `<td class="th-center"><span class="kind-chip kind-${s.kind}" title="${kindDesc[s.kind]}">${kindShort[s.kind]}</span>${pineVersionChip(s)}</td>` +
          `<td class="cell-tests">${testsCell(full, pick)}</td>` +
          `<td class="th-center">${statusCell(s)}</td>` +
          `<td class="th-num">${matchCell(pm, plotCountSub(s))}</td>` +
          `<td class="th-num">${matchCell(tm, tradesCountSub(s))}</td>` +
          `<td class="th-center">${netCell(s)}</td>` +
          `<td class="th-num">${bars}</td>` +
          `<td class="th-caret"><button type="button" class="caret-btn" aria-expanded="false" aria-label="Show details"><span class="caret" aria-hidden="true">&#9662;</span></button></td>` +
        `</tr>` +
        `<tr class="detail-row"><td colspan="9"><div class="detail-inner">${detailFor(full)}</div></td></tr>`
      );
    }

    // 1 ... c-1 c c+1 ... last, deduped and sorted; 'gap' marks an elision.
    function pageNumbers(current, last) {
      const wanted = new Set([1, 2, current - 1, current, current + 1, last - 1, last]);
      const nums = [...wanted].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
      const out = [];
      let prev = 0;
      nums.forEach((n) => {
        if (n - prev > 1) out.push('gap');
        out.push(n);
        prev = n;
      });
      return out;
    }

    return {
      PAGE_SIZE: 25, fmt, pct, esc, plotMatch, tradeMatch, renderRow, pageNumbers,
      statusCell, detailBody, pineVersionChip, kindDesc, statusDesc, scriptSlug, scriptUrl,
      isTvScriptUrl, tfText, rowView, testView, testChip, sourceBlock,
    };
  }

  const WildRender = { create };
  if (typeof module !== 'undefined' && module.exports) module.exports = WildRender;
  if (typeof window !== 'undefined') window.WildRender = WildRender;
})();
