import {
  DEFAULT_CATEGORY_CREDITS,
  DEFAULT_CREDIT_VALUE_KOBO,
  DEFAULT_EARNINGS_HOLD_DAYS,
  DEFAULT_REFERRED_WELCOME_CREDITS,
  DEFAULT_REFERRER_BONUS_CREDITS,
  DEFAULT_REFUND_REQUEST_WINDOW_DAYS,
  MIN_WITHDRAWAL_KOBO,
} from '../../src/lib/walletEngine.ts';
import type { Db } from './index.ts';

/**
 * Schema migrations, applied in order and recorded in schema_migrations.
 * Never edit a migration that has shipped: add a new one instead.
 * All money columns are whole kobo (₦1 = 100 kobo).
 */
export const MIGRATIONS: Array<{ id: string; sql: string }> = [
  {
    id: '001_initial_schema',
    sql: `
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('reader', 'publisher', 'creator', 'admin')),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
        bio TEXT NOT NULL DEFAULT '',
        avatar_url TEXT,
        referral_code TEXT NOT NULL UNIQUE,
        referred_by_user_id TEXT REFERENCES users(id),
        email_verified_at TIMESTAMPTZ,
        session_version INTEGER NOT NULL DEFAULT 1,
        signup_ip_hash TEXT,
        last_login_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE reader_wallets (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        purchased_credits INTEGER NOT NULL DEFAULT 0 CHECK (purchased_credits >= 0),
        promo_credits INTEGER NOT NULL DEFAULT 0 CHECK (promo_credits >= 0),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE credit_packages (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        price_kobo INTEGER NOT NULL CHECK (price_kobo > 0),
        credits INTEGER NOT NULL CHECK (credits > 0),
        bonus_credits INTEGER NOT NULL DEFAULT 0 CHECK (bonus_credits >= 0),
        description TEXT NOT NULL DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT true,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE payment_transactions (
        id TEXT PRIMARY KEY,
        transaction_ref TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users(id),
        package_id TEXT NOT NULL REFERENCES credit_packages(id),
        amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
        credits_to_grant INTEGER NOT NULL,
        bonus_credits_to_grant INTEGER NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT 'paystack',
        status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'failed', 'abandoned', 'refunded')),
        gateway_reference TEXT,
        gateway_status TEXT,
        gateway_channel TEXT,
        authorization_url TEXT,
        failure_reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        verified_at TIMESTAMPTZ
      );
      CREATE INDEX payment_transactions_user_idx ON payment_transactions (user_id, created_at DESC);
      CREATE INDEX payment_transactions_status_idx ON payment_transactions (status, created_at DESC);

      CREATE TABLE credit_transactions (
        id TEXT PRIMARY KEY,
        transaction_ref TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users(id),
        package_id TEXT REFERENCES credit_packages(id),
        payment_tx_id TEXT REFERENCES payment_transactions(id),
        credits_added INTEGER NOT NULL,
        amount_kobo INTEGER NOT NULL DEFAULT 0,
        credit_type TEXT NOT NULL CHECK (credit_type IN ('purchased', 'promotional', 'refund')),
        status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'refunded')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX credit_transactions_user_idx ON credit_transactions (user_id, created_at DESC);

      CREATE TABLE credit_ledger (
        id TEXT PRIMARY KEY,
        entry_ref TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users(id),
        delta_purchased INTEGER NOT NULL DEFAULT 0,
        delta_promo INTEGER NOT NULL DEFAULT 0,
        balance_purchased_after INTEGER NOT NULL,
        balance_promo_after INTEGER NOT NULL,
        entry_type TEXT NOT NULL CHECK (entry_type IN ('purchase', 'promo_grant', 'article_unlock', 'refund_restore', 'admin_adjustment')),
        reference_id TEXT NOT NULL,
        description TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX credit_ledger_user_idx ON credit_ledger (user_id, created_at DESC);
      CREATE INDEX credit_ledger_created_idx ON credit_ledger (created_at DESC);

      CREATE TABLE articles (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('Single story', 'Research/business intelligence', 'Special reports', 'Opinions', 'Conference papers')),
        author_id TEXT NOT NULL REFERENCES users(id),
        author_name TEXT NOT NULL,
        read_time_minutes INTEGER NOT NULL DEFAULT 6,
        preview_content TEXT NOT NULL,
        full_content TEXT NOT NULL,
        cover_image_url TEXT,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_review', 'published', 'rejected', 'archived')),
        review_note TEXT,
        submitted_at TIMESTAMPTZ,
        reviewed_at TIMESTAMPTZ,
        reviewed_by TEXT REFERENCES users(id),
        published_at TIMESTAMPTZ,
        is_featured BOOLEAN NOT NULL DEFAULT false,
        featured_rank INTEGER NOT NULL DEFAULT 99,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        search_vector tsvector GENERATED ALWAYS AS (
          setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
          setweight(to_tsvector('english', coalesce(subtitle, '')), 'B') ||
          setweight(to_tsvector('english', coalesce(author_name, '')), 'B') ||
          setweight(to_tsvector('english', coalesce(preview_content, '')), 'C')
        ) STORED
      );
      CREATE INDEX articles_search_idx ON articles USING GIN (search_vector);
      CREATE INDEX articles_status_idx ON articles (status, published_at DESC);
      CREATE INDEX articles_author_idx ON articles (author_id);

      CREATE TABLE article_unlocks (
        id TEXT PRIMARY KEY,
        reading_tx_id TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users(id),
        article_id TEXT NOT NULL REFERENCES articles(id),
        credits_charged INTEGER NOT NULL,
        purchased_credits_used INTEGER NOT NULL,
        promo_credits_used INTEGER NOT NULL,
        monetary_value_kobo INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'unlocked' CHECK (status IN ('unlocked', 'refunded')),
        unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        refunded_at TIMESTAMPTZ
      );
      -- One active unlock per reader per article: the database itself blocks double charges.
      CREATE UNIQUE INDEX article_unlocks_active_unique ON article_unlocks (user_id, article_id) WHERE status = 'unlocked';
      CREATE INDEX article_unlocks_article_idx ON article_unlocks (article_id);
      CREATE INDEX article_unlocks_time_idx ON article_unlocks (unlocked_at DESC);

      CREATE TABLE creator_earnings (
        id TEXT PRIMARY KEY,
        earning_ref TEXT NOT NULL UNIQUE,
        reading_tx_id TEXT NOT NULL UNIQUE,
        creator_id TEXT NOT NULL REFERENCES users(id),
        article_id TEXT NOT NULL REFERENCES articles(id),
        gross_kobo INTEGER NOT NULL,
        creator_share_kobo INTEGER NOT NULL,
        platform_share_kobo INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'reversed')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        reversed_at TIMESTAMPTZ,
        CHECK (creator_share_kobo + platform_share_kobo = gross_kobo)
      );
      CREATE INDEX creator_earnings_creator_idx ON creator_earnings (creator_id, created_at DESC);

      CREATE TABLE creator_withdrawals (
        id TEXT PRIMARY KEY,
        withdrawal_ref TEXT NOT NULL UNIQUE,
        creator_id TEXT NOT NULL REFERENCES users(id),
        amount_kobo INTEGER NOT NULL CHECK (amount_kobo > 0),
        bank_name TEXT NOT NULL,
        bank_code TEXT,
        account_number TEXT NOT NULL,
        account_name TEXT NOT NULL,
        account_verified BOOLEAN NOT NULL DEFAULT false,
        status TEXT NOT NULL CHECK (status IN ('scheduled_thursday', 'pending', 'processing', 'paid', 'rejected', 'failed')),
        payout_method TEXT CHECK (payout_method IN ('paystack', 'manual')),
        provider_recipient_code TEXT,
        provider_transfer_code TEXT,
        provider_reference TEXT UNIQUE,
        admin_note TEXT,
        failure_reason TEXT,
        requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        processed_at TIMESTAMPTZ,
        processed_by TEXT REFERENCES users(id)
      );
      CREATE INDEX creator_withdrawals_creator_idx ON creator_withdrawals (creator_id, requested_at DESC);
      CREATE INDEX creator_withdrawals_status_idx ON creator_withdrawals (status);

      CREATE TABLE admin_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE fraud_alerts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        alert_type TEXT NOT NULL,
        severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
        details TEXT NOT NULL,
        reference_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolved_at TIMESTAMPTZ,
        resolved_by TEXT REFERENCES users(id)
      );
      CREATE INDEX fraud_alerts_created_idx ON fraud_alerts (created_at DESC);

      CREATE TABLE referrals (
        id TEXT PRIMARY KEY,
        referral_ref TEXT NOT NULL UNIQUE,
        referrer_user_id TEXT NOT NULL REFERENCES users(id),
        referred_user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
        referral_code TEXT NOT NULL,
        referrer_bonus_credits INTEGER NOT NULL DEFAULT 0,
        referred_bonus_credits INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('pending_purchase', 'rewarded')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        rewarded_at TIMESTAMPTZ
      );
      CREATE INDEX referrals_referrer_idx ON referrals (referrer_user_id);

      CREATE TABLE email_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMPTZ NOT NULL,
        used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE email_log (
        id TEXT PRIMARY KEY,
        to_email TEXT NOT NULL,
        template TEXT NOT NULL,
        subject TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('sent', 'logged', 'failed')),
        provider_message_id TEXT,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE refund_requests (
        id TEXT PRIMARY KEY,
        unlock_id TEXT NOT NULL UNIQUE REFERENCES article_unlocks(id),
        reading_tx_id TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id),
        article_id TEXT NOT NULL REFERENCES articles(id),
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected')),
        admin_note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolved_at TIMESTAMPTZ,
        resolved_by TEXT REFERENCES users(id)
      );
      CREATE INDEX refund_requests_status_idx ON refund_requests (status, created_at DESC);

      CREATE TABLE bookmarks (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, article_id)
      );

      CREATE TABLE comments (
        id TEXT PRIMARY KEY,
        article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id),
        body TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX comments_article_idx ON comments (article_id, created_at);

      CREATE TABLE admin_audit_log (
        id TEXT PRIMARY KEY,
        admin_id TEXT NOT NULL REFERENCES users(id),
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        ip_hash TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX admin_audit_log_created_idx ON admin_audit_log (created_at DESC);

      CREATE TABLE rate_limits (
        key TEXT PRIMARY KEY,
        window_start TIMESTAMPTZ NOT NULL,
        count INTEGER NOT NULL
      );

      -- Paystack webhooks carry no unique id, so we store a hash of each body to process it once.
      CREATE TABLE webhook_events (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        event_type TEXT NOT NULL,
        reference TEXT,
        received_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: '002_default_settings_and_packages',
    sql: `
      INSERT INTO admin_settings (key, value) VALUES
        ('credit_value_kobo', '${DEFAULT_CREDIT_VALUE_KOBO}'),
        ('category_credits', '${JSON.stringify(DEFAULT_CATEGORY_CREDITS)}'),
        ('min_withdrawal_kobo', '${MIN_WITHDRAWAL_KOBO}'),
        ('withdrawal_day', 'Thursday'),
        ('referral_referrer_bonus_credits', '${DEFAULT_REFERRER_BONUS_CREDITS}'),
        ('referral_referred_bonus_credits', '${DEFAULT_REFERRED_WELCOME_CREDITS}'),
        ('require_article_review', 'true'),
        ('earnings_hold_days', '${DEFAULT_EARNINGS_HOLD_DAYS}'),
        ('auto_payouts_enabled', 'false'),
        ('refund_request_window_days', '${DEFAULT_REFUND_REQUEST_WINDOW_DAYS}')
      ON CONFLICT (key) DO NOTHING;

      INSERT INTO credit_packages (id, name, slug, price_kobo, credits, bonus_credits, description, is_active, sort_order) VALUES
        ('pkg-starter', 'Starter', 'starter', 50000, 50, 0, 'Ideal for sampling single stories and opinion columns.', true, 1),
        ('pkg-basic', 'Basic', 'basic', 100000, 100, 0, 'Covers weekly special reports and market briefings.', true, 2),
        ('pkg-standard', 'Standard', 'standard', 200000, 200, 0, 'Built for regular readers across business intelligence.', true, 3),
        ('pkg-premium', 'Premium', 'premium', 500000, 500, 0, 'Full desk access for researchers and corporate teams.', true, 4),
        ('pkg-mega', 'Mega', 'mega', 1000000, 1000, 0, 'High-volume institutional reading wallet.', true, 5)
      ON CONFLICT (id) DO NOTHING;
    `,
  },
  {
    // Gaps against the implementation document (v2.0): roles, credit value at purchase,
    // promotional credit expiry, content formats and access, media, engagement,
    // notifications, reports, appeals, support, privacy requests and the shared
    // campaign engine for creator promotion and business ads.
    id: '003_document_gaps',
    sql: `
      CREATE TABLE user_roles (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('editor', 'finance', 'advertiser')),
        granted_by TEXT REFERENCES users(id),
        granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, role)
      );

      ALTER TABLE users DROP CONSTRAINT users_status_check;
      ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('active', 'suspended', 'deleted'));
      ALTER TABLE users ADD COLUMN notification_prefs JSONB NOT NULL DEFAULT '{}'::jsonb;
      ALTER TABLE users ADD COLUMN terms_accepted_at TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN deleted_at TIMESTAMPTZ;

      -- Purchased credits keep the naira value they were bought at.
      ALTER TABLE reader_wallets ADD COLUMN purchased_value_kobo BIGINT NOT NULL DEFAULT 0 CHECK (purchased_value_kobo >= 0);
      UPDATE reader_wallets SET purchased_value_kobo = purchased_credits::bigint *
        COALESCE((SELECT value::bigint FROM admin_settings WHERE key = 'credit_value_kobo'), 1000);
      ALTER TABLE credit_ledger ADD COLUMN value_kobo BIGINT NOT NULL DEFAULT 0;
      ALTER TABLE credit_ledger DROP CONSTRAINT credit_ledger_entry_type_check;
      ALTER TABLE credit_ledger ADD CONSTRAINT credit_ledger_entry_type_check CHECK (entry_type IN (
        'purchase', 'promo_grant', 'article_unlock', 'refund_restore', 'admin_adjustment', 'promo_expiry', 'platform_error_restore'));

      -- Promotional credits are held in lots so each grant can carry its own expiry.
      CREATE TABLE promo_credit_lots (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        source_ref TEXT NOT NULL,
        credits INTEGER NOT NULL CHECK (credits > 0),
        remaining INTEGER NOT NULL CHECK (remaining >= 0),
        expires_at TIMESTAMPTZ,
        reminded_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX promo_credit_lots_user_idx ON promo_credit_lots (user_id, expires_at) WHERE remaining > 0;
      INSERT INTO promo_credit_lots (id, user_id, source_ref, credits, remaining)
        SELECT 'pcl-open-' || user_id, user_id, 'opening-balance', promo_credits, promo_credits FROM reader_wallets WHERE promo_credits > 0;

      -- Content formats, access and pricing.
      ALTER TABLE articles ADD COLUMN content_type TEXT NOT NULL DEFAULT 'article' CHECK (content_type IN ('article', 'photo', 'video', 'report'));
      ALTER TABLE articles ADD COLUMN access_type TEXT NOT NULL DEFAULT 'premium' CHECK (access_type IN ('free', 'premium'));
      ALTER TABLE articles ADD COLUMN price_credits INTEGER CHECK (price_credits IS NULL OR price_credits > 0);
      ALTER TABLE articles ADD COLUMN tags TEXT[] NOT NULL DEFAULT '{}';
      ALTER TABLE articles ADD COLUMN source_references TEXT NOT NULL DEFAULT '';
      ALTER TABLE articles ADD COLUMN gallery JSONB NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE articles ADD COLUMN video JSONB;
      ALTER TABLE articles ADD COLUMN attachment_asset_id TEXT;
      ALTER TABLE articles ADD COLUMN rights_declared_at TIMESTAMPTZ;
      ALTER TABLE articles ADD COLUMN takedown_reason TEXT;
      ALTER TABLE articles DROP CONSTRAINT articles_status_check;
      ALTER TABLE articles ADD CONSTRAINT articles_status_check CHECK (status IN ('draft', 'pending_review', 'published', 'rejected', 'archived', 'taken_down'));
      CREATE INDEX articles_tags_idx ON articles USING GIN (tags);
      CREATE INDEX articles_type_idx ON articles (content_type, status);

      CREATE TABLE media_assets (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id),
        kind TEXT NOT NULL CHECK (kind IN ('image', 'video', 'document', 'captions')),
        access TEXT NOT NULL CHECK (access IN ('public', 'private')),
        url TEXT NOT NULL,
        pathname TEXT NOT NULL,
        content_type TEXT NOT NULL,
        size_bytes BIGINT NOT NULL DEFAULT 0,
        original_name TEXT NOT NULL DEFAULT '',
        duration_seconds INTEGER,
        processing_status TEXT NOT NULL DEFAULT 'ready' CHECK (processing_status IN ('processing', 'ready', 'failed')),
        moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending', 'approved', 'removed')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX media_assets_owner_idx ON media_assets (owner_id, created_at DESC);

      -- Measured events. One row per visitor, subject, kind and day, so refreshes never count twice.
      CREATE TABLE content_events (
        id TEXT PRIMARY KEY,
        subject TEXT NOT NULL,
        article_id TEXT REFERENCES articles(id) ON DELETE CASCADE,
        creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        visitor_key TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('open', 'qualified_read', 'video_start', 'video_qualified', 'share', 'profile_visit')),
        watch_seconds INTEGER NOT NULL DEFAULT 0,
        day DATE NOT NULL DEFAULT CURRENT_DATE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX content_events_dedupe ON content_events (subject, visitor_key, kind, day);
      CREATE INDEX content_events_creator_idx ON content_events (creator_id, day);
      CREATE INDEX content_events_user_idx ON content_events (user_id, updated_at DESC) WHERE user_id IS NOT NULL;

      CREATE TABLE follows (
        follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (follower_id, creator_id),
        CHECK (follower_id <> creator_id)
      );
      CREATE INDEX follows_creator_idx ON follows (creator_id);

      CREATE TABLE article_ratings (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        article_id TEXT NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, article_id)
      );

      CREATE TABLE notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        link TEXT,
        read_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

      CREATE TABLE content_reports (
        id TEXT PRIMARY KEY,
        target_type TEXT NOT NULL CHECK (target_type IN ('article', 'comment', 'campaign')),
        target_id TEXT NOT NULL,
        reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        reason TEXT NOT NULL CHECK (reason IN ('copyright', 'misleading', 'hate', 'harassment', 'illegal', 'sexual', 'spam', 'privacy', 'other')),
        details TEXT NOT NULL DEFAULT '',
        evidence_url TEXT,
        claimant_name TEXT,
        claimant_email TEXT,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
        resolution_note TEXT,
        resolved_by TEXT REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolved_at TIMESTAMPTZ
      );
      CREATE INDEX content_reports_status_idx ON content_reports (status, created_at DESC);

      CREATE TABLE appeals (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        target_type TEXT NOT NULL CHECK (target_type IN ('article', 'campaign', 'ad_account')),
        target_id TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'upheld', 'overturned')),
        admin_note TEXT,
        resolved_by TEXT REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolved_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX appeals_one_open ON appeals (target_type, target_id) WHERE status = 'open';

      CREATE TABLE support_tickets (
        id TEXT PRIMARY KEY,
        ticket_ref TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users(id),
        category TEXT NOT NULL CHECK (category IN ('failed_payment', 'missing_credits', 'duplicate_deduction', 'access_problem', 'ad_dispute', 'payout_delay', 'account', 'other')),
        subject TEXT NOT NULL,
        reference TEXT,
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'awaiting_reader', 'resolved')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX support_tickets_status_idx ON support_tickets (status, updated_at DESC);
      CREATE TABLE support_messages (
        id TEXT PRIMARY KEY,
        ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL REFERENCES users(id),
        is_staff BOOLEAN NOT NULL DEFAULT false,
        body TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX support_messages_ticket_idx ON support_messages (ticket_id, created_at);

      CREATE TABLE data_requests (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        kind TEXT NOT NULL CHECK (kind IN ('deletion')),
        reason TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'rejected', 'cancelled')),
        admin_note TEXT,
        resolved_by TEXT REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolved_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX data_requests_one_open ON data_requests (user_id, kind) WHERE status = 'open';

      -- Shared campaign engine. Creator promotion and business ads are separate account kinds,
      -- so each has its own billing ledger.
      CREATE TABLE ad_accounts (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id),
        kind TEXT NOT NULL CHECK (kind IN ('creator', 'business')),
        business_name TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        website TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        registration_number TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'pending', 'verified', 'rejected', 'suspended')),
        verification_note TEXT,
        verified_at TIMESTAMPTZ,
        verified_by TEXT REFERENCES users(id),
        terms_accepted_at TIMESTAMPTZ,
        balance_kobo BIGINT NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (owner_id, kind)
      );
      CREATE TABLE ad_account_members (
        account_id TEXT NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('manager', 'viewer')),
        added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (account_id, user_id)
      );

      CREATE TABLE campaigns (
        id TEXT PRIMARY KEY,
        campaign_ref TEXT NOT NULL UNIQUE,
        account_id TEXT NOT NULL REFERENCES ad_accounts(id),
        created_by TEXT NOT NULL REFERENCES users(id),
        kind TEXT NOT NULL CHECK (kind IN ('promotion', 'ad')),
        name TEXT NOT NULL,
        objective TEXT NOT NULL CHECK (objective IN ('reads', 'video_views', 'engagement', 'profile_visits', 'external_traffic', 'awareness', 'website_visits', 'leads', 'messages')),
        format TEXT NOT NULL CHECK (format IN ('sponsored_story', 'image', 'video', 'carousel', 'text', 'profile')),
        article_id TEXT REFERENCES articles(id),
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'awaiting_payment', 'under_review', 'scheduled', 'active', 'paused', 'completed', 'rejected', 'refunded')),
        placements TEXT[] NOT NULL DEFAULT '{home_feed}',
        target_categories TEXT[] NOT NULL DEFAULT '{}',
        target_countries TEXT[] NOT NULL DEFAULT '{}',
        budget_kobo BIGINT NOT NULL DEFAULT 0 CHECK (budget_kobo >= 0),
        daily_cap_kobo BIGINT CHECK (daily_cap_kobo IS NULL OR daily_cap_kobo > 0),
        allocated_kobo BIGINT NOT NULL DEFAULT 0,
        spent_kobo BIGINT NOT NULL DEFAULT 0,
        valid_impressions INTEGER NOT NULL DEFAULT 0,
        valid_clicks INTEGER NOT NULL DEFAULT 0,
        cpm_kobo INTEGER NOT NULL CHECK (cpm_kobo > 0),
        frequency_cap INTEGER NOT NULL DEFAULT 3 CHECK (frequency_cap > 0),
        starts_at TIMESTAMPTZ,
        ends_at TIMESTAMPTZ,
        headline TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL DEFAULT '',
        image_url TEXT,
        video_url TEXT,
        cta_label TEXT NOT NULL DEFAULT 'Learn more',
        destination_url TEXT,
        cards JSONB NOT NULL DEFAULT '[]'::jsonb,
        utm JSONB NOT NULL DEFAULT '{}'::jsonb,
        creative_version INTEGER NOT NULL DEFAULT 1,
        review_note TEXT,
        reviewed_by TEXT REFERENCES users(id),
        reviewed_at TIMESTAMPTZ,
        submitted_at TIMESTAMPTZ,
        completed_at TIMESTAMPTZ,
        budget_alert_sent BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CHECK (spent_kobo <= allocated_kobo)
      );
      CREATE INDEX campaigns_account_idx ON campaigns (account_id, created_at DESC);
      CREATE INDEX campaigns_status_idx ON campaigns (status, kind);

      CREATE TABLE campaign_creative_versions (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        version INTEGER NOT NULL,
        snapshot JSONB NOT NULL,
        created_by TEXT REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (campaign_id, version)
      );

      CREATE TABLE campaign_payments (
        id TEXT PRIMARY KEY,
        payment_ref TEXT NOT NULL UNIQUE,
        account_id TEXT NOT NULL REFERENCES ad_accounts(id),
        user_id TEXT NOT NULL REFERENCES users(id),
        campaign_id TEXT REFERENCES campaigns(id),
        amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed', 'abandoned')),
        gateway_reference TEXT,
        gateway_channel TEXT,
        authorization_url TEXT,
        failure_reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        verified_at TIMESTAMPTZ
      );
      CREATE INDEX campaign_payments_account_idx ON campaign_payments (account_id, created_at DESC);

      CREATE TABLE campaign_ledger (
        id TEXT PRIMARY KEY,
        entry_ref TEXT NOT NULL UNIQUE,
        account_id TEXT NOT NULL REFERENCES ad_accounts(id),
        campaign_id TEXT REFERENCES campaigns(id),
        entry_type TEXT NOT NULL CHECK (entry_type IN ('deposit', 'allocate', 'release', 'spend', 'refund', 'adjustment')),
        amount_kobo BIGINT NOT NULL,
        balance_after_kobo BIGINT NOT NULL,
        reference_id TEXT NOT NULL,
        description TEXT NOT NULL,
        actor_id TEXT REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX campaign_ledger_account_idx ON campaign_ledger (account_id, created_at DESC);

      CREATE TABLE ad_events (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL CHECK (event_type IN ('impression', 'click')),
        token_id TEXT NOT NULL,
        viewer_key TEXT NOT NULL,
        placement TEXT NOT NULL,
        valid BOOLEAN NOT NULL,
        invalid_reason TEXT,
        cost_kobo INTEGER NOT NULL DEFAULT 0,
        day DATE NOT NULL DEFAULT CURRENT_DATE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX ad_events_token_unique ON ad_events (token_id, event_type);
      CREATE INDEX ad_events_campaign_day_idx ON ad_events (campaign_id, day);
      CREATE INDEX ad_events_viewer_idx ON ad_events (campaign_id, viewer_key, day) WHERE valid;

      INSERT INTO admin_settings (key, value) VALUES
        ('low_balance_threshold_credits', '15'),
        ('promo_credit_expiry_days', '0'),
        ('promotion_cpm_kobo', '150000'),
        ('ad_cpm_kobo', '250000'),
        ('campaign_min_budget_kobo', '500000'),
        ('ad_frequency_cap', '3'),
        ('max_video_mb', '200'),
        ('max_document_mb', '25')
      ON CONFLICT (key) DO NOTHING;
    `,
  },
  {
    // Email preferences: emails a recipient switched off are logged as skipped.
    id: '004_email_preferences',
    sql: `
      ALTER TABLE email_log DROP CONSTRAINT IF EXISTS email_log_status_check;
      ALTER TABLE email_log ADD CONSTRAINT email_log_status_check CHECK (status IN ('sent', 'logged', 'failed', 'skipped'));
      CREATE INDEX IF NOT EXISTS email_log_created_idx ON email_log (created_at DESC);
    `,
  },
  {
    // Fuller profiles, the editorial submission form and its review statuses.
    // Article statuses: pending_review = Submitted, in_review = Under review, approved = Approved (not yet live),
    // rejected = Revision required (the writer can resubmit), declined = Rejected (final, can be appealed).
    id: '005_profiles_and_submissions',
    sql: `
      ALTER TABLE users ADD COLUMN pen_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN headline TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN location TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN website_url TEXT;
      ALTER TABLE users ADD COLUMN social_links JSONB NOT NULL DEFAULT '{}'::jsonb;
      ALTER TABLE users ADD COLUMN expertise TEXT[] NOT NULL DEFAULT '{}';
      ALTER TABLE users ADD COLUMN profile_completed_at TIMESTAMPTZ;
      UPDATE users SET profile_completed_at = now() WHERE bio <> '' AND avatar_url IS NOT NULL;

      ALTER TABLE articles ADD COLUMN summary TEXT NOT NULL DEFAULT '';
      ALTER TABLE articles ADD COLUMN story_format TEXT CHECK (story_format IS NULL OR story_format IN ('short', 'series', 'chapter', 'full'));
      ALTER TABLE articles ADD COLUMN is_continuation BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE articles ADD COLUMN chapter_number INTEGER CHECK (chapter_number IS NULL OR chapter_number BETWEEN 1 AND 999);
      ALTER TABLE articles ADD COLUMN declarations_accepted_at TIMESTAMPTZ;
      ALTER TABLE articles ADD COLUMN quality_check JSONB;
      ALTER TABLE articles DROP CONSTRAINT articles_status_check;
      ALTER TABLE articles ADD CONSTRAINT articles_status_check CHECK (status IN (
        'draft', 'pending_review', 'in_review', 'approved', 'published', 'rejected', 'declined', 'archived', 'taken_down'));
    `,
  },
  {
    // AI providers chosen in the admin dashboard, the Premium subscription (verified badge and
    // AI Editor), and the advertising improvements: fuller business verification, categories,
    // refunds, device and sector targeting and stricter measurement.
    id: '006_ai_premium_ads',
    sql: `
      -- API keys are encrypted with a server secret and never sent back to a browser.
      CREATE TABLE ai_providers (
        id TEXT PRIMARY KEY,
        preset TEXT NOT NULL,
        label TEXT NOT NULL,
        protocol TEXT NOT NULL CHECK (protocol IN ('openai', 'anthropic')),
        base_url TEXT NOT NULL,
        model TEXT NOT NULL DEFAULT '',
        api_key_enc TEXT,
        key_hint TEXT,
        key_updated_at TIMESTAMPTZ,
        is_active BOOLEAN NOT NULL DEFAULT false,
        last_test_at TIMESTAMPTZ,
        last_test_ok BOOLEAN,
        last_test_message TEXT,
        updated_by TEXT REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX ai_providers_one_active ON ai_providers (is_active) WHERE is_active;
      INSERT INTO ai_providers (id, preset, label, protocol, base_url, model, is_active)
        VALUES ('aip-meta', 'meta', 'Meta Muse', 'openai', 'https://api.meta.ai/v1', 'muse-spark-1.3', true);

      CREATE TABLE ai_usage (
        id TEXT PRIMARY KEY,
        user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        feature TEXT NOT NULL CHECK (feature IN ('editor_review', 'editorial_assessment', 'connection_test')),
        provider_id TEXT,
        provider_label TEXT NOT NULL DEFAULT '',
        model TEXT NOT NULL DEFAULT '',
        article_id TEXT REFERENCES articles(id) ON DELETE SET NULL,
        ok BOOLEAN NOT NULL,
        error TEXT,
        input_tokens INTEGER,
        output_tokens INTEGER,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX ai_usage_user_idx ON ai_usage (user_id, created_at DESC);
      CREATE INDEX ai_usage_created_idx ON ai_usage (created_at DESC);

      -- The AI Editor's first assessment of a Premium writer's submission, for the editors.
      ALTER TABLE articles ADD COLUMN ai_assessment JSONB;

      -- Premium: the verified badge and the AI Editor, paid in months.
      ALTER TABLE users ADD COLUMN premium_until TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN premium_reminded_for TIMESTAMPTZ;
      CREATE TABLE premium_payments (
        id TEXT PRIMARY KEY,
        payment_ref TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users(id),
        months INTEGER NOT NULL CHECK (months BETWEEN 1 AND 60),
        currency TEXT NOT NULL CHECK (currency IN ('NGN', 'USD')),
        amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
        source TEXT NOT NULL DEFAULT 'paystack' CHECK (source IN ('paystack', 'admin_grant')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed', 'abandoned')),
        gateway_reference TEXT,
        gateway_channel TEXT,
        authorization_url TEXT,
        failure_reason TEXT,
        note TEXT,
        granted_by TEXT REFERENCES users(id),
        period_start TIMESTAMPTZ,
        period_end TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        verified_at TIMESTAMPTZ
      );
      CREATE INDEX premium_payments_user_idx ON premium_payments (user_id, created_at DESC);

      INSERT INTO admin_settings (key, value) VALUES
        ('premium_price_kobo', '200000'),
        ('premium_price_usd_cents', '200'),
        ('premium_min_months', '3'),
        ('premium_max_months', '24'),
        ('premium_usd_enabled', 'false'),
        ('ai_daily_limit', '20')
      ON CONFLICT (key) DO NOTHING;

      -- Advertising: who the business is, how to reach it, and its verification trail.
      ALTER TABLE ad_accounts ADD COLUMN contact_name TEXT NOT NULL DEFAULT '';
      ALTER TABLE ad_accounts ADD COLUMN business_email TEXT NOT NULL DEFAULT '';
      ALTER TABLE ad_accounts ADD COLUMN description TEXT NOT NULL DEFAULT '';
      ALTER TABLE ad_accounts ADD COLUMN city TEXT NOT NULL DEFAULT '';
      ALTER TABLE ad_accounts ADD COLUMN country TEXT NOT NULL DEFAULT 'NG';
      ALTER TABLE ad_accounts ADD COLUMN category_other TEXT NOT NULL DEFAULT '';
      ALTER TABLE ad_accounts ADD COLUMN documents JSONB NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE ad_accounts ADD COLUMN rejection_reasons TEXT[] NOT NULL DEFAULT '{}';
      ALTER TABLE ad_accounts ADD COLUMN submitted_at TIMESTAMPTZ;
      ALTER TABLE ad_accounts ADD COLUMN resubmissions INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE ad_accounts ADD COLUMN low_balance_kobo BIGINT NOT NULL DEFAULT 500000 CHECK (low_balance_kobo >= 0);
      ALTER TABLE ad_accounts ADD COLUMN low_balance_alerted_at TIMESTAMPTZ;
      UPDATE ad_accounts SET submitted_at = created_at WHERE kind = 'business';

      CREATE TABLE ad_account_events (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES ad_accounts(id) ON DELETE CASCADE,
        status TEXT NOT NULL,
        note TEXT,
        reasons TEXT[] NOT NULL DEFAULT '{}',
        actor_id TEXT REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX ad_account_events_idx ON ad_account_events (account_id, created_at);
      INSERT INTO ad_account_events (id, account_id, status, created_at)
        SELECT 'aev-open-' || id, id, 'submitted', created_at FROM ad_accounts WHERE kind = 'business';

      CREATE TABLE ad_business_categories (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL UNIQUE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      INSERT INTO ad_business_categories (id, label, sort_order) VALUES
        ('marine', 'Marine and Blue Economy', 10),
        ('offshore', 'Offshore services', 20),
        ('logistics', 'Logistics and haulage', 30),
        ('aviation', 'Aviation', 40),
        ('trade', 'Import, export and trade', 50),
        ('manufacturing', 'Manufacturing', 60),
        ('agriculture', 'Agriculture and fisheries', 70),
        ('energy', 'Energy, oil and gas', 80),
        ('banking', 'Banking and finance', 90),
        ('insurance', 'Insurance', 100),
        ('legal', 'Legal services', 110),
        ('consulting', 'Consulting and professional services', 120),
        ('ict', 'ICT and telecommunications', 130),
        ('media', 'Media and publishing', 140),
        ('entertainment', 'Entertainment and lifestyle', 150),
        ('events', 'Events and training', 160),
        ('education', 'Education and research', 170),
        ('health', 'Health', 180),
        ('environment', 'Environment and climate', 190),
        ('government', 'Government or regulator', 200),
        ('diplomacy', 'Foreign policy and diplomacy', 210),
        ('security', 'Security and defence', 220),
        ('human-rights', 'Human rights', 230),
        ('ngo', 'NGO and civil society', 240);
      -- Businesses that signed up with the earlier fixed list move to the nearest category.
      UPDATE ad_accounts SET category = CASE category
          WHEN 'Shipping line or agency' THEN 'Marine and Blue Economy'
          WHEN 'Terminal or port services' THEN 'Marine and Blue Economy'
          WHEN 'Freight forwarding' THEN 'Logistics and haulage'
          WHEN 'Customs brokerage' THEN 'Import, export and trade'
          WHEN 'Energy' THEN 'Energy, oil and gas'
          ELSE category END
        WHERE kind = 'business';

      -- An advertiser asks for unused balance back; finance pays it and records the reference.
      CREATE TABLE ad_refund_requests (
        id TEXT PRIMARY KEY,
        request_ref TEXT NOT NULL UNIQUE,
        account_id TEXT NOT NULL REFERENCES ad_accounts(id),
        user_id TEXT NOT NULL REFERENCES users(id),
        amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
        reason TEXT NOT NULL,
        bank_details TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'rejected')),
        admin_note TEXT,
        payout_reference TEXT,
        resolved_by TEXT REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolved_at TIMESTAMPTZ
      );
      CREATE UNIQUE INDEX ad_refund_requests_one_open ON ad_refund_requests (account_id) WHERE status = 'open';

      ALTER TABLE campaigns ADD COLUMN target_devices TEXT[] NOT NULL DEFAULT '{}';
      ALTER TABLE campaigns ADD COLUMN target_sectors TEXT[] NOT NULL DEFAULT '{}';
      ALTER TABLE ad_events ADD COLUMN device TEXT;
      CREATE INDEX ad_events_viewer_recent_idx ON ad_events (viewer_key, created_at DESC) WHERE valid;
    `,
  },
  {
    id: '007_payment_rechecks',
    sql: `
      -- When we last asked Paystack about a payment nobody confirmed, so it is not asked too often.
      ALTER TABLE premium_payments ADD COLUMN checked_at TIMESTAMPTZ;
      CREATE INDEX premium_payments_open_idx ON premium_payments (created_at) WHERE status IN ('pending', 'abandoned');
    `,
  },
  {
    id: '008_paystack_answers',
    sql: `
      -- What Paystack last said about a Premium payment that is not through, for staff to read.
      ALTER TABLE premium_payments ADD COLUMN gateway_status TEXT;
      ALTER TABLE premium_payments ADD COLUMN gateway_message TEXT;
    `,
  },
  {
    id: '009_editor_assist',
    sql: `
      -- Writing help in the story editor is counted on its own, with its own daily allowance.
      ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_feature_check;
      ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_feature_check
        CHECK (feature IN ('editor_review', 'editor_assist', 'editorial_assessment', 'connection_test'));
      CREATE INDEX ai_usage_feature_idx ON ai_usage (user_id, feature, created_at DESC);
    `,
  },
  {
    id: '010_ad_assist',
    sql: `
      -- AI help for advertisers (ad copy and the business description), counted on its own.
      ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_feature_check;
      ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_feature_check
        CHECK (feature IN ('editor_review', 'editor_assist', 'ad_assist', 'editorial_assessment', 'connection_test'));
    `,
  },
  {
    id: '011_credit_payment_rechecks',
    sql: `
      -- Credit purchases nobody confirmed (closed checkout, bank transfer, missed webhook) are asked
      -- about again; this records when, so Paystack is not asked more than every two minutes.
      ALTER TABLE payment_transactions ADD COLUMN checked_at TIMESTAMPTZ;
    `,
  },
  {
    id: '012_credit_transfers',
    sql: `
      -- A reader can send paid credits to a friend. Each transfer moves the credits and the naira
      -- value they were bought at, with a ledger entry on both sides.
      CREATE TABLE credit_transfers (
        id TEXT PRIMARY KEY,
        transfer_ref TEXT NOT NULL UNIQUE,
        sender_id TEXT NOT NULL REFERENCES users(id),
        recipient_id TEXT NOT NULL REFERENCES users(id),
        credits INTEGER NOT NULL CHECK (credits > 0),
        value_kobo BIGINT NOT NULL DEFAULT 0 CHECK (value_kobo >= 0),
        note TEXT NOT NULL DEFAULT '',
        idempotency_key TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        UNIQUE (sender_id, idempotency_key),
        CHECK (sender_id <> recipient_id)
      );
      CREATE INDEX credit_transfers_sender_idx ON credit_transfers (sender_id, created_at DESC);
      CREATE INDEX credit_transfers_recipient_idx ON credit_transfers (recipient_id, created_at DESC);
      ALTER TABLE credit_ledger DROP CONSTRAINT credit_ledger_entry_type_check;
      ALTER TABLE credit_ledger ADD CONSTRAINT credit_ledger_entry_type_check CHECK (entry_type IN (
        'purchase', 'promo_grant', 'article_unlock', 'refund_restore', 'admin_adjustment', 'promo_expiry', 'platform_error_restore',
        'transfer_out', 'transfer_in'));
    `,
  },
  {
    id: '013_bonus_reads_pay_writers',
    sql: `
      -- Writers earn on every unlock, bonus credits included. The part of a read MMS PLUS paid for
      -- with bonus credits is recorded here, so revenue reports count only money readers paid.
      ALTER TABLE creator_earnings ADD COLUMN promo_funded_kobo INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE creator_earnings ADD CONSTRAINT creator_earnings_promo_funded_check CHECK (promo_funded_kobo >= 0 AND promo_funded_kobo <= gross_kobo);
    `,
  },
  {
    id: '014_ai_cover_images',
    sql: `
      -- "Create with AI" covers are counted with the other AI tools, for daily allowances and the admin log.
      ALTER TABLE ai_usage DROP CONSTRAINT IF EXISTS ai_usage_feature_check;
      ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_feature_check
        CHECK (feature IN ('editor_review', 'editor_assist', 'ad_assist', 'cover_image', 'editorial_assessment', 'connection_test'));
    `,
  },
];

/** Applies any migrations not yet recorded. Safe to run on every deploy. */
export async function migrate(db: Db, log: (msg: string) => void = () => undefined): Promise<string[]> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  const done = new Set(
    (await db.query<{ id: string }>('SELECT id FROM schema_migrations')).map((r) => r.id)
  );
  const applied: string[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    await db.tx(async (q) => {
      // Serialize concurrent deploys: only one migrator holds this lock at a time.
      await q.query('SELECT pg_advisory_xact_lock(727274)');
      const already = await q.one('SELECT id FROM schema_migrations WHERE id = $1', [m.id]);
      if (already) return;
      for (const statement of splitSql(m.sql)) {
        await q.query(statement);
      }
      await q.query('INSERT INTO schema_migrations (id) VALUES ($1)', [m.id]);
      applied.push(m.id);
      log(`Applied migration ${m.id}`);
    });
  }
  return applied;
}

/** Splits a migration into statements (no semicolons inside our string literals or bodies). */
function splitSql(sql: string): string[] {
  return sql
    .split(/;\s*(?:\n|$)/)
    .map((s) =>
      s
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim()
    )
    .filter(Boolean);
}
