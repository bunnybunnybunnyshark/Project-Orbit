'use strict';
ORBIT.pages.dashboard = async (view) => {
  const [d, cmp] = await Promise.all([api.get('/api/dashboard'), api.get('/api/compare')]);
  const s = d.sentiment, env = d.environment, p = d.performance;
  const ds = (r) => r ? html`<div><b>${r.name}</b> <span class="hint">${r.date}</span><div class="mono">Actual ${r.actual} · Forecast ${r.forecast ?? '—'} · Previous ${r.previous ?? '—'}</div></div>` : null;
  const fredRow = (f) => html`<div class="row spread"><span>${f.label}</span><span class="mono">${fmt.num(f.value, 3)}${f.change !== null ? html` <span class="${fmt.cls(f.change)}">(${fmt.signed(f.change, 3)})</span>` : ''} <span class="hint">${f.asOf}</span></span></div>`;
  const noFred = html`${W.unavailable(env.fredConfigured ? 'no data fetched yet — use “Refresh indicators” in the Economic Calendar' : 'add a free FRED API key in Settings → Economic data sources')}`;
  const instCard = (sym) => {
    const v = cmp.volatility?.[sym], pc = cmp.periodChange?.[sym];
    const obs = d.today[sym === 'NQ' ? 'nqObservations' : 'esObservations'];
    return W.panel(`${sym} research overview`, html`
      ${v && v.days ? html`<div class="grid g3"><div class="kpi sm"><div class="l">Days of data</div><div class="v">${v.days}</div></div><div class="kpi sm"><div class="l">Avg range</div><div class="v">${fmt.num(v.avgRangePoints)}</div><div class="s">pts (${fmt.pct(v.avgRangePct, 2)} of open)</div></div><div class="kpi sm"><div class="l">Period change</div><div class="v ${fmt.cls(pc?.changePct)}">${fmt.signed(pc?.changePct)}%</div><div class="s">${pc ? `${pc.from} → ${pc.to}` : ''}</div></div></div>`
        : W.note(`${sym} historical data has not been imported. Import your own CSV in Historical Intelligence → Market data to enable these statistics.`)}
      <div class="sec-title">Latest ${sym} research notes</div>
      ${obs.length ? obs.map(o => html`<div style="margin-bottom:8px"><b>${o.title}</b><div class="hint">${fmt.local(o.created_at)}</div><div>${(o.body || '').slice(0, 220)}</div></div>`) : html`<div class="mut">None saved. Add notes in the Research Library under “${sym} Research”.</div>`}
      ${v && v.days ? W.src(`your imported historical data (${v.days} days)`) : ''}`);
  };

  mount(view, html`
    ${W.head('Dashboard', 'Research, intelligence and performance at a glance.', html`<button class="btn" id="d-refresh">Refresh</button>`)}
    <div class="row" style="margin-bottom:16px">${d.sessions.map(x => html`<span class="badge ${x.active ? 'b-acc' : ''}">${x.name} ${x.start}–${x.end} ET ${x.active ? '· active now' : ''}</span>`)}</div>
    ${W.note('Everything below comes from your own records, your imported data, or the sources shown. Assessments are rules-based observations, never predictions or trading advice.')}
    <div class="sec-title">Market intelligence</div>
    <div class="grid g21">
      ${W.panel('General market assessment', html`
        <div class="sentiment"><span class="lab ${s.label}">${s.label}</span>${W.badge(`n = ${s.sampleSize} scoreable release(s)`)}</div>
        <p style="margin:8px 0">${s.reason}</p>
        <div class="grid g2"><div><div class="sec-title" style="margin-top:6px">Supporting evidence</div>${W.list(s.evidenceFor, 'None')}</div><div><div class="sec-title" style="margin-top:6px">Conflicting evidence</div>${W.list(s.evidenceAgainst, 'None')}</div></div>
        ${s.context.length ? html`<div class="sec-title">Context (not scored)</div>${W.list(s.context)}` : ''}
        <div class="hint" style="margin-top:10px">${s.method}</div>`)}
      ${W.panel('Upcoming catalysts (next 7 days, High importance)', env.catalysts.length ? html`<div class="stack">${env.catalysts.map(e => html`<div class="row spread"><span><b>${e.name}</b><br><span class="hint">${fmt.date(e.event_date)} ${e.event_time_et ? e.event_time_et + ' ET' : ''}</span></span>${W.impBadge(e.importance)}</div>`)}</div>` : W.empty('No High-importance events in the next 7 days. Add events or load the official FOMC schedule in the Economic Calendar.', html`<a class="btn" href="#/calendar">Open calendar</a>`))}
    </div>
    <div class="grid g2" style="margin-top:16px">${instCard('NQ')}${instCard('ES')}</div>
    <div class="grid g4" style="margin-top:16px">
      ${W.panel('Inflation environment', env.inflation.latestReleases.length || env.inflation.fred.length ? html`<div class="stack">${env.inflation.latestReleases.map(ds)}${env.inflation.fred.map(fredRow)}</div>` : W.empty('No inflation data yet.'), '', '')}
      ${W.panel('Interest-rate environment', html`<div class="stack">${env.rates.fred.map(fredRow)}${ds(env.rates.lastFomc) || ''}${env.rates.nextFomc ? html`<div><b>Next FOMC</b> <span class="hint">${fmt.date(env.rates.nextFomc.event_date)} ${env.rates.nextFomc.event_time_et || ''} ET</span></div>` : ''}${!env.rates.fred.length && !env.rates.lastFomc && !env.rates.nextFomc ? noFred : ''}</div>`)}
      ${W.panel('Treasury yields', env.treasury.fred.length ? html`<div class="stack">${env.treasury.fred.map(fredRow)}</div>${W.src('FRED (St. Louis Fed)')}` : html`${noFred}`)}
      ${W.panel('Federal Reserve developments', env.fed.headlines.length ? html`<div class="stack">${env.fed.headlines.map(a => html`<div>${W.link(a.url, a.title)}<div class="hint">${a.publisher} · ${fmt.dt(a.published_at)}</div></div>`)}</div>` : W.empty('No Federal Reserve items fetched yet.', html`<a class="btn" href="#/news">Open News</a>`))}
    </div>
    <div class="sec-title">Today’s intelligence</div>
    <div class="grid g3">
      ${W.panel('Economic events today (ET)', d.today.events.length ? html`<div class="stack">${d.today.events.map(e => html`<div class="row spread"><span><b>${e.name}</b><br><span class="hint">${e.event_time_et || 'time n/a'} ET · prev ${e.previous_value ?? '—'} · fcst ${e.forecast_value ?? '—'} · actual ${e.actual_value ?? 'unavailable'}</span></span>${W.impBadge(e.importance)}</div>`)}</div>` : html`<div class="mut">No events scheduled today in your calendar.</div><div class="hint" style="margin-top:8px">Next up: ${d.today.upcoming[0] ? `${d.today.upcoming[0].name} on ${d.today.upcoming[0].event_date}` : 'nothing scheduled'}</div>`)}
      ${W.panel('Latest financial news', d.today.headlines.length ? html`<div class="stack">${d.today.headlines.map(a => html`<div>${W.link(a.url, a.title)}<div class="hint">${a.publisher} · ${a.category} · ${fmt.dt(a.published_at)}</div></div>`)}</div>` : W.empty(d.dataStatus.newsSourceErrors.length ? 'News sources could not be reached: ' + d.dataStatus.newsSourceErrors.map(e => e.name + ' (' + e.last_error + ')').join('; ') : 'No news fetched yet.', html`<a class="btn" href="#/news">Open News</a>`))}
      ${W.panel('Historical context for upcoming events', d.today.history.length ? html`<div class="stack">${d.today.history.map(h => html`<div><b>${h.event_name}</b> <span class="hint">${h.event_date}</span><div class="hint">NQ: ${h.nq_reaction || 'not recorded'}<br>ES: ${h.es_reaction || 'not recorded'}</div></div>`)}</div>` : html`<div class="mut">No matching records in Historical Intelligence for upcoming events.</div>`)}
    </div>
    <div class="sec-title">Trading performance</div>
    <div class="grid g5">
      ${W.kpi('Journal entries', p.total, `${p.classified} classified`)}
      ${W.kpi('Win rate', p.winRate === null ? '—' : fmt.pct(p.winRate), `n = ${p.winRateBasis} classified`)}
      ${W.kpi('Total points', p.totalPoints === null ? '—' : fmt.signed(p.totalPoints), `n = ${p.pointsN} with points`, fmt.cls(p.totalPoints))}
      ${W.kpi('Best session', p.bestSession ? p.bestSession.session : '—', p.bestSession ? `${fmt.pct(p.bestSession.winRate)} win rate, n = ${p.bestSession.n}` : 'needs classified trades')}
      ${W.kpi('Most-used strategy', p.mostUsedStrategy ? p.mostUsedStrategy.strategy : '—', p.mostUsedStrategy ? `${p.mostUsedStrategy.trades} trades` : 'none recorded', '', true)}
    </div>
    <div style="margin-top:16px">${W.panel('Recent journal entries', W.table(['Date', 'Instrument', 'Direction', 'Session', 'Strategy', 'Result', { label: 'Points', num: true }],
      p.recent.map(t => ({ attrs: `data-href="#/journal/trade/${esc(t.id)}"`, cls: 'click', cells: [t.trade_date || '—', t.instrument || '—', t.direction || '—', t.session || '—', t.strategy || '—', W.resultBadge(t.result), html`<span class="${fmt.cls(t.points)}">${fmt.signed(t.points)}</span>`] })),
      { empty: 'No journal entries yet.' }), html`<a class="btn primary sm" href="#/journal/new">+ New trade</a>`)}</div>
    <div class="hint" style="margin-top:16px">Data status — news items: ${d.dataStatus.newsCount} (last successful refresh ${d.dataStatus.newsLastRefresh ? fmt.local(d.dataStatus.newsLastRefresh) : 'never'}) · calendar events: ${d.dataStatus.eventCount} · market data: ${d.dataStatus.marketData.length ? d.dataStatus.marketData.map(m => `${m.symbol} ${m.c} rows to ${m.last}`).join(', ') : 'none imported'}</div>`);
  $('#d-refresh').onclick = () => ORBIT.refresh();
  delegate(view, 'click', '[data-href]', (e, t) => { location.hash = t.dataset.href; });
};
