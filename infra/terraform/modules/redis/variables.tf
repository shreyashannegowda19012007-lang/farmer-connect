variable "name_prefix" { type = string }
variable "private_subnet_ids" { type = list(string) }
variable "redis_sg_id" { type = string }
variable "node_type" {
  type    = string
  default = "cache.t4g.micro"
}
variable "num_cache_clusters" {
  type    = number
  default = 1
}
variable "automatic_failover_enabled" {
  type    = bool
  default = false
}
variable "tags" {
  type    = map(string)
  default = {}
}
