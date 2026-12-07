resource "random_password" "db" {
  length           = 32
  special          = true
  override_special = "!#$%&*()-_=+[]{}<>:?"
}

resource "aws_secretsmanager_secret" "db_credentials" {
  name                    = "${var.name_prefix}-rds-credentials"
  recovery_window_in_days = 7
  tags                    = var.tags
}

resource "aws_secretsmanager_secret_version" "db_credentials" {
  secret_id = aws_secretsmanager_secret.db_credentials.id
  secret_string = jsonencode({
    username = "fcadmin"
    password = random_password.db.result
    dbname   = var.db_name
  })
}

resource "aws_db_subnet_group" "this" {
  name       = "${var.name_prefix}-rds-subnets"
  subnet_ids = var.private_subnet_ids
  tags       = var.tags
}

resource "aws_db_instance" "postgres" {
  identifier                  = "${var.name_prefix}-pg16"
  engine                      = "postgres"
  engine_version              = "16.4"
  instance_class              = var.instance_class
  allocated_storage           = 20
  max_allocated_storage       = 100
  storage_type                = "gp3"
  storage_encrypted           = true
  db_name                     = var.db_name
  username                    = "fcadmin"
  password                    = random_password.db.result
  db_subnet_group_name        = aws_db_subnet_group.this.name
  vpc_security_group_ids      = [var.rds_sg_id]
  multi_az                    = var.multi_az
  publicly_accessible         = false
  backup_retention_period     = var.backup_retention_days
  backup_window               = "21:00-22:00"
  maintenance_window          = "sun:22:30-sun:23:30"
  deletion_protection         = true
  skip_final_snapshot         = false
  final_snapshot_identifier   = "${var.name_prefix}-pg16-final"
  enabled_cloudwatch_logs_exports = ["postgresql", "upgrade"]
  tags                        = var.tags
}

resource "aws_db_instance" "postgres_read_replica" {
  count                  = var.read_replica_enabled ? 1 : 0
  identifier             = "${var.name_prefix}-pg16-read-replica"
  replicate_source_db    = aws_db_instance.postgres.identifier
  instance_class         = var.read_replica_instance_class
  storage_type           = "gp3"
  storage_encrypted      = true
  vpc_security_group_ids = [var.rds_sg_id]
  publicly_accessible    = false
  skip_final_snapshot    = true
  tags                   = merge(var.tags, { Role = "read-replica" })
}
