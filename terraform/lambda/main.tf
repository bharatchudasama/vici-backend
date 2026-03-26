terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

# ============================================================
# ECR — Container image repositories
# ============================================================

resource "aws_ecr_repository" "vici_sandbox" {
  name                 = "vici-sandbox"
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name        = "vici-sandbox-python"
    Environment = var.environment
  }
}

resource "aws_ecr_repository" "vici_discovery" {
  name                 = "vici-discovery"
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name        = "vici-discovery-nodejs"
    Environment = var.environment
  }
}

# ============================================================
# IAM — Execution role (CloudWatch Logs only)
# No VPC = no NAT Gateway cost ($32/month saved)
# ============================================================

resource "aws_iam_role" "lambda_execution" {
  name = "vici-lambda-execution-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "lambda_basic" {
  role       = aws_iam_role.lambda_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

# ============================================================
# Lambda: SANDBOX — isolated code execution (Python 3.12)
#
# ✅ NO VPC — runs in AWS-managed network WITH internet access (no NAT Gateway needed)
# ✅ Container image — no 250MB layer limit (supports torch/transformers)
# ============================================================

resource "aws_lambda_function" "sandbox" {
  function_name = "vici-sandbox"
  role          = aws_iam_role.lambda_execution.arn
  timeout       = 60
  memory_size   = 1024
  package_type  = "Image"
  image_uri     = "${aws_ecr_repository.vici_sandbox.repository_url}:latest"

  # NO vpc_config — intentionally omitted to avoid NAT Gateway costs

  environment {
    variables = {
      EXECUTION_MODE = "isolated"
    }
  }

  tags = {
    Name        = "vici-sandbox-isolated"
    Environment = var.environment
  }
}

# ============================================================
# Lambda: DISCOVERY — skills.sh CLI + domain-whitelisted HTTP
#
# ✅ NO VPC — code-level domain whitelist instead of VPC security groups
# ✅ Container image — pre-installed skills CLI eliminates npx cold-start
# ============================================================

resource "aws_lambda_function" "discovery" {
  function_name = "vici-discovery"
  role          = aws_iam_role.lambda_execution.arn
  timeout       = 30
  memory_size   = 512
  package_type  = "Image"
  image_uri     = "${aws_ecr_repository.vici_discovery.repository_url}:latest"

  # NO vpc_config — code whitelist: registry.npmjs.org, raw.githubusercontent.com, api.github.com

  environment {
    variables = {
      ALLOWED_DOMAINS = "registry.npmjs.org,raw.githubusercontent.com,api.github.com"
    }
  }

  tags = {
    Name        = "vici-discovery-limited"
    Environment = var.environment
  }
}

# ============================================================
# Outputs
# ============================================================

output "sandbox_arn" {
  value       = aws_lambda_function.sandbox.arn
  description = "Sandbox Lambda ARN — set as LAMBDA_SANDBOX_ARN in Railway env"
}

output "discovery_arn" {
  value       = aws_lambda_function.discovery.arn
  description = "Discovery Lambda ARN — set as LAMBDA_DISCOVERY_ARN in Railway env"
}

output "sandbox_ecr_url" {
  value       = aws_ecr_repository.vici_sandbox.repository_url
  description = "ECR repository URL for sandbox image pushes"
}

output "discovery_ecr_url" {
  value       = aws_ecr_repository.vici_discovery.repository_url
  description = "ECR repository URL for discovery image pushes"
}
