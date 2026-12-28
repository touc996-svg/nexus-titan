variable "region" {
  type = string
}
variable "azs" {
  type = list(string)
  validation {
    condition = length(var.azs) == 2 && length(distinct(var.azs)) == 2
    error_message = "Exactly two distinct availability zones are required."
  }
}
variable "certificate_arn" {
  description = "Existing ACM certificate for private ALB hostname."
  type = string
}
variable "client_cidr" {
  description = "Approved VPC/VPN client CIDR only, never 0.0.0.0/0."
  type = string
  validation {
    condition = can(cidrhost(var.client_cidr, 0)) && var.client_cidr != "0.0.0.0/0" && var.client_cidr != "::/0"
    error_message = "Use an explicitly approved restricted IPv4 CIDR."
  }
}
variable "app_secret_arn" {
  description = "Existing Secrets Manager JSON secret with tenant role password, Titan key and approved RDS CA PEM. Never pass values into Terraform."
  type = string
}
variable "app_secret_kms_arn" {
  description = "KMS key protecting the existing app secret."
  type = string
}
variable "image_digest" {
  description = "Verified candidate image sha256 digest in the new ECR repository (push separately with authorization)."
  type = string
  validation {
    condition = can(regex("^sha256:[a-f0-9]{64}$", var.image_digest))
    error_message = "Immutable image digest required."
  }
}
variable "tenant" {
  type = string
  validation {
    condition = can(regex("^[a-z0-9-]{2,36}$", var.tenant))
    error_message = "Dedicated tenant required."
  }
}
variable "db_role" {
  type = string
  validation {
    condition = can(regex("^titan_[a-z0-9_]{1,50}$", var.db_role))
    error_message = "Dedicated nonowner RLS role required."
  }
}
variable "enable_service" {
  description = "Keep at false until approved migration, artifact scan and staging acceptance. Infrastructure itself is billable even at false."
  type = bool
  default = false
}
