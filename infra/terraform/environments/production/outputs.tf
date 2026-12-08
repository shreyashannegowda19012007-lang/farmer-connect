output "alb_dns_name" { value = module.ecs.alb_dns_name }
output "ecr_repository_url" { value = module.ecs.ecr_repository_url }
output "db_endpoint" { value = module.rds.db_endpoint }
output "db_read_replica_endpoint" { value = module.rds.read_replica_endpoint }
output "redis_endpoint" { value = module.redis.redis_endpoint }
output "public_media_bucket" { value = module.storage.media_bucket_name }
output "private_kyc_bucket" { value = module.storage.kyc_bucket_name }
output "media_cdn_domain" { value = module.storage.media_cdn_domain }
