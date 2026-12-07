output "alb_dns_name" { value = module.ecs.alb_dns_name }
output "ecr_repository_url" { value = module.ecs.ecr_repository_url }
output "rds_endpoint" { value = module.rds.db_endpoint }
output "redis_endpoint" { value = module.redis.redis_endpoint }
output "media_cdn_domain" { value = module.storage.media_cdn_domain }
output "kyc_bucket_name" { value = module.storage.kyc_bucket_name }
