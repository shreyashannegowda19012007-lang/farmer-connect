variable "aws_region" {
  type    = string
  default = "ap-south-1"
}

variable "environment" {
  type    = string
  default = "staging"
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

variable "multi_az" {
  type    = bool
  default = false
}

variable "monthly_budget_usd" {
  type    = string
  default = "150"
}
