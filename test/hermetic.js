// Tests must never touch real Stripe/OBP, whatever the developer's env has.
for (const k of ['STRIPE_SECRET_KEY', 'OBP_PASSWORD', 'OBP_USERNAME', 'OBP_CONSUMER_KEY', 'OBP_BASE_URL', 'OBP_ENV_FILE']) delete process.env[k];
process.env.HE_NO_DOTENV = '1';
process.env.TABLES = '6';
