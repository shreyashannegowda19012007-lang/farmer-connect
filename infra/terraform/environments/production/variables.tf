variable "aws_region" {
  type    = string
  default = "ap-south-1"
}

variable "environment" {
  type    = string
  default = "production"
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "db_read_replica_enabled" {
  type    = bool
  default = true
}

variable "db_read_replica_instance_class" {
  type    = string
  default = "db.t4g.small"
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.small"
}

variable "acm_certificate_arn" {
  type = string
}

variable "cors_origins" {
  type = string
}

variable "alert_email" {
  type = string
}

variable "monthly_budget_usd" {
  type    = string
  default = "300"
}
