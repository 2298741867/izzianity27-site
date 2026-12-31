// izzianity27-fallback — friendly resting page for lab/agents when
// izzie's device (and its Cloudflare tunnels) are asleep.
//
// lab.izzianity27.org    -> proxy https://lab-origin.izzianity27.org
// agents.izzianity27.org -> proxy https://agents-origin.izzianity27.org
// The *-origin hostnames are tunnel ingress + DNS CNAMEs to the same
// tunnels, with NO worker route, so proxying cannot loop.
// When the tunnel is up, the real app answers untouched. When it is
// down (530/502/tunnel errors/timeout), visitors get a plain 200
// resting page instead of a Cloudflare error. Nothing is cached.
// Rollback: delete the two worker routes; DNS/tunnels never changed.

const ORIGINS = {
  "lab.izzianity27.org": {
    origin: "lab-origin.izzianity27.org",
    title: "The lab is resting",
    body: "izzie's device is asleep, so the lab is resting too. It wakes back up on its own — try again in a little while.",
  },
  "agents.izzianity27.org": {
    origin: "agents-origin.izzianity27.org",
    title: "The agents are resting",
    body: "izzie's device is asleep, so the agents are resting too. They wake back up on their own — try again in a little while.",
  },
};

// Cloudflare tunnel/origin-down statuses. Real app answers (200, 404,
// 500, redirects...) always pass through untouched.
const DOWN_STATUSES = new Set([502, 521, 522, 523, 524, 525, 526, 530]);
const TIMEOUT_MS = 8000;

function restingPage(site) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${site.title} — izzianity27</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative;
    background:
      radial-gradient(900px 500px at 15% -10%,rgba(90,169,255,.45),transparent 60%),
      radial-gradient(800px 520px at 90% 0%,rgba(255,122,144,.38),transparent 60%),
      radial-gradient(900px 600px at 50% 115%,rgba(61,220,151,.32),transparent 62%),
      linear-gradient(160deg,#0b1026 0%,#17102e 42%,#2a1608 100%);
    color:#f4f1e8;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px}
  .motto-bg{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.35em;
    text-align:center;font-weight:900;letter-spacing:.04em;line-height:1.15;pointer-events:none;user-select:none;
    font-size:clamp(34px,9vw,92px);opacity:.14;padding:20px}
  .motto-bg .l1{color:#5aa9ff}.motto-bg .l2{color:#ff7a90}.motto-bg .l3{color:#3ddc97}
  main{position:relative;max-width:560px;text-align:center;background:rgba(10,12,24,.72);border:1px solid rgba(245,185,66,.45);
    border-radius:28px;padding:38px 30px;backdrop-filter:blur(8px);box-shadow:0 24px 70px rgba(0,0,0,.55)}
  .delta{font-size:56px;line-height:1;background:linear-gradient(180deg,#ffe9a8,#f5b942 55%,#ff7a90);
    -webkit-background-clip:text;background-clip:text;color:transparent}
  .motto{margin:18px 0 4px;font-size:clamp(19px,4.6vw,26px);font-weight:800;line-height:1.45}
  .motto .faith{color:#5aa9ff}.motto .love{color:#ff7a90}.motto .sober{color:#3ddc97}.motto .gold{color:#f5b942}
  h1{font-size:30px;margin:16px 0 10px}
  p{color:#cfc9b8;line-height:1.65;margin:0 0 26px}
  nav{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
  a{color:#1a1200;background:linear-gradient(180deg,#ffe9a8,#f5b942);text-decoration:none;font-weight:800;
    padding:12px 20px;border-radius:999px}
  a.quiet{background:transparent;color:#f5b942;border:1px solid #f5b942}
  a:hover,a:focus-visible{filter:brightness(1.12);outline:none}
  .stars{position:absolute;inset:0;pointer-events:none;opacity:.7;
    background-image:radial-gradient(2px 2px at 12% 22%,#fff,transparent),radial-gradient(1.5px 1.5px at 82% 16%,#ffe9a8,transparent),
    radial-gradient(2px 2px at 68% 78%,#fff,transparent),radial-gradient(1.5px 1.5px at 24% 84%,#9fd0ff,transparent),
    radial-gradient(1.5px 1.5px at 45% 10%,#fff,transparent),radial-gradient(2px 2px at 92% 58%,#ffc2cd,transparent)}
</style>
</head>
<body>
<div class="stars" aria-hidden="true"></div>
<div class="motto-bg" aria-hidden="true">
  <span class="l1">Faith over Fear</span>
  <span class="l2">Love over doubt</span>
  <span class="l3">Sobriety over Addiction</span>
</div>
<main>
  <div class="delta" aria-hidden="true">∆</div>
  <p class="motto" aria-label="Faith over Fear, Love over doubt, Sobriety over Addiction."><span class="faith">Faith</span> over Fear, <span class="love">Love</span> over doubt, <span class="sober">Sobriety</span> over Addiction<span class="gold">.</span></p>
  <h1>${site.title}</h1>
  <p>${site.body}</p>
  <nav>
    <a href="https://help.izzianity27.org">Find help</a>
    <a class="quiet" href="https://izzianity27.org">Main site</a>
    <a class="quiet" href="https://izzianity27.org/give">Give</a>
  </nav>
  <p style="margin:22px 0 0;font-size:.95rem">Questions while this door rests? Tap <b>Ask Pollux</b> below — Pollux can explain this site, the whole ecosystem, and the multi-cloud doors. Privacy first: nothing listens before you tap and allow it.</p>
</main>
<script src="https://pollux.izzianity27.org/widget.js" defer data-site="${site.title}" data-about="${site.body}"></script>
</body>
</html>`;
}

function restingResponse(request, site) {
  const accept = request.headers.get("accept") || "";
  const headers = {
    "cache-control": "no-store",
    "x-izzianity27-fallback": "resting",
    "permissions-policy": "camera=(), microphone=(self), display-capture=(self), geolocation=()",
  };
  if (accept.includes("text/html")) {
    return new Response(restingPage(site), {
      status: 200,
      headers: { ...headers, "content-type": "text/html; charset=utf-8" },
    });
  }
  return new Response(
    JSON.stringify({
      status: "resting",
      message: site.body,
      help: "https://help.izzianity27.org",
    }),
    { status: 200, headers: { ...headers, "content-type": "application/json" } }
  );
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const site = ORIGINS[url.hostname];
    if (!site) return new Response("Not found", { status: 404 });

    const originUrl = new URL(request.url);
    originUrl.hostname = site.origin;

    const headers = new Headers(request.headers);
    headers.set("x-forwarded-host", url.hostname);
    headers.set("x-forwarded-proto", "https");

    const isWebSocket =
      (request.headers.get("upgrade") || "").toLowerCase() === "websocket";

    const controller = new AbortController();
    const timer = isWebSocket
      ? null
      : setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(originUrl.toString(), {
        method: request.method,
        headers,
        body:
          request.method === "GET" || request.method === "HEAD"
            ? undefined
            : request.body,
        redirect: "manual",
        signal: isWebSocket ? undefined : controller.signal,
      });
      if (DOWN_STATUSES.has(response.status)) {
        return restingResponse(request, site);
      }
      return response;
    } catch {
      return restingResponse(request, site);
    } finally {
      if (timer) clearTimeout(timer);
    }
  },
};
