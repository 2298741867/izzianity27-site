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
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
    background:#07090e;color:#e8e6df;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px;box-sizing:border-box}
  main{max-width:520px;text-align:center}
  .delta{font-size:44px;color:#f5b942;line-height:1}
  h1{font-size:28px;margin:16px 0 10px}
  p{color:#b9b4a6;line-height:1.6;margin:0 0 26px}
  nav{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
  a{color:#07090e;background:#f5b942;text-decoration:none;font-weight:700;
    padding:11px 18px;border-radius:999px}
  a.quiet{background:transparent;color:#f5b942;border:1px solid #f5b942}
</style>
</head>
<body>
<main>
  <div class="delta">∆</div>
  <h1>${site.title}</h1>
  <p>${site.body}</p>
  <nav>
    <a href="https://help.izzianity27.org">Find help</a>
    <a class="quiet" href="https://izzianity27.org">Main site</a>
    <a class="quiet" href="https://izzianity27.org/give">Give</a>
  </nav>
</main>
</body>
</html>`;
}

function restingResponse(request, site) {
  const accept = request.headers.get("accept") || "";
  const headers = {
    "cache-control": "no-store",
    "x-izzianity27-fallback": "resting",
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
