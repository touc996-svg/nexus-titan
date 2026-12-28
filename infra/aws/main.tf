module "network" {
  source = "./modules/network"
  region = var.region
  azs = var.azs
  client_cidr = var.client_cidr
}
module "data" {
  source = "./modules/data"
  subnet_ids = module.network.data_subnets
  db_sg = module.network.db_sg
}
module "service" {
  source = "./modules/service"
  region = var.region
  vpc_id = module.network.vpc_id
  lb_subnets = module.network.public_subnets
  task_subnets = module.network.app_subnets
  lb_sg = module.network.lb_sg
  task_sg = module.network.task_sg
  certificate_arn = var.certificate_arn
  app_secret_arn = var.app_secret_arn
  app_secret_kms_arn = var.app_secret_kms_arn
  image_digest = var.image_digest
  tenant = var.tenant
  db_role = var.db_role
  db_host = module.data.endpoint
  enable_service = var.enable_service
}
output "ecr_repository" {
  value = module.service.repository
}
output "private_alb" {
  value = module.service.alb
}
output "rds_endpoint" {
  value = module.data.endpoint
}
