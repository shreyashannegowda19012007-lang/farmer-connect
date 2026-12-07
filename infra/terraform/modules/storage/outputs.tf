output "media_bucket_name" { value = aws_s3_bucket.media.bucket }
output "media_cdn_domain" { value = aws_cloudfront_distribution.media.domain_name }
output "kyc_bucket_name" { value = aws_s3_bucket.kyc.bucket }
