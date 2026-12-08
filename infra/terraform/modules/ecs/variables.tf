variable "name_prefix" { type = string }
variable "aws_region" { type = string }
variable "vpc_id" { type = string }
variable "public_subnet_ids" { type = list(string) }
variable "private_subnet_ids" { type = list(string) }
variable "alb_sg_id" { type = string }
variable "ecs_sg_id" { type = string }
variable "acm_certificate_arn" { type = string }
variable "cors_origins" { type = string }
variable "db_secret_arn" { type = string }
variable "db_endpoint" { type = string }
variable "db_read_replica_endpoint" {
  type    = string
  default = ""
}
variable "redis_endpoint" { type = string }
variable "api_min_capacity" {
  type    = number
  default = 2
}
variable "api_max_capacity" {
  type    = number
  default = 6
}
variable "worker_min_capacity" {
  type    = number
  default = 1
}
variable "worker_max_capacity" {
  type    = number
  default = 4
}
variable "tags" {
  type    = map(string)
  default = {}
}
