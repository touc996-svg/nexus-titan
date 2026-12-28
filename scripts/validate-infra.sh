#!/bin/sh
set -eu
command -v terraform >/dev/null
command -v kubectl >/dev/null
test "${TITAN_INFRA_VALIDATE_CONFIRM:-}" = YES_VALIDATE_ONLY || { echo 'Validation-only confirmation required' >&2; exit 1; }
# Terraform init may download provider plugins. No state backend, plan, apply or kube context changes.
export TF_IN_AUTOMATION=1
terraform -chdir=infra/terraform fmt -check
terraform -chdir=infra/terraform init -backend=false -input=false
terraform -chdir=infra/terraform validate
kubectl apply --dry-run=client --validate=false -f infra/kubernetes/pilot.yaml
echo 'PASS: infrastructure syntax/client checks; not Kubernetes runtime, scheduling, autoscaling, security scanning or cloud provisioning.'
