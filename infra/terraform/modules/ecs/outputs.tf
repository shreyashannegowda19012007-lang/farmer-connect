output "ecr_repository_url" { value = aws_ecr_repository.api.repository_url }
output "ecs_cluster_name" { value = aws_ecs_cluster.this.name }
output "ecs_api_service_name" { value = aws_ecs_service.api.name }
output "alb_dns_name" { value = aws_lb.alb.dns_name }
output "alb_arn_suffix" { value = aws_lb.alb.arn_suffix }
