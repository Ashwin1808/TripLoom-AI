# Existing GitHub Actions OIDC provider in this account. No long-lived AWS keys.
variable "github_repository" {
  type    = string
  default = null
  validation {
    condition     = var.github_repository == null ? true : can(regex("^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$", var.github_repository))
    error_message = "Use the exact owner/repository."
  }
}
resource "aws_iam_role" "publisher" {
  count       = var.github_repository == null ? 0 : 1
  name_prefix = "${var.name}-publisher-"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = "arn:aws:iam::${var.account_id}:oidc-provider/token.actions.githubusercontent.com" }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = { StringEquals = {
        "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        "token.actions.githubusercontent.com:sub" = "repo:${var.github_repository}:environment:release"
      } }
    }]
  })
}
resource "aws_iam_role_policy" "publish" {
  count = var.github_repository == null ? 0 : 1
  role  = aws_iam_role.publisher[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
      { Effect = "Allow", Resource = [for r in aws_ecr_repository.images : r.arn],
      Action = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:CompleteLayerUpload", "ecr:GetDownloadUrlForLayer", "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart", "ecr:DescribeImages"] }
    ]
  })
}
output "release_role" { value = one(aws_iam_role.publisher[*].arn) }

# Supply a reviewed copy of the controller's official IAM policy for the intended release.
variable "alb_policy_file" {
  type    = string
  default = null
}
resource "aws_iam_role" "alb" {
  count       = var.alb_policy_file == null ? 0 : 1
  name_prefix = "${var.name}-alb-"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow", Action = ["sts:AssumeRole", "sts:TagSession"], Principal = { Service = "pods.eks.amazonaws.com" }
      Condition = { StringEquals = {
        "aws:RequestTag/kubernetes-namespace"       = "kube-system"
        "aws:RequestTag/kubernetes-service-account" = "aws-load-balancer-controller"
        "aws:RequestTag/eks-cluster-name"           = var.name
      } }
    }]
  })
}
resource "aws_iam_policy" "alb" {
  count       = var.alb_policy_file == null ? 0 : 1
  name_prefix = "${var.name}-alb-"
  policy      = file(var.alb_policy_file)
}
resource "aws_iam_role_policy_attachment" "alb" {
  count      = var.alb_policy_file == null ? 0 : 1
  role       = aws_iam_role.alb[0].name
  policy_arn = aws_iam_policy.alb[0].arn
}
resource "aws_eks_pod_identity_association" "alb" {
  count           = var.alb_policy_file == null ? 0 : 1
  cluster_name    = aws_eks_cluster.app.name
  namespace       = "kube-system"
  service_account = "aws-load-balancer-controller"
  role_arn        = aws_iam_role.alb[0].arn
  depends_on      = [aws_eks_addon.ops]
}
