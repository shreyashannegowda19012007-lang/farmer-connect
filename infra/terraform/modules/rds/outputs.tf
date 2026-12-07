output "db_instance_id" { value = aws_db_instance.postgres.id }
output "db_endpoint" { value = aws_db_instance.postgres.endpoint }
output "db_address" { value = aws_db_instance.postgres.address }
output "db_secret_arn" { value = aws_secretsmanager_secret.db_credentials.arn }
output "read_replica_endpoint" {
  value = var.read_replica_enabled ? aws_db_instance.postgres_read_replica[0].endpoint : ""
}
