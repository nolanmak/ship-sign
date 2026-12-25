terraform {
  required_version = ">= 1.11"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 6.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.7" }
  }
  backend "s3" {
    # scripts/terraform.mjs fills in the bucket and region from config.json.
    key          = "shipusign.tfstate"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region              = local.config.region
  allowed_account_ids = [local.config.awsAccountId]
  default_tags { tags = { Project = local.config.name, ManagedBy = "terraform" } }
}

locals {
  config = jsondecode(file("${path.module}/../config.json"))
}
