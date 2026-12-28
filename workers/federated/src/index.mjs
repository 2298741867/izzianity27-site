// federated.izzianity27.org — doorway to the working Federated AI Rewards
// Covenant remix on Google AI Studio. The original
// federated-ai-rewards-covenant.ai.studio deployment returns Google's
// 500 Server Error (Dec 27-28, 2026); this doorway lands visitors on the
// working remix instead. Source: 2298741867/izzianity27-site workers/federated
const REMIX = "https://remix-federated-ai-rewards-covenant-7965.ai.studio";
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "izzianity27-federated", target: REMIX + "/" });
    }
    const target = REMIX + (url.pathname === "/" ? "/" : url.pathname) + url.search;
    return Response.redirect(target, 302);
  },
};
