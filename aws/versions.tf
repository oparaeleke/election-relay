terraform {
  required_version = ">= 1.5.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 5.70"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.6"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }
}

provider "aws" {
  region     = var.aws_region
  # af-south-1 is opt-in. STS there is often not activated, and GetCallerIdentity
  # then returns InvalidClientTokenId even though `aws sts` against us-east-1 works.
  # Resources are still created in var.aws_region.
  sts_region = "us-east-1"
}
