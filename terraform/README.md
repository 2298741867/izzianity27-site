# izzianity27 — Terraform Infrastructure

Two standalone Terraform stacks for **izzianity27** (authored by izzie):

## 1. Cloudflare (`terraform/cloudflare/`)
Provisions:
- Permanent named Cloudflare Tunnel (`izzianity27-agent-tunnel`)
- Ingress rule routing `https://agents.izzianity27.org` → `http://127.0.0.1:4174`
- Proxied CNAME DNS record `agents.izzianity27.org`
- Custom domains `izzianity27.org` and `www.izzianity27.org` attached to the `izzianity27` Cloudflare Pages project

```bash
cd terraform/cloudflare
export CLOUDFLARE_API_TOKEN="..."
export TF_VAR_cloudflare_account_id="..."
terraform init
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
