# izzianity27 — Cloudflare Terraform Stack
# Provisions:
#   - Permanent named Cloudflare Tunnel (`izzianity27-agent-tunnel`)
#   - Tunnel ingress routing `agents.izzianity27.org` -> `http://127.0.0.1:4174`
#   - Proxied DNS CNAME for `agents.izzianity27.org`
#   - Cloudflare Pages custom domains (`izzianity27.org`, `www.izzianity27.org`)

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

variable "tunnel_hostname" {
  description = "Public hostname for the izzianity27 Cloudflare Agent Tunnel"
  type        = string
  default     = "agents.izzianity27.org"
}

variable "local_origin_url" {
  description = "Local origin URL served by agents/tunnel-server.mjs"
  type        = string
  default     = "http://127.0.0.1:4174"
}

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
  comment = "Managed by Terraform: izzianity27 agent tunnel"
}

resource "cloudflare_pages_domain" "izzianity27_apex" {
  account_id   = var.cloudflare_account_id
  project_name = var.pages_project_name
  domain       = var.domain_name
}

resource "cloudflare_pages_domain" "izzianity27_www" {
  account_id   = var.cloudflare_account_id
  project_name = var.pages_project_name
  domain       = "www.${var.domain_name}"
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
  description = "Permanent HTTPS URL routed to the local izzianity27 agent server"
  value       = "https://${var.tunnel_hostname}"
}

output "pages_domains" {
  description = "Custom domains attached to the izzianity27 Cloudflare Pages project"
  value = [
    cloudflare_pages_domain.izzianity27_apex.domain,
    cloudflare_pages_domain.izzianity27_www.domain,
  ]
}
