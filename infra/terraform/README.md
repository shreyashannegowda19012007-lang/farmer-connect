# Farmer Connect Infrastructure (AWS Mumbai - ap-south-1)

## Modules
- **vpc**: Multi-AZ VPC across `ap-south-1a` / `ap-south-1b`, public & private subnets, NAT Gateway, and least-privilege Security Groups.
- **rds**: Encrypted RDS PostgreSQL 16 (PostGIS-capable) with automated backups & 7-day PITR retention; credentials stored in AWS Secrets Manager.
- **redis**: ElastiCache Redis 7 with in-transit TLS and at-rest encryption.
- **storage**: S3 media bucket fronted by CloudFront OAC + private encrypted KYC S3 bucket (`block_public_acls = true`).
- **ecs**: ECR repository, ECS Fargate cluster, HTTPS ALB (`/api/health`), auto-scaling API service, BullMQ worker service, and CloudWatch log groups.
- **monitoring**: CloudWatch Alarms (ALB 5xx, RDS CPU, Redis memory), SNS email alerts, and monthly AWS Budget threshold.

## Staging Deployment Commands
```bash
cd infra/terraform/environments/staging
cp terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars with your ACM certificate ARN, domain, and alert email

terraform init
terraform fmt -check -recursive ../../
terraform validate
terraform plan -out=tfplan
terraform apply tfplan
```
