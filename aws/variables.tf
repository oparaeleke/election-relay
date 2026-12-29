variable "aws_region" {
  type        = string
  description = "Region for Cognito, API Gateway, S3, and IoT. London. AWS IoT Core has no Cape Town endpoint, so af-south-1 cannot apply. Do not use us-east-1."
  default     = "eu-west-2"
}

variable "project" {
  type        = string
  description = "Short name used on every resource."
  default     = "election-relay"
}

variable "ses_from_email" {
  type        = string
  description = "Verified SES address that sends the sign-up confirmation and the sign-in code."
}

variable "desk_url" {
  type        = string
  description = "Public desk origin, with no trailing slash. Post-confirmation copies the Cognito user into Neon. Empty skips the call."
  default     = ""
}

variable "cognito_sync_secret" {
  type        = string
  description = "Same value as COGNITO_SYNC_SECRET on the desk. Empty skips the call."
  default     = ""
  sensitive   = true
}

variable "lambda_runtime" {
  type        = string
  description = "Lambda runtime. nodejs22.x is the newest value the AWS provider 5.x schema accepts. Node.js 22 on Lambda is supported until 30 April 2027. After `terraform init -upgrade` shows hashicorp/aws >= 6.21, set this to nodejs24.x."
  default     = "nodejs22.x"
}
