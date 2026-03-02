#!/bin/bash
# Build and push the vici-discovery Lambda container image to ECR.
# Run from: terraform/lambda/discovery/
set -euo pipefail

AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
AWS_REGION=${AWS_REGION:-ap-south-1}
REPO_NAME="vici-discovery"
ECR_URL="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/${REPO_NAME}"

echo "Building ${REPO_NAME} → ${ECR_URL}:latest"

aws ecr get-login-password --region "${AWS_REGION}" | \
  docker login --username AWS --password-stdin "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"

docker build --platform linux/amd64 -t "${REPO_NAME}" .
docker tag "${REPO_NAME}:latest" "${ECR_URL}:latest"
docker push "${ECR_URL}:latest"

echo "✅ Pushed: ${ECR_URL}:latest"
