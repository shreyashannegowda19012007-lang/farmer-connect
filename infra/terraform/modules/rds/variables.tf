variable "name_prefix" { type = string }
variable "private_subnet_ids" { type = list(string) }
variable "rds_sg_id" { type = string }
variable "db_name" {
  type    = string
  default = "farmer_connect"
}
variable "instance_class" {
  type    = string
  default = "db.t4g.micro"
}
variable "multi_az" {
  type    = bool
  default = false
}
variable "backup_retention_days" {
  type    = number
  default = 7
}
variable "read_replica_enabled" {
  type    = bool
  default = false
}
variable "read_replica_instance_class" {
  type    = string
  default = "db.t4g.small"
}
variable "tags" {
  type    = map(string)
  default = {}
}
