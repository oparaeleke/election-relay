data "aws_caller_identity" "current" {}

data "aws_iot_endpoint" "ats" {
  # IoT Core is not in af-south-1. iot.af-south-1.amazonaws.com does not resolve.
  endpoint_type = "iot:Data-ATS"
}

locals {
  account_id = data.aws_caller_identity.current.account_id
  tags       = { Project = var.project }
  bucket     = "${var.project}-${local.account_id}"
}

data "archive_file" "backend" {
  type        = "zip"
  source_dir  = "${path.module}/lambda"
  output_path = "${path.module}/lambda_backend.zip"
}

# --- Cognito: email sign-up, then a 6-digit custom-auth challenge ---

resource "aws_iam_role" "auth" {
  name = "${var.project}-auth"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "auth" {
  name = "${var.project}-auth"
  role = aws_iam_role.auth.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "arn:aws:logs:${var.aws_region}:${local.account_id}:*"
      },
      {
        Effect   = "Allow"
        Action   = ["ses:SendEmail", "ses:SendRawEmail"]
        Resource = "*"
      },
    ]
  })
}

resource "aws_lambda_function" "define_auth" {
  function_name    = "${var.project}-define-auth"
  role             = aws_iam_role.auth.arn
  runtime          = var.lambda_runtime
  handler          = "defineAuthChallenge.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  timeout          = 5
  tags             = local.tags
}

resource "aws_lambda_function" "create_auth" {
  function_name    = "${var.project}-create-auth"
  role             = aws_iam_role.auth.arn
  runtime          = var.lambda_runtime
  handler          = "createAuthChallenge.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  timeout          = 10
  environment {
    variables = { SES_FROM_EMAIL = var.ses_from_email }
  }
  tags = local.tags
}

resource "aws_lambda_function" "verify_auth" {
  function_name    = "${var.project}-verify-auth"
  role             = aws_iam_role.auth.arn
  runtime          = var.lambda_runtime
  handler          = "verifyAuthChallengeResponse.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  timeout          = 5
  tags             = local.tags
}

resource "aws_lambda_permission" "cognito_define" {
  statement_id  = "CognitoDefine"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.define_auth.function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = "arn:aws:cognito-idp:${var.aws_region}:${local.account_id}:userpool/*"
}

resource "aws_lambda_permission" "cognito_create" {
  statement_id  = "CognitoCreate"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.create_auth.function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = "arn:aws:cognito-idp:${var.aws_region}:${local.account_id}:userpool/*"
}

resource "aws_lambda_function" "sync_neon" {
  function_name    = "${var.project}-sync-neon"
  role             = aws_iam_role.auth.arn
  runtime          = var.lambda_runtime
  handler          = "syncToNeon.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  timeout          = 10
  environment {
    variables = {
      DESK_URL    = var.desk_url
      SYNC_SECRET = var.cognito_sync_secret
    }
  }
  tags = local.tags
}

resource "aws_lambda_permission" "cognito_sync" {
  statement_id  = "CognitoSync"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.sync_neon.function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = "arn:aws:cognito-idp:${var.aws_region}:${local.account_id}:userpool/*"
}

resource "aws_lambda_permission" "cognito_verify" {
  statement_id  = "CognitoVerify"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.verify_auth.function_name
  principal     = "cognito-idp.amazonaws.com"
  source_arn    = "arn:aws:cognito-idp:${var.aws_region}:${local.account_id}:userpool/*"
}

resource "aws_ses_email_identity" "from" {
  email = var.ses_from_email
}

resource "aws_cognito_user_pool" "relay" {
  name                     = var.project
  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  deletion_protection      = "INACTIVE"

  password_policy {
    minimum_length                   = 12
    require_lowercase                = true
    require_uppercase                = true
    require_numbers                  = true
    require_symbols                  = true
    temporary_password_validity_days = 7
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  email_configuration {
    email_sending_account = "DEVELOPER"
    from_email_address    = var.ses_from_email
    source_arn            = aws_ses_email_identity.from.arn
  }

  lambda_config {
    define_auth_challenge          = aws_lambda_function.define_auth.arn
    create_auth_challenge          = aws_lambda_function.create_auth.arn
    verify_auth_challenge_response = aws_lambda_function.verify_auth.arn
    post_confirmation              = aws_lambda_function.sync_neon.arn
  }

  depends_on = [
    aws_lambda_permission.cognito_define,
    aws_lambda_permission.cognito_create,
    aws_lambda_permission.cognito_verify,
    aws_lambda_permission.cognito_sync,
  ]

  tags = local.tags
}

resource "aws_cognito_user_pool_client" "android" {
  name         = "${var.project}-android"
  user_pool_id = aws_cognito_user_pool.relay.id
  generate_secret = false

  explicit_auth_flows = [
    "ALLOW_CUSTOM_AUTH",
    "ALLOW_REFRESH_TOKEN_AUTH",
  ]

  prevent_user_existence_errors = "LEGACY"
  enable_token_revocation       = true
  refresh_token_validity        = 7
  access_token_validity         = 1
  id_token_validity             = 1

  token_validity_units {
    refresh_token = "days"
    access_token  = "hours"
    id_token      = "hours"
  }

  read_attributes  = ["email"]
  write_attributes = ["email"]
}

# Unauthenticated identity: the field phone uses it only for MQTT vitals.
resource "aws_cognito_identity_pool" "relay" {
  identity_pool_name               = var.project
  allow_unauthenticated_identities = true
  allow_classic_flow               = true
  tags                             = local.tags
}

resource "aws_iam_role" "iot_unauth" {
  name = "${var.project}-iot-unauth"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = "cognito-identity.amazonaws.com" }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "cognito-identity.amazonaws.com:aud" = aws_cognito_identity_pool.relay.id
        }
        "ForAnyValue:StringLike" = {
          "cognito-identity.amazonaws.com:amr" = "unauthenticated"
        }
      }
    }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "iot_unauth" {
  name = "${var.project}-iot-publish"
  role = aws_iam_role.iot_unauth.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["iot:Connect"]
        Resource = "arn:aws:iot:${var.aws_region}:${local.account_id}:client/relay*"
      },
      {
        Effect   = "Allow"
        Action   = ["iot:Publish"]
        Resource = "arn:aws:iot:${var.aws_region}:${local.account_id}:topic/election/relay/*/vitals"
      },
    ]
  })
}

resource "aws_cognito_identity_pool_roles_attachment" "relay" {
  identity_pool_id = aws_cognito_identity_pool.relay.id
  roles = {
    unauthenticated = aws_iam_role.iot_unauth.arn
  }
}

# --- Registry and media ---

resource "aws_dynamodb_table" "devices" {
  name         = "${var.project}-devices"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"
  range_key    = "sk"

  attribute {
    name = "pk"
    type = "S"
  }
  attribute {
    name = "sk"
    type = "S"
  }

  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }

  tags = local.tags
}

resource "aws_s3_bucket" "media" {
  bucket = local.bucket
  tags   = local.tags
}

resource "aws_s3_bucket_versioning" "media" {
  bucket = aws_s3_bucket.media.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_object_lock_configuration" "media" {
  bucket     = aws_s3_bucket.media.id
  depends_on = [aws_s3_bucket_versioning.media]
  rule {
    default_retention {
      mode = "GOVERNANCE"
      days = 30
    }
  }
}

resource "aws_s3_bucket_public_access_block" "media" {
  bucket                  = aws_s3_bucket.media.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "segments" {
  bucket = aws_s3_bucket.media.id
  rule {
    id     = "expire-segments"
    status = "Enabled"
    filter { prefix = "segments/" }
    expiration { days = 30 }
    abort_incomplete_multipart_upload { days_after_initiation = 1 }
  }
  rule {
    id     = "expire-playlists"
    status = "Enabled"
    filter { prefix = "live/" }
    expiration { days = 30 }
  }
  # videos.retain_until is the source of truth. An extension copies the clip to
  # held/{videoId}/ and sets object-lock retain-until to that timestamp. This
  # rule is only the ceiling: one year from the day the copy is made.
  rule {
    id     = "expire-held"
    status = "Enabled"
    filter { prefix = "held/" }
    expiration { days = 366 }
  }
}

resource "aws_s3_bucket_cors_configuration" "media" {
  bucket = aws_s3_bucket.media.id
  cors_rule {
    allowed_methods = ["GET", "HEAD", "PUT"]
    allowed_origins = ["*"]
    allowed_headers = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 300
  }
}

resource "aws_s3_object" "chat" {
  bucket       = aws_s3_bucket.media.id
  key          = "chat/chat_feed.json"
  source       = "${path.module}/assets/chat_feed.json"
  etag         = filemd5("${path.module}/assets/chat_feed.json")
  content_type = "application/json"
  cache_control = "max-age=1"
}

resource "aws_s3_object" "state_01" {
  bucket        = aws_s3_bucket.media.id
  key           = "state_01.json"
  source        = "${path.module}/assets/state_01.json"
  etag          = filemd5("${path.module}/assets/state_01.json")
  content_type  = "application/json"
  cache_control = "max-age=3600"
}

# --- API: register-device and presign ---

resource "aws_iam_role" "api" {
  name = "${var.project}-api"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "api" {
  name = "${var.project}-api"
  role = aws_iam_role.api.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "arn:aws:logs:${var.aws_region}:${local.account_id}:*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"]
        Resource = aws_dynamodb_table.devices.arn
      },
      {
        Effect   = "Allow"
        Action   = ["s3:PutObject"]
        Resource = "${aws_s3_bucket.media.arn}/segments/*"
      },
    ]
  })
}

resource "aws_lambda_function" "register" {
  function_name    = "${var.project}-register-device"
  role             = aws_iam_role.api.arn
  runtime          = var.lambda_runtime
  handler          = "registerDevice.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  timeout          = 10
  environment {
    variables = { TABLE_NAME = aws_dynamodb_table.devices.name }
  }
  tags = local.tags
}

resource "aws_lambda_function" "presign" {
  function_name    = "${var.project}-presign"
  role             = aws_iam_role.api.arn
  runtime          = var.lambda_runtime
  handler          = "presign.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  timeout          = 10
  memory_size      = 256
  environment {
    variables = {
      TABLE_NAME  = aws_dynamodb_table.devices.name
      BUCKET_NAME = aws_s3_bucket.media.id
      DESK_URL    = var.desk_url
      SYNC_SECRET = var.cognito_sync_secret
    }
  }
  tags = local.tags
}

resource "aws_apigatewayv2_api" "http" {
  name          = var.project
  protocol_type = "HTTP"
  cors_configuration {
    allow_headers = ["authorization", "content-type", "x-device-id"]
    allow_methods = ["GET", "POST", "OPTIONS"]
    allow_origins = ["*"]
    max_age       = 300
  }
  tags = local.tags
}

resource "aws_apigatewayv2_authorizer" "cognito" {
  api_id           = aws_apigatewayv2_api.http.id
  authorizer_type  = "JWT"
  identity_sources = ["$request.header.Authorization"]
  name             = "cognito"
  jwt_configuration {
    audience = [aws_cognito_user_pool_client.android.id]
    issuer   = "https://cognito-idp.${var.aws_region}.amazonaws.com/${aws_cognito_user_pool.relay.id}"
  }
}

resource "aws_apigatewayv2_integration" "register" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.register.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_integration" "presign" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.presign.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "register" {
  api_id             = aws_apigatewayv2_api.http.id
  route_key          = "POST /register-device"
  target             = "integrations/${aws_apigatewayv2_integration.register.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

resource "aws_apigatewayv2_route" "presign" {
  api_id             = aws_apigatewayv2_api.http.id
  route_key          = "POST /presign"
  target             = "integrations/${aws_apigatewayv2_integration.presign.id}"
  authorization_type = "JWT"
  authorizer_id      = aws_apigatewayv2_authorizer.cognito.id
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.http.id
  name        = "$default"
  auto_deploy = true
  tags        = local.tags

  default_route_settings {
    throttling_burst_limit = 5000
    throttling_rate_limit  = 10000
  }
}

resource "aws_lambda_permission" "register" {
  statement_id  = "ApiRegister"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.register.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}

resource "aws_lambda_permission" "presign" {
  statement_id  = "ApiPresign"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.presign.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}

resource "random_id" "edge" {
  byte_length = 16
}

resource "aws_lambda_function" "roster" {
  function_name    = "${var.project}-roster"
  role             = aws_iam_role.api.arn
  runtime          = var.lambda_runtime
  handler          = "roster.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  timeout          = 5
  memory_size      = 256
  environment {
    variables = {
      TABLE_NAME = aws_dynamodb_table.devices.name
      EDGE_TOKEN = random_id.edge.hex
    }
  }
  tags = local.tags
}

resource "aws_apigatewayv2_integration" "roster" {
  api_id                 = aws_apigatewayv2_api.http.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.roster.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "roster" {
  api_id    = aws_apigatewayv2_api.http.id
  route_key = "GET /roster/{proxy+}"
  target    = "integrations/${aws_apigatewayv2_integration.roster.id}"
}

resource "aws_lambda_permission" "roster" {
  statement_id  = "ApiRoster"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.roster.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.http.execution_arn}/*/*"
}

# --- Playlists written when a segment lands ---

resource "aws_iam_role" "playlist" {
  name = "${var.project}-playlist"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy" "playlist" {
  name = "${var.project}-playlist"
  role = aws_iam_role.playlist.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "arn:aws:logs:${var.aws_region}:${local.account_id}:*"
      },
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject"]
        Resource = "${aws_s3_bucket.media.arn}/live/*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:UpdateItem"]
        Resource = aws_dynamodb_table.devices.arn
      },
    ]
  })
}

resource "aws_lambda_function" "playlist" {
  function_name    = "${var.project}-playlist"
  role             = aws_iam_role.playlist.arn
  runtime          = var.lambda_runtime
  handler          = "publishPlaylist.handler"
  filename         = data.archive_file.backend.output_path
  source_code_hash = data.archive_file.backend.output_base64sha256
  timeout          = 20
  environment {
    variables = {
      BUCKET_NAME = aws_s3_bucket.media.id
      TABLE_NAME  = aws_dynamodb_table.devices.name
      CDN_BASE    = "https://${aws_cloudfront_distribution.media.domain_name}"
    }
  }
  tags = local.tags
}

resource "aws_lambda_permission" "playlist_s3" {
  statement_id  = "S3Segments"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.playlist.function_name
  principal     = "s3.amazonaws.com"
  source_arn    = aws_s3_bucket.media.arn
}

resource "aws_s3_bucket_notification" "segments" {
  bucket = aws_s3_bucket.media.id
  lambda_function {
    lambda_function_arn = aws_lambda_function.playlist.arn
    events              = ["s3:ObjectCreated:*"]
    filter_prefix       = "segments/"
    filter_suffix       = ".ts"
  }
  depends_on = [aws_lambda_permission.playlist_s3]
}

# --- CloudFront: HLS, chat, and the state index shards ---

resource "aws_cloudfront_origin_access_control" "media" {
  name                              = var.project
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_cache_policy" "live" {
  name        = "${var.project}-live-1s"
  comment     = "One second edge cache so a polling unit's playlists and roster are not read from origin per viewer."
  default_ttl = 1
  max_ttl     = 1
  min_ttl     = 1
  parameters_in_cache_key_and_forwarded_to_origin {
    cookies_config { cookie_behavior = "none" }
    headers_config { header_behavior = "none" }
    query_strings_config { query_string_behavior = "none" }
    enable_accept_encoding_brotli = true
    enable_accept_encoding_gzip   = true
  }
}

resource "aws_cloudfront_cache_policy" "segments" {
  name        = "${var.project}-segments"
  comment     = "Immutable MPEG-TS slices. One upload, then edge hits only."
  default_ttl = 86400
  max_ttl     = 86400
  min_ttl     = 3600
  parameters_in_cache_key_and_forwarded_to_origin {
    cookies_config { cookie_behavior = "none" }
    headers_config { header_behavior = "none" }
    query_strings_config { query_string_behavior = "none" }
    enable_accept_encoding_brotli = false
    enable_accept_encoding_gzip   = false
  }
}

resource "aws_cloudfront_distribution" "media" {
  enabled         = true
  comment         = var.project
  price_class     = "PriceClass_All"
  is_ipv6_enabled = true

  origin {
    domain_name              = aws_s3_bucket.media.bucket_regional_domain_name
    origin_id                = "media"
    origin_access_control_id = aws_cloudfront_origin_access_control.media.id
  }

  origin {
    domain_name = trimprefix(aws_apigatewayv2_api.http.api_endpoint, "https://")
    origin_id   = "roster"
    custom_header {
      name  = "X-Relay-Edge"
      value = random_id.edge.hex
    }
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
      origin_read_timeout    = 10
    }
  }

  ordered_cache_behavior {
    path_pattern             = "/segments/*"
    target_origin_id         = "media"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD"]
    cached_methods           = ["GET", "HEAD"]
    compress                 = false
    cache_policy_id          = aws_cloudfront_cache_policy.segments.id
  }

  ordered_cache_behavior {
    path_pattern           = "/live/*"
    target_origin_id       = "media"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = aws_cloudfront_cache_policy.live.id
  }

  ordered_cache_behavior {
    path_pattern           = "/chat/*"
    target_origin_id       = "media"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = aws_cloudfront_cache_policy.live.id
  }

  ordered_cache_behavior {
    path_pattern             = "/roster/*"
    target_origin_id         = "roster"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS"]
    cached_methods           = ["GET", "HEAD"]
    compress                 = true
    cache_policy_id          = aws_cloudfront_cache_policy.live.id
    origin_request_policy_id = "b689b0a8-53d0-40ab-baf2-68738e2966ac"
  }

  default_cache_behavior {
    target_origin_id       = "media"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = "658327ea-f89d-4fab-a63d-7e88639e58f6"
  }

  custom_error_response {
    error_code            = 404
    error_caching_min_ttl = 1
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }

  tags = local.tags
}

resource "aws_s3_bucket_policy" "media" {
  bucket = aws_s3_bucket.media.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "CloudFrontRead"
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.media.arn}/*"
      Condition = {
        StringEquals = {
          "AWS:SourceArn" = aws_cloudfront_distribution.media.arn
        }
      }
    }]
  })
}
