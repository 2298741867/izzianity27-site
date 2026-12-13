# izzianity27 — Firebase & TensorFlow Model Storage Terraform Stack

terraform {
  required_version = ">= 1.11.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
    google-beta = {
      source  = "hashicorp/google-beta"
      version = "~> 6.0"
    }
  }
}

variable "project_id" {
  description = "Google Cloud / Firebase project ID"
  type        = string
  default     = "gen-lang-client-0106820800"
}

variable "hosting_site_id" {
  description = "Firebase Hosting site ID for izzianity27"
  type        = string
  default     = "izzianity27"
}

variable "enable_ml_models_bucket" {
  description = "Create a versioned GCS bucket for TensorFlow / TF.js soil health models"
  type        = bool
  default     = false
}

variable "ml_models_bucket_name" {
  description = "Globally unique GCS bucket name for TensorFlow model artifacts"
  type        = string
  default     = "izzianity27-tensorflow-models"
}

locals {
  covenant_labels = {
    organization = "izzianity27"
    author       = "izzie"
    mission      = "stewarding-500-years"
    license      = "open-mirror"
  }
}

resource "google_firebase_hosting_site" "izzianity27" {
  provider = google-beta
  project  = var.project_id
  site_id  = var.hosting_site_id
}

resource "google_storage_bucket" "tensorflow_models" {
  count                       = var.enable_ml_models_bucket ? 1 : 0
  name                        = var.ml_models_bucket_name
  project                     = var.project_id
  location                    = "US"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  labels = merge(local.covenant_labels, {
    component = "tensorflow-soil-models"
  })

  versioning {
    enabled = true
  }
}

output "firebase_hosting_url" {
  description = "Firebase Hosting URL for izzianity27"
  value       = google_firebase_hosting_site.izzianity27.default_url
}

output "tensorflow_models_bucket" {
  description = "GCS bucket for TensorFlow model artifacts (if enabled)"
  value       = var.enable_ml_models_bucket ? google_storage_bucket.tensorflow_models[0].url : null
}
