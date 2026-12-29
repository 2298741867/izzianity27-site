// federated.izzianity27.org — doorway to the Federated AI Rewards
// Covenant app on Google AI Studio. Izzie published the new free
// deployment Dec 29, 2026 (no $2.99 gate, iZ Calendar 0-8 live);
// this doorway lands visitors there. Source: 2298741867/izzianity27-site workers/federated
const REMIX = "https://federated-ai-rewards-covenant-28.ai.studio";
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
