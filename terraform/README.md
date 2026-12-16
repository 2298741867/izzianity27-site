# izzianity27 — Terraform Infrastructure

Two standalone Terraform stacks for **izzianity27** (authored by izzie):

## 1. Cloudflare (`terraform/cloudflare/`)
Provisions and manages:
- **Primary site (GoDaddy Airo, DNS-only):** `izzianity27.org` (`A 160.153.0.186`, `proxied = false`) and `www.izzianity27.org` (`CNAME izzianity27.org`, `proxied = false`)
- **Digital Covenant / Earthworm site (Cloudflare Pages):** `covenant.izzianity27.org` (`CNAME izzianity27.pages.dev`, `proxied = true`) + Cloudflare Pages custom domain on `izzianity27`
- **Multi-Agent Gateway Tunnel:** Permanent named Cloudflare Tunnel (`izzianity27-agent-tunnel`) with ingress routing:
  - `https://agents.izzianity27.org` → `http://localhost:8000` (`agents/agent-gateway.mjs` multi-agent router)
  - Final required `http_status:404` catch-all rule + matching proxied `CNAME` DNS record
- **24/7 Cloudflare Workers Custom Domains:**
  - `https://hooks.izzianity27.org` → Worker `izzianity27-hooks` (Stripe & generic HMAC-verified webhook receiver)
  - `https://pollux.izzianity27.org` → Worker `izzianity27-pollux` (Plain-English Gemini AI guide & `/widget.js`)
- **Ecosystem Subdomain Redirects:** `world.`, `portal.`, `music.`, and `pillars.izzianity27.org` via Cloudflare Dynamic Redirect Ruleset (`302` redirects to live Firebase / GitHub Pages apps)

Leaves all Outlook/Microsoft 365 email records (`MX`, `SPF`, `DKIM`, `DMARC`) untouched.

```bash
cd terraform/cloudflare
export CLOUDFLARE_API_TOKEN="..."
export TF_VAR_cloudflare_account_id="..."
terraform init
terraform validate
terraform apply
# Export the tunnel token to run the local agent tunnel:
export CLOUDFLARE_TUNNEL_TOKEN="$(terraform output -raw tunnel_token)"
```

## 2. Firebase & TensorFlow Storage (`terraform/firebase/`)
Declares the `izzianity27` Firebase Hosting site (`https://izzianity27.web.app`) and an optional versioned GCS bucket for TensorFlow / TF.js soil health models.

```bash
cd terraform/firebase
terraform init
terraform validate
```
