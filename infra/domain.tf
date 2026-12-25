resource "aws_acm_certificate" "site" {
  domain_name       = local.config.host
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}

# Waits until the certificate's DNS record is found.
resource "aws_acm_certificate_validation" "site" {
  certificate_arn = aws_acm_certificate.site.arn
  timeouts { create = "20m" }
}

resource "aws_apigatewayv2_domain_name" "site" {
  domain_name = local.config.host
  domain_name_configuration {
    certificate_arn = aws_acm_certificate_validation.site.certificate_arn
    endpoint_type   = "REGIONAL"
    security_policy = "TLS_1_2"
  }
}

resource "aws_apigatewayv2_api_mapping" "site" {
  api_id      = aws_apigatewayv2_api.site.id
  domain_name = aws_apigatewayv2_domain_name.site.id
  stage       = aws_apigatewayv2_stage.site.id
}

# Lets the account send email from your domain. If SES already has this domain,
# adopt it first: see "Already sending email with SES?" in the README.
resource "aws_sesv2_email_identity" "mail" {
  email_identity = local.config.mailDomain
  lifecycle { prevent_destroy = true }
}

# CNAME name => target. Add these wherever your DNS lives.
output "dns_first" {
  value = merge(
    { for o in aws_acm_certificate.site.domain_validation_options : trimsuffix(o.resource_record_name, ".") => trimsuffix(o.resource_record_value, ".") },
    { for t in aws_sesv2_email_identity.mail.dkim_signing_attributes[0].tokens : "${t}._domainkey.${local.config.mailDomain}" => "${t}.dkim.amazonses.com" },
  )
}

output "dns_last" {
  value = { (local.config.host) = aws_apigatewayv2_domain_name.site.domain_name_configuration[0].target_domain_name }
}
