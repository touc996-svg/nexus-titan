variable "region" { type = string }
variable "vpc_id" { type = string }
variable "lb_subnets" { type = list(string) }
variable "task_subnets" { type = list(string) }
variable "lb_sg" { type = string }
variable "task_sg" { type = string }
variable "certificate_arn" { type = string }
variable "app_secret_arn" { type = string }
variable "app_secret_kms_arn" { type = string }
variable "image_digest" { type = string }
variable "tenant" { type = string }
variable "db_role" { type = string }
variable "db_host" { type = string }
variable "enable_service" { type = bool }
resource "aws_ecr_repository" "titan" {
  name = "nexus-titan"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "AES256" }
}
resource "aws_cloudwatch_log_group" "titan" {
  name = "/ecs/nexus-titan-private"
  retention_in_days = 30
}
resource "aws_ecs_cluster" "titan" {
  name = "nexus-titan-private"
  setting {
    name = "containerInsights"
    value = "enabled"
  }
}
resource "aws_iam_role" "execution" {
  name = "nexus-titan-execution"
  assume_role_policy = jsonencode({Version="2012-10-17",Statement=[{Effect="Allow",Principal={Service="ecs-tasks.amazonaws.com"},Action="sts:AssumeRole"}]})
}
resource "aws_iam_role_policy" "execution" {
  name = "nexus-titan-execution"
  role = aws_iam_role.execution.id
  policy = jsonencode({Version="2012-10-17",Statement=[
    {Effect="Allow",Action=["ecr:GetAuthorizationToken"],Resource="*"},
    {Effect="Allow",Action=["ecr:BatchCheckLayerAvailability","ecr:GetDownloadUrlForLayer","ecr:BatchGetImage"],Resource=aws_ecr_repository.titan.arn},
    {Effect="Allow",Action=["logs:CreateLogStream","logs:PutLogEvents"],Resource="${aws_cloudwatch_log_group.titan.arn}:*"},
    {Effect="Allow",Action=["secretsmanager:GetSecretValue"],Resource=var.app_secret_arn},
    {Effect="Allow",Action=["kms:Decrypt"],Resource=var.app_secret_kms_arn,Condition={StringEquals={"kms:ViaService"="secretsmanager.${var.region}.amazonaws.com"}}}
  ]})
}
resource "aws_lb" "titan" {
  name = "nexus-titan-private"
  internal = true
  load_balancer_type = "application"
  subnets = var.lb_subnets
  security_groups = [var.lb_sg]
  drop_invalid_header_fields = true
  enable_deletion_protection = true
}
resource "aws_lb_target_group" "titan" {
  name = "nexus-titan-private"
  port = 8081
  protocol = "HTTP"
  target_type = "ip"
  vpc_id = var.vpc_id
  deregistration_delay = 30
  health_check {
    path = "/health"
    matcher = "200"
    interval = 15
  }
}
resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.titan.arn
  port = 443
  protocol = "HTTPS"
  certificate_arn = var.certificate_arn
  ssl_policy = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  default_action {
    type = "forward"
    target_group_arn = aws_lb_target_group.titan.arn
  }
}
locals {
  image = "${aws_ecr_repository.titan.repository_url}@${var.image_digest}"
}
resource "aws_ecs_task_definition" "titan" {
  family = "nexus-titan-private"
  requires_compatibilities = ["FARGATE"]
  network_mode = "awsvpc"
  cpu = 1024
  memory = 3072
  execution_role_arn = aws_iam_role.execution.arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture = "X86_64"
  }
  volume { name = "tmp" }
  container_definitions = jsonencode([{
    name="titan",image=local.image,essential=true,user="1000:1000",readonlyRootFilesystem=true,
    linuxParameters={capabilities={drop=["ALL"]},initProcessEnabled=true},
    command=["node","scripts/private-ecs-entry.mjs"],portMappings=[{containerPort=8081,protocol="tcp"}],
    mountPoints=[{sourceVolume="tmp",containerPath="/tmp",readOnly=false}],
    environment=[
      {name="TITAN_DB_BACKEND",value="postgresql-tls"},{name="TITAN_PG_TLS_CONFIRM",value="YES_PRIVATE_TLS_STAGING"},
      {name="TITAN_REQUIRE_MFA",value="1"},{name="TITAN_HOST",value="127.0.0.1"},{name="PORT",value="8080"},
      {name="TITAN_PG_HOST",value=var.db_host},{name="TITAN_PG_DATABASE",value="titan"},{name="TITAN_PG_USER",value=var.db_role},
      {name="TITAN_PG_TENANT",value=var.tenant},{name="TITAN_GEMINI_EXTERNAL_AUTHORIZED",value="NO"},
      {name="TITAN_INLINE_WORKER",value="1"},{name="TITAN_ECS_PRIVATE_STAGING",value="YES_PRIVATE_ALB_ONLY"},{name="NODE_ENV",value="staging"}
    ],
    secrets=[
      {name="TITAN_KEY",valueFrom="${var.app_secret_arn}:titanKey::"},
      {name="TITAN_PG_PASSWORD",valueFrom="${var.app_secret_arn}:rolePassword::"},
      {name="TITAN_RDS_CA_PEM",valueFrom="${var.app_secret_arn}:rdsCaPem::"}
    ],
    logConfiguration={logDriver="awslogs",options={"awslogs-group"=aws_cloudwatch_log_group.titan.name,"awslogs-region"=var.region,"awslogs-stream-prefix"="titan"}}
  }])
}
resource "aws_ecs_service" "titan" {
  name = "nexus-titan-private"
  cluster = aws_ecs_cluster.titan.id
  task_definition = aws_ecs_task_definition.titan.arn
  desired_count = var.enable_service ? 1 : 0
  launch_type = "FARGATE"
  platform_version = "1.4.0"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent = 200
  deployment_circuit_breaker {
    enable = true
    rollback = true
  }
  network_configuration {
    subnets = var.task_subnets
    security_groups = [var.task_sg]
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.titan.arn
    container_name = "titan"
    container_port = 8081
  }
  depends_on = [aws_lb_listener.https]
}
# Capacity capped at one until cross-process session/rate-limit/recovery acceptance.
resource "aws_appautoscaling_target" "titan" {
  count = var.enable_service ? 1 : 0
  max_capacity = 1
  min_capacity = 1
  resource_id = "service/${aws_ecs_cluster.titan.name}/${aws_ecs_service.titan.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  service_namespace = "ecs"
}
resource "aws_cloudwatch_metric_alarm" "target_unhealthy" {
  alarm_name = "nexus-titan-unhealthy"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods = 2
  metric_name = "UnHealthyHostCount"
  namespace = "AWS/ApplicationELB"
  period = 60
  statistic = "Maximum"
  threshold = 0
  treat_missing_data = "notBreaching"
  dimensions = { LoadBalancer=aws_lb.titan.arn_suffix,TargetGroup=aws_lb_target_group.titan.arn_suffix }
}
output "repository" { value = aws_ecr_repository.titan.repository_url }
output "alb" { value = aws_lb.titan.dns_name }
