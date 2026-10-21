declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    TIDY_NOTIFICATIONS_ENABLED?: string;
    RESEND_API_KEY?: string;
    TIDY_EMAIL_FROM?: string;
    TIDY_APP_URL?: string;
  }
}
