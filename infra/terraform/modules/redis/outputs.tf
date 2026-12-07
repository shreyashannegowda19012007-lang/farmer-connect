output "redis_cluster_id" { value = aws_elasticache_replication_group.redis.id }
output "redis_endpoint" { value = aws_elasticache_replication_group.redis.primary_endpoint_address }
