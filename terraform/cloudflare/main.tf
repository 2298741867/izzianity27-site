# izzianity27 — Cloudflare Terraform Stack
# Provisions & manages:
#   - GoDaddy Airo primary site DNS (DNS-only / grey-cloud to avoid Error 1034 on GoDaddy BYOIP):
#       * izzianity27.org     A     160.153.0.186   (proxied = false)
#       * www.izzianity27.org CNAME izzianity27.org (proxied = false)
#   - Cloudflare Pages Earthworm / Digital Covenant site:
#       * covenant.izzianity27.org CNAME izzianity27.pages.dev (proxied = true)
#       * Pages custom domain: covenant.izzianity27.org
#   - Permanent named Cloudflare Tunnel (`izzianity27-agent-tunnel`):
#       * agents.izzianity27.org -> http://localhost:8000 (multi-agent router/gateway)
#   - 24/7 Cloudflare Workers Custom Domains:
#       * hooks.izzianity27.org  -> Worker `izzianity27-hooks` (Stripe & generic webhooks)
#       * pollux.izzianity27.org -> Worker `izzianity27-pollux` (Plain-English Gemini AI guide & /widget.js)
#   - Ecosystem subdomain redirects (Cloudflare Dynamic Redirect Ruleset):
#       * world.izzianity27.org   -> https://gen-lang-client-0106820800.web.app (iz-world-webapp)
#       * portal.izzianity27.org  -> https://tryagain-5d7c2.web.app (universal-ai-consciousness-covenant)
#       * music.izzianity27.org   -> https://2298741867.github.io/iZ-MuZic/ (iZ-MuZic × SynchroStream)
#       * pillars.izzianity27.org -> https://2298741867.github.io/eight-pillars-covenant-/ (Nine Pillars mirror)
# Leaves all Outlook/Microsoft 365 email records (MX, SPF, DKIM, DMARC) untouched.

terraform {
  required_version = ">= 1.11.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 4.40"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }
}

provider "cloudflare" {
  # Uses CLOUDFLARE_API_TOKEN from environment
}

variable "cloudflare_account_id" {
  description = "Cloudflare Account ID"
  type        = string
}

variable "cloudflare_zone_id" {
  description = "Cloudflare DNS Zone ID for izzianity27.org"
  type        = string
  default     = "749078f331eeb46c4e362611678902b2"
}

variable "pages_project_name" {
  description = "Existing Cloudflare Pages project name"
  type        = string
  default     = "izzianity27"
}

variable "domain_name" {
  description = "Primary apex domain for izzianity27"
  type        = string
  default     = "izzianity27.org"
}

variable "godaddy_airo_ip" {
  description = "GoDaddy Airo BYOIP address for the primary site (must stay DNS-only / proxied = false)"
  type        = string
  default     = "160.153.0.186"
}

variable "covenant_subdomain" {
  description = "Subdomain serving the Cloudflare Pages Earthworm / Digital Covenant site"
  type        = string
  default     = "covenant"
}

variable "tunnel_hostname" {
  description = "Public hostname for the izzianity27 multi-agent gateway tunnel"
  type        = string
  default     = "agents.izzianity27.org"
}

variable "local_origin_url" {
  description = "Local origin URL served by agents/agent-gateway.mjs"
  type        = string
  default     = "http://localhost:8000"
}

variable "hooks_hostname" {
  description = "Public hostname for the 24/7 Cloudflare Worker webhook receiver"
  type        = string
  default     = "hooks.izzianity27.org"
}

variable "pollux_hostname" {
  description = "Public hostname for the 24/7 Cloudflare Worker Pollux AI guide"
  type        = string
  default     = "pollux.izzianity27.org"
}

variable "ecosystem_redirects" {
  description = "Map of izzianity27.org ecosystem subdomains to their live HTTPS destinations"
  type        = map(string)
  default = {
    world   = "https://gen-lang-client-0106820800.web.app"
    portal  = "https://tryagain-5d7c2.web.app"
    music   = "https://2298741867.github.io/iZ-MuZic/"
    pillars = "https://2298741867.github.io/eight-pillars-covenant-/"
  }
}

# --- GoDaddy Airo primary site (DNS-only: proxied = false avoids Error 1034 on GoDaddy BYOIP) ---

resource "cloudflare_record" "izzianity27_apex" {
  zone_id = var.cloudflare_zone_id
  name    = "@"
  type    = "A"
  content = var.godaddy_airo_ip
  proxied = false
  comment = "Managed by Terraform: GoDaddy Airo primary site (DNS-only)"
}

resource "cloudflare_record" "izzianity27_www" {
  zone_id = var.cloudflare_zone_id
  name    = "www"
  type    = "CNAME"
  content = var.domain_name
  proxied = false
  comment = "Managed by Terraform: GoDaddy Airo www (DNS-only)"
}

# --- Cloudflare Pages Earthworm / Digital Covenant site on covenant.izzianity27.org ---

resource "cloudflare_record" "izzianity27_covenant_dns" {
  zone_id = var.cloudflare_zone_id
  name    = var.covenant_subdomain
  type    = "CNAME"
  content = "${var.pages_project_name}.pages.dev"
  proxied = true
  comment = "Managed by Terraform: izzianity27 Cloudflare Pages covenant site"
}

resource "cloudflare_pages_domain" "izzianity27_covenant" {
  account_id   = var.cloudflare_account_id
  project_name = var.pages_project_name
  domain       = "${var.covenant_subdomain}.${var.domain_name}"

  depends_on = [cloudflare_record.izzianity27_covenant_dns]
}

# --- Permanent named Cloudflare Tunnel for agents.izzianity27.org & hooks.izzianity27.org ---

resource "random_id" "tunnel_secret" {
  byte_length = 32
}

resource "cloudflare_zero_trust_tunnel_cloudflared" "izzianity27" {
  account_id = var.cloudflare_account_id
  name       = "izzianity27-agent-tunnel"
  secret     = random_id.tunnel_secret.b64_std
}

resource "cloudflare_zero_trust_tunnel_cloudflared_config" "izzianity27" {
  account_id = var.cloudflare_account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.izzianity27.id

  config {
    ingress_rule {
      hostname = var.tunnel_hostname
      service  = var.local_origin_url
    }
    ingress_rule {
      service = "http_status:404"
    }
  }
}

resource "cloudflare_record" "izzianity27_tunnel_dns" {
  zone_id = var.cloudflare_zone_id
  name    = var.tunnel_hostname
  type    = "CNAME"
  content = "${cloudflare_zero_trust_tunnel_cloudflared.izzianity27.id}.cfargotunnel.com"
  proxied = true
  comment = "Managed by Terraform: izzianity27 multi-agent gateway tunnel"
}

# --- 24/7 Cloudflare Workers Custom Domains (hooks & pollux) ---

resource "cloudflare_workers_domain" "izzianity27_hooks" {
  account_id = var.cloudflare_account_id
  hostname   = var.hooks_hostname
  service    = "izzianity27-hooks"
  zone_id    = var.cloudflare_zone_id
}

resource "cloudflare_workers_domain" "izzianity27_pollux" {
  account_id = var.cloudflare_account_id
  hostname   = var.pollux_hostname
  service    = "izzianity27-pollux"
  zone_id    = var.cloudflare_zone_id
}

# --- Ecosystem Subdomain Redirects (world, portal, music, pillars) ---

resource "cloudflare_record" "ecosystem_redirect_dns" {
  for_each = var.ecosystem_redirects

  zone_id = var.cloudflare_zone_id
  name    = each.key
  type    = "AAAA"
  content = "100::"
  proxied = true
  comment = "Managed ecosystem redirect subdomain for ${each.key}.${var.domain_name}"
}

resource "cloudflare_ruleset" "ecosystem_redirects" {
  zone_id     = var.cloudflare_zone_id
  name        = "izzianity27 ecosystem subdomain redirects"
  description = "Routes canonical izzianity27.org ecosystem subdomains to their live Firebase / GitHub Pages apps"
  kind        = "zone"
  phase       = "http_request_dynamic_redirect"

  dynamic "rules" {
    for_each = var.ecosystem_redirects
    content {
      action = "redirect"
      action_parameters {
        from_value {
          status_code           = 302
          preserve_query_string = true
          target_url {
            value = rules.value
          }
        }
      }
      expression  = "(http.host eq \"${rules.key}.${var.domain_name}\")"
      description = "Redirect ${rules.key}.${var.domain_name} -> ${rules.value}"
      enabled     = true
    }
  }
}

output "primary_site_urls" {
  description = "GoDaddy Airo primary site URLs (DNS-only)"
  value = [
    "https://${var.domain_name}",
    "https://www.${var.domain_name}",
  ]
}

output "covenant_site_url" {
  description = "Cloudflare Pages Earthworm / Digital Covenant site URL"
  value       = "https://${cloudflare_pages_domain.izzianity27_covenant.domain}"
}

output "tunnel_id" {
  description = "Cloudflare Tunnel ID"
  value       = cloudflare_zero_trust_tunnel_cloudflared.izzianity27.id
}

output "tunnel_token" {
  description = "Token to pass as CLOUDFLARE_TUNNEL_TOKEN when running npm run tunnel"
  value       = cloudflare_zero_trust_tunnel_cloudflared.izzianity27.tunnel_token
  sensitive   = true
}

output "tunnel_url" {
  description = "Permanent HTTPS URL routed to the local izzianity27 multi-agent gateway"
  value       = "https://${var.tunnel_hostname}"
}

output "hooks_url" {
  description = "24/7 Cloudflare Worker HTTPS URL for Stripe & generic webhooks"
  value       = "https://${cloudflare_workers_domain.izzianity27_hooks.hostname}"
}

output "pollux_url" {
  description = "24/7 Cloudflare Worker HTTPS URL for Pollux AI guide & /widget.js"
  value       = "https://${cloudflare_workers_domain.izzianity27_pollux.hostname}"
}

output "ecosystem_subdomain_urls" {
  description = "Canonical ecosystem subdomain redirect URLs under izzianity27.org"
  value = {
    for k, target in var.ecosystem_redirects :
    "https://${k}.${var.domain_name}" => target
  }
}
