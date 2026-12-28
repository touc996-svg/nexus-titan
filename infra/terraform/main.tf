# Requires an existing compatible cluster; creates no cloud account/cluster.
terraform {
  required_version = ">= 1.6.0"
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.38"
    }
  }
}
variable "kubeconfig" {
  type        = string
  description = "Explicit local kubeconfig path to a disposable or approved cluster."
}
variable "context" {
  type        = string
  description = "Explicit Kubernetes context."
}
variable "namespace" {
  type        = string
  default     = "nexus-titan-pilot"
  validation {
    condition     = can(regex("^nexus-titan-[a-z0-9-]+$", var.namespace))
    error_message = "Use a dedicated nexus-titan-* namespace."
  }
}
provider "kubernetes" {
  config_path    = var.kubeconfig
  config_context = var.context
}
resource "kubernetes_namespace_v1" "titan" {
  metadata {
    name = var.namespace
    labels = {
      "pod-security.kubernetes.io/enforce" = "restricted"
    }
  }
}
locals {
  documents = [
    for doc in split("\n---\n", file("${path.module}/../kubernetes/pilot.yaml")) :
    yamldecode(doc)
  ]
}
resource "kubernetes_manifest" "pilot" {
  for_each = { for d in local.documents : "${d.kind}/${d.metadata.name}" => d }
  manifest = merge(each.value, {
    metadata = merge(each.value.metadata, { namespace = var.namespace })
  })
  depends_on = [kubernetes_namespace_v1.titan]
  # Deliberate operator intervention for deletion of durable state.
  lifecycle {
    prevent_destroy = true
  }
}
