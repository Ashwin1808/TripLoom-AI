variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id))
    error_message = "Set your intended 12-digit sandbox account."
  }
}
variable "admin_cidr" {
  type = string
  validation {
    condition     = can(cidrnetmask(var.admin_cidr)) && endswith(var.admin_cidr, "/32")
    error_message = "Use the operator's single IPv4 address with /32."
  }
}
variable "region" { default = "ap-south-1" }
variable "name" { default = "triploom" }
variable "kubernetes_version" { default = "1.35" }
variable "multi_az_database" { default = false }
variable "dns" {
  description = "Optional second phase. Provide an existing Route 53 zone, hostname, and the provisioned ALB name."
  type        = object({ zone_id = string, hostname = string, alb_name = string })
  default     = null
}
data "aws_availability_zones" "region" { state = "available" }
locals {
  azs = slice(data.aws_availability_zones.region.names, 0, 2)
}
resource "aws_vpc" "app" {
  cidr_block           = "10.44.0.0/16"
  enable_dns_hostnames = true
  enable_dns_support   = true
}
resource "aws_internet_gateway" "igw" { vpc_id = aws_vpc.app.id }
resource "aws_subnet" "public" {
  count             = 2
  vpc_id            = aws_vpc.app.id
  availability_zone = local.azs[count.index]
  cidr_block        = cidrsubnet(aws_vpc.app.cidr_block, 8, count.index)
  tags              = { "kubernetes.io/role/elb" = "1" }
}
resource "aws_subnet" "private" {
  count             = 2
  vpc_id            = aws_vpc.app.id
  availability_zone = local.azs[count.index]
  cidr_block        = cidrsubnet(aws_vpc.app.cidr_block, 8, count.index + 10)
  tags              = { "kubernetes.io/role/internal-elb" = "1" }
}
resource "aws_eip" "nat" { domain = "vpc" }
resource "aws_nat_gateway" "egress" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public[0].id
  depends_on    = [aws_internet_gateway.igw]
}
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.app.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.igw.id
  }
}
resource "aws_route_table" "private" {
  vpc_id = aws_vpc.app.id
  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.egress.id
  }
}
resource "aws_route_table_association" "public" {
  count          = 2
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}
resource "aws_route_table_association" "private" {
  count          = 2
  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private.id
}
resource "aws_iam_role" "eks" {
  for_each    = { control = "eks.amazonaws.com", nodes = "ec2.amazonaws.com" }
  name_prefix = "${var.name}-${each.key}-"
  assume_role_policy = jsonencode({
    Version = "2012-10-17", Statement = [{
      Action = "sts:AssumeRole", Effect = "Allow", Principal = { Service = each.value }
    }]
  })
}
resource "aws_iam_role_policy_attachment" "control" {
  role       = aws_iam_role.eks["control"].name
  policy_arn = "arn:aws:iam::aws:policy/AmazonEKSClusterPolicy"
}
resource "aws_iam_role_policy_attachment" "nodes" {
  for_each   = toset(["AmazonEKSWorkerNodePolicy", "AmazonEKS_CNI_Policy", "AmazonEC2ContainerRegistryPullOnly"])
  role       = aws_iam_role.eks["nodes"].name
  policy_arn = "arn:aws:iam::aws:policy/${each.key}"
}
resource "aws_cloudwatch_log_group" "cluster" {
  name              = "/aws/eks/${var.name}/cluster"
  retention_in_days = 14
}
resource "aws_eks_cluster" "app" {
  name                      = var.name
  version                   = var.kubernetes_version
  role_arn                  = aws_iam_role.eks["control"].arn
  enabled_cluster_log_types = ["api", "audit", "authenticator"]
  access_config {
    authentication_mode                         = "API"
    bootstrap_cluster_creator_admin_permissions = true
  }
  vpc_config {
    endpoint_private_access = true
    endpoint_public_access  = true
    public_access_cidrs     = [var.admin_cidr]
    subnet_ids              = aws_subnet.private[*].id
  }
  depends_on = [aws_iam_role_policy_attachment.control, aws_cloudwatch_log_group.cluster, aws_route_table_association.private]
}
resource "aws_eks_node_group" "app" {
  cluster_name    = aws_eks_cluster.app.name
  node_group_name = "services"
  node_role_arn   = aws_iam_role.eks["nodes"].arn
  subnet_ids      = aws_subnet.private[*].id
  instance_types  = ["t3.large"]
  ami_type        = "AL2023_x86_64_STANDARD"
  scaling_config {
    desired_size = 2
    max_size     = 4
    min_size     = 2
  }
  update_config { max_unavailable = 1 }
  depends_on = [aws_iam_role_policy_attachment.nodes, aws_route_table_association.private]
}
resource "aws_eks_addon" "ops" {
  for_each     = toset(["eks-pod-identity-agent", "metrics-server"])
  cluster_name = aws_eks_cluster.app.name
  addon_name   = each.value
  depends_on   = [aws_eks_node_group.app]
}
resource "aws_ecr_repository" "images" {
  for_each             = toset(["web", "catalog", "planner"])
  name                 = "triploom-${each.key}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  encryption_configuration { encryption_type = "AES256" }
}
resource "aws_db_subnet_group" "db" {
  name       = "${var.name}-db"
  subnet_ids = aws_subnet.private[*].id
}
resource "aws_security_group" "db" {
  name_prefix = "${var.name}-postgres-"
  vpc_id      = aws_vpc.app.id
}
resource "aws_vpc_security_group_ingress_rule" "db" {
  security_group_id            = aws_security_group.db.id
  referenced_security_group_id = aws_eks_cluster.app.vpc_config[0].cluster_security_group_id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}
resource "aws_db_instance" "app" {
  identifier                  = "${var.name}-postgres"
  engine                      = "postgres"
  engine_version              = "17"
  db_name                     = "triploom"
  instance_class              = "db.t4g.micro"
  allocated_storage           = 20
  storage_type                = "gp3"
  storage_encrypted           = true
  multi_az                    = var.multi_az_database
  username                    = "dbowner"
  manage_master_user_password = true
  db_subnet_group_name        = aws_db_subnet_group.db.name
  vpc_security_group_ids      = [aws_security_group.db.id]
  publicly_accessible         = false
  backup_retention_period     = 7
  skip_final_snapshot         = false
  final_snapshot_identifier   = "${var.name}-final-${substr(aws_vpc.app.id, 4, 12)}"
  copy_tags_to_snapshot       = true
}
resource "aws_wafv2_web_acl" "edge" {
  name  = "${var.name}-edge"
  scope = "REGIONAL"
  default_action {
    allow {}
  }
  rule {
    name     = "BurstLimit"
    priority = 1
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit              = 1500
        aggregate_key_type = "IP"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "TriploomBurstLimit"
      sampled_requests_enabled   = false
    }
  }
  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "TriploomEdge"
    sampled_requests_enabled   = false
  }
}
data "aws_lb" "origin" {
  count = var.dns == null ? 0 : 1
  name  = var.dns.alb_name
}
resource "aws_route53_record" "app" {
  count   = var.dns == null ? 0 : 1
  zone_id = var.dns.zone_id
  name    = var.dns.hostname
  type    = "A"
  alias {
    name                   = data.aws_lb.origin[0].dns_name
    zone_id                = data.aws_lb.origin[0].zone_id
    evaluate_target_health = true
  }
}
output "registry" { value = "${var.account_id}.dkr.ecr.${var.region}.amazonaws.com/" }
output "postgres_host" { value = aws_db_instance.app.address }
output "admin_secret_arn" { value = aws_db_instance.app.master_user_secret[0].secret_arn }
output "cluster" { value = aws_eks_cluster.app.name }
output "vpc" { value = aws_vpc.app.id }
output "waf" { value = aws_wafv2_web_acl.edge.arn }
