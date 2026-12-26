// Gera o site estático (PT em /, EN em /en/) a partir de data/.
// Uso: node scripts/build.js          → escreve as páginas
//      node scripts/build.js --check  → só confere se as páginas estão em dia
// Não edite os index.html gerados à mão: edite data/ e rode de novo.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LANGS = ['pt', 'en'];
const HTML_LANG = {pt: 'pt-BR', en: 'en'};
const OG_LOCALE = {pt: 'pt_BR', en: 'en_US'};
const IMG_BASE = '/assets/projetos/';

const readJson = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const site = readJson('data/site.json');
const cases = site.caseOrder.map(slug => readJson('data/cases/' + slug + '.json'));

/* ---------- validação ---------- */

const errors = [];
const filled = v => typeof v === 'string' && v.trim() !== '';
const isText = v => v && typeof v === 'object' && !Array.isArray(v) && ('pt' in v || 'en' in v);

// todo texto precisa existir nos dois idiomas (screensNote é a única exceção)
function checkTexts(node, where){
  if(!node || typeof node !== 'object') return;
  if(isText(node)){
    if(where.endsWith('.screensNote')) return;
    LANGS.forEach(l => { if(!filled(node[l])) errors.push(where + ': falta o texto em "' + l + '"'); });
    return;
  }
  Object.keys(node).forEach(k => checkTexts(node[k], where + '.' + k));
}

const EVIDENCE = ['measured', 'estimate', 'qualitative'];
const hasValue = v => filled(v) || isText(v);

function checkMetric(m, where){
  const need = (key, ok) => { if(!ok) errors.push(where + ': falta "' + key + '"'); };
  need('name', isText(m.name));
  if(m.kind === 'scope'){
    need('value', hasValue(m.value));
    if(m.before || m.after || m.change || m.highlight) errors.push(where + ': métrica de escopo não pode ter before/after/change/highlight');
    return;
  }
  if(m.kind !== 'impact'){ errors.push(where + ': kind deve ser "impact" ou "scope"'); return; }
  if(!EVIDENCE.includes(m.evidence)) errors.push(where + ': evidence deve ser ' + EVIDENCE.join(', '));
  need('method', isText(m.method));
  need('period', hasValue(m.period));
  if(m.evidence === 'qualitative') need('observation', isText(m.observation));
  // ou o par antes/depois, ou só a variação (valores absolutos sigilosos)
  else if(!(hasValue(m.before) && hasValue(m.after)) && !(m.relative && hasValue(m.change))) errors.push(where + ': informe before + after, ou relative: true + change');
}

function checkImage(img, where){
  if(!fs.existsSync(path.join(ROOT, IMG_BASE, img))) errors.push(where + ': imagem não encontrada: ' + img);
}

checkTexts(site, 'site');
cases.forEach(c => {
  checkTexts(c, c.slug);
  (c.metrics || []).forEach((m, i) => checkMetric(m, c.slug + '.metrics[' + i + ']'));
  if((c.metrics || []).filter(m => m.highlight).length > 1) errors.push(c.slug + ': só uma métrica pode ter highlight');
  checkImage(c.cover.img, c.slug);
});

/* ---------- utilidades ---------- */

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pick = (v, l) => v == null ? '' : typeof v === 'object' ? v[l] : v;
const t = (v, l) => esc(pick(v, l));
const pad = n => String(n).padStart(2, '0');

const homeUrl = l => l === 'pt' ? '/' : '/en/';
const caseUrl = (c, l) => l === 'pt' ? '/projetos/' + c.slug + '/' : '/en/projects/' + c.slug + '/';
const anchor = (key, l) => '#' + site.anchors[key][l];
const homeAnchor = (key, l) => (l === 'pt' ? '/index.html' : '/en/') + anchor(key, l);

// largura/altura reais, para o navegador reservar o espaço antes de baixar a imagem
function imageSize(img){
  const b = fs.readFileSync(path.join(ROOT, IMG_BASE, img));
  if(b[0] === 0x89) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if(b[0] === 0x47) return [b.readUInt16LE(6), b.readUInt16LE(8)];
  let i = 2;
  while(i < b.length){
    const marker = b[i + 1];
    if(marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error('tamanho não encontrado: ' + img);
}

function imgTag(img, alt, sized){
  checkImage(img, 'galeria');
  const size = sized && !errors.length ? imageSize(img) : null;
  return `<img loading="lazy" decoding="async" src="${IMG_BASE}${img}"${size ? ` width="${size[0]}" height="${size[1]}"` : ''} alt="${esc(alt)}">`;
}

/* ---------- métricas ---------- */

const M = site.case.metric;

function metricCard(m, l){
  const isScope = m.kind === 'scope';
  const tags = [isScope ? M.scope : M.impact];
  if(m.evidence === 'estimate') tags.push(M.estimate);
  if(m.evidence === 'qualitative') tags.push(M.qualitative);
  let body = '';
  if(isScope){
    body = `<p class="metric-value">${t(m.value, l)}</p>
            <h3 class="metric-name">${t(m.name, l)}</h3>${m.detail ? `
            <p class="metric-detail">${t(m.detail, l)}</p>` : ''}`;
  } else {
    const pair = m.before && m.after ? `
            <dl class="metric-compare">
              <div><dt>${t(M.before, l)}</dt><dd>${t(m.before, l)} <span class="metric-arrow" aria-hidden="true">→</span></dd></div>
              <div><dt>${t(M.after, l)}</dt><dd class="is-after">${t(m.after, l)}</dd></div>
            </dl>` : '';
    body = `<h3 class="metric-name">${t(m.name, l)}</h3>${m.observation ? `
            <p class="metric-observation">${t(m.observation, l)}</p>` : ''}${pair}${m.change ? `
            <p class="metric-change"><span class="sr-only">${t(M.change, l)}: </span>${t(m.change, l)}</p>` : ''}
            <dl class="metric-source">
              <div><dt>${t(M.method, l)}</dt><dd>${t(m.method, l)}</dd></div>
              <div><dt>${t(M.period, l)}</dt><dd>${t(m.period, l)}</dd></div>
            </dl>${m.relative ? `
            <p class="metric-detail">${t(M.relative, l)}</p>` : ''}`;
  }
  return `
          <li class="metric-card metric-card--${m.kind}">
            <p class="metric-tags">${tags.map(x => `<span>${t(x, l)}</span>`).join('')}</p>
            ${body}
          </li>`;
}

const metricGrid = (list, l) => `
        <ul class="metric-grid reveal">${list.map(m => metricCard(m, l)).join('')}
        </ul>`;

const highlightOf = c => (c.metrics || []).find(m => m.kind === 'impact' && m.highlight);

// "Nome: antes → depois (variação) · Estimativa"
function highlightText(m, l){
  const pair = m.before && m.after ? pick(m.before, l) + ' → ' + pick(m.after, l) : '';
  const change = pick(m.change, l);
  const value = m.observation ? pick(m.observation, l) : pair && change ? pair + ' (' + change + ')' : pair || change;
  const tag = m.evidence === 'measured' ? '' : ' · ' + pick(M[m.evidence], l);
  return esc(pick(m.name, l) + ': ' + value + tag);
}

/* ---------- blocos de conteúdo dos cases ---------- */

const BAR = '<div class="bar"><span></span><span></span><span></span></div>';

function specList(s, l){
  const rows = ['role', 'scope', 'tools', 'team', 'duration'].filter(k => s[k]);
  return `
        <div class="spec-list reveal">
${rows.map(k => `          <div>${t(site.case[k], l)}: <span>${t(s[k], l)}</span></div>`).join('\n')}
        </div>`;
}

function shot(c, item, frame, l, extra){
  const image = imgTag(c.slug + '/' + item.img, pick(item.alt, l));
  const caption = `<div class="gallery-caption">${t(item.caption, l)}</div>`;
  if(frame === 'phone') return `
          <div class="mockup-phone reveal">
            <div class="device" data-lightbox>
              <div class="screen"${extra ? ` style="aspect-ratio:${extra};"` : ''}><div class="notch"></div>${image}</div>
            </div>
            ${caption}
          </div>`;
  const cls = frame === 'diagram' ? 'diagram-card' : 'mockup-browser' + (extra ? ' ' + extra : '');
  return `
          <div class="${cls} reveal" data-lightbox>${frame === 'diagram' ? '' : `
            ${BAR}`}
            <div class="shot">${image}</div>
            ${caption}
          </div>`;
}

const heading = (h, l) => h ? `
        <h3 class="gallery-heading reveal">${t(h, l)}</h3>` : '';

const blocks = {
  text: (c, b, l) => `
        <p class="desc reveal">${t(b.text, l)}</p>`,
  heading: (c, b, l) => `
        <h3 class="case-subtitle reveal">${t(b.text, l)}</h3>`,
  specs: (c, b, l) => specList(b, l),
  steps: (c, b, l) => `
        <div class="process-strip reveal">${b.items.map(s => `
          <div class="process-step">
            <div class="step-num">${t(s.label, l)}</div>
            <h3>${t(s.title, l)}</h3>
            <p>${t(s.text, l)}</p>
          </div>`).join('')}
        </div>`,
  note: (c, b, l) => `
        <div class="ia-note reveal">
          <span class="label">${t(b.label, l)}</span>
          ${t(b.text, l)}
        </div>`,
  columns: (c, b, l) => `
        <div class="info-columns reveal">${b.items.map(col => `
          <div>
            <h3>${t(col.title, l)}</h3>
            <ul>
${col.list.map(i => `              <li>${t(i, l)}</li>`).join('\n')}
            </ul>
          </div>`).join('')}
        </div>`,
  thumb: (c, b, l) => `
        <div class="thumb-scroll reveal" tabindex="0" role="region" aria-label="${t(c.cardTitle, l)}">
          ${imgTag(c.slug + '/' + b.img, pick(b.alt, l), true)}
        </div>`,
  demo: (c, b, l) => `
        <div class="demo-block reveal">
          <div class="demo-caption">
            <span class="rec">${t(b.label, l)}</span>
            <span>${t(b.caption, l)}</span>
          </div>
          ${imgTag(c.slug + '/' + b.img, pick(b.alt, l), true)}
        </div>`,
  side: (c, b, l) => `
        <div class="cotacao-row">${shot(c, b.item, 'browser', l)}
          <p class="desc reveal">${t(b.text, l)}</p>
        </div>`,
  canvas: (c, b, l) => heading(b.heading, l) + `
        <div class="canvas-feature reveal" data-lightbox>
          <div class="canvas-feature-label">${t(b.label, l)}</div>
          ${imgTag(c.slug + '/' + b.img, pick(b.alt, l), true)}
        </div>
        <p class="canvas-hint reveal">${t(b.hint, l)}</p>`,
  gallery: (c, b, l) => {
    if(b.layout === 'solo') return b.items.map(i => shot(c, i, b.frame, l, 'solo')).join('');
    const cls = b.layout === 'pair' ? 'screens-grid' : 'gallery-grid gallery-grid--' + b.frame;
    const grid = `
        <div class="${cls}">${b.items.map(i => shot(c, i, b.frame, l, b.aspect)).join('')}
        </div>`;
    if(!b.title) return heading(b.heading, l) + grid;
    return `
        <div class="cat-block">
          <h3 class="reveal">${t(b.title, l)}</h3>
          <p class="cat-desc reveal">${t(b.text, l)}</p>${grid}
        </div>`;
  },
  carousels: (c, b, l) => {
    let n = 0;
    return b.items.map(item => {
      const title = pick(item.title, l);
      const slides = Array.from({length: item.slides}, (_, i) => {
        n++;
        const file = pad((b.sameImage && b.sameImage[n]) || n) + '.' + b.ext;
        const alt = `${title} — ${pick(site.ui.slide, l)} ${pad(i + 1)} ${pick(site.ui.of, l)} ${pad(item.slides)}`;
        return `
            <div class="carousel-slide reveal" data-lightbox>
              ${imgTag(c.slug + '/' + file, alt)}
            </div>`;
      }).join('');
      return `
        <div class="carousel-block">
          <h3 class="carousel-title reveal">${esc(title)} <span class="carousel-count">${pad(item.slides)} ${t(site.ui.slides, l)}</span></h3>
          <div class="carousel-row">${slides}
          </div>
        </div>`;
    }).join('');
  }
};

function renderBlocks(c, list, l){
  return (list || []).map(b => {
    if(!blocks[b.type]) throw new Error(c.slug + ': bloco desconhecido "' + b.type + '"');
    return blocks[b.type](c, b, l);
  }).join('');
}

/* ---------- layout comum ---------- */

function page(o){
  const l = o.lang, other = l === 'pt' ? 'en' : 'pt';
  const link = key => (o.isHome ? anchor(key, l) + '"' : homeAnchor(key, l) + '" data-transition');
  const abs = u => site.baseUrl + u;
  const langLink = x => x === l
    ? `<span aria-current="true">${x.toUpperCase()}</span>`
    : `<a href="${o.urls[x]}" hreflang="${HTML_LANG[x]}" lang="${HTML_LANG[x]}" data-lang="${x}" aria-label="${x === 'pt' ? 'Português' : 'English'}" data-transition>${x.toUpperCase()}</a>`;
  return `<!DOCTYPE html>
<html lang="${HTML_LANG[l]}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
<link rel="canonical" href="${abs(o.urls[l])}">
<link rel="alternate" hreflang="pt-BR" href="${abs(o.urls.pt)}">
<link rel="alternate" hreflang="en" href="${abs(o.urls.en)}">
<link rel="alternate" hreflang="x-default" href="${abs(o.urls.pt)}">
<meta property="og:type" content="${o.isHome ? 'website' : 'article'}">
<meta property="og:site_name" content="Gabrieli Machado">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="${esc(o.description)}">
<meta property="og:url" content="${abs(o.urls[l])}">
<meta property="og:image" content="${abs(o.image)}">
<meta property="og:image:alt" content="${esc(o.imageAlt)}">
<meta property="og:locale" content="${OG_LOCALE[l]}">
<meta property="og:locale:alternate" content="${OG_LOCALE[other]}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" href="/favicon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css">
</head>
<body data-close-label="${t(site.ui.close, l)}">

<div class="page-veil is-active" id="pageVeil" aria-hidden="true"></div>

<header class="site-header">
  <div class="wrap header-inner">
    ${o.isHome ? '<div class="logo">Gabrieli Machado<span class="dot-accent">.</span></div>' : `<a class="logo" href="${homeUrl(l)}" data-transition>Gabrieli Machado<span class="dot-accent">.</span></a>`}
    <div class="status-pill"><span class="pulse"></span>${t(site.ui.location, l)} <span class="sr-only">${t(site.ui.localTime, l)}:</span> <span class="clock" id="clock">--:--</span></div>
    <button class="nav-toggle" id="navToggle" aria-label="${t(site.ui.openMenu, l)}" aria-expanded="false" aria-controls="siteNav"><span></span><span></span><span></span></button>
    <nav id="siteNav">
${Object.keys(site.nav).map(k => `      <a href="${link(k)}>${t(site.nav[k], l)}</a>`).join('\n')}
    </nav>
    <div class="lang-switch" role="group" aria-label="${t(site.ui.language, l)}">${langLink('pt')}<span aria-hidden="true">|</span>${langLink('en')}</div>
  </div>
  <div class="scroll-progress" aria-hidden="true"><span class="scroll-progress-bar"></span></div>
</header>

<div class="lang-hint" id="langHint" lang="${HTML_LANG[other]}" hidden>
  <span>${t(site.ui.langHint, other)}</span>
  <a href="${o.urls[other]}" hreflang="${HTML_LANG[other]}" data-lang="${other}">${t(site.ui.langHintLink, other)}</a>
  <button type="button" aria-label="${t(site.ui.close, other)}">&times;</button>
</div>

${o.body}

<footer class="site-footer">
  <div class="wrap">
    <span>${t(site.ui.footer, l)}</span>
    <span>${t(site.ui.location, l)}</span>
  </div>
</footer>

<script src="/script.js"></script>

</body>
</html>
`;
}

/* ---------- páginas ---------- */

function casePage(c, l){
  const S = site.case.sections;
  const section = (id, title, body) => body ? `

        <section class="case-section" aria-labelledby="${id}">
        <h2 class="case-section-title reveal" id="${id}">${t(title, l)}</h2>${body}
        </section>` : '';
  const metrics = c.metrics || [];
  const impact = metrics.filter(m => m.kind === 'impact');
  const scope = metrics.filter(m => m.kind === 'scope');
  const top = highlightOf(c);
  const ctx = c.context;
  const context = [ctx.text, ctx.problem, ctx.note].filter(Boolean).map(x => blocks.text(c, {text: x}, l)).join('');
  const solution = renderBlocks(c, c.solution, l);
  const screensNote = pick(site.case.screensNote, l);

  const body = `<main class="case-page">
  <div class="wrap">
      <article class="case">
        <a class="back-link" href="${homeAnchor('projects', l)}" data-transition>&larr; ${t(site.ui.backToProjects, l)}</a>
        <h1 class="reveal">${t(c.title, l)}</h1>${top ? `
        <p class="impact-summary reveal">${highlightText(top, l)}</p>` : ''}${
  section('context', ctx.problem ? S.contextProblem : S.context, context)}${
  section('role', c.role.team || c.role.duration ? S.roleFull : S.role, specList(c.role, l))}${
  section('baseline', S.baseline, renderBlocks(c, c.baseline, l))}${
  section('process', S.process, renderBlocks(c, c.process, l))}${
  section('solution', S.solution, solution && (screensNote ? `
        <p class="screens-note reveal">${esc(screensNote)}</p>` : '') + solution)}${
  impact.length ? section('results', S.results, metricGrid(impact, l)) : scope.length ? section('scope', S.scope, metricGrid(scope, l)) : ''}${
  section('learnings', S.learnings, renderBlocks(c, c.learnings, l))}
      </article>
  </div>
</main>`;
  return page({
    lang: l, body,
    urls: {pt: caseUrl(c, 'pt'), en: caseUrl(c, 'en')},
    title: pick(c.pageTitle, l) + ' — Gabrieli Machado',
    description: pick(c.description, l),
    image: IMG_BASE + c.cover.img, imageAlt: pick(c.cover.alt, l)
  });
}

const TOOLS = [
  [['figma.svg', 'Figma'], ['adobe-xd.svg', 'Adobe XD'], ['flutterflow.png', 'FlutterFlow'], ['azure.svg', 'Azure'], ['jira.svg', 'Jira'], ['photoshop.svg', 'Photoshop'], ['illustrator.svg', 'Adobe Illustrator']],
  [['framer.svg', 'Framer'], ['miro.svg', 'Miro'], ['coreldraw.svg', 'CorelDraw'], ['canva.svg', 'Canva'], ['lightroom.svg', 'Adobe Lightroom'], ['vscode.svg', 'VS Code'], ['filmora.svg', 'Filmora'], ['capcut.svg', 'CapCut']]
];

function tile(c, l){
  const top = highlightOf(c);
  return `
      <a class="tile reveal" data-cat="${c.category}" href="${caseUrl(c, l)}" data-transition>
        <div class="tile-media">
          <div class="tile-browserbar"><span></span><span></span><span></span></div>
          <div class="tile-shot">${imgTag(c.cover.img, pick(c.cover.alt, l))}<div class="tile-scrim"></div></div>
          <div class="tile-caption">
            <span class="tile-name">${t(c.cardTitle, l)}</span>${top ? `
            <span class="tile-metric">${highlightText(top, l)}</span>` : ''}
            <span class="tile-view">${t(site.ui.viewCase, l)} <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
          </div>
        </div>
      </a>`;
}

function homePage(l){
  const h = site.home;
  const id = key => site.anchors[key][l];
  const body = `<section id="hero" class="hero hero-dark">
  <div class="hero-mesh" aria-hidden="true">
    <span class="mesh-blob mesh-blob--1"></span>
    <span class="mesh-blob mesh-blob--2"></span>
    <span class="mesh-blob mesh-blob--3"></span>
  </div>
  <div class="hero-spotlight" aria-hidden="true"></div>
  <div class="tool-cards" aria-hidden="true">
    <div class="tool-scene">${TOOLS.map((col, n) => `
      <div class="tool-col">
        <div class="tool-track tool-track--${n ? 'down' : 'up'}">
${col.map(([icon, name], i) => `          <div class="tool-card" style="--i:${i}"><div class="tool-card-inner"><div class="tool-icon"><img src="/assets/icons/${icon}" alt="" loading="lazy"></div><span class="tool-label">${name}</span></div></div>`).join('\n')}
        </div>
      </div>`).join('')}
    </div>
  </div>
  <div class="wrap hero-content">
    <div class="eyebrow light hero-in" style="--d:0">${t(h.eyebrow, l)}</div>
    <h1 class="giant">
      <span class="split-line" style="--i:0"><span class="split-line-inner">Gabrieli</span></span>
      <span class="split-line" style="--i:1"><span class="split-line-inner">Machado</span></span>
    </h1>
    <p class="hero-role">${pick(h.role, l).split(' ').map((w, i) => `<span class="split-word" style="--i:${i}"><span class="split-word-inner">${esc(w)}</span></span>`).join(' ')}</p>
    <div class="hero-credibility">${h.credibility.map(x => t(x, l).replace('{n}', cases.length)).join(' <span class="sep">·</span> ')}</div>
    <p class="hero-lede hero-in" style="--d:6">${t(h.lede, l)}</p>
    <div class="hero-links hero-in" style="--d:7">
      <a class="pill-btn" href="mailto:${site.email}" target="_blank">${t(h.emailButton, l)} — ${site.email}</a>
      <a class="pill-btn primary" href="${site.whatsapp}" target="_blank" rel="noopener noreferrer">${t(h.whatsappButton, l)} — ${site.phone}</a>
    </div>
  </div>
  <a class="scroll-cue" href="${anchor('about', l)}" aria-label="${t(h.scrollLabel, l)}">
    <span>${t(h.scroll, l)}</span>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>
  </a>
</section>

<section id="${id('about')}" class="sobre-aura">
  <span class="aura aura--1" aria-hidden="true"></span>
  <span class="aura aura--2" aria-hidden="true"></span>
  <div class="wrap reveal">
    <div class="eyebrow">${t(h.about.eyebrow, l)}</div>
    <p class="statement">${t(h.about.statement, l)}</p>

    <blockquote class="pull-quote">${t(h.about.quote, l)}</blockquote>

    <div class="info-row">${h.about.info.map(i => `
      <div class="info-item">
        <div class="info-label">${t(i.label, l)}</div>
        <div class="info-value">${t(i.value, l)}</div>
      </div>`).join('')}
    </div>
  </div>
</section>

<section id="${id('projects')}" class="projetos">
  <div class="wrap reveal">
    <div class="section-heading"><h2>${t(h.projects.heading, l)} <span class="count">(${cases.length})</span></h2></div>
    <p class="section-sub">${t(h.projects.note, l)}</p>

    <div class="tile-grid">${cases.map(c => tile(c, l)).join('')}
    </div>
  </div>
</section>

<section id="${id('skills')}" class="competencias">
  <div class="wrap reveal">
    <div class="section-heading"><h2>${t(h.skills.heading, l)} <span class="count">(${h.skills.items.length})</span></h2></div>
    <div class="chip-cloud">
${h.skills.items.map(s => `      <div class="skill-chip">${t(s, l)}</div>`).join('\n')}
    </div>
  </div>
</section>

<section id="${id('contact')}" class="contato-dark">
  <div class="wrap contato-inner reveal">
    <div>
      <div class="eyebrow light">${t(h.contact.eyebrow, l)}</div>
      <h2 class="giant" style="font-size:clamp(40px,7vw,80px);">${h.contact.heading.map(x => t(x, l)).join('<br>')}</h2>
    </div>
    <div class="contato-info">
      <p>${t(h.contact.text, l)}</p>
      <div class="contato-links">
        <a class="pill-btn primary" href="${site.whatsapp}" target="_blank" rel="noopener noreferrer">${t(h.contact.button, l)}</a>
      </div>
      <div class="contato-detail">
        <div>
          <div class="info-label light">${t(h.contact.emailLabel, l)}</div>
          <div class="info-value">${site.email}</div>
        </div>
        <div>
          <div class="info-label light">${t(h.contact.phoneLabel, l)}</div>
          <div class="info-value">${site.phone}</div>
        </div>
      </div>
    </div>
  </div>
</section>`;
  return page({
    lang: l, body, isHome: true,
    urls: {pt: homeUrl('pt'), en: homeUrl('en')},
    title: pick(h.title, l), description: pick(h.description, l),
    image: '/assets/og/home-' + l + '.png', imageAlt: pick(h.title, l)
  });
}

function sitemap(){
  const pairs = [{pt: homeUrl('pt'), en: homeUrl('en')}].concat(cases.map(c => ({pt: caseUrl(c, 'pt'), en: caseUrl(c, 'en')})));
  const alt = p => [['pt-BR', p.pt], ['en', p.en], ['x-default', p.pt]].map(([h, u]) => `    <xhtml:link rel="alternate" hreflang="${h}" href="${site.baseUrl}${u}"/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${pairs.map(p => LANGS.map(l => `  <url>
    <loc>${site.baseUrl}${p[l]}</loc>
${alt(p)}
  </url>`).join('\n')).join('\n')}
</urlset>
`;
}

/* ---------- saída ---------- */

const out = {
  'sitemap.xml': sitemap(),
  'robots.txt': 'User-agent: *\nAllow: /\n\nSitemap: ' + site.baseUrl + '/sitemap.xml\n'
};
LANGS.forEach(l => {
  out[homeUrl(l).slice(1) + 'index.html'] = homePage(l);
  cases.forEach(c => { out[caseUrl(c, l).slice(1) + 'index.html'] = casePage(c, l); });
});

if(errors.length){
  console.error('Build cancelado. Nada foi escrito:\n- ' + [...new Set(errors)].join('\n- '));
  process.exit(1);
}

if(process.argv.includes('--check')){
  const stale = Object.keys(out).filter(f => {
    const p = path.join(ROOT, f);
    return !fs.existsSync(p) || fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') !== out[f];
  });
  if(stale.length){ console.error('Desatualizado (rode node scripts/build.js):\n- ' + stale.join('\n- ')); process.exit(1); }
  console.log('Tudo em dia: ' + Object.keys(out).length + ' arquivos.');
} else {
  Object.keys(out).forEach(f => {
    const p = path.join(ROOT, f);
    fs.mkdirSync(path.dirname(p), {recursive: true});
    fs.writeFileSync(p, out[f], 'utf8');
  });
  console.log(Object.keys(out).length + ' arquivos gerados.');
}
