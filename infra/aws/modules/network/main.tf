variable "region" { type = string }
variable "azs" { type = list(string) }
variable "client_cidr" { type = string }
resource "aws_vpc" "titan" {
  cidr_block = "10.76.0.0/16"
  enable_dns_support = true
  enable_dns_hostnames = true
}
resource "aws_internet_gateway" "titan" {
  vpc_id = aws_vpc.titan.id
}
resource "aws_subnet" "public" {
  count = 2
  vpc_id = aws_vpc.titan.id
  availability_zone = var.azs[count.index]
  cidr_block = cidrsubnet(aws_vpc.titan.cidr_block,8,count.index)
  map_public_ip_on_launch = false
}
resource "aws_subnet" "app" {
  count = 2
  vpc_id = aws_vpc.titan.id
  availability_zone = var.azs[count.index]
  cidr_block = cidrsubnet(aws_vpc.titan.cidr_block,8,count.index+10)
  map_public_ip_on_launch = false
}
resource "aws_subnet" "data" {
  count = 2
  vpc_id = aws_vpc.titan.id
  availability_zone = var.azs[count.index]
  cidr_block = cidrsubnet(aws_vpc.titan.cidr_block,8,count.index+20)
  map_public_ip_on_launch = false
}
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.titan.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.titan.id
  }
}
resource "aws_route_table_association" "public" {
  count = 2
  subnet_id = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}
# No NAT or unrestricted Internet route for app or database.
resource "aws_route_table" "private" {
  vpc_id = aws_vpc.titan.id
}
resource "aws_route_table_association" "app" {
  count = 2
  subnet_id = aws_subnet.app[count.index].id
  route_table_id = aws_route_table.private.id
}
resource "aws_route_table_association" "data" {
  count = 2
  subnet_id = aws_subnet.data[count.index].id
  route_table_id = aws_route_table.private.id
}
resource "aws_security_group" "lb" {
  name_prefix = "titan-private-alb-"
  vpc_id = aws_vpc.titan.id
}
resource "aws_security_group" "task" {
  name_prefix = "titan-task-"
  vpc_id = aws_vpc.titan.id
}
resource "aws_security_group" "db" {
  name_prefix = "titan-db-"
  vpc_id = aws_vpc.titan.id
}
resource "aws_security_group" "endpoint" {
  name_prefix = "titan-vpce-"
  vpc_id = aws_vpc.titan.id
}
resource "aws_vpc_security_group_ingress_rule" "client" {
  security_group_id = aws_security_group.lb.id
  cidr_ipv4 = var.client_cidr
  from_port = 443
  to_port = 443
  ip_protocol = "tcp"
}
resource "aws_vpc_security_group_egress_rule" "lb_to_task" {
  security_group_id = aws_security_group.lb.id
  referenced_security_group_id = aws_security_group.task.id
  from_port = 8081
  to_port = 8081
  ip_protocol = "tcp"
}
resource "aws_vpc_security_group_ingress_rule" "task_from_lb" {
  security_group_id = aws_security_group.task.id
  referenced_security_group_id = aws_security_group.lb.id
  from_port = 8081
  to_port = 8081
  ip_protocol = "tcp"
}
resource "aws_vpc_security_group_egress_rule" "task_to_db" {
  security_group_id = aws_security_group.task.id
  referenced_security_group_id = aws_security_group.db.id
  from_port = 5432
  to_port = 5432
  ip_protocol = "tcp"
}
resource "aws_vpc_security_group_ingress_rule" "db_from_task" {
  security_group_id = aws_security_group.db.id
  referenced_security_group_id = aws_security_group.task.id
  from_port = 5432
  to_port = 5432
  ip_protocol = "tcp"
}
resource "aws_vpc_security_group_egress_rule" "task_to_endpoint" {
  security_group_id = aws_security_group.task.id
  referenced_security_group_id = aws_security_group.endpoint.id
  from_port = 443
  to_port = 443
  ip_protocol = "tcp"
}
resource "aws_vpc_security_group_ingress_rule" "endpoint_from_task" {
  security_group_id = aws_security_group.endpoint.id
  referenced_security_group_id = aws_security_group.task.id
  from_port = 443
  to_port = 443
  ip_protocol = "tcp"
}
resource "aws_vpc_endpoint" "s3" {
  vpc_id = aws_vpc.titan.id
  service_name = "com.amazonaws.${var.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids = [aws_route_table.private.id]
}
resource "aws_vpc_security_group_egress_rule" "task_to_s3" {
  security_group_id = aws_security_group.task.id
  prefix_list_id = aws_vpc_endpoint.s3.prefix_list_id
  from_port = 443
  to_port = 443
  ip_protocol = "tcp"
}
resource "aws_vpc_endpoint" "interface" {
  for_each = toset(["ecr.api","ecr.dkr","logs","secretsmanager"])
  vpc_id = aws_vpc.titan.id
  service_name = "com.amazonaws.${var.region}.${each.key}"
  vpc_endpoint_type = "Interface"
  private_dns_enabled = true
  subnet_ids = aws_subnet.app[*].id
  security_group_ids = [aws_security_group.endpoint.id]
}
output "vpc_id" { value = aws_vpc.titan.id }
output "public_subnets" { value = aws_subnet.public[*].id }
output "app_subnets" { value = aws_subnet.app[*].id }
output "data_subnets" { value = aws_subnet.data[*].id }
output "lb_sg" { value = aws_security_group.lb.id }
output "task_sg" { value = aws_security_group.task.id }
output "db_sg" { value = aws_security_group.db.id }
