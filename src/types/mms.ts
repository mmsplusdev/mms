export type UserRole = 'reader' | 'publisher' | 'creator' | 'admin';
export type UserStatus = 'active' | 'suspended' | 'deleted';
export type StaffRole = 'editor' | 'finance' | 'advertiser';
/** What a signed-in user may do in staff areas. `admin` (super admin) implies all others. */
export type Permission = 'admin' | 'moderation' | 'finance' | 'support';

export interface NotificationPrefs {
  lowBalance: boolean;
  unlockReceipts: boolean;
  followedCreators: boolean;
  campaignUpdates: boolean;
  /** Marketing consent: news about MMS PLUS by email. Off unless the reader opts in. */
  productNews: boolean;
  /** Email channel. Security, receipt, payout and decision emails ignore these and always arrive. */
  emailWallet: boolean;
  emailUnlocks: boolean;
  emailFollowing: boolean;
  emailWriterActivity: boolean;
  emailCampaigns: boolean;
  emailStaff: boolean;
  /** The "unsubscribe from all" switch: pauses every optional email at once. */
  emailOptionalOff: boolean;
}

/** One optional email category as shown on the email preferences page. */
export interface EmailCategoryState {
  id: string;
  label: string;
  hint: string;
  enabled: boolean;
}

/** The email preferences page, reached from a signed link in an email or from the account page. */
export interface EmailPreferencesView {
  name: string;
  /** Partly hidden, so a forwarded email does not reveal the full address. */
  email: string;
  /** The optional category the link came from, when there is one. */
  category: string | null;
  categoryLabel: string | null;
  /** Every optional email paused. */
  paused: boolean;
  categories: EmailCategoryState[];
  /** Kinds of email that always send. */
  required: Array<{ label: string; hint: string }>;
}

export interface EmailTemplateInfo {
  id: string;
  label: string;
  audience: string;
  when: string;
  subject: string;
  category: string;
  optional: boolean;
}

export interface EmailLogRow {
  id: string;
  to: string;
  template: string;
  subject: string;
  status: 'sent' | 'logged' | 'failed' | 'skipped';
  error: string | null;
  createdAt: string;
}

export interface AdminEmailsData {
  configured: boolean;
  from: string;
  replyTo: string | null;
  last24h: Partial<Record<EmailLogRow['status'], number>>;
  templates: EmailTemplateInfo[];
  log: EmailLogRow[];
}

export type ArticleCategory =
  | 'Single story'
  | 'Research/business intelligence'
  | 'Special reports'
  | 'Opinions'
  | 'Conference papers';

export const ARTICLE_CATEGORIES: ArticleCategory[] = [
  'Single story',
  'Research/business intelligence',
  'Special reports',
  'Opinions',
  'Conference papers',
];

/**
 * pending_review = Submitted, in_review = Under review, approved = Approved (not yet live),
 * rejected = Revision required (the writer can resubmit), declined = Rejected (final, can be appealed).
 */
export type ArticleStatus = 'draft' | 'pending_review' | 'in_review' | 'approved' | 'published' | 'rejected' | 'declined' | 'archived' | 'taken_down';
/** Statuses a story passes through between submission and the editors' decision. */
export const IN_EDITORIAL_REVIEW: ArticleStatus[] = ['pending_review', 'in_review', 'approved'];

export type StoryFormat = 'short' | 'series' | 'chapter' | 'full';
export const STORY_FORMATS: Array<{ id: StoryFormat; label: string }> = [
  { id: 'short', label: 'Short Story' },
  { id: 'series', label: 'Series' },
  { id: 'chapter', label: 'Chapter' },
  { id: 'full', label: 'Full-Length Story' },
];

/** The author declaration on the submission form. Every box must be ticked to submit. */
export const SUBMISSION_DECLARATIONS = [
  { id: 'ownership', label: 'I own this story or have permission to submit it.' },
  { id: 'original', label: 'My submission does not knowingly contain plagiarised content.' },
  { id: 'ai_check', label: 'I agree with AI-assisted quality checks.' },
  { id: 'human_review', label: 'I agree with the human editorial review.' },
  { id: 'approval', label: 'I understand that publication requires editorial approval.' },
] as const;
export type SubmissionDeclaration = (typeof SUBMISSION_DECLARATIONS)[number]['id'];

/** The automated check that runs on every submission, for the editors. */
export interface QualityCheck {
  ranAt: string;
  wordCount: number;
  summaryWords: number;
  checks: Array<{ id: string; label: string; result: 'pass' | 'warn' | 'fail'; detail: string }>;
  /** The published story that shares the most text with this one, if any shares a noticeable amount. */
  closestMatch: { articleId: string; title: string; slug: string; overlapPercent: number } | null;
}

/** A writer's own pages, shown on their author page. */
export interface ProfileLinks {
  x?: string;
  linkedin?: string;
  facebook?: string;
  instagram?: string;
  youtube?: string;
}
export type ContentType = 'article' | 'photo' | 'video' | 'report';
export type AccessType = 'free' | 'premium';

export const CONTENT_TYPES: Array<{ id: ContentType; label: string; plural: string }> = [
  { id: 'article', label: 'Article', plural: 'Articles' },
  { id: 'photo', label: 'Photo story', plural: 'Photo stories' },
  { id: 'video', label: 'Video', plural: 'Video' },
  { id: 'report', label: 'Research report', plural: 'Reports' },
];

export interface GalleryItem {
  url: string;
  caption: string;
  alt: string;
}

export interface ArticleVideo {
  source: 'upload' | 'youtube' | 'vimeo';
  /** Signed, short-lived link to an uploaded file. Only present once the reader has access. */
  playUrl: string | null;
  /** Privacy-enhanced player URL for hosted video. Only present once the reader has access. */
  embedUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  captionsUrl: string | null;
}

export interface ArticleAttachment {
  name: string;
  sizeBytes: number;
  contentType: string;
  /** Signed, short-lived download link. Only present once the reader has access. */
  downloadUrl: string | null;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  bio: string;
  avatarUrl: string | null;
  referralCode: string;
  referredByUserId?: string | null;
  emailVerified: boolean;
  createdAt: string;
  staffRoles: StaffRole[];
  permissions: Permission[];
  notificationPrefs: NotificationPrefs;
  /** The byline used instead of the full name, if set. */
  penName: string;
  /** Private: only the editors see it. */
  phone: string;
  /** One line under the name, for example "Maritime correspondent, Lagos". */
  headline: string;
  location: string;
  websiteUrl: string | null;
  socialLinks: ProfileLinks;
  /** Coverage-area tags the writer covers. */
  expertise: string[];
  profileCompleted: boolean;
  /** Premium: the verified badge and the AI Editor, while `until` is in the future. */
  premium: PremiumStatus;
}

export interface PremiumStatus {
  active: boolean;
  until: string | null;
}

export interface WalletSummary {
  userId: string;
  purchasedCredits: number;
  promoCredits: number;
  totalCredits: number;
  creditValueNaira: number;
  monetaryEquivalentNaira: number;
  isExhausted: boolean;
  isLowBalance: boolean;
  lowBalanceThreshold: number;
  /** The next batch of bonus credits due to expire, if any. */
  promoExpiring: { credits: number; expiresAt: string } | null;
  updatedAt: string;
}

export interface CreditPackage {
  id: string;
  name: string;
  slug: string;
  priceNaira: number;
  credits: number;
  bonusCredits: number;
  description: string;
  isActive: boolean;
  sortOrder: number;
}

export interface ArticleSummary {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: ArticleCategory;
  authorId: string;
  authorName: string;
  readTimeMinutes: number;
  previewContent: string;
  coverImageUrl: string | null;
  publishedAt: string;
  isFeatured: boolean;
  featuredRank: number;
  creditCost: number;
  nairaEquivalent: number;
  isUnlocked: boolean;
  isBookmarked: boolean;
  commentCount: number;
  readingTxId?: string;
  contentType: ContentType;
  accessType: AccessType;
  tags: string[];
  /** The author holds an active Premium subscription (verified badge). */
  authorVerified: boolean;
}

export interface ArticleDetail extends ArticleSummary {
  fullContent: string | null;
  status: ArticleStatus;
  /** Why the reader can see the full text: they paid, or they wrote it / moderate it. */
  access: 'free' | 'unlocked' | 'owner' | 'admin' | 'locked';
  lockedReason?: 'auth_required' | 'insufficient_credits';
  shortfallCredits?: number;
  refundRequest?: { status: RefundRequestStatus; createdAt: string } | null;
  canRequestRefund: boolean;
  gallery: GalleryItem[];
  /** All images in the story; locked readers see only the first. */
  galleryTotal: number;
  video: ArticleVideo | null;
  attachment: ArticleAttachment | null;
  sourceReferences: string;
  rating: { average: number | null; count: number; mine: number | null };
  canRate: boolean;
  author: { followers: number; following: boolean; avatarUrl: string | null };
  takedownReason?: string | null;
}

export interface ArticleComment {
  id: string;
  articleId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  body: string;
  status: 'visible' | 'hidden';
  createdAt: string;
  isOwn: boolean;
}

export interface AuthorProfile {
  id: string;
  name: string;
  bio: string;
  role: UserRole;
  avatarUrl: string | null;
  joinedAt: string;
  articleCount: number;
  followers: number;
  following: boolean;
  headline: string;
  location: string;
  websiteUrl: string | null;
  socialLinks: ProfileLinks;
  expertise: string[];
  /** Holds an active Premium subscription, shown as the verified badge. */
  verified: boolean;
}

export interface CreditTransaction {
  id: string;
  transactionRef: string;
  userId: string;
  userName?: string;
  packageId: string | null;
  packageName?: string;
  paymentTxId: string | null;
  paymentMethod?: string;
  creditsAdded: number;
  amountNaira: number;
  creditType: 'purchased' | 'promotional' | 'refund';
  status: 'completed' | 'refunded';
  createdAt: string;
}

export interface CreditLedgerEntry {
  id: string;
  entryRef: string;
  userId: string;
  userName?: string;
  deltaPurchased: number;
  deltaPromo: number;
  balancePurchasedAfter: number;
  balancePromoAfter: number;
  entryType:
    | 'purchase'
    | 'promo_grant'
    | 'article_unlock'
    | 'refund_restore'
    | 'admin_adjustment'
    | 'promo_expiry'
    | 'platform_error_restore'
    | 'transfer_out'
    | 'transfer_in';
  referenceId: string;
  description: string;
  createdAt: string;
}

export type PaymentStatus = 'pending' | 'verified' | 'failed' | 'abandoned' | 'refunded';

export interface PaymentTransaction {
  id: string;
  transactionRef: string;
  userId: string;
  userName?: string;
  packageId: string;
  packageName?: string;
  amountNaira: number;
  creditsToGrant: number;
  bonusCreditsToGrant?: number;
  paymentMethod: string;
  status: PaymentStatus;
  gatewayReference: string | null;
  gatewayChannel?: string | null;
  failureReason?: string | null;
  createdAt: string;
  verifiedAt: string | null;
}

export interface UnlockedArticleRecord {
  id: string;
  readingTxId: string;
  articleId: string;
  articleSlug: string;
  articleTitle: string;
  category: ArticleCategory;
  authorName: string;
  creditsCharged: number;
  purchasedCreditsUsed: number;
  promoCreditsUsed: number;
  monetaryValueNaira: number;
  status: 'unlocked' | 'refunded';
  unlockedAt: string;
}

export interface ReferralRecord {
  id: string;
  referralRef: string;
  referredUserId: string;
  referredUserName: string;
  referredUserRole: UserRole;
  referralCode: string;
  referrerBonusCredits: number;
  referredBonusCredits: number;
  status: 'pending_purchase' | 'rewarded';
  createdAt: string;
  rewardedAt: string | null;
}

export interface ReferralDashboardData {
  referralCode: string;
  referralLink: string;
  officialDomain: string;
  referrerBonusCredits: number;
  referredWelcomeCredits: number;
  stats: {
    totalInvited: number;
    rewardedCount: number;
    pendingCount: number;
    totalCreditsEarned: number;
  };
  referrals: ReferralRecord[];
}

export type WithdrawalStatus = 'scheduled_thursday' | 'pending' | 'processing' | 'paid' | 'rejected' | 'failed';

export interface WithdrawalRecord {
  id: string;
  withdrawalRef: string;
  creatorId?: string;
  creatorName?: string;
  creatorEmail?: string;
  amountNaira: number;
  bankName: string;
  bankCode: string | null;
  accountNumber: string;
  accountName: string;
  accountVerified: boolean;
  status: WithdrawalStatus;
  payoutMethod: 'paystack' | 'manual' | null;
  adminNote: string | null;
  failureReason: string | null;
  requestedAt: string;
  processedAt: string | null;
}

export interface CreatorArticleRow {
  id: string;
  slug: string;
  title: string;
  category: ArticleCategory;
  status: ArticleStatus;
  reviewNote: string | null;
  creditCost: number;
  contentType: ContentType;
  accessType: AccessType;
  takedownReason: string | null;
  views: number;
  qualifiedReads: number;
  videoViews: number;
  watchSeconds: number;
  shares: number;
  comments: number;
  ratingAverage: number | null;
  ratingCount: number;
  readsCount: number;
  creditsConsumed: number;
  grossNaira: number;
  creatorShareNaira: number;
  publishedAt: string | null;
  updatedAt: string;
}

export interface CreatorDashboardData {
  metrics: {
    totalReads: number;
    totalCreditsConsumed: number;
    grossMonetaryNaira: number;
    creatorShareNaira: number;
    platformShareNaira: number;
    pendingEarningsNaira: number;
    withdrawableBalanceNaira: number;
    totalWithdrawnNaira: number;
    minWithdrawalNaira: number;
    withdrawalDay: string;
    isWithdrawalDay: boolean;
    nextThursdayLabel: string;
    earningsHoldDays: number;
    followers: number;
    profileVisits: number;
    totalViews: number;
    totalQualifiedReads: number;
    totalVideoViews: number;
    totalWatchSeconds: number;
    totalShares: number;
  };
  /** Last 30 days, oldest first. */
  dailyAudience: Array<{ date: string; views: number; qualifiedReads: number; unlocks: number }>;
  articles: CreatorArticleRow[];
  earningsHistory: Array<{
    id: string;
    earningRef: string;
    readingTxId: string;
    articleTitle: string;
    grossNaira: number;
    creatorShareNaira: number;
    platformShareNaira: number;
    status: 'pending' | 'available' | 'reversed';
    createdAt: string;
  }>;
  withdrawals: WithdrawalRecord[];
}

export interface EditableArticle {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: ArticleCategory;
  readTimeMinutes: number;
  previewContent: string;
  fullContent: string;
  coverImageUrl: string | null;
  status: ArticleStatus;
  reviewNote: string | null;
  hasUnlocks: boolean;
  contentType: ContentType;
  accessType: AccessType;
  tags: string[];
  sourceReferences: string;
  gallery: GalleryItem[];
  video: VideoInput | null;
  attachment: MediaAssetDto | null;
  videoAsset: MediaAssetDto | null;
  captionsAsset: MediaAssetDto | null;
  rightsDeclared: boolean;
  /** Set by an admin; null means the category price applies. */
  priceCredits: number | null;
  takedownReason: string | null;
  summary: string;
  storyFormat: StoryFormat | null;
  isContinuation: boolean;
  chapterNumber: number | null;
  declarations: SubmissionDeclaration[];
  submittedAt: string | null;
}

export interface VideoInput {
  source: 'upload' | 'youtube' | 'vimeo';
  url?: string;
  assetId?: string;
  thumbnailUrl?: string | null;
  durationSeconds?: number | null;
  captionsAssetId?: string | null;
}

export interface MediaAssetDto {
  id: string;
  kind: 'image' | 'video' | 'document' | 'captions';
  access: 'public' | 'private';
  name: string;
  contentType: string;
  sizeBytes: number;
  durationSeconds: number | null;
  processingStatus: 'processing' | 'ready' | 'failed';
  moderationStatus: 'pending' | 'approved' | 'removed';
  createdAt: string;
  usedIn: Array<{ id: string; title: string; status: ArticleStatus }>;
}

export type RefundRequestStatus = 'open' | 'approved' | 'rejected';

export interface RefundRequestRecord {
  id: string;
  readingTxId: string;
  userId: string;
  userName: string;
  userEmail: string;
  articleId: string;
  articleTitle: string;
  creditsCharged: number;
  reason: string;
  status: RefundRequestStatus;
  adminNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export type SocialNetwork = 'x' | 'linkedin' | 'facebook' | 'instagram' | 'youtube' | 'whatsapp';
export type SocialLinks = Partial<Record<SocialNetwork, string>>;

export interface AdminSettings {
  creditValueNaira: number;
  categoryCredits: Record<ArticleCategory, number>;
  minWithdrawalNaira: number;
  withdrawalDay: string;
  referrerBonusCredits: number;
  referredWelcomeCredits: number;
  requireArticleReview: boolean;
  earningsHoldDays: number;
  autoPayoutsEnabled: boolean;
  refundRequestWindowDays: number;
  lowBalanceThresholdCredits: number;
  promoCreditExpiryDays: number;
  promotionCpmNaira: number;
  adCpmNaira: number;
  campaignMinBudgetNaira: number;
  adFrequencyCap: number;
  maxVideoMb: number;
  maxDocumentMb: number;
  socialLinks: SocialLinks;
  emailFooterAddress: string;
}

/** A person in the admin user list. */
export interface AdminUserRow {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  referralCode: string;
  purchasedCredits: number;
  promoCredits: number;
  totalCredits: number;
  unusedValueNaira: number;
  updatedAt: string;
  staffRoles: StaffRole[];
  /** When their verified badge (Premium) ends; null when they are not verified. */
  verifiedUntil: string | null;
}

export interface AdminOverviewData {
  settings: AdminSettings;
  integrations: {
    paystack: boolean;
    paystackMode: 'test' | 'live' | null;
    /** A matching public key is set, so checkout opens as a popup on the site. */
    paystackPopup: boolean;
    paystackProblems: string[];
    email: boolean;
    uploads: boolean;
  };
  kpis: {
    totalCreditsPurchased: number;
    totalPromoCreditsGranted: number;
    totalCreditsConsumed: number;
    totalUnusedCredits: number;
    totalUnusedCreditValueNaira: number;
    totalUnlockedRevenueNaira: number;
    platformCommissionNaira: number;
    creatorEarningsNaira: number;
    /** What MMS PLUS paid writers for reads made with bonus credits (part of creatorEarningsNaira). */
    bonusReadsCostNaira: number;
    failedPaymentsCount: number;
    pendingPaymentsCount: number;
    totalReferrals: number;
    rewardedReferrals: number;
    pendingReviewCount: number;
    openRefundRequests: number;
    payoutQueueCount: number;
    openContentReports: number;
    openAppeals: number;
    openSupportTickets: number;
    campaignsInReview: number;
    advertisersPending: number;
    openPrivacyRequests: number;
    adRefundRequests: number;
  };
  packages: CreditPackage[];
  wallets: AdminUserRow[];
  payments: PaymentTransaction[];
  unlocks: Array<
    UnlockedArticleRecord & {
      userId: string;
      readerName: string;
      readerEmail: string;
    }
  >;
  ledger: CreditLedgerEntry[];
  fraudAlerts: Array<{
    id: string;
    userId: string;
    userName: string;
    alertType: string;
    severity: 'low' | 'medium' | 'high';
    details: string;
    referenceId: string;
    status: 'open' | 'resolved';
    createdAt: string;
  }>;
}

export interface AdminArticleRow {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: ArticleCategory;
  authorId: string;
  authorName: string;
  status: ArticleStatus;
  reviewNote: string | null;
  isFeatured: boolean;
  featuredRank: number;
  submittedAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
  readsCount: number;
  contentType: ContentType;
  accessType: AccessType;
  /** Admin price override in credits; null means the section price applies. */
  priceCredits: number | null;
  takedownReason: string | null;
  rightsDeclared: boolean;
  openReports: number;
  summary: string;
  storyFormat: StoryFormat | null;
  isContinuation: boolean;
  chapterNumber: number | null;
  declarationsAccepted: boolean;
  qualityCheck: QualityCheck | null;
  authorEmail: string;
  authorPhone: string;
  authorFullName: string;
  /** The writer holds Premium: the AI Editor assesses their submissions for the editors. */
  authorPremium: boolean;
  aiAssessment: AiAssessment | null;
}

/** A human editor, as super admins see them under Admin → Editors. */
export interface EditorMember {
  id: string;
  name: string;
  email: string;
  headline: string;
  bio: string;
  phone: string;
  location: string;
  avatarUrl: string | null;
  addedAt: string;
  addedBy: string | null;
  /** Null until they first sign in (for a new account: until they choose a password). */
  lastSignInAt: string | null;
  storiesDecided: number;
  suspended: boolean;
}

/** The parts of a submission an editor can change on the editorial desk. */
export interface EditableStory {
  title: string;
  subtitle: string;
  summary: string;
  fullContent: string;
  category: ArticleCategory;
}

export interface AuditLogEntry {
  id: string;
  adminId: string;
  adminName: string;
  action: string;
  targetType: string;
  targetId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface AdminCommentRow {
  id: string;
  articleId: string;
  articleTitle: string;
  userId: string;
  userName: string;
  body: string;
  status: 'visible' | 'hidden';
  createdAt: string;
}

export interface AdminReport {
  from: string;
  to: string;
  totals: {
    paymentsNaira: number;
    paymentsCount: number;
    unlocksCount: number;
    grossReadsNaira: number;
    creatorShareNaira: number;
    platformShareNaira: number;
    paidOutNaira: number;
    newUsers: number;
  };
  daily: Array<{
    date: string;
    paymentsNaira: number;
    unlocks: number;
    grossReadsNaira: number;
    platformShareNaira: number;
  }>;
  topArticles: Array<{ id: string; title: string; authorName: string; reads: number; grossNaira: number }>;
  topCreators: Array<{ id: string; name: string; reads: number; creatorShareNaira: number }>;
}

export interface Bank {
  name: string;
  code: string;
}

// ---------------------------------------------------------------------------
// Engagement, notifications, support, appeals and privacy
// ---------------------------------------------------------------------------

export interface ReadingHistoryItem {
  article: ArticleSummary;
  lastReadAt: string;
}

export interface FollowedCreator {
  id: string;
  name: string;
  bio: string;
  avatarUrl: string | null;
  followedAt: string;
  stories: number;
  latestAt: string | null;
}

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export type TicketCategory = 'failed_payment' | 'missing_credits' | 'duplicate_deduction' | 'access_problem' | 'ad_dispute' | 'payout_delay' | 'account' | 'other';

export const TICKET_CATEGORY_LABELS: Record<TicketCategory, string> = {
  failed_payment: 'Payment failed or was charged twice',
  missing_credits: 'Credits did not arrive',
  duplicate_deduction: 'Charged twice for one story',
  access_problem: 'Cannot open a story I paid for',
  ad_dispute: 'Campaign delivery or billing',
  payout_delay: 'Payout is late',
  account: 'Account or sign-in',
  other: 'Something else',
};

export interface SupportTicket {
  id: string;
  ref: string;
  category: TicketCategory;
  subject: string;
  reference: string | null;
  status: 'open' | 'awaiting_reader' | 'resolved';
  createdAt: string;
  updatedAt: string;
  userName?: string;
  userEmail?: string;
  messageCount?: number;
}

export interface SupportTicketDetail extends SupportTicket {
  messages: Array<{ id: string; fromStaff: boolean; authorName: string; body: string; createdAt: string }>;
}

export interface AppealRecord {
  id: string;
  targetType: 'article' | 'campaign' | 'ad_account';
  targetId: string;
  message: string;
  status: 'open' | 'upheld' | 'overturned';
  adminNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  targetTitle?: string;
  userName?: string;
  userEmail?: string;
  decisionNote?: string | null;
}

export interface PrivacyStatus {
  deletionRequest: { id: string; status: 'open' | 'completed' | 'rejected' | 'cancelled'; createdAt: string; note: string | null } | null;
}

export type ReportReason = 'copyright' | 'misleading' | 'hate' | 'harassment' | 'illegal' | 'sexual' | 'spam' | 'privacy' | 'other';

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  copyright: 'Copyright: it uses my work without permission',
  misleading: 'False or misleading',
  hate: 'Hate speech',
  harassment: 'Harassment or bullying',
  illegal: 'Illegal content or activity',
  sexual: 'Sexual or exploitative content',
  spam: 'Spam or scam',
  privacy: 'Shares private information',
  other: 'Something else',
};

export interface ContentReportRow {
  id: string;
  targetType: 'article' | 'comment' | 'campaign';
  targetId: string;
  targetTitle: string;
  targetLink: string | null;
  targetStatus: string | null;
  reason: ReportReason;
  details: string;
  evidenceUrl: string | null;
  claimantName: string | null;
  claimantEmail: string | null;
  reporterName: string | null;
  status: 'open' | 'actioned' | 'dismissed';
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  /** Other open reports on the same item. */
  relatedOpen: number;
}

export interface PrivacyRequestRow {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  reason: string;
  status: 'open' | 'completed' | 'rejected' | 'cancelled';
  adminNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  holdings: { purchasedCredits: number; withdrawableNaira: number; publishedStories: number; adBalanceNaira: number };
}

// ---------------------------------------------------------------------------
// Campaigns: creator promotion and business advertising share one engine
// ---------------------------------------------------------------------------

export type CampaignKind = 'promotion' | 'ad';
export type CampaignStatus = 'draft' | 'awaiting_payment' | 'under_review' | 'scheduled' | 'active' | 'paused' | 'completed' | 'rejected' | 'refunded';
export type CampaignObjective = 'reads' | 'video_views' | 'engagement' | 'profile_visits' | 'external_traffic' | 'awareness' | 'website_visits' | 'leads' | 'messages';
export type CampaignFormat = 'sponsored_story' | 'image' | 'video' | 'carousel' | 'text' | 'profile';
export type Placement = 'home_feed' | 'category_feed' | 'article_page' | 'video_discovery';
export type DeviceTarget = 'mobile' | 'desktop';

export const PLACEMENTS: Array<{ id: Placement; label: string; hint: string }> = [
  { id: 'home_feed', label: 'Home feed', hint: 'Between stories on the front page' },
  { id: 'category_feed', label: 'Section feeds', hint: 'When readers browse a section' },
  { id: 'article_page', label: 'Story pages', hint: 'Below the story, beside comments' },
  { id: 'video_discovery', label: 'Video', hint: 'When readers browse video' },
];

export const PROMOTION_OBJECTIVES: Array<{ id: CampaignObjective; label: string; metric: string }> = [
  { id: 'reads', label: 'More reads', metric: 'Story opens and paid unlocks' },
  { id: 'video_views', label: 'More video views', metric: 'Qualified video views and watch time' },
  { id: 'engagement', label: 'More engagement', metric: 'Comments, ratings, saves and shares' },
  { id: 'profile_visits', label: 'More profile visits', metric: 'Profile visits and follows' },
];

export const AD_OBJECTIVES: Array<{ id: CampaignObjective; label: string; metric: string }> = [
  { id: 'awareness', label: 'Awareness', metric: 'Valid impressions' },
  { id: 'website_visits', label: 'Website visits', metric: 'Valid clicks to your site' },
  { id: 'leads', label: 'Leads', metric: 'Clicks to your enquiry page' },
  { id: 'messages', label: 'Messages', metric: 'Clicks to WhatsApp or your contact page' },
];

export const AD_FORMATS: Array<{ id: CampaignFormat; label: string; hint: string }> = [
  { id: 'image', label: 'Image', hint: 'One image, headline and link' },
  { id: 'sponsored_story', label: 'Sponsored story', hint: 'Put a published MMS PLUS story in front of more readers' },
  { id: 'carousel', label: 'Carousel', hint: '2 to 6 cards, each with its own link' },
  { id: 'video', label: 'Video', hint: 'A short video with a link' },
  { id: 'text', label: 'Text and link', hint: 'Headline, two lines and a link' },
  { id: 'profile', label: 'Business profile', hint: 'Promote your business page' },
];

export interface CarouselCard {
  imageUrl: string;
  headline: string;
  destinationUrl: string;
}

export interface CampaignMetrics {
  impressions: number;
  clicks: number;
  /** Click rate as a percentage, e.g. 2.26. */
  ctr: number;
  costPerClickNaira: number | null;
  /** Budget ÷ price, as an estimate. Actual delivery depends on audience and inventory. */
  estimatedImpressions: number;
  invalidEvents: number;
  /** Different readers who saw it (signed-out readers count once a day). */
  reach: number;
  /** Average times each reader saw it. */
  frequency: number;
}

export interface Campaign {
  id: string;
  ref: string;
  kind: CampaignKind;
  accountId: string;
  accountName: string;
  name: string;
  objective: CampaignObjective;
  format: CampaignFormat;
  status: CampaignStatus;
  articleId: string | null;
  article: { title: string; slug: string; coverImageUrl: string | null; category: ArticleCategory; authorName: string; status: ArticleStatus } | null;
  placements: Placement[];
  targetCategories: ArticleCategory[];
  targetCountries: string[];
  targetDevices: DeviceTarget[];
  /** Coverage-area tags: the campaign shows on stories and feeds about these sectors. */
  targetSectors: string[];
  budgetNaira: number;
  dailyCapNaira: number | null;
  allocatedNaira: number;
  spentNaira: number;
  remainingNaira: number;
  cpmNaira: number;
  frequencyCap: number;
  startsAt: string | null;
  endsAt: string | null;
  headline: string;
  body: string;
  imageUrl: string | null;
  videoUrl: string | null;
  ctaLabel: string;
  destinationUrl: string | null;
  cards: CarouselCard[];
  utm: { source?: string; medium?: string; campaign?: string };
  creativeVersion: number;
  reviewNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  metrics: CampaignMetrics;
  ownerName?: string;
}

export interface CampaignInput {
  kind: CampaignKind;
  accountId?: string;
  name: string;
  objective: CampaignObjective;
  format: CampaignFormat;
  articleId?: string | null;
  placements: Placement[];
  targetCategories: ArticleCategory[];
  targetCountries: string[];
  targetDevices: DeviceTarget[];
  targetSectors: string[];
  budgetNaira: number;
  dailyCapNaira: number | null;
  startsAt: string | null;
  endsAt: string | null;
  headline: string;
  body: string;
  imageUrl: string | null;
  videoUrl: string | null;
  ctaLabel: string;
  destinationUrl: string | null;
  cards: CarouselCard[];
  utm: { source?: string; medium?: string; campaign?: string };
}

export interface CampaignReport {
  daily: Array<{ date: string; impressions: number; clicks: number; spendNaira: number; reach: number }>;
  placements: Array<{ placement: Placement; impressions: number; clicks: number }>;
  devices: Array<{ device: string; impressions: number; clicks: number }>;
  invalid: Array<{ reason: string; count: number }>;
  versions: Array<{ version: number; createdAt: string; headline: string }>;
}

export type AdAccountRole = 'owner' | 'manager' | 'viewer';

export interface AdAccount {
  id: string;
  kind: 'creator' | 'business';
  businessName: string;
  category: string;
  website: string;
  phone: string;
  registrationNumber: string;
  address: string;
  verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected' | 'suspended';
  verificationNote: string | null;
  /** Ids from AD_REJECTION_REASONS the reviewer ticked. */
  rejectionReasons: string[];
  contactName: string;
  businessEmail: string;
  description: string;
  city: string;
  country: string;
  /** Filled in when the category is "Other". */
  categoryOther: string;
  documents: AdDocument[];
  submittedAt: string | null;
  resubmissions: number;
  /** Below this, the owner gets a low-balance alert. */
  lowBalanceNaira: number;
  balanceNaira: number;
  termsAcceptedAt: string | null;
  createdAt: string;
  role: AdAccountRole;
  ownerName?: string;
  ownerEmail?: string;
  members?: Array<{ userId: string; name: string; email: string; role: AdAccountRole }>;
  campaignCount?: number;
  spentNaira?: number;
}

export interface CampaignLedgerEntry {
  id: string;
  entryRef: string;
  entryType: 'deposit' | 'allocate' | 'release' | 'spend' | 'refund' | 'adjustment';
  amountNaira: number;
  balanceAfterNaira: number;
  campaignId: string | null;
  campaignName: string | null;
  referenceId: string;
  description: string;
  createdAt: string;
}

export interface CampaignPaymentRecord {
  id: string;
  ref: string;
  amountNaira: number;
  status: 'pending' | 'verified' | 'failed' | 'abandoned';
  campaignId: string | null;
  channel: string | null;
  createdAt: string;
  verifiedAt: string | null;
}

export interface AdBilling {
  account: AdAccount;
  ledger: CampaignLedgerEntry[];
  payments: CampaignPaymentRecord[];
}

export interface AdSlot {
  token: string;
  campaignId: string;
  kind: CampaignKind;
  /** Always shown on the slot: "Sponsored" for creator promotion, "Advertisement" for business ads. */
  label: 'Sponsored' | 'Advertisement';
  format: CampaignFormat;
  headline: string;
  body: string;
  imageUrl: string | null;
  videoUrl: string | null;
  ctaLabel: string;
  clickUrl: string;
  cards: Array<{ imageUrl: string; headline: string; clickUrl: string }>;
  advertiserName: string;
  article: ArticleSummary | null;
}

// ---------------------------------------------------------------------------
// Advertising: verification, categories, dashboard, receipts and refunds
// ---------------------------------------------------------------------------

export interface AdDocument {
  assetId: string;
  name: string;
  kind: 'registration' | 'id' | 'address' | 'other';
  uploadedAt: string;
}

export const AD_DOCUMENT_KINDS: Array<{ id: AdDocument['kind']; label: string }> = [
  { id: 'registration', label: 'CAC certificate or business registration' },
  { id: 'id', label: 'ID of the person acting for the business' },
  { id: 'address', label: 'Utility bill or proof of address' },
  { id: 'other', label: 'Other supporting document' },
];

/** What a reviewer can tick when verification does not go through. */
export const AD_REJECTION_REASONS: Array<{ id: string; label: string }> = [
  { id: 'name_mismatch', label: 'The business name does not match its registration' },
  { id: 'registration', label: 'We could not confirm the registration (CAC) number' },
  { id: 'website', label: 'The website does not work or belongs to another business' },
  { id: 'phone', label: 'We could not reach the business on the phone number given' },
  { id: 'address', label: 'The address is incomplete' },
  { id: 'documents', label: 'Upload a registration certificate or proof of address' },
  { id: 'category', label: 'The category does not match what the business does' },
  { id: 'prohibited', label: 'We do not accept ads for this kind of business' },
];

export interface AdBusinessCategory {
  id: string;
  label: string;
  sortOrder: number;
  active: boolean;
  accounts?: number;
}

export interface AdAccountEvent {
  status: string;
  note: string | null;
  reasons: string[];
  actorName: string | null;
  createdAt: string;
}

export interface AdOverview {
  account: AdAccount;
  totals: {
    balanceNaira: number;
    /** Budget still inside live campaigns, not yet spent. */
    committedNaira: number;
    spentNaira: number;
    depositsNaira: number;
    refundedNaira: number;
    active: number;
    scheduled: number;
    inReview: number;
    completed: number;
    drafts: number;
    impressions: number;
    reach: number;
    clicks: number;
    ctr: number;
  };
  daily: Array<{ date: string; impressions: number; clicks: number; spendNaira: number }>;
  campaigns: Campaign[];
  recent: CampaignLedgerEntry[];
  lowBalance: boolean;
  refundRequest: AdRefundRequest | null;
}

export interface AdRefundRequest {
  id: string;
  ref: string;
  accountId: string;
  accountName: string;
  amountNaira: number;
  reason: string;
  bankDetails: string;
  status: 'open' | 'paid' | 'rejected';
  adminNote: string | null;
  payoutReference: string | null;
  createdAt: string;
  resolvedAt: string | null;
  ownerName?: string;
  ownerEmail?: string;
  balanceNaira?: number;
}

/** A printable receipt for a confirmed payment. */
export interface Receipt {
  ref: string;
  kind: 'advertising' | 'premium';
  title: string;
  payerName: string;
  payerEmail: string;
  lines: Array<{ label: string; amount: string }>;
  total: string;
  currency: 'NGN' | 'USD';
  channel: string | null;
  paidAt: string;
  details: Array<[string, string]>;
}

export interface AdTransactionRow {
  id: string;
  ref: string;
  accountId: string;
  accountName: string;
  accountKind: 'creator' | 'business';
  ownerEmail: string;
  amountNaira: number;
  status: CampaignPaymentRecord['status'];
  channel: string | null;
  campaignName: string | null;
  failureReason: string | null;
  createdAt: string;
  verifiedAt: string | null;
}

export interface AdRiskSignal {
  level: 'high' | 'medium';
  label: string;
}

export interface AdminAdAnalytics {
  days: number;
  totals: {
    impressions: number;
    invalid: number;
    invalidRate: number;
    reach: number;
    clicks: number;
    ctr: number;
    revenueNaira: number;
    activeCampaigns: number;
    advertisers: number;
  };
  daily: Array<{ date: string; impressions: number; invalid: number; clicks: number; revenueNaira: number }>;
  invalidReasons: Array<{ reason: string; count: number }>;
  placements: Array<{ placement: string; impressions: number; clicks: number }>;
  devices: Array<{ device: string; impressions: number; clicks: number }>;
  topCampaigns: Array<{ id: string; name: string; accountName: string; impressions: number; clicks: number; spentNaira: number; invalidRate: number }>;
}

// ---------------------------------------------------------------------------
// AI providers, the AI Editor and Premium
// ---------------------------------------------------------------------------

export type AiProtocol = 'openai' | 'anthropic';

export interface AiPresetInfo {
  preset: string;
  label: string;
  protocol: AiProtocol;
  baseUrl: string;
  /** Suggested model; empty when the admin should load the list and choose. */
  model: string;
  keyUrl: string;
  keyHelp: string;
  editableBaseUrl: boolean;
  note?: string;
}

export interface AiProviderDto {
  id: string;
  preset: string;
  label: string;
  protocol: AiProtocol;
  baseUrl: string;
  model: string;
  /** Only whether a key is saved and its last four characters: the key itself never leaves the server. */
  hasKey: boolean;
  keyHint: string | null;
  keyUpdatedAt: string | null;
  /** A key is saved but cannot be read with the current server secret: enter it again. */
  keyUnreadable: boolean;
  isActive: boolean;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestMessage: string | null;
  updatedAt: string;
}

export interface PremiumPlan {
  monthlyNaira: number;
  monthlyUsd: number;
  minMonths: number;
  maxMonths: number;
  usdEnabled: boolean;
}

export interface AiAdminData {
  providers: AiProviderDto[];
  presets: AiPresetInfo[];
  plan: PremiumPlan;
  aiDailyLimit: number;
  usage: {
    last30: { total: number; ok: number; failed: number; editorReviews: number; assists: number; adAssists: number; coverImages: number; assessments: number; inputTokens: number; outputTokens: number };
    today: number;
  };
  recent: Array<{ id: string; feature: string; userName: string | null; providerLabel: string; model: string; ok: boolean; error: string | null; durationMs: number; createdAt: string }>;
}

/** Writing help in the story editor. The first three fill a field; the rest rewrite a passage. */
export const AI_ASSIST_ACTIONS = ['headline', 'subtitle', 'summary', 'improve', 'grammar', 'shorten', 'expand', 'continue'] as const;
export type AiAssistAction = (typeof AI_ASSIST_ACTIONS)[number];

export interface AiAssistResult {
  action: AiAssistAction;
  options: string[];
  note: string;
  remainingToday: number;
}

/** A cover illustration made with "Create with AI". */
export interface AiCoverImage {
  url: string;
  /** Alt text that says the picture was made with AI. */
  alt: string;
  model: string;
  remainingToday: number;
}

/** What an advertiser tells the AI before it drafts an ad. */
export interface AdCopyRequest {
  accountId: string;
  objective: CampaignObjective;
  format: CampaignFormat;
  /** What the ad is for, in the advertiser's own words: the offer, the product, the event. */
  brief: string;
  /** What the advertiser has written so far, for the AI to build on. */
  headline: string;
  body: string;
  ctaLabel: string;
  destinationUrl: string | null;
  /** For a sponsored story: the published story being put in front of readers. */
  articleId: string | null;
}

export interface AdCopyOption {
  headline: string;
  body: string;
  ctaLabel: string;
}

export interface AdCopyResult {
  options: AdCopyOption[];
  note: string;
  remainingToday: number;
}

/** The business details the AI reads to draft the "About the business" text. */
export interface BusinessBlurbRequest {
  businessName: string;
  category: string;
  categoryOther: string;
  website: string;
  city: string;
  country: string;
  /** What the owner has written so far, if anything. */
  description: string;
}

export interface BusinessBlurbResult {
  options: string[];
  note: string;
  remainingToday: number;
}

export interface AiEditorReview {
  score: number;
  verdict: 'ready' | 'minor_changes' | 'major_changes';
  overview: string;
  strengths: string[];
  improvements: Array<{ area: string; issue: string; suggestion: string }>;
  lineEdits: Array<{ original: string; suggestion: string; reason: string }>;
  headlines: string[];
  summary: string;
  factChecks: string[];
  provider: string;
  model: string;
  ranAt: string;
  remainingToday: number;
}

/** The AI Editor's first assessment of a Premium writer's submission, for the editors. */
export interface AiAssessment {
  status: 'ok' | 'failed';
  ranAt: string;
  provider: string;
  model: string;
  score: number;
  recommendation: 'approve' | 'revise' | 'decline';
  summary: string;
  strengths: string[];
  concerns: string[];
  policyFlags: string[];
  factChecks: string[];
  error?: string;
}

export interface PremiumPaymentRecord {
  id: string;
  ref: string;
  months: number;
  currency: 'NGN' | 'USD';
  amount: number;
  source: 'paystack' | 'admin_grant';
  status: 'pending' | 'verified' | 'failed' | 'abandoned';
  periodStart: string | null;
  periodEnd: string | null;
  createdAt: string;
  verifiedAt: string | null;
  note: string | null;
}

export interface PremiumView {
  plan: PremiumPlan;
  status: PremiumStatus & { daysLeft: number };
  ai: { available: boolean; dailyLimit: number; usedToday: number };
  payments: PremiumPaymentRecord[];
}

export interface AdminPremiumData {
  plan: PremiumPlan;
  totals: { active: number; expiringSoon: number; revenueNaira: number; revenueUsd: number; last30Naira: number; last30Usd: number };
  members: Array<{ userId: string; name: string; email: string; role: UserRole; until: string; since: string | null }>;
  payments: Array<
    PremiumPaymentRecord & {
      userName: string;
      userEmail: string;
      failureReason: string | null;
      /** Paystack's last answer for a payment that is not through: abandoned, ongoing, failed… */
      paystackStatus: string | null;
      paystackMessage: string | null;
      checkedAt: string | null;
    }
  >;
  /** Whether Paystack's payment notices are reaching the site. */
  webhook: { url: string; lastReceivedAt: string | null; receivedThisWeek: number; lastRejectedAt: string | null };
  paystackMode: 'test' | 'live' | null;
}

/** Credits sent from one reader's wallet to a friend's. */
export interface CreditTransferCheck {
  recipient: { name: string };
  credits: number;
  /** Paid credits the sender can send; bonus credits cannot be sent. */
  sendable: number;
}
export interface CreditTransferResult {
  transfer: { reference: string; credits: number; recipientName: string; createdAt: string; repeated: boolean };
  wallet: WalletSummary;
}
