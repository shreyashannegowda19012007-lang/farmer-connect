variable "name_prefix" { type = string }
variable "alert_email" { type = string }
variable "alb_arn_suffix" { type = string }
variable "db_instance_id" { type = string }
variable "redis_cluster_id" { type = string }
variable "monthly_budget_usd" {
  type    = string
  default = "150"
}
variable "tags" {
  type    = map(string)
  default = {}
}
