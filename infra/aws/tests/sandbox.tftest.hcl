mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = { names = ["ap-south-1a", "ap-south-1b"] }
  }
}
variables {
  account_id        = "123456789012"
  admin_cidr        = "192.0.2.10/32"
  github_repository = "example/triploom"
}
run "sandbox_boundaries" {
  command = plan
  assert {
    condition     = length(aws_subnet.private) == 2 && length(aws_subnet.public) == 2
    error_message = "Use two availability zones."
  }
  assert {
    condition     = !aws_db_instance.app.publicly_accessible && aws_db_instance.app.storage_encrypted && aws_db_instance.app.manage_master_user_password
    error_message = "Database must stay private and encrypted, with managed credentials."
  }
  assert {
    condition     = length(aws_ecr_repository.images) == 3 && alltrue([for repo in aws_ecr_repository.images : repo.image_tag_mutability == "IMMUTABLE"])
    error_message = "Release tags must remain immutable."
  }
  assert {
    condition     = aws_eks_cluster.app.vpc_config[0].endpoint_private_access && !contains(aws_eks_cluster.app.vpc_config[0].public_access_cidrs, "0.0.0.0/0")
    error_message = "Check control plane endpoint policy."
  }
}
run "reject_world" {
  command = plan
  variables { admin_cidr = "0.0.0.0/0" }
  expect_failures = [var.admin_cidr]
}
