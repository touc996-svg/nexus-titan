variable "subnet_ids" { type = list(string) }
variable "db_sg" { type = string }
resource "aws_kms_key" "data" {
  description = "TITAN dedicated RDS and ECR encryption"
  enable_key_rotation = true
  deletion_window_in_days = 30
  lifecycle { prevent_destroy = true }
}
resource "aws_db_subnet_group" "titan" {
  name = "nexus-titan-private"
  subnet_ids = var.subnet_ids
}
resource "aws_db_instance" "titan" {
  identifier = "nexus-titan-private"
  engine = "postgres"
  engine_version = "17"
  instance_class = "db.t4g.medium"
  allocated_storage = 20
  max_allocated_storage = 100
  storage_type = "gp3"
  storage_encrypted = true
  kms_key_id = aws_kms_key.data.arn
  db_name = "titan"
  username = "titan_admin"
  manage_master_user_password = true
  master_user_secret_kms_key_id = aws_kms_key.data.arn
  multi_az = true
  publicly_accessible = false
  db_subnet_group_name = aws_db_subnet_group.titan.name
  vpc_security_group_ids = [var.db_sg]
  backup_retention_period = 14
  deletion_protection = true
  skip_final_snapshot = false
  final_snapshot_identifier = "nexus-titan-final-private"
  auto_minor_version_upgrade = true
  performance_insights_enabled = true
  performance_insights_kms_key_id = aws_kms_key.data.arn
  enabled_cloudwatch_logs_exports = ["postgresql","upgrade"]
  lifecycle { prevent_destroy = true }
}
output "endpoint" { value = aws_db_instance.titan.address }
