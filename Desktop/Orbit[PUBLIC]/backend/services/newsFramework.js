'use strict';
// Rule-based classification. The "why it matters" text is a GENERAL framework note per category;
// it is not derived from the article body and the UI labels it as such.
const CATEGORIES = ['Federal Reserve', 'Inflation', 'Interest Rates', 'Employment', 'Treasury', 'Geopolitics', 'Technology', 'Corporate Earnings', 'Manufacturing', 'General Markets'];

const RULES = [
  ['Inflation', /\b(cpi|consumer price|ppi|producer price|pce|inflation|price index|import price|deflator)\b/i],
  ['Employment', /\b(employment|unemployment|payroll|jobs? report|jobless|labor|job openings|jolts|wages?|earnings, )\b/i],
  ['Interest Rates', /\b(interest rates?|federal funds|fed funds|rate (cut|hike|decision)|discount rate|monetary policy|policy rate|FOMC)\b/i],
  ['Federal Reserve', /\b(federal reserve|fed (chair|governor|board)|powell|fomc|beige book|reserve bank|stress test|federal open market)\b/i],
  ['Treasury', /\b(treasury|yield|t-bill|bond auction|debt ceiling|refunding|sanctions? (on|against))\b/i],
  ['Manufacturing', /\b(manufactur|industrial production|ism|factory|durable goods|capacity utilization|supply chain)\b/i],
  ['Corporate Earnings', /\b(earnings|quarterly results|guidance|revenue|profit)\b/i],
  ['Technology', /\b(technology|semiconductor|chip|artificial intelligence|\bAI\b|software|cloud|fintech|digital|payments?)\b/i],
  ['Geopolitics', /\b(war|tariff|trade (war|deal|policy)|sanction|geopolit|conflict|embargo|election)\b/i],
];
function categorize(title = '', summary = '') {
  const text = `${title} ${summary}`;
  // Title match wins over summary match
  for (const [cat, re] of RULES) if (re.test(title)) return cat;
  for (const [cat, re] of RULES) if (re.test(text)) return cat;
  return 'General Markets';
}

const FRAMEWORK = {
  'Federal Reserve': {
    nq: 'High', es: 'High',
    why: 'Fed communication shapes expectations for the policy path, which feeds directly into discount rates and risk appetite across equity index futures.',
    implications: 'Hawkish surprises have historically tended to pressure rate-sensitive, long-duration growth exposure (NQ) at least as much as the broad index (ES); dovish surprises the reverse. Direction is not guaranteed and depends on what was already priced in.',
  },
  'Inflation': {
    nq: 'High', es: 'High',
    why: 'Inflation data drives expectations for the rate path. Readings relative to forecast tend to matter more than the absolute level.',
    implications: 'Hotter-than-forecast prints are commonly associated with higher yields and pressure on valuations; cooler prints with the opposite. Reactions can reverse intraday.',
  },
  'Interest Rates': {
    nq: 'High', es: 'High',
    why: 'Policy-rate changes and guidance alter the cost of capital and relative attractiveness of equities versus bonds.',
    implications: 'Rate-path repricing tends to affect NQ (growth/duration-heavy) and ES (broader, more value/financials exposure) differently; check the sector mix before drawing conclusions.',
  },
  'Employment': {
    nq: 'Medium', es: 'Medium',
    why: 'Labor data informs both growth expectations and Fed reaction-function expectations, so “good news” and “bad news” can be read in either direction.',
    implications: 'Market reaction depends on whether the prevailing narrative is growth-scare or inflation-scare. Treat the first move with caution.',
  },
  'Treasury': {
    nq: 'Medium', es: 'Medium',
    why: 'Treasury yields and supply conditions set the benchmark risk-free rate used in equity valuation.',
    implications: 'Rising long-end yields have historically coincided with pressure on long-duration equities; auction demand and term-premium moves can matter.',
  },
  'Geopolitics': {
    nq: 'Medium', es: 'Medium',
    why: 'Geopolitical and trade developments change risk sentiment and can affect supply chains, commodity prices, and earnings outlooks.',
    implications: 'Reactions are typically driven by surprise and escalation/de-escalation; effects can fade quickly or persist depending on economic transmission.',
  },
  'Technology': {
    nq: 'High', es: 'Medium',
    why: 'NQ has heavier weight in technology and growth megacaps, so sector news is typically more relevant to NQ than ES.',
    implications: 'Sector-specific headlines can drive NQ/ES divergence; compare index-level versus constituent-level effects.',
  },
  'Corporate Earnings': {
    nq: 'Medium', es: 'Medium',
    why: 'Earnings and guidance from index heavyweights can move index futures, especially around large-cap reporting dates.',
    implications: 'Impact scales with the company’s index weight; for NQ the concentration in a few mega-caps is typically higher.',
  },
  'Manufacturing': {
    nq: 'Low', es: 'Medium',
    why: 'Manufacturing and industrial data offer a read on cyclical growth; ES has broader industrial/cyclical exposure than NQ.',
    implications: 'Usually a secondary driver unless it materially surprises or shifts rate expectations.',
  },
  'General Markets': {
    nq: 'Low', es: 'Low',
    why: 'General market news has no category-specific transmission channel identified by ORBIT’s keyword rules.',
    implications: 'Read the original source to judge relevance; ORBIT has not identified a specific driver.',
  },
};
module.exports = { CATEGORIES, categorize, FRAMEWORK };
