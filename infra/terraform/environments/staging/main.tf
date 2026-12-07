terraform {
  required_version = ">= 1.7.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.60"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

locals {
  name_prefix = "farmer-connect-${var.environment}"
  common_tags = {
    Project     = "farmer-connect"
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

module "vpc" {
  source      = "../../modules/vpc"
  name_prefix = local.name_prefix
  tags        = local.common_tags
}

module "rds" {
  source                = "../../modules/rds"
  name_prefix           = local.name_prefix
  private_subnet_ids    = module.vpc.private_subnet_ids
  rds_sg_id             = module.vpc.rds_sg_id
  multi_az              = var.multi_az
  backup_retention_days = 7
  tags                  = local.common_tags
}

module "redis" {
  source             = "../../modules/redis"
  name_prefix        = local.name_prefix
  private_subnet_ids = module.vpc.private_subnet_ids
  redis_sg_id        = module.vpc.redis_sg_id
  tags               = local.common_tags
}

module "storage" {
  source      = "../../modules/storage"
  name_prefix = local.name_prefix
  tags        = local.common_tags
}

module "ecs" {
  source              = "../../modules/ecs"
  name_prefix         = local.name_prefix
  aws_region          = var.aws_region
  vpc_id              = module.vpc.vpc_id
  public_subnet_ids   = module.vpc.public_subnet_ids
  private_subnet_ids  = module.vpc.private_subnet_ids
  alb_sg_id           = module.vpc.alb_sg_id
  ecs_sg_id           = module.vpc.ecs_sg_id
  acm_certificate_arn = var.acm_certificate_arn
  cors_origins        = var.cors_origins
  db_secret_arn       = module.rds.db_secret_arn
  db_endpoint         = module.rds.db_endpoint
  redis_endpoint      = module.redis.redis_endpoint
  tags                = local.common_tags
}

module "monitoring" {
  source             = "../../modules/monitoring"
  name_prefix        = local.name_prefix
  alert_email        = var.alert_email
  alb_arn_suffix     = module.ecs.alb_arn_suffix
  db_instance_id     = module.rds.db_instance_id
  redis_cluster_id   = module.redis.redis_cluster_id
  monthly_budget_usd = var.monthly_budget_usd
  tags               = local.common_tags
}
