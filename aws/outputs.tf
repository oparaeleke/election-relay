locals {
  cdn                 = "https://${aws_cloudfront_distribution.media.domain_name}"
  register_device_url = "${aws_apigatewayv2_api.http.api_endpoint}/register-device"
  presign_url         = "${aws_apigatewayv2_api.http.api_endpoint}/presign"
}

output "aws_region" {
  value = var.aws_region
}

output "cognito_user_pool_id" {
  value = aws_cognito_user_pool.relay.id
}

output "cognito_client_id" {
  value = aws_cognito_user_pool_client.android.id
}

output "cognito_identity_pool_id" {
  value = aws_cognito_identity_pool.relay.id
}

output "iot_endpoint" {
  description = "ATS hostname with no scheme. Paste into IOT_ENDPOINT."
  value       = data.aws_iot_endpoint.ats.endpoint_address
}

output "register_device_url" {
  value = local.register_device_url
}

output "presign_url" {
  value = local.presign_url
}

output "primary_hls" {
  description = "Directory. The phone appends /<polling unit>/<device id>/primary.m3u8."
  value       = "${local.cdn}/live"
}

output "secondary_hls" {
  description = "Same directory as primary. Each camera publishes one playlist."
  value       = "${local.cdn}/live"
}

output "chat_feed_url" {
  value = "${local.cdn}/chat/chat_feed.json"
}

output "roster_url" {
  description = "Directory. The phone appends /<polling unit> and gets the live camera list."
  value       = "${local.cdn}/roster"
}

output "jurisdiction_registry_base_url" {
  value = local.cdn
}

output "media_bucket" {
  value = aws_s3_bucket.media.id
}

output "android_build_config" {
  description = "Paste these four lines over the matching buildConfigField entries."
  value       = <<-EOT
    buildConfigField("String", "COGNITO_REGION", "\"${var.aws_region}\"")
    buildConfigField("String", "COGNITO_USER_POOL_ID", "\"${aws_cognito_user_pool.relay.id}\"")
    buildConfigField("String", "COGNITO_CLIENT_ID", "\"${aws_cognito_user_pool_client.android.id}\"")
    buildConfigField("String", "COGNITO_IDENTITY_POOL_ID", "\"${aws_cognito_identity_pool.relay.id}\"")
    buildConfigField("String", "IOT_ENDPOINT", "\"${data.aws_iot_endpoint.ats.endpoint_address}\"")
    buildConfigField("String", "PRESIGN_URL", "\"${local.presign_url}\"")
    buildConfigField("String", "REGISTER_DEVICE_URL", "\"${local.register_device_url}\"")
    buildConfigField("String", "PRIMARY_HLS", "\"${local.cdn}/live\"")
    buildConfigField("String", "SECONDARY_HLS", "\"${local.cdn}/live\"")
    buildConfigField("String", "CHAT_FEED_URL", "\"${local.cdn}/chat/chat_feed.json\"")
    buildConfigField("String", "JURISDICTION_REGISTRY_BASE_URL", "\"${local.cdn}\"")
    buildConfigField("String", "DESK_URL", "\"${var.desk_url}\"")
  EOT
}
