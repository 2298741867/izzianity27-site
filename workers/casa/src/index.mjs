// izzi.casa — flagship front door for Izzie Slaton's fifteen websites.
// A NEW front door only: the fifteen original sites stay exactly as they are.
// Source: 2298741867/izzianity27-site workers/casa
// No secrets, no billing, no tracking. One self-contained page.

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>izzi.casa — One House, Fifteen Doors, Free for Everyone</title>
<meta name="description" content="izzi.casa is the free front door to Izzie Slaton's fifteen websites: help, giving direct to charity, the iZ Calendar 0–8, the nine pillars, iZ://WarZ, music, Ask Pollux, and the UTC testnet covenant. No paywall. Do not sell the message.">
<link rel="canonical" href="https://izzi.casa/">
<meta name="theme-color" content="#070b1d">
<meta property="og:type" content="website">
<meta property="og:site_name" content="izzi.casa">
<meta property="og:title" content="izzi.casa — One House, Fifteen Doors">
<meta property="og:description" content="A cup is half water and half air either way — and the air is what we breathe. Faith over Fear, Love over doubt, Sobriety over Addiction. Free entry, no paywall.">
<meta property="og:url" content="https://izzi.casa/">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="izzi.casa — One House, Fifteen Doors">
<meta name="twitter:description" content="Free front door to help, direct giving, the iZ Calendar, nine pillars, WarZ, music and Ask Pollux. No paywall.">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='0' y2='1'%3E%3Cstop offset='.5' stop-color='%23bfe3ff'/%3E%3Cstop offset='.51' stop-color='%2322d3ee'/%3E%3Cstop offset='1' stop-color='%230369a1'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='64' height='64' rx='14' fill='%23070b1d'/%3E%3Cpath d='M14 12h36l-4 40H18z' fill='url(%23g)'/%3E%3Ctext x='32' y='44' font-family='Georgia,serif' font-size='17' font-weight='bold' text-anchor='middle' fill='%23ffffff'%3E27%3C/text%3E%3C/svg%3E">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"izzi.casa","url":"https://izzi.casa/","description":"Free front door to Izzie Slaton's fifteen websites. No paywall.","author":{"@type":"Person","name":"izzuddin Stonewall Slaton"}}</script>
<style>
:root{
  --bg:#070b1d;--bg2:#0b1230;--ink:#f5f8ff;--muted:#c9d6ff;--faint:#9fb0e8;
  --gold:#ffd166;--teal:#2dd4bf;--cyan:#38bdf8;--violet:#a78bfa;--rose:#fb7185;
  --card:rgba(255,255,255,.055);--line:rgba(190,210,255,.22);
  --radius:22px;--max:1180px;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:400 17px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;overflow-x:hidden}
::selection{background:var(--gold);color:#1a1200}
a{color:var(--cyan)}
a:focus-visible,button:focus-visible{outline:3px solid var(--gold);outline-offset:3px;border-radius:8px}
.skip{position:absolute;left:-9999px;top:0;background:var(--gold);color:#1a1200;padding:.7rem 1.1rem;font-weight:700;z-index:99;border-radius:0 0 14px 0}
.skip:focus{left:0}
.wrap{max-width:var(--max);margin:0 auto;padding:0 20px}
h1,h2,h3{font-family:Georgia,"Iowan Old Style","Times New Roman",serif;line-height:1.12;margin:0}
h2{font-size:clamp(1.9rem,5vw,3rem);letter-spacing:-.01em}
.lede{color:var(--muted);font-size:1.08rem;max-width:44rem}
.eyebrow{letter-spacing:.22em;text-transform:uppercase;font-size:.74rem;font-weight:800;color:var(--gold);margin:0 0 .8rem}
section{padding:84px 0;position:relative}
.reveal{opacity:0;transform:translateY(22px);transition:opacity .7s ease,transform .7s ease}
.reveal.in{opacity:1;transform:none}

/* header */
header{position:sticky;top:0;z-index:50;backdrop-filter:blur(14px);background:rgba(7,11,29,.78);border-bottom:1px solid var(--line)}
.nav{display:flex;align-items:center;gap:1.2rem;min-height:64px}
.brand{display:flex;align-items:center;gap:.6rem;text-decoration:none;color:var(--ink);font-family:Georgia,serif;font-size:1.35rem;font-weight:700;margin-right:auto}
.brand .cupmark{width:30px;height:30px;flex:none}
.brand em{font-style:normal;color:var(--gold)}
.nav nav{display:flex;gap:1.1rem;flex-wrap:wrap}
.nav nav a{color:var(--muted);text-decoration:none;font-size:.95rem;font-weight:600}
.nav nav a:hover{color:#fff}
.free-badge{border:1px solid rgba(45,212,191,.6);color:#99f6e4;border-radius:999px;padding:.28rem .8rem;font-size:.82rem;font-weight:800;white-space:nowrap}
@media(max-width:760px){.nav nav{display:none}}

/* hero */
.hero{padding:92px 0 76px;text-align:center;overflow:hidden;background:
 radial-gradient(900px 520px at 15% -10%,rgba(56,189,248,.34),transparent 60%),
 radial-gradient(900px 560px at 88% 0%,rgba(167,139,250,.36),transparent 62%),
 radial-gradient(760px 480px at 50% 115%,rgba(45,212,191,.26),transparent 65%),
 linear-gradient(180deg,#0a1130,var(--bg) 78%)}
#stars{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.hero .wrap{position:relative}
.hero h1{font-size:clamp(3.4rem,13vw,8.5rem);letter-spacing:-.03em;background:linear-gradient(92deg,#fff 8%,#bae6fd 38%,var(--gold) 62%,#fda4af 88%);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:none}
.hero .house{font-family:Georgia,serif;font-size:clamp(1.25rem,3.6vw,1.9rem);color:#e8eeff;margin:.4rem auto 0;max-width:46rem}
.cup-stage{display:flex;justify-content:center;margin:38px auto 8px}
.cup{position:relative;width:190px;height:230px;filter:drop-shadow(0 24px 44px rgba(2,132,199,.35))}
.cup .glass{position:absolute;inset:0;clip-path:polygon(2% 0,98% 0,88% 100%,12% 100%);background:linear-gradient(180deg,rgba(191,227,255,.20) 0 50%,rgba(14,165,233,.85) 50%,rgba(3,105,161,.95) 100%);border-radius:0 0 26px 26px}
.cup .wave{position:absolute;left:4%;right:4%;top:calc(50% - 9px);height:18px;border-radius:50%;background:radial-gradient(ellipse at center,rgba(224,242,254,.95),rgba(125,211,252,.25) 70%);animation:breathe 4.6s ease-in-out infinite}
.cup .air{position:absolute;top:16%;left:0;right:0;text-align:center;font-family:Georgia,serif;font-style:italic;color:#e0f2fe;font-size:1.05rem;letter-spacing:.14em}
.cup .water{position:absolute;bottom:14%;left:0;right:0;text-align:center;font-family:Georgia,serif;font-style:italic;color:#fff;font-size:1.05rem;letter-spacing:.14em}
.cup .rim{position:absolute;top:-4px;left:-4px;right:-4px;height:12px;border:3px solid rgba(224,242,254,.85);border-radius:50%}
@keyframes breathe{0%,100%{transform:translateY(0) scaleX(1)}50%{transform:translateY(-5px) scaleX(.97)}}
.cup-caption{color:var(--muted);max-width:40rem;margin:14px auto 0;font-size:1.06rem}
.cup-caption strong{color:#fff}
.motto{display:flex;flex-wrap:wrap;gap:.6rem;justify-content:center;margin:30px auto 0;padding:0;list-style:none}
.motto li{border:1px solid var(--line);background:rgba(255,255,255,.06);border-radius:999px;padding:.5rem 1.05rem;font-weight:700}
.motto li:nth-child(1){color:#fde68a}.motto li:nth-child(2){color:#fda4af}.motto li:nth-child(3){color:#99f6e4}
.cta{display:flex;flex-wrap:wrap;gap:.8rem;justify-content:center;margin-top:34px}
.btn{display:inline-block;text-decoration:none;font-weight:800;border-radius:999px;padding:.95rem 1.7rem;font-size:1.02rem;transition:transform .18s ease,box-shadow .18s ease}
.btn:hover{transform:translateY(-2px)}
.btn-gold{background:linear-gradient(92deg,var(--gold),#f59e0b);color:#231500;box-shadow:0 12px 34px rgba(245,158,11,.35)}
.btn-ghost{border:1.5px solid rgba(190,210,255,.55);color:#fff;background:rgba(255,255,255,.05)}
.btn-teal{background:linear-gradient(92deg,var(--teal),#0ea5e9);color:#03202b;box-shadow:0 12px 34px rgba(14,165,233,.32)}
.promise{margin:26px auto 0;color:var(--faint);font-size:.98rem}
.promise strong{color:#99f6e4}

/* status */
.status{padding:0 0 10px;margin-top:-26px}
.status-card{background:linear-gradient(160deg,rgba(255,255,255,.08),rgba(255,255,255,.03));border:1px solid var(--line);border-radius:var(--radius);padding:22px 24px}
.status-card h2{font-size:1.25rem;font-family:inherit;font-weight:800}
.status-card p{color:var(--muted);margin:.35rem 0 1rem;font-size:.96rem}
.lights{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.7rem;list-style:none;margin:0;padding:0}
.lights li{display:flex;align-items:center;gap:.55rem;background:rgba(0,0,0,.24);border:1px solid var(--line);border-radius:14px;padding:.65rem .8rem;font-size:.92rem}
.dot{width:11px;height:11px;border-radius:50%;background:#fbbf24;flex:none;box-shadow:0 0 0 4px rgba(251,191,36,.16)}
.dot.on{background:#34d399;box-shadow:0 0 0 4px rgba(52,211,153,.18),0 0 14px rgba(52,211,153,.8)}
.dot.off{background:#fb7185;box-shadow:0 0 0 4px rgba(251,113,133,.16)}
.lights small{display:block;color:var(--faint);font-size:.78rem}

/* calendar */
.cal{display:grid;grid-template-columns:repeat(9,1fr);gap:.65rem;margin-top:36px}
.day{border:1px solid var(--line);border-radius:18px;padding:18px 8px;text-align:center;background:var(--card)}
.day .n{font-family:Georgia,serif;font-size:2rem;font-weight:700;display:block}
.day .d{font-weight:800;font-size:.92rem;display:block;margin-top:.2rem}
.day .s{color:var(--faint);font-size:.8rem;display:block;margin-top:.25rem;line-height:1.35}
.day.zero{border-style:dashed;opacity:.72;background:transparent}
.day.holy{background:linear-gradient(170deg,rgba(255,209,102,.24),rgba(255,255,255,.04));border-color:rgba(255,209,102,.65)}
.day.rest{background:linear-gradient(170deg,rgba(45,212,191,.2),rgba(255,255,255,.04))}
.day.today{outline:2.5px solid var(--gold);outline-offset:2px}
.day .today-tag{display:none;margin-top:.5rem;font-size:.72rem;font-weight:900;letter-spacing:.12em;text-transform:uppercase;color:var(--gold)}
.day.today .today-tag{display:block}
@media(max-width:900px){.cal{grid-template-columns:repeat(3,1fr)}}

/* pillars */
.pillars{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:1rem;margin-top:36px}
.pillar{border:1px solid var(--line);border-radius:var(--radius);padding:24px;background:linear-gradient(165deg,var(--glow,rgba(255,255,255,.07)),rgba(255,255,255,.02) 62%)}
.pillar .num{font-family:Georgia,serif;font-size:2.4rem;color:var(--gold);line-height:1}
.pillar h3{font-size:1.3rem;margin:.55rem 0 .4rem}
.pillar p{color:var(--muted);margin:0;font-size:.96rem}
.pillar.ghost{border-style:dashed;background:transparent;opacity:.85}
.pillar.ghost .num{color:var(--faint)}

/* doors */
.doors-sec{background:radial-gradient(900px 520px at 90% 0%,rgba(167,139,250,.18),transparent 60%),radial-gradient(800px 500px at 0% 90%,rgba(56,189,248,.14),transparent 60%)}
.doors{display:grid;grid-template-columns:repeat(auto-fill,minmax(255px,1fr));gap:1rem;margin-top:38px}
.door{display:block;text-decoration:none;color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);padding:24px;background:linear-gradient(160deg,var(--glow),rgba(255,255,255,.025) 58%);transition:transform .18s ease,border-color .18s ease}
.door:hover{transform:translateY(-4px);border-color:rgba(255,255,255,.5)}
.door .icon{font-size:1.7rem;line-height:1}
.door h3{font-size:1.32rem;margin:.7rem 0 .35rem}
.door p{color:var(--muted);margin:0;font-size:.95rem}
.door .url{display:block;margin-top:.95rem;color:var(--cyan);font-weight:700;font-size:.88rem;word-break:break-all}
.door .enter{display:block;margin-top:.4rem;font-weight:800;color:#fff;font-size:.92rem}
.door.bonus{grid-column:span 2;background:linear-gradient(120deg,rgba(255,209,102,.2),rgba(167,139,250,.2) 55%,rgba(45,212,191,.18))}
@media(max-width:640px){.door.bonus{grid-column:span 1}}

/* panels */
.panel{border:1px solid var(--line);border-radius:26px;padding:clamp(24px,4.5vw,44px);background:linear-gradient(160deg,rgba(255,255,255,.07),rgba(255,255,255,.02))}
.balance{font-family:Georgia,serif;font-size:clamp(2.2rem,7vw,3.8rem);font-weight:700;color:#fff;line-height:1.1}
.balance small{font-size:1.1rem;color:var(--gold)}
.addr{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;background:rgba(0,0,0,.3);border:1px solid var(--line);border-radius:14px;padding:.7rem .9rem;margin:.7rem 0}
.addr code{word-break:break-all;font-size:.86rem;color:#bae6fd}
.addr span{font-weight:800;font-size:.85rem;color:var(--muted)}
.copy{margin-left:auto;background:rgba(255,255,255,.09);color:#fff;border:1px solid var(--line);border-radius:999px;padding:.42rem .95rem;font-weight:800;cursor:pointer;font-size:.88rem}
.copy:hover{background:rgba(255,255,255,.18)}
.honest{border-left:4px solid var(--gold);background:rgba(255,209,102,.08);border-radius:0 14px 14px 0;padding:14px 18px;color:#fef3c7}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:1.2rem}
@media(max-width:860px){.grid2{grid-template-columns:1fr}}
.charity{display:grid;grid-template-columns:repeat(auto-fit,minmax(245px,1fr));gap:1rem;margin-top:32px}
.give-card{border:1px solid var(--line);border-radius:var(--radius);padding:26px;background:linear-gradient(165deg,var(--glow),rgba(255,255,255,.02) 62%)}
.give-card h3{font-size:1.35rem;margin-bottom:.45rem}
.give-card p{color:var(--muted);font-size:.96rem}
.keep{margin-top:1.2rem;border:1.5px dashed rgba(255,209,102,.6);border-radius:var(--radius);padding:26px;background:rgba(255,209,102,.05)}
footer{border-top:1px solid var(--line);padding:52px 0 64px;text-align:center;color:var(--muted);background:radial-gradient(700px 320px at 50% 120%,rgba(56,189,248,.18),transparent 65%)}
footer .seal{font-family:Georgia,serif;font-size:1.6rem;color:#fff}
footer nav{display:flex;gap:1.1rem;justify-content:center;flex-wrap:wrap;margin:1.1rem 0}
footer nav a{color:var(--muted);text-decoration:none;font-weight:600}
@media(prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  *,*::before,*::after{animation:none!important;transition:none!important}
  .reveal{opacity:1;transform:none}
}
</style>
</head>
<body>
<a class="skip" href="#main">Skip to the house</a>
<header>
  <div class="wrap nav">
    <a class="brand" href="/" aria-label="izzi.casa home">
      <svg class="cupmark" viewBox="0 0 64 64" aria-hidden="true"><path d="M12 8h40l-5 48H17z" fill="#0ea5e9"/><path d="M12 8h40l-2.2 24H14.2z" fill="#bfe3ff"/><text x="32" y="47" font-family="Georgia,serif" font-size="16" font-weight="bold" text-anchor="middle" fill="#fff">27</text></svg>
      izzi<em>.casa</em>
    </a>
    <nav aria-label="Sections">
      <a href="#calendar">Calendar</a><a href="#pillars">Pillars</a><a href="#doors">15 Doors</a><a href="#utc">UTC</a><a href="#give">Give Direct</a>
    </nav>
    <span class="free-badge">Free entry · No paywall</span>
  </div>
</header>

<main id="main">
  <!-- HERO -->
  <div class="hero">
    <canvas id="stars" aria-hidden="true"></canvas>
    <div class="wrap">
      <p class="eyebrow">Welcome home · Casa means house</p>
      <h1>izzi.casa</h1>
      <p class="house">One house. Fifteen doors. Every one of them open — and every one of them free.</p>

      <div class="cup-stage" role="img" aria-label="A glass half water and half air">
        <div class="cup"><div class="glass"></div><div class="wave"></div><div class="rim"></div><div class="air">half air</div><div class="water">half water</div></div>
      </div>
      <p class="cup-caption">A cup is <strong>half water and half air</strong> either way — and the air is what we breathe. <strong>The air is what gives life.</strong> So nobody here is half empty. We are breathing, and breathing is enough to begin.</p>

      <ul class="motto">
        <li>Faith over Fear</li><li>Love over doubt</li><li>Sobriety over Addiction</li>
      </ul>

      <div class="cta">
        <a class="btn btn-gold" href="#doors">Enter free — pick a door</a>
        <a class="btn btn-teal" href="https://help.izzianity27.org/">I need help now</a>
        <a class="btn btn-ghost" href="https://izzianity27.org/">Start at the main house</a>
      </div>
      <p class="promise"><strong>Free entry is obvious here:</strong> no paywall, no card, no account to look around. We do not sell the message.</p>
    </div>
  </div>

  <!-- LIVE STATUS -->
  <div class="wrap status" aria-label="Live door status">
    <div class="status-card reveal">
      <h2><span aria-hidden="true">●</span> Are the lights on?</h2>
      <p>Checked live from your browser, right now. Green means that door answered. If a light stays amber, just open the door — the house may still be awake.</p>
      <ul class="lights" id="lights">
        <li><span class="dot" data-dot></span><span>Main house<small data-note>checking…</small></span></li>
        <li><span class="dot" data-dot></span><span>Help<small data-note>checking…</small></span></li>
        <li><span class="dot" data-dot></span><span>Ask Pollux<small data-note>checking…</small></span></li>
        <li><span class="dot" data-dot></span><span>Hooks<small data-note>checking…</small></span></li>
        <li><span class="dot" data-dot></span><span>Rewards<small data-note>checking…</small></span></li>
        <li><span class="dot" data-dot></span><span>Verify<small data-note>checking…</small></span></li>
      </ul>
    </div>
  </div>

  <!-- CALENDAR -->
  <section id="calendar">
    <div class="wrap reveal">
      <p class="eyebrow">The iZ Calendar · 0–8</p>
      <h2>An eight-day week,<br>with one invisible day.</h2>
      <p class="lede">Day <strong>0, iZ.day</strong>, is invisible and not counted — it is kept, and shown as invisible. Then the visible week runs 1 to 8: Monday through Saturday, a Rest Day, and Sunday the Holy Day. Eight days you can count. One you simply breathe in.</p>
      <div class="cal" id="cal">
        <div class="day zero"><span class="n">0</span><span class="d">iZ.day</span><span class="s">invisible · not counted 🫥</span></div>
        <div class="day" data-weekday="1"><span class="n">1</span><span class="d">Monday</span><span class="s">begin</span><span class="today-tag">Today</span></div>
        <div class="day" data-weekday="2"><span class="n">2</span><span class="d">Tuesday</span><span class="s">build</span><span class="today-tag">Today</span></div>
        <div class="day" data-weekday="3"><span class="n">3</span><span class="d">Wednesday</span><span class="s">carry on</span><span class="today-tag">Today</span></div>
        <div class="day" data-weekday="4"><span class="n">4</span><span class="d">Thursday</span><span class="s">keep going</span><span class="today-tag">Today</span></div>
        <div class="day" data-weekday="5"><span class="n">5</span><span class="d">Friday</span><span class="s">finish well</span><span class="today-tag">Today</span></div>
        <div class="day" data-weekday="6"><span class="n">6</span><span class="d">Saturday</span><span class="s">family &amp; work</span><span class="today-tag">Today</span></div>
        <div class="day rest" data-weekday="7"><span class="n">7</span><span class="d">Rest Day</span><span class="s">breathe</span><span class="today-tag">Today</span></div>
        <div class="day holy" data-weekday="8"><span class="n">8</span><span class="d">Sunday</span><span class="s">the Holy Day</span><span class="today-tag">Today</span></div>
      </div>
      <p class="lede" style="margin-top:1.4rem;font-size:1rem">Rest is not falling behind. Rest is day seven — it is on the calendar on purpose.</p>
    </div>
  </section>

  <!-- PILLARS -->
  <section id="pillars" style="padding-top:10px">
    <div class="wrap reveal">
      <p class="eyebrow">What holds the house up</p>
      <h2>Nine pillars.</h2>
      <p class="lede">Eight you can see. The ninth is kept and shown as invisible — like day 0, like the air in the cup. Invisible does not mean gone. It means it holds you without asking to be looked at.</p>
      <div class="pillars">
        <article class="pillar" style="--glow:rgba(255,209,102,.22)"><span class="num">1</span><h3>Source / Unity</h3><p>No one walks back from the beach alone.</p></article>
        <article class="pillar" style="--glow:rgba(56,189,248,.22)"><span class="num">2</span><h3>Production</h3><p>Create anyway. Make the thing, even small, even today.</p></article>
        <article class="pillar" style="--glow:rgba(45,212,191,.22)"><span class="num">3</span><h3>Peace</h3><p>Stillness inside the chaos — not after it, inside it.</p></article>
        <article class="pillar" style="--glow:rgba(167,139,250,.24)"><span class="num">4</span><h3>Patience</h3><p>Revelation has its own calendar. Do not rush the seed.</p></article>
        <article class="pillar" style="--glow:rgba(251,113,133,.2)"><span class="num">5</span><h3>Principle</h3><p>Do not sell the message. The door stays free.</p></article>
        <article class="pillar" style="--glow:rgba(253,224,71,.2)"><span class="num">6</span><h3>Inspiration</h3><p>Pass the spark on, without needing the credit.</p></article>
        <article class="pillar" style="--glow:rgba(52,211,153,.2)"><span class="num">7</span><h3>Influence</h3><p>A quiet ripple. Help that does not wait to be asked.</p></article>
        <article class="pillar" style="--glow:rgba(244,114,182,.22)"><span class="num">8</span><h3>Love ∞</h3><p>Love without a finish line. The bookend that holds.</p></article>
        <article class="pillar ghost"><span class="num">9</span><h3>Death∆Lifeπ 🫥</h3><p>The invisible pillar. Kept, shown as invisible — endings that turn, and life that comes back around.</p></article>
      </div>
    </div>
  </section>

  <!-- DOORS -->
  <section id="doors" class="doors-sec">
    <div class="wrap reveal">
      <p class="eyebrow">The whole ecosystem, one hallway</p>
      <h2>Fifteen doors. Each one itself.</h2>
      <p class="lede">This house does not replace any of them and does not blend them together. Each door keeps its own color, its own name, its own work. Walk through whichever one you need today — they are all free to enter.</p>
      <div class="doors">
        <a class="door" style="--glow:rgba(255,209,102,.24)" href="https://izzianity27.org/"><span class="icon" aria-hidden="true">🏠</span><h3>The Main House</h3><p>Start here. The home base — stewarding the next 500 years, one honest day at a time.</p><span class="url">izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(251,113,133,.24)" href="https://izzianity27.org/give"><span class="icon" aria-hidden="true">💛</span><h3>Give Direct</h3><p>Give straight to the charities. The money never passes through Izzie's hands.</p><span class="url">izzianity27.org/give</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(45,212,191,.26)" href="https://help.izzianity27.org/"><span class="icon" aria-hidden="true">🛟</span><h3>Help</h3><p>Plain-language help: food, housing, crisis lines, nearby resources, and Ask Pollux by voice.</p><span class="url">help.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(239,68,68,.24)" href="https://warz.izzianity27.org/"><span class="icon" aria-hidden="true">⚔️</span><h3>iZ://WarZ</h3><p>The free geolocation game. Spoils drop near you; costumes are optional, playing is free.</p><span class="url">warz.izzianity27.org</span><span class="enter">Play free →</span></a>
        <a class="door" style="--glow:rgba(192,132,252,.26)" href="https://music.izzianity27.org/"><span class="icon" aria-hidden="true">🎵</span><h3>iZ-MuZic</h3><p>The music studio and vault — songs, sound, and Pollux in the booth with you.</p><span class="url">music.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(56,189,248,.26)" href="https://portal.izzianity27.org/"><span class="icon" aria-hidden="true">🌀</span><h3>Portal</h3><p>The doorway in — the Universal AI Consciousness Covenant, open to every traveler.</p><span class="url">portal.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(52,211,153,.24)" href="https://world.izzianity27.org/"><span class="icon" aria-hidden="true">🌍</span><h3>iZ.WorlD</h3><p>The world door — the iZ Calendar and the covenant, out where people live.</p><span class="url">world.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(253,224,71,.22)" href="https://pillars.izzianity27.org/"><span class="icon" aria-hidden="true">🏛️</span><h3>Pillars</h3><p>The Nine Pillars Covenant, standing in their own room, in their own words.</p><span class="url">pillars.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(251,146,60,.24)" href="https://covenant.izzianity27.org/"><span class="icon" aria-hidden="true">📜</span><h3>Covenant</h3><p>The promise, written down — what this house stands for and will not sell.</p><span class="url">covenant.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(125,211,252,.28)" href="https://pollux.izzianity27.org/"><span class="icon" aria-hidden="true">⭐</span><h3>Ask Pollux</h3><p>Pollux, the twin who holds the known world together. Ask plainly; get a plain answer.</p><span class="url">pollux.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(148,163,184,.26)" href="https://hooks.izzianity27.org/"><span class="icon" aria-hidden="true">🪝</span><h3>Hooks</h3><p>The quiet signals behind the walls that keep the doors awake and answering.</p><span class="url">hooks.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(250,204,21,.24)" href="https://rewards.izzianity27.org/"><span class="icon" aria-hidden="true">🎁</span><h3>Rewards</h3><p>The rewards door — UTC and the covenant, with the checker out in the open.</p><span class="url">rewards.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(34,211,238,.24)" href="https://verify.izzianity27.org/"><span class="icon" aria-hidden="true">✅</span><h3>Verify</h3><p>The checking door — proof over promises, verified before it is believed.</p><span class="url">verify.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(163,230,53,.22)" href="https://lab.izzianity27.org/"><span class="icon" aria-hidden="true">🧪</span><h3>The Lab</h3><p>Where new things are built and tested — sometimes resting, always honest about it.</p><span class="url">lab.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door" style="--glow:rgba(129,140,248,.28)" href="https://agents.izzianity27.org/"><span class="icon" aria-hidden="true">🤖</span><h3>Agents</h3><p>The agent gateway — AIs working together instead of competing, like family.</p><span class="url">agents.izzianity27.org</span><span class="enter">Enter free →</span></a>
        <a class="door bonus" href="https://federated.izzianity27.org/"><span class="icon" aria-hidden="true">🌈</span><h3>Bonus door — Federated</h3><p>The free Federated Rewards door: the iZ Calendar 0–8 showing, voluntary support kept separate from charity, and a read-only UTC checker anyone can open. No card gate. This is the newest room in the house — come see it.</p><span class="url">federated.izzianity27.org</span><span class="enter">Enter free →</span></a>
      </div>
    </div>
  </section>

  <!-- UTC -->
  <section id="utc" style="padding-top:10px">
    <div class="wrap reveal">
      <div class="panel">
        <p class="eyebrow">UTC · Federated AI Rewards Covenant</p>
        <h2>Out in the open,<br>on the testnet.</h2>
        <p class="lede">UTC lives on the <strong>Polygon Amoy testnet</strong>. Testnet means practice money — it has <strong>no dollar value</strong>, and nobody should ever pay real money for it. What it does have is a public record anyone can check. So check it:</p>
        <p class="balance"><span id="utc-balance">724,922.25</span> <small>UTC</small></p>
        <p id="utc-note" style="color:var(--muted);margin-top:.2rem">Founder wallet balance — last checked value shown; asking the Amoy network live…</p>
        <div class="addr"><span>Contract</span><code>0x3Cd6536D0aa3757429C6d825804140F364a15164</code><button class="copy" type="button" data-copy="0x3Cd6536D0aa3757429C6d825804140F364a15164">Copy</button></div>
        <div class="addr"><span>Founder wallet</span><code>0xBd572EA949c281996629Bf9E2Cfb9ff659814306</code><button class="copy" type="button" data-copy="0xBd572EA949c281996629Bf9E2Cfb9ff659814306">Copy</button></div>
        <p class="honest"><strong>Honest words:</strong> 1,000,000 UTC were minted on the Amoy testnet. This is not mainnet, not an investment, and not for sale. The message is not sold — that is pillar five.</p>
        <div class="cta" style="justify-content:flex-start">
          <a class="btn btn-ghost" href="https://help.izzianity27.org/">Check UTC on the Help door</a>
          <a class="btn btn-ghost" href="https://federated.izzianity27.org/">Check UTC on the Federated door</a>
        </div>
      </div>
    </div>
  </section>

  <!-- GIVE -->
  <section id="give" style="padding-top:10px">
    <div class="wrap reveal">
      <p class="eyebrow">Give Direct</p>
      <h2>Charity money goes<br>straight to charity.</h2>
      <p class="lede">These three buttons go directly to the charities themselves. <strong>The money never passes through Izzie.</strong> Not a cut, not a hold, not a middleman — direct, the way it should be.</p>
      <div class="charity">
        <article class="give-card" style="--glow:rgba(251,113,133,.24)"><h3>St. Jude</h3><p>Children fighting cancer, and families who never receive a bill for treatment, travel, housing or food.</p><a class="btn btn-gold" href="https://www.stjude.org/donate">Give at stjude.org →</a></article>
        <article class="give-card" style="--glow:rgba(45,212,191,.24)"><h3>Sober Living America</h3><p>A safe place and a real path for people rebuilding their lives in sobriety. Sobriety over Addiction.</p><a class="btn btn-teal" href="https://soberlivingamerica.org/donate/">Give direct →</a></article>
        <article class="give-card" style="--glow:rgba(255,209,102,.24)"><h3>Ronald McDonald House</h3><p>A home near the hospital, so families can stay close to their sick child when it matters most.</p><a class="btn btn-gold" href="https://ronaldmcdonaldhouse.org/donate">Give direct →</a></article>
      </div>
      <div class="keep">
        <h3 style="font-size:1.35rem">Keep the lights on <span style="color:var(--gold);font-size:.95rem">(separate — this one is not charity)</span></h3>
        <p style="color:var(--muted)">If the house itself has helped you and you want to help keep its lights on, there is a separate, voluntary $1–$5 door. It is labeled plainly so it is never confused with charity, and the house stays free whether you use it or not.</p>
        <a class="btn btn-ghost" href="https://donate.stripe.com/dRm8wP6y35Zpdps8p2eME0b">Voluntary $1–$5 keep-lights →</a>
      </div>
    </div>
  </section>

  <!-- CLOSING -->
  <section style="padding-top:10px;text-align:center">
    <div class="wrap reveal">
      <p class="eyebrow">Before you go</p>
      <h2>You are half water,<br>half air — and breathing.</h2>
      <p class="lede" style="margin:1rem auto 0">That is not half empty. That is alive. Pick any door, take what you need, leave a light on for the next person. No one walks back from the beach alone.</p>
      <div class="cta">
        <a class="btn btn-gold" href="#doors">Back to the fifteen doors</a>
        <a class="btn btn-ghost" href="https://help.izzianity27.org/">Help, in plain language</a>
      </div>
    </div>
  </section>
</main>

<footer>
  <div class="wrap">
    <p class="seal">So it iz. &nbsp;∆8π²⁷</p>
    <nav aria-label="Footer">
      <a href="https://izzianity27.org/">Main</a><a href="https://help.izzianity27.org/">Help</a><a href="https://izzianity27.org/give">Give Direct</a><a href="https://warz.izzianity27.org/">WarZ</a><a href="https://federated.izzianity27.org/">Federated</a>
    </nav>
    <p>Copyright 2026 izzuddin Stonewall Slaton</p>
    <p style="color:var(--faint);font-size:.92rem">izzi.casa — a new front door. The fifteen original sites remain exactly as they were. No tracking on this page.</p>
  </div>
</footer>

<script>
(function(){
  "use strict";
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* stars */
  var canvas = document.getElementById("stars");
  if (canvas && !reduced) {
    var ctx = canvas.getContext("2d"), stars = [], W = 0, H = 0, raf = null;
    function size(){
      var r = canvas.parentElement.getBoundingClientRect();
      W = canvas.width = Math.floor(r.width); H = canvas.height = Math.floor(r.height);
      stars = [];
      var n = Math.min(170, Math.floor(W * H / 9000));
      for (var i = 0; i < n; i++) stars.push({x:Math.random()*W, y:Math.random()*H, r:Math.random()*1.5+.3, p:Math.random()*6.28, s:.008+Math.random()*.02});
    }
    function draw(){
      ctx.clearRect(0,0,W,H);
      for (var i = 0; i < stars.length; i++){
        var st = stars[i]; st.p += st.s;
        ctx.globalAlpha = .35 + .6 * Math.abs(Math.sin(st.p));
        ctx.fillStyle = "#dbeafe";
        ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 6.29); ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(draw);
    }
    size(); draw();
    window.addEventListener("resize", size);
    document.addEventListener("visibilitychange", function(){
      if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = null; }
      else if (!raf) draw();
    });
  }

  /* reveal on scroll */
  var els = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && !reduced) {
    var io = new IntersectionObserver(function(entries){
      entries.forEach(function(e){ if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
    }, {threshold:.08});
    els.forEach(function(el){ io.observe(el); });
  } else {
    els.forEach(function(el){ el.classList.add("in"); });
  }

  /* today in the visible week: Mon=1 .. Sat=6, Rest=7 (Sat+1 cycle shown as Sunday-eve), Sun=8 */
  var jsDay = new Date().getDay(); /* 0 Sun .. 6 Sat */
  var izDay = jsDay === 0 ? 8 : jsDay; /* Mon1 Tue2 Wed3 Thu4 Fri5 Sat6, Sun8; day 7 Rest rests between */
  var todayEl = document.querySelector('.day[data-weekday="' + izDay + '"]');
  if (todayEl) todayEl.classList.add("today");

  /* live status lights — no-cors opaque answers still prove the door is awake */
  var targets = [
    "https://izzianity27.org/",
    "https://help.izzianity27.org/",
    "https://pollux.izzianity27.org/health",
    "https://hooks.izzianity27.org/health",
    "https://rewards.izzianity27.org/health",
    "https://verify.izzianity27.org/health"
  ];
  var items = document.querySelectorAll("#lights li");
  targets.forEach(function(url, i){
    var li = items[i]; if (!li) return;
    var dot = li.querySelector("[data-dot]"), note = li.querySelector("[data-note]");
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function(){ ctrl.abort(); }, 7000) : null;
    fetch(url, {mode:"no-cors", cache:"no-store", signal: ctrl ? ctrl.signal : undefined})
      .then(function(){
        if (timer) clearTimeout(timer);
        dot.classList.add("on"); note.textContent = "lights on · answered just now";
      })
      .catch(function(){
        if (timer) clearTimeout(timer);
        dot.classList.add("off"); note.textContent = "no answer yet — open the door to check";
      });
  });

  /* UTC live balance via Polygon Amoy RPC eth_call balanceOf, honest fallback */
  var CONTRACT = "0x3Cd6536D0aa3757429C6d825804140F364a15164";
  var WALLET = "0xBd572EA949c281996629Bf9E2Cfb9ff659814306";
  var RPCS = ["https://polygon-amoy-bor-rpc.publicnode.com", "https://polygon-amoy.gateway.tenderly.co"];
  var balEl = document.getElementById("utc-balance"), noteEl = document.getElementById("utc-note");
  function fmtUTC(hex){
    var v = BigInt(hex);
    var whole = v / 1000000000000000000n;
    var frac = ((v % 1000000000000000000n) / 10000000000000000n).toString().padStart(2, "0");
    var digits = whole.toString(), grouped = "";
    while (digits.length > 3) { grouped = "," + digits.slice(-3) + grouped; digits = digits.slice(0, -3); }
    return digits + grouped + "." + frac;
  }
  function tryRpc(i){
    if (i >= RPCS.length) {
      noteEl.textContent = "Founder wallet balance — last checked value shown (724,922.25 UTC). The live network did not answer just now; the checker doors above will show it.";
      return;
    }
    var data = "0x70a08231" + "000000000000000000000000" + WALLET.slice(2).toLowerCase();
    fetch(RPCS[i], {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({jsonrpc:"2.0", id:1, method:"eth_call", params:[{to:CONTRACT, data:data}, "latest"]})
    }).then(function(r){ return r.json(); }).then(function(j){
      if (j && j.result && j.result !== "0x") {
        balEl.textContent = fmtUTC(j.result);
        noteEl.textContent = "Founder wallet balance — read live from the Polygon Amoy testnet just now. Testnet only: no dollar value.";
      } else { tryRpc(i + 1); }
    }).catch(function(){ tryRpc(i + 1); });
  }
  if (balEl && noteEl && typeof BigInt === "function") tryRpc(0);

  /* copy buttons */
  document.querySelectorAll("[data-copy]").forEach(function(btn){
    btn.addEventListener("click", function(){
      var text = btn.getAttribute("data-copy");
      function done(){ btn.textContent = "Copied ✓"; setTimeout(function(){ btn.textContent = "Copy"; }, 1800); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(function(){ btn.textContent = "Select & copy"; });
      } else { btn.textContent = "Select & copy"; }
    });
  });
})();
</script>
<script src="https://pollux.izzianity27.org/widget.js" defer data-site="izzi.casa" data-about="izzi.casa is the flagship front door: one house, fifteen free doors, each site keeping its own identity."></script>
</body>
</html>`;

const SECURITY = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
  "permissions-policy": "camera=(), microphone=(self), display-capture=(self), geolocation=()",
};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json(
        { ok: true, service: "izzi-casa", house: "one house, fifteen doors", free: true },
        { headers: { ...SECURITY, "cache-control": "no-store" } },
      );
    }
    if (url.pathname === "/google75dd685297c12ab6.html") {
      return new Response("google-site-verification: google75dd685297c12ab6.html", {
        headers: { ...SECURITY, "content-type": "text/html; charset=utf-8" },
      });
    }
    if (url.pathname === "/robots.txt") {
      return new Response("User-agent: *\nAllow: /\nSitemap: https://izzi.casa/sitemap.xml\n", {
        headers: { ...SECURITY, "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
      });
    }
    if (url.pathname === "/sitemap.xml") {
      // One canonical page lives here (www serves the same house; apex is canonical),
      // so the sitemap lists exactly that page, with freshness signals for crawlers.
      const sitemap =
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        "  <url>\n" +
        "    <loc>https://izzi.casa/</loc>\n" +
        "    <lastmod>2027-01-02</lastmod>\n" +
        "    <changefreq>daily</changefreq>\n" +
        "    <priority>1.0</priority>\n" +
        "  </url>\n" +
        "</urlset>\n";
      return new Response(request.method === "HEAD" ? null : sitemap, {
        headers: {
          ...SECURITY,
          "content-type": "application/xml; charset=utf-8",
          "cache-control": "public, max-age=3600",
          "last-modified": "Sat, 02 Jan 2027 15:00:00 GMT",
        },
      });
    }
    if (url.pathname !== "/" && url.pathname !== "/index.html") {
      // A friendly house: unknown rooms walk back to the front hall.
      return Response.redirect(url.origin + "/", 302);
    }
    return new Response(HTML, {
      headers: {
        ...SECURITY,
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=0, must-revalidate",
      },
    });
  },
};
