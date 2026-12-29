# Second pair only. The phone-plane apply already creates the media bucket and
# the devices table. This directory creates the private state bucket and the
# lock table. It keeps its own local state. Do not add a backend block here.

terraform {
  required_version = ">= 1.5.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.70"
    }
  }
}

provider "aws" {
  region     = "eu-west-2"
  sts_region = "us-east-1"
}

data "aws_caller_identity" "current" {}

locals {
  bucket = "election-relay-tfstate-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket" "tfstate" {
  bucket = local.bucket
}

resource "aws_s3_bucket_versioning" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "tfstate" {
  bucket = aws_s3_bucket.tfstate.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "tfstate" {
  bucket                  = aws_s3_bucket.tfstate.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_dynamodb_table" "tflock" {
  name         = "election-relay-tflock"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "LockID"

  attribute {
    name = "LockID"
    type = "S"
  }
}

output "state_bucket" {
  value = aws_s3_bucket.tfstate.id
}

output "lock_table" {
  value = aws_dynamodb_table.tflock.name
}

output "backend_block" {
  value = <<-EOT
backend "s3" {
  bucket         = "${aws_s3_bucket.tfstate.id}"
  key            = "phone-plane/terraform.tfstate"
  region         = "eu-west-2"
  dynamodb_table = "${aws_dynamodb_table.tflock.name}"
  encrypt        = true
}
EOT
}
